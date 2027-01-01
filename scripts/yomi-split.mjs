// 段落ごとに渡した時と1文ずつ渡した時で、ZEN の読みが変わらないかを比べる（2027-01-01。yomi.yml が動かす）
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const K = 'listen/';
const text=JSON.parse(fs.readFileSync(K+'text.json')),SUB=Object.entries(JSON.parse(fs.readFileSync(K+'zen-sub.json')));const say=s=>SUB.reduce((x,[a,b])=>x.replaceAll(a,b),s);
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox'],protocolTimeout:1200000}),p=await b.newPage();await p.goto('https://kurie-nova.kurie88nova-bitcoin.workers.dev/listen/');
await p.evaluate(async()=>{const m=await import('/vendor/zen/dist/index.js'),z=await import('/vendor/zen/dist/version.js'),r=await import('/vendor/zen/dist/runtime/speak-rate.js');window.Z={split:m.splitSentences,max:r.streamMaxChars};window.T=await m.ZenTts.load({modelsUrl:'/vendor/zen/models',cpuWasmUrl:'/vendor/zen/cpu/tts-cpu.wasm',model:z.ztmUrl('kikka'),backend:'cpu'})});
let n=0,df=[];for(const c of text){const S=c.segs.map(say).filter(s=>s.split(/(?<=[。？！])(?![」）])/).length>1);
const R=await p.evaluate(async(S,add)=>{const base=window.KN_VOICES.zenDict||[],dict=base.filter(d=>!add.some(a=>a.surface===d.surface)).concat(add);const g=async s=>{let o='';for(const x of Z.split(s,Z.max(1))){const a=await T.analyze(x,dict);o+=a.g2pText}return o};const out=[];for(const s of S){const w=await g(s);let q='';for(const x of s.split(/(?<=[。？！])(?![」）])/))q+=await g(x);out.push([w,q])}return out},S,c.add);
R.forEach(([w,q],i)=>{n++;const k=x=>x.replace(/[\s。、.,|/_^\]\[#?$]/g,'');if(k(w)!==k(q))df.push([c.no,S[i].slice(0,40),w,q])})}
console.log(n,'段落・読みが変わった',df.length);df.forEach(d=>console.log(d.join('\n')));await b.close();
