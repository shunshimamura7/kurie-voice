// 「耳で聞く相場の読み方」を ZEN-TTS（マリン・カイ）が読む時の「読み」を、エンジンの analyze で取り出す（声は作らない。2026-12-29）。
//   ZEN で作った音声は規約で他の AI の評価に使えないので、聞き取り（Whisper）でなく、エンジンに渡る読みそのものを元の文と比べる
// 使い方: VOICE_ID=marine node scripts/yomi-zen.mjs → out/yomi-<声>.json
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const SITE = process.env.SITE || 'https://kurie-nova.kurie88nova-bitcoin.workers.dev', V = process.env.VOICE_ID;
const text = JSON.parse(fs.readFileSync('listen/text.json', 'utf8'));
const SUB = Object.entries(JSON.parse(fs.readFileSync('listen/zen-sub.json', 'utf8'))), say = (s) => SUB.reduce((x, [a, b]) => x.replaceAll(a, b), s); // 読み間違える所は、書き方を変えて渡す
fs.mkdirSync('out', { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], protocolTimeout: 1200000 });
const p = await b.newPage();
await p.goto(`${SITE}/listen/`, { waitUntil: 'load' });
await p.evaluate(async (v) => {
  const m = await import('/vendor/zen/dist/index.js'), z = await import('/vendor/zen/dist/version.js'), r = await import('/vendor/zen/dist/runtime/speak-rate.js');
  window.Z = { split: m.splitSentences, max: r.streamMaxChars };
  window.T = await m.ZenTts.load({ modelsUrl: '/vendor/zen/models', cpuWasmUrl: '/vendor/zen/cpu/tts-cpu.wasm', model: z.ztmUrl(v), backend: 'cpu' });
}, V);
const out = [];
for (const c of text) for (const [i, s] of c.segs.entries()) {
  const r = await p.evaluate(async (s, add) => {
    const base = window.KN_VOICES.zenDict || [], dict = base.filter((d) => !add.some((a) => a.surface === d.surface)).concat(add), o = [];
    for (const x of window.Z.split(s, window.Z.max(1))) { const a = await window.T.analyze(x, dict); o.push({ x, norm: a.norm, t: a.g2pText, ph: a.phones || a.g2p.phones, unknown: a.unknown }); }
    return o;
  }, say(s), c.add);
  out.push(...r.map((x) => ({ no: c.no, seg: i, ...x })));
}
fs.writeFileSync(`out/yomi-${V}.json`, JSON.stringify(out));
console.log(V, out.length, '文');
await b.close();
