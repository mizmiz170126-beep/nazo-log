#!/usr/bin/env node
// 公式サイト等を巡回して「新規公演の候補」を作る（GitHub Actions から週1回実行）
// - 自動でカタログに追加はしない。public/catalog/candidates.json に候補として出力し、アプリで承認する
// - robots.txt を確認し、禁止されているパスは取得しない。アクセス間隔は 3 秒以上空ける
// - 引数 --url=<URL> で、指定ページの og:title / og:image から候補を1件作る（URL登録補助）
// - KV（キービジュアル）の URL 収集は scripts/collect-kv.mjs が担当
import fs from 'node:fs';
import path from 'node:path';
import { similarity, shortHash } from './lib/normalize.mjs';
import { get } from './lib/fetcher.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.replace(/^--/, ''), '1'] : [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)]; }));
const today = new Date().toISOString().slice(0, 10);

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/catalog/catalog.json'), 'utf8'));
const watch = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/watchlist.json'), 'utf8'));
const candPath = path.join(ROOT, 'public/catalog/candidates.json');
const prev = fs.existsSync(candPath) ? JSON.parse(fs.readFileSync(candPath, 'utf8')) : { candidates: [] };
const seen = new Map(prev.candidates.map((c) => [c.id, c]));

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

const all = [...seen.values()].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt)).slice(0, 500);
fs.writeFileSync(candPath, JSON.stringify({ generatedAt: new Date().toISOString(), candidates: all }, null, 1));
console.log(`candidates: +${added} (total ${all.length})`);
