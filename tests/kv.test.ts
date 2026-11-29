import { describe, expect, it } from 'vitest';
// @ts-ignore - Node 用スクリプトの純粋関数をテストする
import { anchors, findDetailLink, isGenericImage, isListingUrl, metas, pageImage, validKvUrl } from '../scripts/lib/kv.mjs';

describe('KV 収集', () => {
  it('meta の属性順・相対 URL・HTML エンティティに対応', () => {
    const html = `<head><meta content="common/images/ogp2.webp" property="og:image"><meta name="twitter:image" content="/x.png"></head>`;
    expect(metas(html)['og:image']).toBe('common/images/ogp2.webp');
    expect(pageImage(html, 'https://realdgame.jp/s/frieren2/')).toBe('https://realdgame.jp/s/frieren2/common/images/ogp2.webp');
  });
  it('集約サイトの OGP 合成プロキシは元画像に戻す', () => {
    const src = encodeURIComponent('https://abc.supabase.co/storage/v1/object/public/m/123/image.png');
    const html = `<meta property="og:image" content="https://nazohiroba.com/ogp/img?src=${src}&amp;width=1200&amp;height=630">`;
    expect(pageImage(html, 'https://nazohiroba.com/mysteries/xyz')).toBe('https://abc.supabase.co/storage/v1/object/public/m/123/image.png');
  });
  it('ロゴ・既定画像と一覧ページを除外', () => {
    expect(isGenericImage('https://example.com/img/logo.png')).toBe(true);
    expect(isGenericImage('https://example.com/common/ogp_default.jpg')).toBe(true);
    expect(isGenericImage('https://realdgame.jp/s/frieren2/common/images/ogp2.webp')).toBe(false);
    expect(isListingUrl('https://nazohiroba.com/mysteries/prefectures/27/page/4')).toBe(true);
    expect(isListingUrl('https://nazohiroba.com/mysteries/3FfhRlU4R2iCvfZLEprdnp')).toBe(false);
  });
  it('一覧ページから作品の詳細ページを選ぶ', () => {
    const list = 'https://nazohiroba.com/mysteries/prefectures/29';
    const html = `
      <a href="/mysteries/prefectures/30">和歌山</a>
      <a href="/mysteries/XUiUpS1E57tE1fkrA9feeM"><h3>飛鳥トラベル 〜日本はじまりの地をめぐる旅〜 presented by QuizKnock</h3></a>
      <a href="/mysteries/Cu0NSjqn6QeaHaY78m4gBf"><img alt="x"><span>歴史リアル謎解きゲーム「謎の城」in 郡山城「豊臣秀長 大和大納言と呼ばれた名君」</span></a>`;
    const links = anchors(html, list);
    expect(findDetailLink(links, ['飛鳥トラベル 〜日本はじまりの地をめぐる旅〜 presented by QuizKnock'], list)).toBe('https://nazohiroba.com/mysteries/XUiUpS1E57tE1fkrA9feeM');
    expect(findDetailLink(links, ['謎の城 in 郡山城「豊臣秀長 大和大納言と呼ばれた名君」'], list)).toBe('https://nazohiroba.com/mysteries/Cu0NSjqn6QeaHaY78m4gBf');
    expect(findDetailLink(links, ['まったく別の公演'], list)).toBeNull();
  });
});

describe('KV の URL 検査', () => {
  it('ファイル名のない URL・画像でない URL は採用しない', () => {
    expect(validKvUrl('https://abc.supabase.co/storage/v1/object/public/nazohiroba/mysteries/3FfhRlU4R2iCvfZLEprdnp/')).toBe(false);
    expect(validKvUrl('https://example.com/ogp.html')).toBe(false);
    expect(validKvUrl('https://example.com/logo.svg')).toBe(false);
    expect(validKvUrl('ftp://example.com/a.png')).toBe(false);
    expect(validKvUrl(null)).toBe(false);
    expect(validKvUrl('https://abc.supabase.co/storage/v1/object/public/nazohiroba/mysteries/Rsk7xSYTinCZ0rI006t7ng/image.png')).toBe(true);
    expect(validKvUrl('https://image.walkerplus.com/wpimg/walkertouch/wtd/event/03/l2/600703.jpg?x=635&notupsize=1')).toBe(true);
  });
});
