// 「耳で聞く相場の読み方」を ZEN-TTS のマリン・カイで作る（2026-12-28）。サイトのページの中で、サイトと同じ ZEN-TTS（/vendor/zen/）を動かす。
//   【2027-01-01】1文ずつ作る。ZEN は「、」の後は約0.5秒休むのに「。」の後は休まず、文がつながって聞こえた → 「。」の後に 0.6秒、「一つめ。」の後に 0.8秒（サイトの声の zenGap と同じ）。.json の u＝段落の頭からの2文目以降の始まりの秒（字幕用）
//   段落の間は 0.7秒→1.0秒（「。」より長く）。前は 段落ごとに作り 0.7秒の間でつなぐ＝今のキッカの作り方（kurie-nova の test/zen-say.mjs・scripts/listen-work/mkdata.py）と同じ。読みの辞書も同じ
//   クレジット「音声合成：ZEN-TTS」はサイトの /listen/ に出している
// 使い方: VOICE_ID=marine CHS=1,2 node scripts/listen-zen.mjs → out/<声>-chNN.mp3・.json
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const SITE = process.env.SITE || 'https://kurie-nova.kurie88nova-bitcoin.workers.dev', V = process.env.VOICE_ID, CHS = process.env.CHS.split(',').map(Number);
const text = JSON.parse(fs.readFileSync('listen/text.json', 'utf8'));
const SUB = Object.entries(JSON.parse(fs.readFileSync('listen/zen-sub.json', 'utf8'))), say = (s) => SUB.reduce((x, [a, b]) => x.replaceAll(a, b), s); // 読み間違える所は、書き方を変えて渡す（scripts/yomi-zen.mjs で確かめる。12/29）
fs.mkdirSync('out', { recursive: true });
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], protocolTimeout: 3600000 });
const p = await b.newPage();
p.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); });
await p.goto(`${SITE}/listen/`, { waitUntil: 'load' });
await p.evaluate(async (v) => {
  const m = await import('/vendor/zen/dist/index.js'), z = await import('/vendor/zen/dist/version.js');
  window.T = await m.ZenTts.load({ modelsUrl: '/vendor/zen/models', cpuWasmUrl: '/vendor/zen/cpu/tts-cpu.wasm', model: z.ztmUrl(v), backend: 'cpu' });
}, V);
for (const no of CHS) {
  const c = text.find((x) => x.no === no), bufs = [], t = [], u = []; let n = 0, sr = 0;
  const sil = (sec) => { const z = Buffer.alloc(Math.round(sr * sec) * 2); bufs.push(z); n += z.length / 2; };
  for (const s of c.segs) {
    const from = [], parts = say(s).split(/(?<=[。？！])(?![」）])/);
    if (parts.length !== s.split(/(?<=[。？！])(?![」）])/).length) throw new Error(`文の数が変わった ${no} ${s}`);
    for (const [i, x] of parts.entries()) {
      const r = await p.evaluate(async (s, add) => {
        const base = window.KN_VOICES.zenDict || [], dict = base.filter((d) => !add.some((a) => a.surface === d.surface)).concat(add), ps = []; let sr = 0;
        for await (const c of window.T.speakStream(s, { dict, emotion: { neutral: 100 }, speed: 1, pitch: 0, strength: 1 })) if (c.pcm && c.pcm.length) { ps.push(Float32Array.from(c.pcm)); sr = c.sampleRate; }
        const n = ps.reduce((a, x) => a + x.length, 0), o = new Int16Array(n); let k = 0; for (const q of ps) for (const v of q) o[k++] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
        const u = new Uint8Array(o.buffer); let bin = ''; for (let i = 0; i < u.length; i += 32768) bin += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
        return { sr, b: btoa(bin) };
      }, x, c.add);
      if (sr && r.sr !== sr) throw new Error('sampleRate'); sr = r.sr;
      const q = Buffer.from(r.b, 'base64');
      if (q.length / 2 / sr < x.length * 0.06) throw new Error(`短すぎる ${no} ${x}`);
      from.push(n / sr); bufs.push(q); n += q.length / 2;
      if (i < parts.length - 1) sil(/^.{1,4}[つ人]め。$/.test(x) ? 0.8 : 0.6);
    }
    t.push(+from[0].toFixed(2)); u.push(from.slice(1).map((v) => +(v - from[0]).toFixed(2))); sil(1);
  }
  const name = `${V}-ch${String(no).padStart(2, '0')}`;
  fs.writeFileSync('/tmp/z.raw', Buffer.concat(bufs));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 's16le', '-ar', String(sr), '-ac', '1', '-i', '/tmp/z.raw', '/tmp/z.wav']);
  execFileSync('bash', ['scripts/listen_enc.sh', '/tmp/z.wav', `out/${name}.mp3`]);
  fs.writeFileSync(`out/${name}.json`, JSON.stringify({ no, dur: +(n / sr).toFixed(1), t, u }));
  console.log(name, (n / sr).toFixed(1), '秒');
}
await b.close();
