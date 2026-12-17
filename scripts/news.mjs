// Kurie Nova のニュースの読み上げの文を、前もって姉さんの声で作る（2026-12-17 しゅん「ニュースも姉さんの声にできないのか」）
//   サイトの /api/news・/api/sums・/api/digest・/api/urgent から、画面の読み上げが使う「部分の文」（app.js の parts の t）をそのまま作り、
//   文ごとに news/<鍵>.mp3 を作る。鍵＝文（そのまま）の SHA-1 の頭16字。画面は同じ文から同じ鍵を作って、そろった物だけ姉さんで読む
//   作るのはサイトの文だけ（見る人が送った文からは作らない）
// 使い方:
//   MODE=list  … 作る文の一覧 → out/todo.json（まだ無い物・新しい順）・out/keep.json（残す鍵）
//   MODE=make  … out/todo.json の SHARD 番目の分を BUDGET_MIN 分まで作る → out/made/<鍵>.mp3
//   MODE=join  … 今の Pages の news/ と分析レポート（report/）を写し、新しく作った物を足して site/ を作る
//   MODE=mirror … 今の Pages の news/ だけを site/news/ に写す（分析レポートを作る make.yml が、ニュースを消さないために使う）
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';

const SITE = process.env.SITE || 'https://kurie-nova.kurie88nova-bitcoin.workers.dev';
const PAGES = process.env.PAGES || 'https://shunshimamura7.github.io/kurie-voice';
const VOICE = process.env.VOICE || 'voice/kurie.voice.gguf';
const MODEL = process.env.MODEL || 'irodori-tts-v5'; // 分析レポートと同じ（しゅん「C」）
const PRECISION = process.env.PRECISION || 'f32';
const ENC = ['-af', 'alimiter=limit=0.89', '-ac', '1', '-b:a', '128k'];
const MODE = process.env.MODE || 'list';
const WINDOW_H = 30; // この時間内の記事の文を作る
const KEEP_H = 48; // 作ってからこの時間は残す（決まった文はずっと）
const MAX_N = 150; // 「◯つ目」「◯本」を作る数
const H = '\u2060'; // app.js の KN_HEAD（要約の頭の印）

export const key = (t) => crypto.createHash('sha1').update(t, 'utf8').digest('hex').slice(0, 16);
const dgEnd = (x) => String(x || '').replace(/[。.!！?？\s]+$/, '');
const getJSON = async (u) => { const r = await fetch(u, { headers: { 'user-agent': 'kurie-voice (GitHub Actions)' }, cache: 'no-store' }); if (!r.ok) throw new Error(`${u} → ${r.status}`); return r.json(); };
const out = (k, v) => process.env.GITHUB_OUTPUT && fs.appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
fs.mkdirSync('out/made', { recursive: true });

async function prevIndex() { try { return await getJSON(`${PAGES}/news/index.json?t=${Date.now()}`); } catch { return { k: {} }; } }

// 画面の読み上げの部分の文（app.js の digestParts・すべてのニュースの読み上げ・urgentLead と同じ形）
async function wanted() {
  const fixed = new Set(['以上です。', '今日の重要ニュースです。', '今週の重要ニュースです。', '要人関連ニュースの要約です。']);
  for (let n = 1; n <= MAX_N; n++) { fixed.add(`${n}つ目。`); fixed.add(`${n}本のニュースを読みます。`); }
  for (let n = 1; n <= 30; n++) { fixed.add(`記事${n}。`); fixed.add(`${n}人目。`); }
  const news = new Map(); // 文 → 時刻（新しい物から作る）
  const add = (t, at) => { if (!t || t.length > 400) return; const p = news.get(t); if (p === undefined || at > p) news.set(t, at); };
  const now = Date.now();
  const [N, S, D] = await Promise.all([getJSON(`${SITE}/api/news`), getJSON(`${SITE}/api/sums`).catch(() => ({ s: {} })), getJSON(`${SITE}/api/digest`).catch(() => ({}))]);
  const sums = S.s || {}, pa = (D.people && D.people.a) || {};
  for (const it of N.items || []) {
    const at = Date.parse(it.publishedAt || '') || 0;
    if (now - at > WINDOW_H * 3600e3) continue;
    for (const ttl of [it.title_ja || it.title, it.title_ja && it.title_ja !== it.title ? it.title_ja : it.title]) if (ttl) add(`${dgEnd(ttl)}。`, at);
    if (sums[it.id]) add(`${H}${dgEnd(sums[it.id])}。`, at);
    if (pa[it.id]) add(`${H}${dgEnd(pa[it.id])}。`, at);
  }
  for (const k of ['day', 'week']) for (const x of D[k] || []) { const at = Date.parse(x.publishedAt || '') || now; add(`${dgEnd(x.title)}。`, at); if (x.s) add(`${H}${dgEnd(x.s)}。`, at); }
  for (const p of N.people || []) if (p && p.ja) fixed.add(`${dgEnd(p.ja)}。`);
  try { const U = await getJSON(`${SITE}/api/urgent`); const x = (U.list || [])[0]; if (x && x.title) add(`緊急ニュースです。${dgEnd(x.title)}。`, now + 1); } catch {}
  return { fixed: [...fixed], news: [...news.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t) };
}

