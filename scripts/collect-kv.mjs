#!/usr/bin/env node
// 各作品の KV（キービジュアル）の画像 URL を集めて data/kv-map.json に保存する（GitHub Actions から実行）
// - 画像そのものはダウンロード・保存しない。公開ページが示している og:image の URL を参照するだけ
// - 探す順番：公式URL → 開催情報の特設/チケットURL → 個別の出典ページ → 一覧ページから作品の詳細ページをたどる
// - robots.txt を守り、アクセス間隔は 3 秒以上（scripts/lib/fetcher.mjs）
// - 引数 --limit=<N>（既定 all）、--retry（見つからなかった作品も再確認）
import fs from 'node:fs';
import path from 'node:path';
import { get } from './lib/fetcher.mjs';
import { anchors, findDetailLink, isGenericImage, isListingUrl, pageImage } from './lib/kv.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.replace(/^--/, ''), '1'] : [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)]; }));
const limit = !args.limit || args.limit === 'all' ? Infinity : Number(args.limit);
const today = new Date().toISOString().slice(0, 10);
const RETRY_DAYS = 14;

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/catalog/catalog.json'), 'utf8'));
const kvPath = path.join(ROOT, 'data/kv-map.json');
const raw = fs.existsSync(kvPath) ? JSON.parse(fs.readFileSync(kvPath, 'utf8')) : {};
// 旧形式（id → URL 文字列）も読めるように
const kv = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' || v === null ? { url: v, checkedAt: '2000-01-01' } : v]));
const srcUrl = new Map(catalog.sources.map((s) => [s.id, s.url]));
const daysSince = (d) => (Date.parse(today) - Date.parse(d || '2000-01-01')) / 864e5;

function candidatePages(w) {
  const evs = catalog.events.filter((e) => e.workId === w.id);
  const urls = [
    w.officialUrl,
    ...evs.map((e) => e.officialUrl),
    ...evs.map((e) => e.ticketUrl),
    ...w.sourceIds.map((id) => srcUrl.get(id)),
    ...evs.flatMap((e) => e.sourceIds.map((id) => srcUrl.get(id))),
  ].filter(Boolean);
  const uniq = [...new Set(urls)];
  return { direct: uniq.filter((u) => !isListingUrl(u)), listing: uniq.filter(isListingUrl) };
}

async function imageOf(url) {
  const html = await get(url);
  if (!html) return null;
  const img = pageImage(html, url);
  return img && !isGenericImage(img) ? img : null;
}

async function find(w) {
  const { direct, listing } = candidatePages(w);
  for (const u of direct) {
    const img = await imageOf(u);
    if (img) return { url: img, page: u };
  }
  const names = [w.title, w.fullTitle, ...(w.aliases || [])];
  for (const list of listing) {
    const html = await get(list);
    if (!html) continue;
    const detail = findDetailLink(anchors(html, list), names, list);
    if (!detail) continue;
    const img = await imageOf(detail);
    if (img) return { url: img, page: detail };
  }
  return null;
}

let checked = 0, found = 0;
for (const w of catalog.works) {
  if (checked >= limit) break;
  if (w.kvUrl && !kv[w.id]) continue; // 調査データに KV が直接書かれている
  const cur = kv[w.id];
  if (cur?.url) continue;
  if (cur && !args.retry && daysSince(cur.checkedAt) < RETRY_DAYS) continue;
  checked++;
  const r = await find(w);
  kv[w.id] = { url: r?.url || null, page: r?.page || null, checkedAt: today };
  if (r) found++;
  console.log(`${r ? '✓' : '·'} ${w.title}${r ? ` ← ${r.page}` : ''}`);
}

// 複数の作品に、別々のページから同じ画像が付いた → サイト共通画像とみなして外す
const byUrl = new Map();
for (const [id, v] of Object.entries(kv)) if (v.url) byUrl.set(v.url, [...(byUrl.get(v.url) || []), { id, page: v.page }]);
for (const [url, list] of byUrl) {
  if (list.length >= 3 && new Set(list.map((x) => x.page)).size >= 3) {
    console.log(`generic image removed (${list.length} works): ${url}`);
    for (const x of list) kv[x.id] = { url: null, page: null, checkedAt: today, note: 'サイト共通画像のため除外' };
  }
}

fs.writeFileSync(kvPath, JSON.stringify(kv, null, 1) + '\n');
const total = catalog.works.filter((w) => w.kvUrl || kv[w.id]?.url).length;
console.log(`kv: checked ${checked}, found ${found}. KVあり ${total}/${catalog.works.length} 作品`);
