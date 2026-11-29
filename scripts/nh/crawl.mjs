#!/usr/bin/env node
// ナゾヒロバの公開ページを、robots.txt を守り 2〜3 秒の間隔（--delay で指定。既定 2.8 秒）で読み取り、公演情報だけをキャッシュに保存する。
//   node scripts/nh/crawl.mjs lists   --cache=DIR [--prefs=1-47]
//   node scripts/nh/crawl.mjs details --cache=DIR --queue=ids.json [--limit=N]
//   node scripts/nh/crawl.mjs one     --cache=DIR --id=ID
// - 403 / 429 が続く場合は直ちに中止する（アクセス制限の回避はしない）
// - 口コミ・投稿者の情報は読み取らない／保存しない（parse.mjs が公演情報だけを抜き出す）
// - ローカル実行ではプロキシ経由のため NODE_USE_ENV_PROXY=1 を付ける
import fs from 'node:fs';
import path from 'node:path';
import { parseDetail, parseList } from './parse.mjs';

const UA = 'NAZO-LOG-personal-checker/1.0 (+https://github.com/mizmiz170126-beep/nazo-log; personal use; low request rate)';
const ORIGIN = 'https://nazohiroba.com';
const args = Object.fromEntries(process.argv.slice(3).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.replace(/^--/, ''), '1'] : [a.slice(0, i).replace(/^--/, ''), a.slice(i + 1)]; }));
const mode = process.argv[2];
const CACHE = args.cache || './nh-cache';
const DELAY = Number(args.delay || 2800);
fs.mkdirSync(path.join(CACHE, 'list'), { recursive: true });
fs.mkdirSync(path.join(CACHE, 'detail'), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let last = 0;
let disallow = null;

async function loadRobots() {
  disallow = [];
  const r = await fetch(ORIGIN + '/robots.txt', { headers: { 'User-Agent': UA } });
  if (!r.ok) return;
  let applies = false;
  for (const line of (await r.text()).split('\n')) {
    const [k, ...v] = line.replace(/#.*/, '').split(':');
    const key = k.trim().toLowerCase(), val = v.join(':').trim();
    if (key === 'user-agent') applies = val === '*';
    else if (applies && key === 'disallow' && val) disallow.push(val);
  }
  log('robots disallow:', disallow.join(' '));
}

async function get(pathname) {
  if (!disallow) await loadRobots();
  if (disallow.some((p) => pathname.startsWith(p))) throw new Error('robots.txt で禁止: ' + pathname);
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + DELAY + Math.random() * 400 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    let r, body = null;
    try {
      r = await fetch(ORIGIN + pathname, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' }, redirect: 'follow', signal: AbortSignal.timeout(40000) });
      // 本文の読み取り中に接続が切れることがある（その場合も再試行する）
      if (r.ok) body = await r.text();
    } catch (e) {
      log('network error', pathname, e.message);
      await sleep(15000 * (attempt + 1));
      continue;
    }
    if (r.status === 404) return { status: 404, html: null };
    if (r.status === 403 || r.status === 401) { log('STOP: HTTP', r.status, pathname); process.exit(3); }
    if (r.status === 429 || r.status >= 500) {
      log('HTTP', r.status, pathname, '→ wait');
      await sleep(60000 * (attempt + 1));
      continue;
    }
    if (!r.ok) return { status: r.status, html: null };
    return { status: 200, html: body };
  }
  log('STOP: repeated failures', pathname);
  process.exit(2);
}

const pad = (n) => String(n).padStart(2, '0');

async function lists() {
  const [a, b] = (args.prefs || '1-47').split('-').map(Number);
  for (let pref = a; pref <= (b || a); pref++) {
    let pages = null;
    for (let page = 1; !pages || page <= pages; page++) {
      const file = path.join(CACHE, 'list', `pref${pad(pref)}-p${page}.json`);
      if (fs.existsSync(file)) {
        const c = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!pages) pages = Math.ceil((c.count || 0) / (page === 1 ? c.items.length || 20 : 20));
        continue;
      }
      const p = `/mysteries/prefectures/${pad(pref)}` + (page > 1 ? `/page/${page}` : '');
      const { status, html } = await get(p);
      if (!html) { log('list', pref, 'p' + page, 'HTTP', status, '→ 終了'); break; }
      const parsed = parseList(html);
      if (!parsed) { log('list', pref, 'p' + page, 'parse failed'); break; }
      if (page === 1) pages = Math.ceil((parsed.count || 0) / (parsed.items.length || 20));
      fs.writeFileSync(file, JSON.stringify({ pref, page, count: parsed.count, fetchedAt: new Date().toISOString(), items: parsed.items }));
      log('list', 'pref' + pad(pref), `p${page}/${pages}`, parsed.items.length, 'items (count', parsed.count + ')');
      if (!parsed.items.length) break;
    }
  }
}

async function detail(id) {
  const file = path.join(CACHE, 'detail', `${id}.json`);
  if (fs.existsSync(file)) return 'cached';
  const { status, html } = await get(`/mysteries/${id}`);
  if (!html) { fs.writeFileSync(file, JSON.stringify({ id, gone: true, status })); return 'gone ' + status; }
  const d = parseDetail(html, id);
  if (!d) { fs.writeFileSync(file, JSON.stringify({ id, gone: true, status: 'parse' })); return 'parse failed'; }
  d.fetchedAt = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(d));
  return `ok ${d.sessions.length} sessions, ${d.shops.length} shops`;
}

async function details() {
  const ids = JSON.parse(fs.readFileSync(args.queue, 'utf8'));
  const limit = Number(args.limit || Infinity);
  let n = 0, done = 0;
  for (const id of ids) {
    if (!/^[A-Za-z0-9]{22}$/.test(id)) continue;
    if (n >= limit) break;
    const res = await detail(id);
    if (res !== 'cached') { n++; log(`[${done + 1}/${ids.length}]`, id, res); }
    done++;
  }
  log('details finished: fetched', n);
}

if (mode === 'lists') await lists();
else if (mode === 'details') await details();
else if (mode === 'one') log(args.id, await detail(args.id));
else { console.error('usage: crawl.mjs lists|details|one --cache=DIR ...'); process.exit(1); }
