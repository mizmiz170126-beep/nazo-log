#!/usr/bin/env node
// 詳細ページを取得する対象（作品ID）の一覧を作る
//   node scripts/nh/queue.mjs --cache=DIR --sitemap=nh-sitemap-items.json --out=queue.json [--from=2023-01-01]
// 重要：ナゾヒロバの都道府県一覧には「終了していない公演」しか載らない。終了済みの公演はサイトマップ（全件）から詳細ページを読むしかない。
// 対象の順序：(1) 既存の調査行が参照している作品  (2) 一覧に載っている（開催中・予定）もの  (3) 一覧にない（終了済み・全国・オンライン等）ものを更新が新しい順
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.replace(/^--/, ''), '1'] : [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)]; }));
const CACHE = args.cache, FROM = args.from || '2023-01-01';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

const byId = new Map();
for (const f of fs.readdirSync(path.join(CACHE, 'list'))) {
  const c = JSON.parse(fs.readFileSync(path.join(CACHE, 'list', f), 'utf8'));
  for (const it of c.items) {
    const cur = byId.get(it.id);
    if (!cur) byId.set(it.id, { ...it, prefs: new Set(it.prefectures) });
    else for (const p of it.prefectures) cur.prefs.add(p);
  }
}
const legacy = new Set();
const dir = path.join(ROOT, 'data/research');
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
  for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
    for (const m of l.matchAll(/nazohiroba\.com\/mysteries\/([A-Za-z0-9]{22})/g)) legacy.add(m[1]);
  }
}
const smItems = JSON.parse(fs.readFileSync(args.sitemap, 'utf8'));
const sitemap = smItems.map((x) => x[0]);
const lastmod = new Map(smItems.map((x) => [x[0], x[1] || '']));
const p1 = [], p2 = [], p3 = [], skipped = [];
for (const id of sitemap) {
  const L = byId.get(id);
  if (legacy.has(id)) p1.push(id);
  else if (!L) p3.push(id);
  else if (L.endDate && L.endDate < FROM) skipped.push(id);
  else p2.push(id);
}
// 新しい開催から先に取る
p2.sort((a, b) => (byId.get(b).startDate || '9999').localeCompare(byId.get(a).startDate || '9999'));
// 一覧に載っていないもの（終了済みを含む）は、最近更新されたものから
p3.sort((a, b) => lastmod.get(b).localeCompare(lastmod.get(a)));
const queue = [...p1, ...p2, ...p3];
fs.writeFileSync(args.out, JSON.stringify(queue));
console.log(JSON.stringify({ sitemap: sitemap.length, inLists: byId.size, legacyRefs: legacy.size, p1: p1.length, p2: p2.length, p3_notInLists: p3.length, skippedOld: skipped.length, queue: queue.length }));
