// 既存の調査行（公開済み）から、作品ID・開催IDと、参照しているナゾヒロバの作品IDを引けるようにする
import fs from 'node:fs';
import path from 'node:path';
import { workKey, shortHash } from '../lib/normalize.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

export function loadLegacy({ protectedPath = path.join(ROOT, 'data/protected-ids.json'), researchDir = path.join(ROOT, 'data/research'), only = null } = {}) {
  const prot = JSON.parse(fs.readFileSync(protectedPath, 'utf8'));
  const PW = new Set(prot.works), PE = new Set(prot.events);
  const rows = [];
  for (const f of fs.readdirSync(researchDir).filter((f) => f.endsWith('.jsonl')).sort()) {
    if (only && !only.test(f)) continue;
    fs.readFileSync(path.join(researchDir, f), 'utf8').split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      const r = JSON.parse(line);
      const wid = 'w_' + shortHash('work:' + workKey(r.org, r.title));
      const eid = 'e_' + shortHash('event:' + `${wid}|${r.venue || ''}|${r.start || ''}`);
      const nh = (`${r.url || ''} ${(r.src || []).join(' ')}`.match(/nazohiroba\.com\/mysteries\/([A-Za-z0-9]{22})\b/) || [])[1] || null;
      rows.push({ file: f, line: i + 1, wid, eid, nh, protected: PW.has(wid) && PE.has(eid), row: r });
    });
  }
  const byNh = new Map();
  const byWork = new Map();
  for (const x of rows) {
    if (!x.protected) continue;
    if (x.nh) byNh.set(x.nh, [...(byNh.get(x.nh) || []), x]);
    byWork.set(x.wid, [...(byWork.get(x.wid) || []), x]);
  }
  return { rows, protectedRows: rows.filter((x) => x.protected), byNh, byWork, PW, PE };
}

if (process.argv[1] && process.argv[1].endsWith('legacy-index.mjs')) {
  const L = loadLegacy();
  const files = {};
  for (const x of L.rows) { files[x.file] = files[x.file] || { rows: 0, protected: 0 }; files[x.file].rows++; if (x.protected) files[x.file].protected++; }
  console.log(files);
  console.log('protected rows', L.protectedRows.length, 'distinct NH ids among protected rows', L.byNh.size, 'protected works', new Set(L.protectedRows.map((x) => x.wid)).size);
}
