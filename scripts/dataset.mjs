// 学習用の読み上げを作る（2026-12-14 しゅん「クリエ姉さんを Kurie Nova と同じに使いたい」→ 軽い専用の声を学習で作る・まず小さく試す）
//   入力 train/<LIST>.txt（id|文）→ out/wavs/<id>.wav（22,050Hz・モノラル・16bit）と out/metadata.csv（id|文|文 ＝ piper-plus の LJSpeech 形式）
//   irodori-cpu の worker を1回だけ起動して、文を順に読ませる（モデルの読み込みを1回で済ませる）
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline';

const LIST = process.env.LIST || 'test150';
const VOICE = process.env.VOICE || 'voice/kurie.voice.gguf';
const rows = fs.readFileSync(`train/${LIST}.txt`, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf('|'); return { id: l.slice(0, i), t: l.slice(i + 1) }; });
fs.mkdirSync('out/raw', { recursive: true }); fs.mkdirSync('out/wavs', { recursive: true });

const w = spawn('irodori-cpu', ['worker', 'irodori-tts-v5-mf', '--add-voice', 'kurie=' + VOICE, '--precision', 'f32'], { stdio: ['pipe', 'pipe', 'inherit'] });
const rl = readline.createInterface({ input: w.stdout });
let rate = 48000, waiters = [], ready;
const readyP = new Promise((r) => (ready = r));
const cur = { id: null, pcm: [], done: null };
rl.on('line', (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.type === 'ready') { rate = m.model.sample_rate; ready(); return; }
  if (m.type === 'fatal') { console.error(line); process.exit(1); }
  if (m.id !== cur.id) return;
  if (m.type === 'chunk') cur.pcm.push(Buffer.from(m.pcm, 'base64'));
  else if (m.type === 'end' || m.type === 'error') cur.done(m);
});
function wav(pcm, sr) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
await readyP;
const meta = [], t0 = Date.now(); let sec = 0, bad = 0;
for (const [k, r] of rows.entries()) {
  cur.id = String(k); cur.pcm = [];
  const end = await new Promise((res) => { cur.done = res; w.stdin.write(JSON.stringify({ type: 'synthesize', id: cur.id, text: r.t, voice: 'kurie', seed: 1 + k }) + '\n'); });
  if (end.type === 'error' || end.stop !== 'complete') { console.log('skip', r.id, JSON.stringify(end).slice(0, 200)); bad++; continue; }
  const pcm = Buffer.concat(cur.pcm), s = pcm.length / 2 / rate; sec += s;
  fs.writeFileSync(`out/raw/${r.id}.wav`, wav(pcm, rate));
  // 22,050Hz・モノラルに。前後の無音を少し切る（学習で文の長さと合うように）
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `out/raw/${r.id}.wav`, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse', '-ar', '22050', '-ac', '1', '-sample_fmt', 's16', `out/wavs/${r.id}.wav`]);
  meta.push(`${r.id}|${r.t}|${r.t}`);
  console.log(`${k + 1}/${rows.length} ${r.id} ${s.toFixed(1)}s  ${((Date.now() - t0) / 1000).toFixed(0)}s経過`);
}
w.stdin.end();
fs.writeFileSync('out/metadata.csv', meta.join('\n') + '\n');
fs.writeFileSync('out/README.txt', `クリエ姉さんの学習用の読み上げ（Irodori-TTS v5-Small-MF・声のもとは本人の同意を得た録音）\n${meta.length}文・${(sec / 60).toFixed(1)}分・読めなかった文 ${bad}\n作成 ${new Date().toISOString()}\n`);
console.log(`できた ${meta.length}文 ${(sec / 60).toFixed(1)}分 失敗${bad} かかった${((Date.now() - t0) / 60000).toFixed(1)}分`);
