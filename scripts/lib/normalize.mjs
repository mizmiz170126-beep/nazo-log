// 公演名の正規化・重複判定ユーティリティ（アプリ側 src/lib/normalize.ts と同じロジック）
import { createHash } from 'node:crypto';

const PREFIXES = [
  /^リアル脱出ゲーム(?:[×xX][^『「]*)?/,
  /^体験型(?:リアル)?謎解きゲーム/,
  /^ナゾトキ街歩きゲーム/,
  /^リアル謎解きゲーム/,
];

export function normalizeTitle(s) {
  if (!s) return '';
  let t = s.normalize('NFKC');
  // 『』「」内があればそれを優先
  const m = t.match(/[『「]([^』」]+)[』」]/);
  if (m && m[1].length >= 2) t = m[1];
  for (const p of PREFIXES) t = t.replace(p, '');
  t = t
    .replace(/[（(【\[][^）)】\]]*(リバイバル|再演|再公演|大阪|東京|名古屋|京都|会場|編)[^）)】\]]*[）)】\]]/g, '')
    .replace(/[\s　・･:：~〜～\-－―—!！?？。、,，.'"“”‘’『』「」【】（）()\[\]<>＜＞]/g, '')
    .toLowerCase();
  return t;
}

export function workKey(org, title) {
  return `${(org || '').normalize('NFKC').trim()}::${normalizeTitle(title)}`;
}

export function shortHash(s, len = 10) {
  return createHash('sha1').update(s).digest('hex').slice(0, len);
}

function bigrams(s) {
  const out = new Set();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
export function similarity(a, b) {
  const A = normalizeTitle(a), B = normalizeTitle(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  if (A.includes(B) || B.includes(A)) return 0.9;
  const x = bigrams(A), y = bigrams(B);
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  return (2 * inter) / (x.size + y.size || 1);
}

const KANSAI = ['京都府', '大阪府', '兵庫県', '奈良県', '滋賀県', '和歌山県'];
const TOKAI = ['愛知県', '岐阜県', '三重県', '静岡県'];
const KANTO = ['東京都', '神奈川県', '埼玉県', '千葉県', '茨城県', '栃木県', '群馬県'];
export function areaOf(pref) {
  if (!pref) return '全国・複数';
  if (KANSAI.includes(pref)) return '関西';
  if (TOKAI.includes(pref)) return '東海';
  if (KANTO.includes(pref)) return '関東';
  return 'その他地域';
}
