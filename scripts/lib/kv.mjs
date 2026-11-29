// KV（og:image）の URL を見つけるための純粋関数（ネットワークに触れない部分。テスト対象）
import { similarity } from './normalize.mjs';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ' };
export const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENT[e.toLowerCase()] ?? m;
});

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) out[m[1].toLowerCase()] = decode(m[3] ?? m[4] ?? m[5] ?? '');
  return out;
}

/** <meta> を属性の順番に関係なく読み取る（property / name → content） */
export function metas(html) {
  const out = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || '').toLowerCase();
    if (key && a.content && !(key in out)) out[key] = a.content.trim();
  }
  return out;
}

/** 画像 URL を絶対 URL にし、集約サイトの OGP 合成プロキシは元画像に戻す */
export function normalizeImage(img, pageUrl) {
  if (!img) return null;
  let u;
  try { u = new URL(img, pageUrl); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  // ナゾヒロバ：/ogp/img?src=<元画像>&width=1200&height=630
  if (/(^|\.)nazohiroba\.com$/.test(u.hostname) && u.pathname.startsWith('/ogp/') && u.searchParams.get('src')) {
    return normalizeImage(u.searchParams.get('src'), pageUrl);
  }
  return u.href;
}

/** ページの代表画像（og:image → twitter:image → image_src） */
export function pageImage(html, pageUrl) {
  const m = metas(html);
  let img = m['og:image:secure_url'] || m['og:image'] || m['og:image:url'] || m['twitter:image'] || m['twitter:image:src'];
  if (!img) {
    const link = html.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i);
    if (link) img = attrs(link[0]).href;
  }
  return normalizeImage(img, pageUrl);
}

/** サイト共通のロゴ・既定画像らしいもの */
export function isGenericImage(url) {
  if (!url) return true;
  const p = new URL(url).pathname.toLowerCase();
  return /(^|[\/_-])(logo|favicon|noimage|no_image|no-image|default|dummy|placeholder|apple-touch-icon)([\/_.-]|$)/.test(p) || /\.(ico|svg)$/.test(p);
}

/** 公演一覧ページ（og:image が個別作品のものではないページ） */
export function isListingUrl(url) {
  return /nazohiroba\.com\/mysteries\/(prefectures|labels)\b|realdgame\.jp\/ajito\/|^https?:\/\/escape\.id\/?$|technico-technica\.com\/?$|noescape\.co\.jp\/?$|eplus\.jp\/sf\/event\/escape-game|nazotokieventichiran|nazotoki-zepets\.com\/event\/?$/.test(url);
}

/** ページ内のリンク一覧 */
export function anchors(html, base) {
  const out = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = attrs(`<a ${m[1]}>`).href;
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) continue;
    let abs;
    try { abs = new URL(href, base).href; } catch { continue; }
    const img = m[2].match(/<img\b[^>]*>/i);
    const alt = img ? attrs(img[0]).alt || '' : '';
    const text = decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    out.push({ href: abs, text: [text, alt].filter(Boolean).join(' ') });
  }
  return out;
}

/** 括弧の中身を抜き出さずに記号だけ落とした比較用キー（一覧側の表記揺れ対策） */
const loose = (t) => (t || '').normalize('NFKC').toLowerCase().replace(/[\s　・･:：~〜～\-－―—!！?？。、,，.'"“”‘’『』「」【】（）()\[\]<>＜＞│|｜/×]/g, '');
function bigrams(t) {
  const out = new Set();
  for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2));
  return out;
}
/** 作品名とリンク文字列の近さ（0〜1） */
export function titleScore(name, text) {
  const a = loose(name), b = loose(text);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 6 && l.includes(s)) return 0.92;
  const x = bigrams(a), y = bigrams(b);
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  // 片側が長い（一覧側に副題・宣伝文が付く）場合は短い側を基準にした一致率も見る
  const dice = (2 * inter) / (x.size + y.size || 1);
  const cover = inter / (Math.min(x.size, y.size) || 1);
  return Math.max(dice, similarity(name, text), cover >= 0.85 && Math.min(x.size, y.size) >= 8 ? 0.85 : 0);
}

/** 一覧ページのリンクから、この作品の詳細ページらしいものを選ぶ */
export function findDetailLink(links, names, listUrl) {
  const host = new URL(listUrl).hostname;
  let best = null;
  for (const l of links) {
    if (!l.text || l.href === listUrl) continue;
    if (new URL(l.href).hostname !== host && !/realdgame\.jp/.test(l.href)) continue;
    if (isListingUrl(l.href)) continue;
    const s = Math.max(...names.filter(Boolean).map((n) => titleScore(n, l.text)));
    if (s >= 0.75 && (!best || s > best.s)) best = { href: l.href, s };
  }
  return best?.href || null;
}

/** 画像として読めそうな URL か（フォルダ止まりの URL・画像でない拡張子は KV として採用しない） */
export function validKvUrl(u) {
  if (!u || typeof u !== 'string') return false;
  let x;
  try { x = new URL(u); } catch { return false; }
  if (!/^https?:$/.test(x.protocol)) return false;
  const last = x.pathname.split('/').pop() || '';
  if (!last) return false; // 末尾が「/」で終わる（ファイル名がない）
  if (/\.(html?|php|aspx?|js|json|xml|txt|ico|svg)$/i.test(last)) return false;
  return true;
}
