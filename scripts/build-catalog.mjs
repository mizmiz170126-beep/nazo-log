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

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const RESEARCH = path.join(ROOT, 'data/research');
const OUT = path.join(ROOT, 'public/catalog');
const IDMAP = path.join(ROOT, 'data/id-map.json');
const OVERRIDES = path.join(ROOT, 'data/overrides.json');
const TODAY = process.env.CATALOG_DATE || new Date().toISOString().slice(0, 10);

const readJson = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);
const idMap = readJson(IDMAP, { works: {}, events: {}, organizers: {} });
const overrides = readJson(OVERRIDES, { merge: {}, works: {}, events: {} });
// GitHub Actions で収集した公式サイトの og:image（URL参照のみ）
const kvMap = readJson(path.join(ROOT, 'data/kv-map.json'), {});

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
  fs.readFileSync(path.join(RESEARCH, f), 'utf8').split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    try {
      rows.push({ ...JSON.parse(line), _file: f, _line: i + 1 });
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

for (const r of rows) {
  const key = resolveKey(r);
  if (!idMap.works[key]) idMap.works[key] = 'w_' + shortHash('work:' + key);
  const wid = idMap.works[key];
  const oid = orgId(r.org);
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
      kvUrl: r.kv || null,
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
  } else {
    report.duplicatesMerged.push({ key, title: r.title, file: `${r._file}:${r._line}` });
    // 後から来た行で空欄を補完
    for (const [k, v] of [['fullTitle', r.fullTitle], ['producer', r.producer], ['officialUrl', r.url], ['synopsis', r.summary], ['timeLimit', r.timeLimit], ['duration', r.duration], ['teamSize', r.team], ['difficulty', r.difficulty], ['kvUrl', r.kv], ['series', r.series]]) {
      if (!w[k] && v) w[k] = v;
    }
    if (r.designated) w.designated = true;
  }
  if (r.title !== w.title && !w.aliases.includes(r.title)) w.aliases.push(r.title);
  for (const a of r.aliases || []) if (!w.aliases.includes(a) && a !== w.title) w.aliases.push(a);
  if (r.fullTitle && r.fullTitle !== w.fullTitle && !w.aliases.includes(r.fullTitle)) w.aliases.push(r.fullTitle);
  for (const s of srcIds) if (!w.sourceIds.includes(s)) w.sourceIds.push(s);
  if (r.note && !w.notes.includes(r.note)) w.notes.push(r.note);

  // 開催情報
  const ekey = `${wid}|${r.venue || ''}|${r.start || ''}`;
  if (!idMap.events[ekey]) idMap.events[ekey] = 'e_' + shortHash('event:' + ekey);
  const eid = idMap.events[ekey];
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

// KV（og:image）のURL参照を適用（scripts/collect-kv.mjs が収集。値は URL 文字列または { url, page }）
for (const w of works.values()) {
  const k = kvMap[w.id];
  const url = typeof k === 'string' ? k : k?.url;
  if (!w.kvUrl && url) {
    w.kvUrl = url;
    if (k?.page) w.kvPage = k.page;
  }
}

// 手動上書き
for (const [id, patch] of Object.entries(overrides.works || {})) if (works.has(id)) Object.assign(works.get(id), patch);
for (const [id, patch] of Object.entries(overrides.events || {})) if (events.has(id)) Object.assign(events.get(id), patch);

// 近似重複の検出（別団体表記などで統合されなかった候補）
const list = [...works.values()];
for (let i = 0; i < list.length; i++) {
  for (let j = i + 1; j < list.length; j++) {
    const s = similarity(list[i].title, list[j].title);
    if (s >= 0.8) report.nearDuplicates.push({ a: `${list[i].id} ${list[i].title}`, b: `${list[j].id} ${list[j].title}`, score: +s.toFixed(2) });
  }
}

// ---- 出力
fs.mkdirSync(OUT, { recursive: true });
const sortedWorks = list.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
const catalog = {
  schema: 1,
  version: TODAY.replace(/-/g, '') + '-' + shortHash(JSON.stringify([...works.keys(), ...events.keys()]), 6),
  generatedAt: new Date().toISOString(),
  coverage: 'DATA_SOURCES.md を参照。網羅的ではありません。',
  organizers: [...organizers.values()].sort((a, b) => a.name.localeCompare(b.name, 'ja')),
  works: sortedWorks.map(({ key, ...w }) => w),
  events: [...events.values()].sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9')),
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
  `## 同一作品として統合した行（${report.duplicatesMerged.length}件）`, ...report.duplicatesMerged.map((d) => `- ${d.title}（${d.file}）`), '',
  `## 近似重複の候補（要目視確認・${report.nearDuplicates.length}件）`, ...report.nearDuplicates.map((d) => `- [${d.score}] ${d.a} ↔ ${d.b}`), '',
  `## 開始日が未確認の開催情報（${report.missingDates.length}件）`, ...report.missingDates.map((d) => `- ${d}`), '',
  '## その他', ...report.notes.map((d) => `- ${d}`), '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'data/CATALOG_REPORT.md'), md);
console.log(`catalog ${catalog.version}: ${catalog.works.length} works / ${catalog.events.length} events / ${catalog.organizers.length} organizers`);
console.log(`merged rows: ${report.duplicatesMerged.length}, near-duplicates: ${report.nearDuplicates.length}`);
