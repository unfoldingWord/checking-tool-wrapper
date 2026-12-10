#!/usr/bin/env node
/**
 * Forwards requests to an OpenAI-compatible server on this computer and appends each chat reply's
 * finish_reason, token counts, max_tokens and content to a JSON-lines log, which the training-data
 * runner does not record (plans/cipher-language.md, Step 5: checking ciphered prompts for cut-off
 * answers).
 *   node scripts/cipher-usage-proxy.js LISTEN_PORT UPSTREAM_PORT LOG_FILE
 * then point LLM_TRAINING_URL at http://127.0.0.1:LISTEN_PORT.
 */
const http = require('http'); const fs = require('fs');
const [listen, upstream, log] = process.argv.slice(2);
http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    const body = Buffer.concat(chunks);
    const up = http.request({ host: '127.0.0.1', port: upstream, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${upstream}` } }, r => {
      const out = []; r.on('data', c => out.push(c)); r.on('end', () => {
        const buf = Buffer.concat(out);
        try {
          const j = JSON.parse(buf); const c = j.choices?.[0];
          if (c) fs.appendFileSync(log, JSON.stringify({ finish: c.finish_reason, prompt: j.usage?.prompt_tokens, completion: j.usage?.completion_tokens, max: JSON.parse(body).max_tokens, content: c.message?.content }) + '\n');
        } catch (e) { /* not JSON */ }
        res.writeHead(r.statusCode, r.headers); res.end(buf);
      });
    });
    up.on('error', e => { res.writeHead(502); res.end(String(e)); }); up.end(body);
  });
}).listen(listen, () => console.log('proxy ready', listen));
