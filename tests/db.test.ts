import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, ensureSeed } from '../src/lib/db';
import { collectExport, importExport } from '../src/lib/backup';
import { saveParticipation, saveReview, setStatus } from '../src/lib/actions';
import type { WorkView } from '../src/lib/types';

const w: WorkView = { id: 'w_test', title: 'テスト公演', aliases: [], organizerId: 'o1', organizerName: '団体', format: 'ホール型', kind: 'work', notes: [], sourceIds: [], lastVerified: '', events: [], participations: [], years: [] };

describe('個人データ', () => {
  it('初期データ・記録・バックアップ往復', async () => {
    await ensureSeed();
    expect(await db.criteria.count()).toBe(23);
    expect(await db.tags.count()).toBe(27);
    await setStatus(w, 'interested');
    await saveParticipation(w, { date: '2026-11-28', result: 'success' });
    await saveReview(w, { overall: 8.7, oneLiner: 'よかった', spoiler: { bigNazo: '秘密' } });
    const st = await db.workStates.get('w_test');
    expect(st?.status).toBe('done'); // 参加記録で自動的に参加済みへ
    expect(st?.snapshot?.work.title).toBe('テスト公演'); // カタログ消失対策
    const dump = await collectExport(true);
    await db.delete();
    await db.open();
    await importExport(dump, 'replace');
    expect((await db.reviews.get('w_test'))?.spoiler.bigNazo).toBe('秘密');
    expect(await db.participations.count()).toBe(1);
  });
});
