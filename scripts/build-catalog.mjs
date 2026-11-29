#!/usr/bin/env node
// data/research/*.jsonl（調査記録）→ public/catalog/catalog.json（アプリが読む公演カタログ）
//
// - 作品(Works)と開催情報(Events)を分離して生成
// - 制作団体＋正規化タイトルで同一作品をまとめる（再演・他会場は同じ作品の別Event）
// - IDは data/id-map.json に永続化し、タイトル表記が変わっても既存IDを維持する
// - data/overrides.json で手動マージ・別バージョン指定・項目上書きができる
// - 個人データは一切扱わない（このファイルは公開リポジトリに置かれる前提）
import fs from 'node:fs';
import path from 'node:path';
import { normalizeTitle, workKey, shortHash, similarity, areaOf } from './lib/normalize.mjs';
import { validKvUrl } from './lib/kv.mjs';
import { decodeCompactRow, expandNhRow } from './lib/nh.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const RESEARCH = process.env.CATALOG_RESEARCH_DIR || path.join(ROOT, 'data/research');
// テスト用に出力先を切り替えられる（既定は本番の public/catalog と data/id-map.json）
const OUT = process.env.CATALOG_OUT_DIR || path.join(ROOT, 'public/catalog');
const IDMAP = process.env.CATALOG_ID_MAP || path.join(ROOT, 'data/id-map.json');
const REPORT_PATH = process.env.CATALOG_REPORT || path.join(ROOT, 'data/CATALOG_REPORT.md');
const OVERRIDES = path.join(ROOT, 'data/overrides.json');
const OVERRIDES_DIR = path.join(ROOT, 'data/overrides.d');
const PROTECTED = process.env.CATALOG_PROTECTED || path.join(ROOT, 'data/protected-ids.json');
const TODAY = process.env.CATALOG_DATE || new Date().toISOString().slice(0, 10);
// 公開中のカタログに載っているIDが1つも消えないことを、公開中の catalog.json と照らして確認する（npm run build で有効。取得できなければ警告だけで続行）
const LIVE_GUARD = process.argv.includes('--live-guard') || process.env.CATALOG_LIVE_GUARD === '1';
const LIVE_URL = process.env.CATALOG_LIVE_URL || 'https://mizmiz170126-beep.github.io/nazo-log/catalog/catalog.json';
// 意図して作品・開催を取り除くときだけ、そのIDをここに書く（利用者の記録が参照を失うため、通常は使わない）
const ALLOW_REMOVAL = process.env.CATALOG_ALLOW_REMOVAL || path.join(ROOT, 'data/allow-removal.json');

const readJson = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
const idMap = readJson(IDMAP, { works: {}, events: {}, organizers: {} });
// 手動上書き：data/overrides.json と data/overrides.d/*.json をまとめて読む（works / events は ID → 上書きする項目）
const overrides = { merge: {}, works: {}, events: {} };
for (const p of [OVERRIDES, ...(fs.existsSync(OVERRIDES_DIR) ? fs.readdirSync(OVERRIDES_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(OVERRIDES_DIR, f)) : [])]) {
  const o = readJson(p, {});
  Object.assign(overrides.merge, o.merge || {});
  for (const k of ['works', 'events']) for (const [id, patch] of Object.entries(o[k] || {})) overrides[k][id] = { ...(overrides[k][id] || {}), ...patch };
}
// GitHub Actions で収集した公式サイトの og:image（URL参照のみ）
const kvMap = readJson(path.join(ROOT, 'data/kv-map.json'), {});
// 公開済み（利用者の記録が参照しうる）ID。これらは作品・開催・団体のいずれも消さない／変えない
const protectedIds = readJson(PROTECTED, { works: [], events: [], organizers: [] });

const FORMAT_ALIASES = {
  '周遊型': '周遊型謎解き', '街歩き': '街歩き謎解き', '鉄道': '鉄道謎解き', 'カフェ': 'カフェ謎',
  '持ち帰り': '持ち帰り謎', 'オンライン': 'オンライン謎解き', 'フェス': '謎解きフェス',
};
const FORMATS = new Set([
  'ホール型', 'ルーム型', 'スタジアム型', '周遊型謎解き', '街歩き謎解き', '鉄道謎解き', 'テーマパーク謎解き',
  '商業施設周遊型', '施設内周遊型', '屋内周遊型', '謎解きフェス', '演劇型謎解き', 'イマーシブ謎解き', 'マーダーミステリー',
  'カフェ謎', '宝探し', '持ち帰り謎', 'オンライン謎解き', '書籍型謎解き', 'その他',
]);
const normFormat = (f) => {
  const x = FORMAT_ALIASES[f] || f || 'その他';
  return FORMATS.has(x) ? x : 'その他';
};

