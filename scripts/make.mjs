// Kurie Nova の分析レポート（analysis.json の sayParts）を irodori-cpu で読み上げ、site/report/ に mp3 と latest.json を作る。
// 使い方: node scripts/make.mjs  （環境: SITE, PAGES, VOICE=声ファイルのパス or none, PRECISION）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SITE = process.env.SITE || 'https://kurie-nova.kurie88nova-bitcoin.workers.dev';
const PAGES = process.env.PAGES || 'https://shunshimamura7.github.io/kurie-voice';
const VOICE = process.env.VOICE || 'none';
const PRECISION = process.env.PRECISION || 'f32';
// 12/16 しゅん「C」：上のモデル（v5-Small・40ステップ）で、音は落とさず 48kHz のまま（初めの見本と同じ質。MF＋24kHz 64k はこもった）
const MODEL = process.env.MODEL || 'irodori-tts-v5';
const ENC = ['-af', 'alimiter=limit=0.89', '-ac', '1', '-b:a', '128k'];
const FORCE = process.env.FORCE === '1';
const OUT = 'site/report';
const out = (k, v) => process.env.GITHUB_OUTPUT && fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);

async function getJSON(url) {
  const r = await fetch(url, { headers: { 'user-agent': 'kurie-voice (GitHub Actions)' }, cache: 'no-store' });
  if (!r.ok) throw new Error(`${url} → ${r.status}`);
  return r.json();
}

const a = await getJSON(`${SITE}/tools/market/analysis.json?t=${Date.now()}`);
const parts = (a.sayParts || []).filter(p => p && p.id && p.t);
if (!parts.length) throw new Error('sayParts が空');
let prev = null;
try { prev = await getJSON(`${PAGES}/report/latest.json?t=${Date.now()}`); } catch {}
if (!FORCE && prev && prev.at === a.at && prev.voice === path.basename(VOICE) && (prev.model || 'irodori-tts-v5-mf') === MODEL) { console.log('同じ回のレポート。作らない:', a.at); out('skip', '1'); process.exit(0); }
if (process.env.CHECK_ONLY === '1') { console.log('新しい回:', a.at); out('skip', '0'); process.exit(0); }

// Kurie Nova の声と同じ「読みの直し」（kn-voices.js の yomiRules → readFix・サーバーの英語の読み /api/yomi）を通してから読む。画面の文（t）は変えない
let say = t => t;
try {
  const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(await (await fetch(`${SITE}/kn-voices.js?t=${Date.now()}`)).text(), ctx);
  const V = ctx.KN_VOICES;
  let extra = null; try { extra = (await getJSON(`${SITE}/api/yomi`)).m || null; } catch {}
  // 大きな数の決まり（6万4300→6万ヨンセン300）は ZEN の崩れ用なので、Irodori には数のまま渡す（印にして戻す）
  say = t => { const keep = []; let s = String(t).replace(/\d[\d,]*(?:[万億兆千百]\d[\d,]*)+[万億兆]?|\d{1,3}(?:,\d{3})+/g, m => (keep.push(m), `\uE010${keep.length - 1}\uE011`));
    s = V.yomiRules ? V.yomiRules(s) : s; s = V.readFix ? V.readFix(s) : s; s = V.enRead && extra ? V.enRead(s, extra) : s; return s.replace(/\uE010(\d+)\uE011/g, (m, i) => keep[+i]); };
  console.log('読みの直しを使う');
} catch (e) { console.log('読みの直しを読めない（そのまま読む）:', e.message); }

fs.mkdirSync(OUT, { recursive: true });
const list = [];
const t0 = Date.now();
for (const [i, p] of parts.entries()) {
  const wav = `/tmp/p${i}.wav`, mp3 = `${OUT}/${String(i).padStart(2, '0')}-${p.id.replace(/[^\w-]/g, '_')}.mp3`;
  execFileSync('irodori-cpu', ['say', MODEL, '--voice', VOICE, '--precision', PRECISION, '--seed', '1', '--text', say(p.t), '-o', wav], { stdio: 'inherit' });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', wav, ...ENC, mp3]);
  const dur = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]).toString().trim();
  list.push({ id: p.id, t: p.t, src: `report/${path.basename(mp3)}`, dur: Math.round(dur * 10) / 10 });
}
if (process.env.SAMPLE) {
  fs.mkdirSync('site/sample', { recursive: true });
  execFileSync('irodori-cpu', ['say', MODEL, '--voice', VOICE, '--precision', PRECISION, '--seed', '1', '--text', say(process.env.SAMPLE), '-o', '/tmp/s.wav'], { stdio: 'inherit' });
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', '/tmp/s.wav', ...ENC, 'site/sample/sample.mp3']);
}
const man = { at: a.at, voice: path.basename(VOICE), model: MODEL, precision: PRECISION, made: new Date().toISOString(), sec: Math.round((Date.now() - t0) / 1000), parts: list };
fs.writeFileSync(`${OUT}/latest.json`, JSON.stringify(man, null, 1));
fs.writeFileSync('site/index.html', '<!doctype html><meta charset="utf-8"><title>kurie-voice</title><p>Kurie Nova の分析レポートの読み上げ音声（<a href="report/latest.json">latest.json</a>）</p>\n');
console.log('できた:', a.at, list.length, '本', man.sec, '秒', list.reduce((s, x) => s + x.dur, 0).toFixed(1), '秒分');
out('skip', '0');
