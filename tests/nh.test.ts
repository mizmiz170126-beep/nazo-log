import { describe, expect, it } from 'vitest';
// @ts-ignore - Node 用スクリプトの純粋関数をテストする
import { nuxtData, revive } from '../scripts/nh/nuxt.mjs';
// @ts-ignore
import { parseDetail } from '../scripts/nh/parse.mjs';

/** JS の値を Nuxt(devalue) 形式の平坦な配列に変換する（数値の要素は別の要素への参照）。復元処理のテスト用 */
function flatten(root: unknown): unknown[] {
  const arr: unknown[] = [null];
  const seen = new Map<object, number>();
  const add = (v: any): number => {
    if (v === undefined) return -1;
    if (v !== null && typeof v === 'object') {
      if (seen.has(v)) return seen.get(v)!;
      const i = arr.push(null) - 1;
      seen.set(v, i);
      arr[i] = Array.isArray(v) ? v.map(add) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, add(x)]));
      return i;
    }
    return arr.push(v) - 1;
  };
  arr[0] = ['Reactive', add({ data: root })];
  return arr;
}
const html = (root: unknown, head = '') => `<html><head>${head}</head><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(flatten(root))}</script></html>`;

describe('ナゾヒロバの構造化データの復元', () => {
  it('参照・共有参照・未定義値を元の形に復元する', () => {
    const shared = ['テキスト'];
    const d = nuxtData(html({ a: { x: 1 }, b: shared, c: shared, u: undefined })) as any;
    expect(d.a.x).toBe(1);
    expect(d.b).toEqual(['テキスト']);
    expect(d.c).toBe(d.b);
    expect(d.u).toBeUndefined();
  });
  it('詳細ページから開催回（会場・日程・再演）と形式を取り出し、口コミ・投稿者情報は読まない', () => {
    const id = 'A'.repeat(22);
    const page = html({
      ['mystery-' + id]: { id, title: '百万回の果ての夏', maker: 'NoEscape', categories: ['04', '16'], startDate: '2026-08-01', endDate: '2026-10-12', prefectures: ['13'], city: '豊島区', price: 3300, uid: 'SECRET-UID', escapeGameShops: [{ id: 191, name: 'NoEscape 池袋店', address: '豊島区上池袋2-8-6' }] },
      ['mystery-sessions-' + id]: { sessions: [{ id: 1, start_date: '2025-08-09', end_date: '2025-10-13', shop_id: 191, shop_name: 'NoEscape 池袋店', label: null }, { id: 2, start_date: '2026-08-01', end_date: '2026-10-12', shop_id: 191, shop_name: 'NoEscape 池袋店', label: '再演' }] },
      ['mystery-reviews-' + id]: { reviews: [{ author: 'ユーザー名', body: '面白かった' }] },
    }, '<title>【ホール型】百万回の果ての夏｜口コミ5件 | 東京都 by NoEscape | ナゾヒロバ</title>');
    const d = parseDetail(page, id);
    expect(d.title).toBe('百万回の果ての夏');
    expect(d.categories).toContain('04');
    expect(d.sessions.map((s: any) => [s.start, s.end, s.shop, s.label])).toEqual([
      ['2025-08-09', '2025-10-13', 'NoEscape 池袋店', null],
      ['2026-08-01', '2026-10-12', 'NoEscape 池袋店', '再演'],
    ]);
    expect(d.shops[0]).toMatchObject({ name: 'NoEscape 池袋店', address: '豊島区上池袋2-8-6' });
    expect(d.titleTag).toContain('【ホール型】');
    const s = JSON.stringify(d);
    expect(s).not.toContain('ユーザー名');
    expect(s).not.toContain('SECRET-UID');
  });
  it('データの無いページは null', () => {
    expect(nuxtData('<html></html>')).toBeNull();
    expect(parseDetail('<html></html>', 'A'.repeat(22))).toBeNull();
  });
});

