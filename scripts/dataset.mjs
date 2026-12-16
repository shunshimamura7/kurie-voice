// 学習用の読み上げを作る（2026-12-14 しゅん「姉さんを Kurie Nova と同じに使いたい」→ 軽い専用の声を学習で作る・まず小さく試す）
//   入力 train/<LIST>.txt（id|文）の SHARD 番目の分（SHARDS 個に分ける）→ out/wavs/<id>.wav（22,050Hz・モノラル・16bit）と out/meta-<SHARD>.csv（id|文|文）
//   worker は1文 約45秒と遅かった（12/14）ので、make.mjs と同じ say を1文ずつ使う
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const LIST = process.env.LIST || 'test150', SHARD = +(process.env.SHARD || 0), SHARDS = +(process.env.SHARDS || 1);
const VOICE = process.env.VOICE || 'voice/kurie.voice.gguf';
// 12/16 しゅん「C」の質で材料も作る（v5-Small）。MODEL=irodori-tts-v5-mf で前の速い作り方
const MODEL = process.env.MODEL || 'irodori-tts-v5';
const all = fs.readFileSync(`train/${LIST}.txt`, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const i = l.indexOf('|'); return { id: l.slice(0, i), t: l.slice(i + 1) }; });
// 12/16：遅い機械に当たると1文 約5分かかる（ふつうは約25秒）。済んだ文（リリースの done.txt）は飛ばし、BUDGET_MIN 分で切り上げる＝何回か回して埋める
const done = new Set(fs.existsSync('done.txt') ? fs.readFileSync('done.txt', 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : []);
const BUDGET = +(process.env.BUDGET_MIN || 50) * 60000;
const rows = all.filter((r, k) => !done.has(r.id)).filter((_, k) => k % SHARDS === SHARD);
fs.mkdirSync('out/wavs', { recursive: true });
const meta = [], t0 = Date.now(); let sec = 0, bad = 0;
for (const [k, r] of rows.entries()) {
  if (Date.now() - t0 > BUDGET) { console.log(`時間切れで切り上げ（残り ${rows.length - k}文）`); break; }
  try {
    execFileSync('irodori-cpu', ['say', MODEL, '--voice', VOICE, '--precision', 'f32', '--seed', String(1 + k), '--text', r.t, '-o', '/tmp/raw.wav'], { stdio: ['ignore', 'ignore', 'inherit'] });
    // 22,050Hz・モノラルに。前後の無音を少し切る
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', '/tmp/raw.wav', '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse', '-ar', '22050', '-ac', '1', '-sample_fmt', 's16', `out/wavs/${r.id}.wav`]);
    const s = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', `out/wavs/${r.id}.wav`]).toString().trim();
    sec += s; meta.push(`${r.id}|${r.t}|${r.t}`);
    console.log(`${k + 1}/${rows.length} ${r.id} ${s.toFixed(1)}s  ${((Date.now() - t0) / 1000).toFixed(0)}s経過`);
  } catch (e) { console.log('skip', r.id, String(e).slice(0, 200)); bad++; }
}
fs.writeFileSync(`out/meta-${SHARD}.csv`, meta.join('\n') + '\n');
console.log(`できた ${meta.length}文 ${(sec / 60).toFixed(1)}分 失敗${bad} かかった${((Date.now() - t0) / 60000).toFixed(1)}分`);
