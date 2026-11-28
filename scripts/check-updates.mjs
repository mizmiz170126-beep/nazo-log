#!/usr/bin/env node
// 公式サイト等を巡回して「新規公演の候補」を作る（GitHub Actions から週1回実行）
// - 自動でカタログに追加はしない。public/catalog/candidates.json に候補として出力し、アプリで承認する
// - robots.txt を確認し、禁止されているパスは取得しない。アクセス間隔は 3 秒以上空ける
// - 引数 --url=<URL> で、指定ページの og:title / og:image から候補を1件作る（URL登録補助）
// - 引数 --kv=<N> で、KV未設定の作品の公式URLから og:image を最大 N 件取得し data/kv-map.json に保存（画像そのものは保存しない）
import fs from 'node:fs';
import path from 'node:path';
import { similarity, shortHash } from './lib/normalize.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const UA = 'NAZO-LOG-personal-checker/1.0 (+personal use; weekly)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/catalog/catalog.json'), 'utf8'));
const watch = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/watchlist.json'), 'utf8'));
const candPath = path.join(ROOT, 'public/catalog/candidates.json');
const prev = fs.existsSync(candPath) ? JSON.parse(fs.readFileSync(candPath, 'utf8')) : { candidates: [] };
const seen = new Map(prev.candidates.map((c) => [c.id, c]));

const robotsCache = new Map();
async function allowed(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    let rules = [];
    try {
      const r = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': UA } });
      if (r.ok) {
        let applies = false;
        for (const line of (await r.text()).split('\n')) {
          const [k, ...v] = line.split(':');
          const key = k.trim().toLowerCase(), val = v.join(':').trim();
          if (key === 'user-agent') applies = val === '*';
          else if (applies && key === 'disallow' && val) rules.push(val);
        }
      }
    } catch { /* robots取得不可は許可扱い */ }
    robotsCache.set(u.origin, rules);
  }
  return !robotsCache.get(u.origin).some((p) => u.pathname.startsWith(p));
}

async function get(url) {
  if (!(await allowed(url))) { console.log(`skip (robots): ${url}`); return null; }
  await sleep(3000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' }, redirect: 'follow' });
    if (!r.ok) { console.log(`HTTP ${r.status}: ${url}`); return null; }
    return await r.text();
  } catch (e) { console.log(`fetch error ${url}: ${e.message}`); return null; }
}

const meta = (html, p) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']+)`, 'i')) || [])[1] || '';
const strip = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n\s*\n+/g, '\n');
function dates(text) {
  const m = [...text.matchAll(/(20\d\d)[\/年.](\d{1,2})[\/月.](\d{1,2})/g)].map((x) => `${x[1]}-${x[2].padStart(2, '0')}-${x[3].padStart(2, '0')}`);
  return { start: m[0], end: m[1] };
}
function bestMatch(title) {
  let best = null;
  for (const w of catalog.works) {
    const s = Math.max(similarity(title, w.title), ...w.aliases.map((a) => similarity(title, a)));
    if (!best || s > best.s) best = { w, s };
  }
  return best;
}
function addCandidate(c) {
  const id = 'cand_' + shortHash(`${c.title}|${c.source}|${c.startDate || ''}`, 10);
  if (seen.has(id)) return false;
  const m = bestMatch(c.title);
  if (m && m.s >= 0.95) {
    // 既存作品。新しい開催日が見つかった場合のみ「再演/更新」候補にする
    const known = catalog.events.some((e) => e.workId === m.w.id && (!c.startDate || e.startDate === c.startDate));
    if (known) return false;
    c.kind = 'revival';
    c.matchWorkId = m.w.id;
  } else c.kind = 'new';
  seen.set(id, { id, detectedAt: today, state: 'pending', ...c });
  return true;
}

let added = 0;
if (args.url) {
  const html = await get(args.url);
  if (html) {
    const title = (meta(html, 'og:title') || (html.match(/<title>([^<]+)/i) || [])[1] || '').trim();
    const d = dates(strip(html));
    if (title && addCandidate({ title, url: args.url, source: 'url-register', startDate: d.start, endDate: d.end, kv: meta(html, 'og:image') })) added++;
  }
} else {
  for (const site of watch.auto) {
    const html = await get(site.url);
    if (!html) continue;
    const text = strip(html);
    const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/[『「]([^』」]{3,60})[』」]/g)) {
        const near = lines.slice(i, i + 4).join(' ');
        const d = dates(near);
        if (d.start && d.start < '2025-01-01') continue;
        if (addCandidate({ title: m[1], organizer: site.org, pref: site.pref, url: site.url, source: site.name, startDate: d.start, endDate: d.end })) added++;
      }
    });
  }
}

// KV（og:image）のURL参照を収集
if (args.kv) {
  const kvPath = path.join(ROOT, 'data/kv-map.json');
  const kv = fs.existsSync(kvPath) ? JSON.parse(fs.readFileSync(kvPath, 'utf8')) : {};
  let n = 0;
  for (const w of catalog.works) {
    if (n >= Number(args.kv)) break;
    if (w.kvUrl || kv[w.id] !== undefined || !w.officialUrl) continue;
    const html = await get(w.officialUrl);
    kv[w.id] = html ? meta(html, 'og:image') || null : null;
    n++;
  }
  fs.writeFileSync(kvPath, JSON.stringify(kv, null, 1));
  console.log(`kv-map: ${n} pages checked`);
}

const all = [...seen.values()].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, 500);
fs.writeFileSync(candPath, JSON.stringify({ generatedAt: new Date().toISOString(), candidates: all }, null, 1));
console.log(`candidates: +${added} (total ${all.length})`);
