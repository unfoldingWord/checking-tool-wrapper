#!/usr/bin/env node
/**
 * A caching proxy in front of an OpenAI-compatible server, for the accuracy sweeps
 * (plans/accuracy-history-spreadsheet.md). Each sweep runs its own code in full; a chat-completions
 * request whose body (model, messages, temperature and every other field except `stream`) was
 * answered before is answered from the cache, so sweeps whose code sends the same requests (S0 and
 * S1; S2, S3 and S4; S5 and S6; S7 and S8) cost no model time, while each still parses the answers
 * with its own code. The upstream server must be deterministic (`llama-server --seed 42 -np 1`).
 *
 *   scripts/accuracy-sweep/ai-cache-proxy.js PORT UPSTREAM CACHE_FILE [RECORD_FILE]
 *   UPSTREAM     e.g. http://localhost:8080; `-` answers only from the cache (a miss is an error)
 *   CACHE_FILE   JSON lines { key, content, model }, appended to
 *   RECORD_FILE  optional: every request body, as JSON lines
 *
 * The upstream is asked without streaming; the answer goes back streamed or not, as the client asked.
 */
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');

const [port, upstream, cacheFile, recordFile] = process.argv.slice(2);

if (!port || !upstream || !cacheFile) {
  console.error('usage: ai-cache-proxy.js PORT UPSTREAM CACHE_FILE [RECORD_FILE]');
  process.exit(2);
}

const cache = new Map();

if (fs.existsSync(cacheFile)) {
  for (const line of fs.readFileSync(cacheFile, 'utf8').split('\n').filter(Boolean)) {
    const entry = JSON.parse(line);
    cache.set(entry.key, entry);
  }
}

let hits = 0;
let misses = 0;

/**
 * The cache key of a request: the body without `stream`, with its keys sorted.
 * @param {object} request - chat-completions request body
 * @returns {string}
 */
function requestKey(request) {
  const rest = { ...request };
  delete rest.stream;
  return crypto.createHash('sha256').update(canonicalJson(rest)).digest('hex');
}

/**
 * JSON with every object's keys sorted, at every level, so key order does not change the key.
 * @param {*} value
 * @returns {string}
 */
function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Sends the answer as the client asked for it.
 * @param {http.ServerResponse} res
 * @param {object} request - the client's request body
 * @param {{content: string, model: string}} entry - the answer
 */
function reply(res, request, entry) {
  if (request.stream) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ model: entry.model, choices: [{ index: 0, delta: { content: entry.content } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  } else {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      model: entry.model,
      choices: [{
        index: 0, message: { role: 'assistant', content: entry.content }, finish_reason: 'stop',
      }],
    }));
  }
}

http.createServer((req, res) => {
  let body = '';

  req.on('data', chunk => {
    body += chunk;
  });
  req.on('end', async () => {
    try {
      if (!req.url.includes('/chat/completions')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'proxy', object: 'model' }] }));
        return;
      }

      const request = JSON.parse(body || '{}');

      if (recordFile) {
        fs.appendFileSync(recordFile, `${body}\n`);
      }

      const key = requestKey(request);
      let entry = cache.get(key);

      if (entry) {
        hits++;
      } else {
        if (upstream === '-') {
          throw new Error('cache miss with no upstream');
        }
        misses++;
        const response = await fetch(`${upstream}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request, stream: false }),
        });

        if (!response.ok) {
          throw new Error(`upstream ${response.status}: ${await response.text()}`);
        }

        const answer = await response.json();

        entry = {
          key, content: answer.choices?.[0]?.message?.content || '', model: answer.model || request.model,
        };
        cache.set(key, entry);
        fs.appendFileSync(cacheFile, `${JSON.stringify(entry)}\n`);
      }
      reply(res, request, entry);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: String(e.message || e) } }));
    }
  });
}).listen(Number(port), () => console.log(`ai-cache-proxy on ${port} -> ${upstream}, ${cache.size} cached`));

process.on('SIGTERM', () => {
  console.log(`ai-cache-proxy: ${hits} from the cache, ${misses} asked upstream`);
  process.exit(0);
});