// ---- 読み込み
const rows = [];
for (const f of fs.readdirSync(RESEARCH).filter((f) => f.endsWith('.jsonl')).sort()) {
  const compactState = {}; // 圧縮行（配列）が、同じファイルの直前の団体などを引き継ぐための状態
  fs.readFileSync(path.join(RESEARCH, f), 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    try {
      const j = JSON.parse(line);
      rows.push({ ...expandNhRow(Array.isArray(j) ? decodeCompactRow(j, compactState) : j), _file: f, _line: i + 1 });
    } catch (e) {
      console.error(`JSON parse error ${f}:${i + 1}: ${e.message}`);
      process.exitCode = 1;
    }
  });
}

// ---- 団体
const organizers = new Map();
function orgId(name) {
  const n = (name || '').trim() || '（制作団体未確認）';
  if (!idMap.organizers[n]) idMap.organizers[n] = 'o_' + shortHash('org:' + n, 8);
  const id = idMap.organizers[n];
  if (!organizers.has(id)) organizers.set(id, { id, name: n });
  return id;
}

// ---- 出典
const sources = new Map();
function sourceIds(urls) {
  return (urls || []).map((url) => {
    const id = 's_' + shortHash('src:' + url, 10);
    if (!sources.has(id)) sources.set(id, { id, url, accessedAt: TODAY });
    return id;
  });
}

// ---- 作品・開催
const works = new Map();
const events = new Map();
const report = { duplicatesMerged: [], nearDuplicates: [], missingDates: [], notes: [] };

function resolveKey(r) {
  let key = workKey(r.org, r.title);
  if (overrides.merge[key]) key = overrides.merge[key];
  return key;
}

