// scripts/lib/normalize.mjs と同じロジック（重複候補の検出・検索用）
const PREFIXES = [/^リアル脱出ゲーム(?:[×xX][^『「]*)?/, /^体験型(?:リアル)?謎解きゲーム/, /^ナゾトキ街歩きゲーム/, /^リアル謎解きゲーム/];

export function normalizeTitle(s?: string | null): string {
  if (!s) return '';
  let t = s.normalize('NFKC');
  const m = t.match(/[『「]([^』」]+)[』」]/);
  if (m && m[1].length >= 2) t = m[1];
  for (const p of PREFIXES) t = t.replace(p, '');
  return t
    .replace(/[（(【\[][^）)】\]]*(リバイバル|再演|再公演|大阪|東京|名古屋|京都|会場|編)[^）)】\]]*[）)】\]]/g, '')
    .replace(/[\s　・･:：~〜～\-－―—!！?？。、,，.'"“”‘’『』「」【】（）()\[\]<>＜＞]/g, '')
    .toLowerCase();
}

/** 検索用：ひらがな→カタカナ統一＋NFKC＋空白除去 */
export function searchKey(s?: string | null): string {
  if (!s) return '';
  return s
    .normalize('NFKC')
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s　・･『』「」【】（）()\[\]]/g, '')
    .toLowerCase();
}

function bigrams(s: string) {
  const out = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
  return out;
}
export function similarity(a: string, b: string): number {
  const A = normalizeTitle(a), B = normalizeTitle(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  if (A.includes(B) || B.includes(A)) return 0.9;
  const x = bigrams(A), y = bigrams(B);
  let inter = 0;
  for (const g of x) if (y.has(g)) inter++;
  return (2 * inter) / (x.size + y.size || 1);
}