// ---- 調査行の nh 展開と「開催だけを足す行」
import { expandNhRow, nhImageToken, nhImageUrl } from '../scripts/lib/nh.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('nh 行の展開', () => {
  const id = 'IMEW5bH4Y1J7JrrE1BrUjG';
  it('画像URLを組み立て、出典・公式URLを補う', () => {
    const r = expandNhRow({ nh: id, title: 'x', img: 1 });
    expect(r.kv).toBe(`https://prtwipndhcaxbuumlzgg.supabase.co/storage/v1/object/public/nazohiroba/mysteries/${id}/image.png`);
    expect(r.kvPage).toBe(`https://nazohiroba.com/mysteries/${id}`);
    expect(r.url).toBeUndefined(); // ナゾヒロバのページは出典に記録するだけで、公式サイトのURLにはしない
    expect(r.src).toEqual([r.kvPage]);
    expect(expandNhRow({ nh: id, url: 'https://example.com/', img: 'image.jpg' }).url).toBe('https://example.com/');
    expect(nhImageUrl(id, 'r2:ab12cd34.webp')).toBe(`https://pub-c3b57c4b38e84b6ea3d476d622ea225d.r2.dev/mysteries/${id}-ab12cd34.webp`);
    expect(nhImageUrl(id, '../x.png')).toBeNull();
    expect(expandNhRow({ nh: id }).kv).toBeUndefined();
  });
  it('画像URL ⇄ 書き方 が往復できる', () => {
    for (const img of [1, 'image.jpg', 'title-card.png', 'r2:ab12cd34.webp']) expect(nhImageToken(id, nhImageUrl(id, img))).toBe(img);
    expect(nhImageToken(id, 'https://example.com/a.png')).toBeNull();
    expect(() => expandNhRow({ nh: 'short' })).toThrow();
  });
});

describe('ビルド：開催だけを足す行', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nazolog-rows-'));
  const research = path.join(dir, 'research');
  fs.mkdirSync(research);
  const run = (extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, ['scripts/build-catalog.mjs'], {
      cwd: path.resolve(__dirname, '..'), encoding: 'utf8',
      env: { ...process.env, CATALOG_DATE: '2026-01-01', CATALOG_RESEARCH_DIR: research, CATALOG_OUT_DIR: path.join(dir, 'out'), CATALOG_ID_MAP: path.join(dir, 'idmap.json'), CATALOG_REPORT: path.join(dir, 'r.md'), CATALOG_PROTECTED: path.join(dir, 'none.json'), ...extra },
    });
  it('同じ作品に2つ目の開催を足しても、作品・団体は増えない', () => {
    const id = 'IMEW5bH4Y1J7JrrE1BrUjG';
    fs.writeFileSync(path.join(research, 'a.jsonl'), JSON.stringify({ nh: id, title: '百万回の果ての夏からの脱出', org: 'NoEscape', format: 'ホール型', pref: '東京都', venue: 'NoEscape 池袋店', start: '2025-08-09', end: '2025-10-13', img: 1 }) + '\n');
    const wid = 'w_' + require('node:crypto').createHash('sha1').update('work:' + 'NoEscape::百万回の果ての夏からの脱出').digest('hex').slice(0, 10);
    fs.writeFileSync(path.join(research, 'b.jsonl'), JSON.stringify({ nh: id, wid, pref: '東京都', venue: 'NoEscape 池袋店', start: '2026-08-01', end: '2026-10-12', revival: 1 }) + '\n');
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    const cat = JSON.parse(fs.readFileSync(path.join(dir, 'out', 'catalog.json'), 'utf8'));
    expect(cat.works).toHaveLength(1);
    expect(cat.organizers).toHaveLength(1);
    expect(cat.events.map((e: any) => [e.startDate, e.endDate, e.isRevival, e.venue])).toEqual([
      ['2025-08-09', '2025-10-13', false, 'NoEscape 池袋店'],
      ['2026-08-01', '2026-10-12', true, 'NoEscape 池袋店'],
    ]);
    expect(cat.works[0].id).toBe(wid);
    expect(cat.works[0].kvUrl).toContain(`/mysteries/${id}/image.png`);
    expect(cat.works[0].kvPage).toBe(`https://nazohiroba.com/mysteries/${id}`);
  });
  it('作品が見つからない「開催だけの行」は、作品を勝手に作らずビルドを止める', () => {
    fs.writeFileSync(path.join(research, 'b.jsonl'), JSON.stringify({ wid: 'w_0000000000', start: '2026-08-01' }) + '\n');
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('title がありません');
  });
});
