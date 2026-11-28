import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { normalizeTitle, similarity } from '../src/lib/normalize';
import { mergeLWW, toCSV } from '../src/lib/backup';
import { groupAverages, rankBy } from '../src/lib/stats';
import { eventPhase, fmtPeriod, addDays } from '../src/lib/util';
import type { WorkView } from '../src/lib/types';

const wv = (id: string, org: string, overall?: number): WorkView => ({
  id, title: id, aliases: [], organizerId: org, organizerName: org, format: 'ホール型', kind: 'work', notes: [], sourceIds: [], lastVerified: '',
  events: [], participations: [], years: [2026], review: overall == null ? undefined : { id, workId: id, overall, scores: { c_big: overall }, spoiler: {}, creator: {}, createdAt: 0, updatedAt: 0 },
});

describe('normalize', () => {
  it('同一作品の表記揺れを同じキーにする', () => {
    expect(normalizeTitle('リアル脱出ゲーム×名探偵コナン『疾風の追走（ハイウェイ）からの脱出』')).toBe(normalizeTitle('疾風の追走（ハイウェイ）からの脱出'));
    expect(normalizeTitle('『さよなら、僕らのマジックアワー』（リバイバル）')).toBe(normalizeTitle('さよなら、僕らのマジックアワー'));
  });
  it('別作品は別キー', () => {
    expect(normalizeTitle('STASIS【第一章：DISCOVERY】')).not.toBe(normalizeTitle('STASIS【第二章：RESOLUTION】'));
    expect(similarity('きさらぎ駅からの脱出', 'きさらぎ駅からの脱出（リバイバル）')).toBe(1);
  });
});

describe('mergeLWW', () => {
  it('新しい方を残し、削除フラグも伝播する', () => {
    const local = [{ id: 'a', updatedAt: 10, v: 1 }, { id: 'b', updatedAt: 30, v: 1 }];
    const remote = [{ id: 'a', updatedAt: 20, v: 2, deleted: true }, { id: 'b', updatedAt: 5, v: 9 }, { id: 'c', updatedAt: 1, v: 3 }];
    const { merged, changed } = mergeLWW<any>(local, remote);
    expect(changed.map((r) => r.id).sort()).toEqual(['a', 'c']);
    expect(merged.find((r) => r.id === 'a').deleted).toBe(true);
    expect(merged.find((r) => r.id === 'b').v).toBe(1);
  });
});

describe('stats', () => {
  it('件数の少ない団体は補正平均で過大評価されない', () => {
    const ws = [wv('a', 'X', 10), wv('b', 'Y', 8), wv('c', 'Y', 8.5), wv('d', 'Y', 9), wv('e', 'Y', 8.8)];
    const g = groupAverages(ws, (w) => w.organizerName);
    const x = g.find((r) => r.name === 'X')!;
    expect(x.avg).toBe(10);
    expect(x.count).toBe(1);
    expect(x.bayes).toBeLessThan(9.3); // 1件だけの満点は全体平均側へ引き寄せられる
  });
  it('rankBy は未評価を除外', () => {
    expect(rankBy([wv('a', 'X', 7), wv('b', 'X')], 'overall').length).toBe(1);
  });
});

describe('util', () => {
  it('開催状況', () => {
    expect(eventPhase('2026-01-01', '2026-02-01', '2026-11-28')).toBe('ended');
    expect(eventPhase('2026-12-01', '2027-01-01', '2026-11-28')).toBe('upcoming');
    expect(eventPhase('2026-11-01', null, '2026-11-28')).toBe('running');
    expect(fmtPeriod('2026-07-16', '2027-03-31')).toBe('2026.7.16 〜 2027.3.31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('CSVエスケープ', () => {
    expect(toCSV([{ a: 'x,"y"', b: 1 }])).toContain('"x,""y"""');
  });
});