const nhWork = new Map(); // ナゾヒロバの作品ID → 作品ID（同じ nh の「開催だけの行」が、先に出てきた作品に付くように）
for (const r of rows) {
  if (!r.title && !r.wid && r.nh && nhWork.has(r.nh)) r.wid = nhWork.get(r.nh);
  // title が無く wid だけがある行は「既存の作品に開催情報（別日程・別会場）だけを足す行」。作品の項目は変えない
  const cont = !r.title && r.wid && works.has(r.wid);
  if (!cont && !r.title) {
    console.error(`ERROR: title がありません（wid も無い、または作品が未登録）: ${r._file}:${r._line}`);
    process.exit(1);
  }
  const key = cont ? works.get(r.wid).key : resolveKey(r);
  // 行に wid が書かれている場合は、その既存の作品に開催情報を追加する（公開済みの作品IDを維持するため）
  if (!cont && !r.wid && !idMap.works[key]) idMap.works[key] = 'w_' + shortHash('work:' + key);
  const wid = r.wid || idMap.works[key];
  if (r.nh && r.title && !nhWork.has(r.nh)) nhWork.set(r.nh, wid);
  const oid = cont ? works.get(wid).organizerId : orgId(r.org);
  let w = works.get(wid);
  const srcIds = sourceIds(r.src);
  if (!w) {
    w = {
      id: wid,
      key,
      title: r.title,
      fullTitle: r.fullTitle || null,
      aliases: [],
      organizerId: oid,
      producer: r.producer || null,
      series: r.series || null,
      format: normFormat(r.format),
      kind: r.isParent ? 'festival' : 'work',
      parentId: null,
      _parentTitle: r.parent || null,
      kvUrl: validKvUrl(r.kv) ? r.kv : null,
      kvPage: validKvUrl(r.kv) ? r.kvPage || null : null,
      officialUrl: r.url || null,
      synopsis: r.summary || null,
      timeLimit: r.timeLimit || null,
      duration: r.duration || null,
      teamSize: r.team || null,
      difficulty: r.difficulty || null,
      isRemake: !!r.isRemake,
      designated: !!r.designated,
      notes: [],
      sourceIds: [],
      lastVerified: TODAY,
    };
    works.set(wid, w);
  } else if (!cont) {
    report.duplicatesMerged.push({ key, title: r.title, file: `${r._file}:${r._line}` });
    // 後から来た行で空欄を補完
    for (const [k, v] of [['fullTitle', r.fullTitle], ['producer', r.producer], ['officialUrl', r.url], ['synopsis', r.summary], ['timeLimit', r.timeLimit], ['duration', r.duration], ['teamSize', r.team], ['difficulty', r.difficulty], ['series', r.series]]) {
      if (!w[k] && v) w[k] = v;
    }
    if (!w.kvUrl && validKvUrl(r.kv)) { w.kvUrl = r.kv; w.kvPage = r.kvPage || null; }
    if (r.designated) w.designated = true;
  }
  if (r.title && r.title !== w.title && !w.aliases.includes(r.title)) w.aliases.push(r.title);
  for (const a of r.aliases || []) if (!w.aliases.includes(a) && a !== w.title) w.aliases.push(a);
  if (r.fullTitle && r.fullTitle !== w.fullTitle && !w.aliases.includes(r.fullTitle)) w.aliases.push(r.fullTitle);
  for (const s of srcIds) if (!w.sourceIds.includes(s)) w.sourceIds.push(s);
  if (r.note && !w.notes.includes(r.note)) w.notes.push(r.note);

  // 開催情報
  const ekey = `${wid}|${r.venue || ''}|${r.start || ''}`;
  if (!r.eid && !idMap.events[ekey]) idMap.events[ekey] = 'e_' + shortHash('event:' + ekey);
  const eid = r.eid || idMap.events[ekey];
  if (!events.has(eid)) {
    if (!r.start) report.missingDates.push(`${r.title} @ ${r.venue || '?'}`);
    events.set(eid, {
      id: eid,
      workId: wid,
      pref: r.pref || null,
      area: areaOf(r.pref),
      venue: r.venue || null,
      startDate: r.start || null,
      endDate: r.end || null,
      ongoing: r.status === 'running' && !r.end,
      isRevival: !!r.revival,
      price: r.price || null,
      ticketUrl: r.ticket || null,
      officialUrl: r.url || null,
      note: r.note || null,
      sourceIds: srcIds,
      lastVerified: TODAY,
    });
  }
}

// 親子（フェスティバルと個別公演）
const byTitle = new Map([...works.values()].map((w) => [w.title, w.id]));
for (const w of works.values()) {
  if (w._parentTitle) {
    w.parentId = byTitle.get(w._parentTitle) || null;
    if (!w.parentId) report.notes.push(`親イベント未収録: ${w.title} → ${w._parentTitle}`);
  }
  delete w._parentTitle;
}

const kvFromMap = new Set();
// KV（og:image）のURL参照を適用（scripts/collect-kv.mjs が収集。値は URL 文字列または { url, page }）
for (const w of works.values()) {
  const k = kvMap[w.id];
  const url = typeof k === 'string' ? k : k?.url;
  if (!w.kvUrl && validKvUrl(url)) {
    w.kvUrl = url;
    if (k?.page) w.kvPage = k.page;
    kvFromMap.add(w.id);
  }
}

// 手動上書き（ID を変えずに内容だけを直す）。_ で始まる項目はメモ扱いで出力しない。addSrc は出典URLの追加
function applyPatch(target, patch) {
  for (const [k, v] of Object.entries(patch)) {
    if (k.startsWith('_')) continue;
    if (k === 'addSrc') {
      for (const s of sourceIds(v)) if (!target.sourceIds.includes(s)) target.sourceIds.push(s);
      continue;
    }
    if (k === 'kvUrl' && v && !validKvUrl(v)) continue;
    target[k] = v;
  }
}
let patchedWorks = 0, patchedEvents = 0;
const missingPatchTargets = [];
for (const [id, patch] of Object.entries(overrides.works || {})) {
  if (works.has(id)) { applyPatch(works.get(id), patch); patchedWorks++; } else missingPatchTargets.push(id);
}
for (const [id, patch] of Object.entries(overrides.events || {})) {
  if (events.has(id)) { applyPatch(events.get(id), patch); patchedEvents++; } else missingPatchTargets.push(id);
}
if (missingPatchTargets.length) console.error(`warning: 上書き対象のIDが見つかりません（${missingPatchTargets.length}件）: ${missingPatchTargets.slice(0, 5).join(', ')}…`);

