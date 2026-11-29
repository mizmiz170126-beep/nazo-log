// Nuxt 3 のページに埋め込まれた __NUXT_DATA__（devalue 形式）を JS のオブジェクトに復元する。
// ナゾヒロバの公開ページ（一覧・詳細）の構造化データを、ページの見た目に依存せず機械的に読むために使う。
const TAGS = new Set(['Reactive', 'ShallowReactive', 'Ref', 'ShallowRef', 'EmptyRef', 'EmptyShallowRef', 'readonly', 'shallowReadonly']);

export function nuxtArray(html) {
  const m = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

export function revive(arr, start = 0) {
  const memo = new Map();
  function get(i) {
    if (typeof i !== 'number') return i;
    if (i === -1 || i === -2) return undefined;
    if (i === -3) return NaN;
    if (i === -4) return Infinity;
    if (i === -5) return -Infinity;
    if (i === -6) return -0;
    if (memo.has(i)) return memo.get(i);
    const v = arr[i];
    if (v === null || typeof v !== 'object') { memo.set(i, v); return v; }
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string') {
        const tag = v[0];
        if (TAGS.has(tag)) { memo.set(i, undefined); const o = get(v[1]); memo.set(i, o); return o; }
        if (tag === 'Date') { memo.set(i, v[1]); return v[1]; }
        if (tag === 'BigInt') { memo.set(i, v[1]); return v[1]; }
        if (tag === 'Set') { const o = []; memo.set(i, o); for (const x of v.slice(1)) o.push(get(x)); return o; }
        if (tag === 'Map') { const o = {}; memo.set(i, o); for (let j = 1; j + 1 < v.length; j += 2) o[String(get(v[j]))] = get(v[j + 1]); return o; }
        // 未知のタグ: 中身の添字を辿らず、そのまま返す（想定外構造の検知用）
        memo.set(i, v); return v;
      }
      const o = [];
      memo.set(i, o);
      for (const x of v) o.push(get(x));
      return o;
    }
    const o = {};
    memo.set(i, o);
    for (const [k, x] of Object.entries(v)) o[k] = get(x);
    return o;
  }
  return get(start);
}

/** ページの data（キー → 値）を返す。取得できなければ null */
export function nuxtData(html) {
  const arr = nuxtArray(html);
  if (!arr) return null;
  const root = revive(arr, 0);
  return root?.data ?? null;
}
