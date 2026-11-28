// 公開ページ取得の共通処理：robots.txt を守り、同一実行内でキャッシュし、アクセス間隔を 3 秒以上空ける
export const UA = 'NAZO-LOG-personal-checker/1.0 (+personal use; weekly)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const robotsCache = new Map();
const pageCache = new Map();
let last = 0;

async function allowed(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    const rules = [];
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
    } catch { /* robots 取得不可は許可扱い */ }
    robotsCache.set(u.origin, rules);
  }
  return !robotsCache.get(u.origin).some((p) => u.pathname.startsWith(p));
}

/** HTML を取得（失敗・robots 禁止時は null）。同じ URL は 1 回だけ取得する */
export async function get(url) {
  if (pageCache.has(url)) return pageCache.get(url);
  let html = null;
  try {
    if (!(await allowed(url))) {
      console.log(`skip (robots): ${url}`);
    } else {
      const wait = last + 3000 - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
      if (r.ok && (r.headers.get('content-type') || '').includes('html')) html = await r.text();
      else console.log(`HTTP ${r.status}: ${url}`);
    }
  } catch (e) {
    console.log(`fetch error ${url}: ${e.message}`);
  }
  pageCache.set(url, html);
  return html;
}