// 自動収集（kv-map）の画像が別々の作品に重複して付いている場合は、サイト共通画像・複数作品ページの画像とみなして外す
// （調査行や上書きで明示した画像は対象外）
{
  const explicit = new Set(Object.entries(overrides.works || {}).filter(([, p]) => p.kvUrl).map(([id]) => id));
  const byUrl = new Map();
  for (const w of works.values()) if (w.kvUrl && kvFromMap.has(w.id) && !explicit.has(w.id)) byUrl.set(w.kvUrl, [...(byUrl.get(w.kvUrl) || []), w]);
  for (const [, list] of byUrl) {
    if (list.length >= 2) for (const w of list) { report.notes.push(`複数作品に同じ画像が付いていたため KV を外しました: ${w.title}`); w.kvUrl = null; w.kvPage = null; }
  }
}

// 近似重複の検出（別団体表記などで統合されなかった候補）。2文字組の索引で候補を絞ってから比べる（作品数が増えても遅くならない）
const list = [...works.values()];
{
  const grams = list.map((w) => {
    const t = normalizeTitle(w.title), g = new Set();
    for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2));
    return g;
  });
  const index = new Map();
  grams.forEach((g, i) => { for (const x of g) { if (!index.has(x)) index.set(x, []); index.get(x).push(i); } });
  for (let i = 0; i < list.length; i++) {
    if (grams[i].size < 2) continue;
    const common = new Map();
    for (const x of grams[i]) {
      const ids = index.get(x);
      if (ids.length > 400) continue; // 「からの脱出」のようにどの作品にもある語は見ない
      for (const j of ids) if (j > i) common.set(j, (common.get(j) || 0) + 1);
    }
    for (const [j, n] of common) {
      if (n < Math.max(2, 0.5 * Math.min(grams[i].size, grams[j].size))) continue;
      const sc = similarity(list[i].title, list[j].title);
      if (sc >= 0.8) report.nearDuplicates.push({ a: `${list[i].id} ${list[i].title}`, b: `${list[j].id} ${list[j].title}`, score: +sc.toFixed(2) });
    }
  }
}

