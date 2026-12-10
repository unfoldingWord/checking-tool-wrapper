#!/usr/bin/env python3
"""Prototype of the cipher in plans/cipher-language.md (Section 2), to port to
__tests__/helpers/cipherLanguage.js. Run from the repo folder:

  python3 scripts/cipher-language-prototype.py build OUT FILE...     # case files, without .json
  for d in plain cipher; do
    LLM_TRAINING_DATA_DIR=OUT/$d LLM_TRAINING_OL_HISTORY=same npm run run:llm-training-data
  done
  python3 scripts/cipher-language-prototype.py compare OUT FILE...   # exits 1 if any answer differs

OUT is an absolute path outside llmTrainingData. Each language gets one key, made from the FILEs given,
so give `compare` the same FILEs as `build`.
"""
import json,os,random,sys,unicodedata as u
SEED=20261204
VOW=set('aeiouy')|set('аеиоуыэюя')
def cls(c):
    cat=u.category(c); n=u.name(c,'')
    if cat in('Ll','Lu'): return 'V' if c in VOW else 'C'
    if cat=='Lo': return 'LoV' if any(n.endswith(' LETTER '+v) for v in 'A AA I II U UU E EE AI O OO AU'.split()) else 'Lo'
    if cat in('Mn','Mc') and 'VOWEL SIGN' in n: return 'M'
    return None
def nfc(cs):
    for c in cs:
        c['verse']=u.normalize('NFC',c['verse']); c['expected']=[u.normalize('NFC',e) for e in c['expected']]
        c['history']={k:{u.normalize('NFC',r):n for r,n in v.items()} for k,v in c['history'].items()}
        for x in c['selections']: x['text']=u.normalize('NFC',x['text'])
    return cs
def targets(c): 
    yield c['verse']; yield from c['expected']
    for r in c['history'].values(): yield from r
    for s in c['selections']: yield s['text']
def make(cases,seed):
    abc={ch.lower() for c in cases for t in targets(c) for ch in u.normalize('NFKD',t)}
    g={}
    for c in sorted(abc):
        if len(c)==1 and cls(c): g.setdefault(cls(c),[]).append(c)
    r=random.Random(seed); m={}
    for k,l in g.items():   # one cycle, so no letter maps to itself
        l=l[:]; r.shuffle(l)
        for i,c in enumerate(l): m[c]=l[(i+1)%len(l)]
    def enc(t):
        o=''
        for ch in u.normalize('NFKD',t):
            x=m.get(ch.lower(),ch)
            o+=x.upper() if ch!=ch.lower() and ch.lower() in m else x
        return u.normalize('NFC',o)
    return enc,m

def main():
    if len(sys.argv)<4 or sys.argv[1] not in ('build','compare'): sys.exit(__doc__)
    cmd,out,files=sys.argv[1],sys.argv[2],sys.argv[3:]
    data={f:nfc(json.load(open(f'llmTrainingData/{f}.json',encoding='utf8'))) for f in files}
    langs=sorted({f.split('_')[0] for f in files}); bad=0
    for i,lang in enumerate(langs):
        mine=[f for f in files if f.split('_')[0]==lang]
        enc,_=make([c for f in mine for c in data[f]],SEED)
        for f in mine:
            if cmd=='compare':
                a,b=[json.load(open(f'{out}/{d}/results/{f}_Algorithm_ol-same.results.json',encoding='utf8')) for d in ('plain','cipher')]
                key=lambda r,e: [([(e(s['text']),s['occurrence']) for s in o['selections']],o['confidence']) for o in r['result'].get('bestSelections') or []]
                same=lambda t: u.normalize('NFC',t)
                n=sum(key(x,enc)!=key(y,same) for x,y in zip(a,b))+abs(len(a)-len(b)); bad+=n
                print(f,len(a),'checks,',n,'different'); continue
            for d in ('plain','cipher'):
                os.makedirs(f'{out}/{d}',exist_ok=True)
                if d=='cipher':
                    for c in data[f]:
                        c['targetLang']='qa'+chr(97+i); c['verse']=enc(c['verse']); c['expected']=[enc(e) for e in c['expected']]
                        c['history']={k:{enc(r):n for r,n in v.items()} for k,v in c['history'].items()}
                        for s in c['selections']: s['text']=enc(s['text'])
                json.dump(data[f],open(f'{out}/{d}/{f}.json','w',encoding='utf8'),ensure_ascii=False)
            print(f,len(data[f]),'checks written')
    sys.exit(1 if bad else 0)

main()