// 分析レポートと同じ読みの直し（kn-voices.js の yomiRules・readFix・/api/yomi。大きな数はそのまま）
async function sayFix() {
  try {
    const ctx = { console }; ctx.globalThis = ctx; vm.createContext(ctx);
    vm.runInContext(await (await fetch(`${SITE}/kn-voices.js?t=${Date.now()}`)).text(), ctx);
    const V = ctx.KN_VOICES; let extra = null; try { extra = (await getJSON(`${SITE}/api/yomi`)).m || null; } catch {}
    return (t) => { const keep = []; let s = String(t).replace(/\d[\d,]*(?:[万億兆千百]\d[\d,]*)+[万億兆]?|\d{1,3}(?:,\d{3})+/g, (m) => (keep.push(m), `\uE010${keep.length - 1}\uE011`));
      s = V.yomiRules ? V.yomiRules(s) : s; s = V.readFix ? V.readFix(s) : s; s = V.enRead && extra ? V.enRead(s, extra) : s; return s.replace(/\uE010(\d+)\uE011/g, (m, i) => keep[+i]); };
  } catch (e) { console.log('読みの直しを読めない（そのまま読む）:', e.message); return (t) => t; }
}

if (MODE === 'list') {
  const { fixed, news } = await wanted(), prev = await prevIndex(), have = prev.k || {};
  // よく使う決まった文（◯つ目・◯本・以上です などの小さい番号）を先に。これが無いと読み上げ全体が姉さんにならない
  const first = fixed.filter((t) => !/^(\d+)/.test(t) || +/^(\d+)/.exec(t)[1] <= 40), rest = fixed.filter((t) => !first.includes(t));
  const all = [...first, ...news, ...rest], keep = {};
  const todo = [];
  for (const t of all) { const k = key(t); keep[k] = 1; if (!have[k] && !todo.some((x) => x.k === k)) todo.push({ k, t }); }
  const now = Date.now();
  for (const [k, v] of Object.entries(have)) if (v.f || now - Date.parse(v.m) < KEEP_H * 3600e3) keep[k] = 1;
  const fixedK = new Set(fixed.map(key));
  fs.writeFileSync('out/todo.json', JSON.stringify(todo.map((x) => ({ ...x, f: fixedK.has(x.k) ? 1 : 0 }))));
  fs.writeFileSync('out/keep.json', JSON.stringify(Object.keys(keep)));
  console.log(`文 ${all.length}（ニュース ${news.length}・決まった文 ${fixed.length}）・作る ${todo.length}・残す ${Object.keys(keep).length}`);
  out('todo', String(todo.length));
} else if (MODE === 'make') {
  const SHARD = +(process.env.SHARD || 0), SHARDS = +(process.env.SHARDS || 1), BUDGET = +(process.env.BUDGET_MIN || 25) * 60000;
  const todo = JSON.parse(fs.readFileSync('out/todo.json', 'utf8')).filter((_, i) => i % SHARDS === SHARD);
  const say = await sayFix(), t0 = Date.now(), made = [];
  for (const [i, x] of todo.entries()) {
    if (Date.now() - t0 > BUDGET) { console.log(`時間切れ（残り ${todo.length - i}文は次の回）`); break; }
    try {
      execFileSync('irodori-cpu', ['say', MODEL, '--voice', VOICE, '--precision', PRECISION, '--seed', '1', '--text', say(x.t.replace(/\u2060/g, '')), '-o', '/tmp/n.wav'], { stdio: ['ignore', 'ignore', 'inherit'] });
      execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', '/tmp/n.wav', ...ENC, `out/made/${x.k}.mp3`]);
      made.push({ k: x.k, f: x.f });
      console.log(`${i + 1}/${todo.length} ${((Date.now() - t0) / 1000).toFixed(0)}s ${x.t.slice(0, 40)}`);
    } catch (e) { console.log('skip', x.k, String(e).slice(0, 200)); }
  }
  fs.writeFileSync(`out/made/made-${SHARD}.json`, JSON.stringify(made));
  console.log(`できた ${made.length}/${todo.length}`);
} else if (MODE === 'mirror') {
  fs.mkdirSync('site/news', { recursive: true });
  const prev = await prevIndex(), idx = { at: prev.at || new Date().toISOString(), k: {} }, keys = Object.entries(prev.k || {});
  for (let i = 0; i < keys.length; i += 16) await Promise.all(keys.slice(i, i + 16).map(async ([k, v]) => { const r = await fetch(`${PAGES}/news/${k}.mp3`); if (r.ok) { fs.writeFileSync(`site/news/${k}.mp3`, Buffer.from(await r.arrayBuffer())); idx.k[k] = v; } }));
  fs.writeFileSync('site/news/index.json', JSON.stringify(idx));
  console.log('ニュースを写した', Object.keys(idx.k).length, '/', keys.length);
} else if (MODE === 'join') {
  // 今の Pages を写す（分析レポート＋ニュースの残す分）→ 新しく作った物を足す
  fs.mkdirSync('site/report', { recursive: true }); fs.mkdirSync('site/news', { recursive: true });
  const dl = async (p) => { const r = await fetch(`${PAGES}/${p}?t=${Date.now()}`); if (!r.ok) throw new Error(`${p} ${r.status}`); fs.writeFileSync(`site/${p}`, Buffer.from(await r.arrayBuffer())); };
  try { const rep = await getJSON(`${PAGES}/report/latest.json?t=${Date.now()}`); fs.writeFileSync('site/report/latest.json', JSON.stringify(rep, null, 1)); for (const x of rep.parts || []) await dl(x.src); console.log('分析レポートを写した', (rep.parts || []).length); } catch (e) { console.log('分析レポートを写せない:', e.message); }
  const prev = await prevIndex(), keep = new Set(JSON.parse(fs.readFileSync('out/keep.json', 'utf8'))), idx = { at: new Date().toISOString(), k: {} };
  let copied = 0, lost = 0;
  const keys = Object.entries(prev.k || {}).filter(([k]) => keep.has(k));
  for (let i = 0; i < keys.length; i += 16) await Promise.all(keys.slice(i, i + 16).map(async ([k, v]) => { try { await dl(`news/${k}.mp3`); idx.k[k] = v; copied++; } catch { lost++; } }));
  let added = 0;
  for (const f of fs.readdirSync('out/made').filter((f) => /^made-\d+\.json$/.test(f))) for (const x of JSON.parse(fs.readFileSync(`out/made/${f}`, 'utf8'))) {
    if (!fs.existsSync(`out/made/${x.k}.mp3`)) continue;
    fs.copyFileSync(`out/made/${x.k}.mp3`, `site/news/${x.k}.mp3`); idx.k[x.k] = x.f ? { m: idx.at, f: 1 } : { m: idx.at }; added++;
  }
  fs.writeFileSync('site/news/index.json', JSON.stringify(idx));
  fs.writeFileSync('site/index.html', '<!doctype html><meta charset="utf-8"><title>kurie-voice</title><p>Kurie Nova の読み上げ音声（<a href="report/latest.json">分析レポート</a>・ニュース）</p>\n');
  console.log(`ニュース：写した ${copied}・写せない ${lost}・足した ${added}・全部 ${Object.keys(idx.k).length}`);
}