// ---- 公開済みIDの保全チェック（利用者の記録は作品ID・開催IDを参照している。1つでも欠けたらカタログを出力せず失敗させる）
{
  const prot = { works: new Set(protectedIds.works || []), events: new Set(protectedIds.events || []), organizers: new Set(protectedIds.organizers || []) };
  let liveNote = '公開中のカタログとの照合: 行っていません（--live-guard なし）';
  if (LIVE_GUARD) {
    try {
      const res = await fetch(LIVE_URL + (LIVE_URL.includes('?') ? '&' : '?') + 'v=' + Date.now(), { signal: AbortSignal.timeout(30000), headers: { 'Cache-Control': 'no-cache' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const live = await res.json();
      if (!Array.isArray(live.works) || !Array.isArray(live.events) || !Array.isArray(live.organizers)) throw new Error('形式が不正です');
      for (const w of live.works) prot.works.add(w.id);
      for (const e of live.events) prot.events.add(e.id);
      for (const o of live.organizers) prot.organizers.add(o.id);
      liveNote = `公開中のカタログ（${live.version}）との照合: OK（作品${live.works.length}・開催${live.events.length}・団体${live.organizers.length}）`;
    } catch (e) {
      console.warn(`WARN: 公開中のカタログを取得できなかったため、保存済みのID一覧（data/protected-ids.json）だけで確認します: ${e.message}`);
      liveNote = `公開中のカタログとの照合: 取得できず省略（${e.message}）`;
    }
  }
  const allow = readJson(ALLOW_REMOVAL, {});
  const have = { works: new Set(works.keys()), events: new Set(events.keys()), organizers: new Set(organizers.keys()) };
  const lost = {};
  for (const kind of ['works', 'events', 'organizers']) lost[kind] = [...prot[kind]].filter((id) => !have[kind].has(id) && !(allow[kind] || []).includes(id));
  if (lost.works.length || lost.events.length || lost.organizers.length) {
    console.error('ERROR: 公開済みのIDがカタログから消えます。利用者の記録が参照を失うため中止しました。');
    for (const kind of ['works', 'events', 'organizers']) if (lost[kind].length) console.error(`  ${kind}: ${lost[kind].length}件 例: ${lost[kind].slice(0, 5).join(', ')}`);
    process.exit(1);
  }
  report.notes.push(`公開済みIDの保全チェック: OK（保存済み一覧 作品${protectedIds.works?.length || 0}・開催${protectedIds.events?.length || 0}・団体${protectedIds.organizers?.length || 0}がすべて残っています）。${liveNote}`);
}

// ---- 出力
fs.mkdirSync(OUT, { recursive: true });
const sortedWorks = list.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
const catalogBody = {
  organizers: [...organizers.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja')),
  works: sortedWorks.map(({ key, ...w }) => w),
  events: [...events.values()].sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9')),
};
const catalog = {
  schema: 1,
  // 日付＋内容のハッシュ。作品・開催の項目が1つ変わっても版が変わり、端末が最新のカタログに入れ替わる
  version: TODAY.replace(/-/g, '') + '-' + shortHash(JSON.stringify(catalogBody), 6),
  generatedAt: new Date().toISOString(),
  coverage: 'DATA_SOURCES.md を参照。網羅的ではありません。',
  ...catalogBody,
  sources: [...sources.values()],
};
fs.writeFileSync(path.join(OUT, 'catalog.json'), JSON.stringify(catalog));
fs.writeFileSync(path.join(OUT, 'catalog-meta.json'), JSON.stringify({ version: catalog.version, generatedAt: catalog.generatedAt, works: catalog.works.length, events: catalog.events.length }, null, 2));
fs.writeFileSync(IDMAP, JSON.stringify(idMap, null, 1));

// 集計レポート
const byArea = {}, byFormat = {}, byOrg = {};
for (const e of catalog.events) byArea[e.area] = (byArea[e.area] || 0) + 1;
for (const w of catalog.works) byFormat[w.format] = (byFormat[w.format] || 0) + 1;
for (const w of catalog.works) { const n = organizers.get(w.organizerId).name; byOrg[n] = (byOrg[n] || 0) + 1; }
const md = [
  `# カタログ生成レポート（${TODAY}）`, '',
  `- 調査行数: ${rows.length}`, `- 作品数: ${catalog.works.length}`, `- 開催情報数: ${catalog.events.length}`, `- 団体数: ${catalog.organizers.length}`, `- 出典URL数: ${catalog.sources.length}`, '',
  '## 地域別 開催情報数', ...Object.entries(byArea).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`), '',
  '## 形式別 作品数', ...Object.entries(byFormat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- ${k}: ${v}`), '',
  '## 団体別 作品数（上位）', ...Object.entries(byOrg).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `- ${k}: ${v}`), '',
  `## 同一作品として統合した行（${report.duplicatesMerged.length}件）`, ...report.duplicatesMerged.slice(0, 100).map((d) => `- ${d.title}（${d.file}）`), ...(report.duplicatesMerged.length > 100 ? [`- …ほか ${report.duplicatesMerged.length - 100} 件`] : []), '',
  `## 近似重複の候補（要目視確認・${report.nearDuplicates.length}件）`, ...report.nearDuplicates.slice(0, 300).map((d) => `- [${d.score}] ${d.a} ↔ ${d.b}`), ...(report.nearDuplicates.length > 300 ? [`- …ほか ${report.nearDuplicates.length - 300} 件`] : []), '',
  `## 開始日が未確認の開催情報（${report.missingDates.length}件）`, ...report.missingDates.slice(0, 300).map((d) => `- ${d}`), ...(report.missingDates.length > 300 ? [`- …ほか ${report.missingDates.length - 300} 件`] : []), '',
  '## その他', ...report.notes.map((d) => `- ${d}`), '',
].join('\n');
fs.writeFileSync(REPORT_PATH, md);
console.log(`catalog ${catalog.version}: ${catalog.works.length} works / ${catalog.events.length} events / ${catalog.organizers.length} organizers`);
console.log(`merged rows: ${report.duplicatesMerged.length}, near-duplicates: ${report.nearDuplicates.length}`);
