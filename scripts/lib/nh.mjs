// ナゾヒロバ（nazohiroba.com）の公演ページに関する共通の取り決め（ビルド・変換スクリプトの両方が使う）
//
// 調査行（data/research/*.jsonl）に "nh": "<22文字のID>" を書くと、ビルド時に次を補う（行を短く保ち、書き間違いを減らすため）:
//   - src に ナゾヒロバのページURLを追加（出典として記録。公式サイトのURLにはしない）
//   - "img" から KV（キービジュアル）の画像URLを組み立て、kvPage にページURLを入れる（画像そのものは保存しない。URL参照のみ）
// img の書き方: 1 → image.png（最も多い）／ "image.jpg" などのファイル名／ "r2:<8桁>.<拡張子>"（別の画像置き場）
export const NH_ORIGIN = 'https://nazohiroba.com/mysteries/';
const NH_STORAGE = 'https://prtwipndhcaxbuumlzgg.supabase.co/storage/v1/object/public/nazohiroba/mysteries/';
const NH_R2 = 'https://pub-c3b57c4b38e84b6ea3d476d622ea225d.r2.dev/mysteries/';

export const isNhId = (s) => typeof s === 'string' && /^[A-Za-z0-9]{22}$/.test(s);

export function nhImageUrl(id, img) {
  if (!isNhId(id) || !img) return null;
  if (img === 1 || img === true) img = 'image.png';
  if (typeof img !== 'string' || /[\/\s?#]/.test(img.replace(/^r2:/, ''))) return null;
  if (img.startsWith('r2:')) return `${NH_R2}${id}-${img.slice(3)}`;
  return `${NH_STORAGE}${id}/${img}`;
}

/** 画像URL → img の書き方（nhImageUrl の逆。当てはまらない形式は null） */
export function nhImageToken(id, url) {
  if (!url) return null;
  url = url.replace(/\?v=\d+$/, ''); // 画像の版番号（キャッシュ用）は URL の同一性に関係しない
  if (url === nhImageUrl(id, 1)) return 1;
  let m = url.startsWith(NH_STORAGE + id + '/') && url.slice((NH_STORAGE + id + '/').length);
  if (m && !/[\/\s?#]/.test(m)) return m;
  m = url.startsWith(NH_R2 + id + '-') && url.slice((NH_R2 + id + '-').length);
  if (m && !/[\/\s?#]/.test(m)) return 'r2:' + m;
  return null;
}

/** 調査行に "nh" があれば、出典・公式URL・KVを補った行を返す */
export function expandNhRow(r) {
  if (!r.nh) return r;
  if (!isNhId(r.nh)) throw new Error(`ナゾヒロバIDの形式が不正です: ${r.nh}`);
  const page = NH_ORIGIN + r.nh;
  const o = { ...r, src: [...new Set([...(r.src || []), page])] };
  if (!o.kv && r.img) {
    const kv = nhImageUrl(r.nh, r.img);
    if (kv) { o.kv = kv; if (!o.kvPage) o.kvPage = page; }
  }
  return o;
}

// ---- 圧縮した調査行（配列形式）。数千件を取り込むため、1行を短く保つ
//   [nh, title, org, fmt, pref, venue, start, end, flags, price, img, wid, series]
//   nh が空 … 直前の行と同じナゾヒロバの作品（同じ作品の2つ目以降の開催）
//   title が空 … 既存の作品（wid、または同じ nh で先に出てきた作品）に「開催だけ」を足す行
//   org が空 … 同じファイルの直前の作品と同じ団体
//   fmt … ナゾヒロバのカテゴリ番号（3=ルーム型 4=ホール型 …）または形式名。pref … 都道府県コード（0=不明）
//   start/end … 年の下2桁＋月日の6桁の数（250809 = 2025-08-09）、0=なし
//   flags … 1=再演 2=開催中（終了日なし）。price … 円（0=無料）または文字列
//   img … nhImageUrl の書き方。wid … 作品IDの 'w_' より後ろ（開催だけを足す行で既存の作品を指す）
export const NH_FORMAT_CODE = { 1: '街歩き謎解き', 2: '周遊型謎解き', 3: 'ルーム型', 4: 'ホール型', 6: 'スタジアム型', 7: 'カフェ謎', 10: '宝探し', 14: 'マーダーミステリー', 18: 'イマーシブ謎解き', 19: '鉄道謎解き' };
export const NH_FORMAT_TO_CODE = Object.fromEntries(Object.entries(NH_FORMAT_CODE).map(([k, v]) => [v, Number(k)]));
export const PREF_NAMES = ['', '北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

export const encodeDay = (s) => (s ? Number(s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10)) : 0);
export function decodeDay(n) {
  if (!n) return null;
  const t = String(n).padStart(6, '0');
  return `20${t.slice(0, 2)}-${t.slice(2, 4)}-${t.slice(4, 6)}`;
}
export const decodePrice = (p) => (p == null || p === '' ? null : p === 0 ? '無料' : typeof p === 'number' ? `${p.toLocaleString('en-US')}円` : String(p));

/** 圧縮行 → 通常の調査行。st は同じファイル内で引き継ぐ状態（直前の団体、nh ごとの価格） */
export function decodeCompactRow(a, st = {}) {
  const [nh0, title, org, fmt, pref, venue, start, end, flags, price, img, wid, series] = a;
  const nh = nh0 || st.nh; // nh が空なら、直前の行と同じナゾヒロバの作品
  st.nh = nh;
  const f = Number(flags) || 0;
  const r = { nh };
  if (title) {
    st.org = org || st.org || '';
    r.title = title; r.org = st.org;
    r.format = typeof fmt === 'number' ? NH_FORMAT_CODE[fmt] || 'その他' : fmt || 'その他';
    const pr = decodePrice(price);
    st.price = st.price || new Map();
    st.price.set(nh, pr);
    if (pr) r.price = pr;
    if (img) r.img = img;
    if (series) r.series = series;
  } else {
    if (wid) r.wid = `w_${wid}`; // 無ければ、ビルドが同じ nh で先に出てきた作品に結びつける
    const pr = decodePrice(price) ?? st.price?.get(nh);
    if (pr) r.price = pr;
  }
  if (pref) r.pref = PREF_NAMES[pref] || undefined;
  if (venue) r.venue = venue;
  if (start) r.start = decodeDay(start);
  if (end) r.end = decodeDay(end);
  if (f & 1) r.revival = 1;
  if (f & 2) r.status = 'running';
  return r;
}

/** 通常の調査行の形（plan.mjs が作る）→ 圧縮行。st は同じファイル内の直前の団体 */
export function encodeCompactRow(x, st = {}) {
  const fmt = x.title ? (NH_FORMAT_TO_CODE[x.format] ?? x.format ?? 0) : 0;
  const org = x.title ? (x.org === st.org ? '' : x.org) : '';
  if (x.title) st.org = x.org;
  const pref = x.pref ? PREF_NAMES.indexOf(x.pref) : 0;
  if (x.pref && pref < 1) throw new Error(`都道府県名が不正です: ${x.pref}`);
  const flags = (x.revival ? 1 : 0) | (x.running ? 2 : 0);
  const nh = x.nh === st.nh ? '' : x.nh;
  st.nh = x.nh;
  const row = [nh, x.title || '', org, fmt, pref, x.venue || '', encodeDay(x.start), encodeDay(x.end), flags, x.price ?? null, x.img ?? null, x.title ? '' : (x.wid || '').replace(/^w_/, ''), x.series || ''];
  while (row.length && (row[row.length - 1] === '' || row[row.length - 1] === null || row[row.length - 1] === 0)) row.pop();
  return row;
}
