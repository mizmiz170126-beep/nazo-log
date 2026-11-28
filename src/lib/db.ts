import Dexie, { type Table } from 'dexie';
import type {
  Attachment, Candidate, CatalogEvent, Criterion, IdeaCard, MyRanking, Participation, Review, Setting, Tag,
  UpdateLog, Work, WorkState,
} from './types';
import { uid } from './util';

/**
 * 個人データベース（端末内 IndexedDB）。
 * 公演カタログ（public/catalog/catalog.json）とは完全に分離しており、
 * カタログの更新で参加記録・感想が上書きされることはありません。
 *
 * スキーマを変更するときは version を上げ、upgrade() で既存データを移行すること。
 */
export class NazoDB extends Dexie {
  workStates!: Table<WorkState, string>;
  participations!: Table<Participation, string>;
  reviews!: Table<Review, string>;
  criteria!: Table<Criterion, string>;
  tags!: Table<Tag, string>;
  ideaCards!: Table<IdeaCard, string>;
  attachments!: Table<Attachment, string>;
  rankings!: Table<MyRanking, string>;
  userWorks!: Table<Work & { updatedAt: number; deleted?: boolean }, string>;
  userEvents!: Table<CatalogEvent & { updatedAt: number; deleted?: boolean }, string>;
  candidates!: Table<Candidate, string>;
  updateLogs!: Table<UpdateLog, string>;
  settings!: Table<Setting, string>;

  constructor(name = 'nazolog') {
    super(name);
    this.version(1).stores({
      workStates: 'id, status, favorite, updatedAt',
      participations: 'id, workId, date, result, updatedAt',
      reviews: 'id, workId, overall, updatedAt',
      criteria: 'id, order, updatedAt',
      tags: 'id, name, order, updatedAt',
      ideaCards: 'id, *workIds, *tagIds, updatedAt',
      attachments: 'id, workId, participationId, kind, updatedAt',
      rankings: 'id, updatedAt',
      userWorks: 'id, title, updatedAt',
      userEvents: 'id, workId, startDate, updatedAt',
      candidates: 'id, state, detectedAt',
      updateLogs: 'id, at, type',
      settings: 'key',
    });
  }
}

export const db = new NazoDB();

export const SCHEMA_VERSION = 1;

const now = () => Date.now();

export const DEFAULT_CRITERIA: Array<Omit<Criterion, 'updatedAt'>> = [
  // 謎解きとしての評価
  ['c_small', '小謎の質', 'puzzle'], ['c_mid', '中謎の質', 'puzzle'], ['c_big', '大謎の質', 'puzzle'],
  ['c_orig', '謎の独創性', 'puzzle'], ['c_aha', 'ひらめきの気持ちよさ', 'puzzle'], ['c_convince', '解答に至るまでの納得感', 'puzzle'],
  ['c_foreshadow', '伏線回収', 'puzzle'], ['c_structure', '全体構成', 'puzzle'], ['c_gimmick', 'ギミック・システムの面白さ', 'puzzle'],
  ['c_difficulty', '難易度', 'puzzle'], ['c_diffok', '難易度の適切さ', 'puzzle'], ['c_fair', '理不尽さの少なさ', 'puzzle'],
  // 体験としての評価
  ['c_story', 'ストーリー', 'experience'], ['c_world', '世界観', 'experience'], ['c_immersion', '没入感', 'experience'],
  ['c_staging', '演出', 'experience'], ['c_space', '空間・会場の活用', 'experience'], ['c_surprise', '驚き', 'experience'],
  ['c_emotion', '感情が動いた度合い', 'experience'], ['c_afterglow', '終了後の余韻', 'experience'], ['c_staff', 'スタッフ・運営', 'experience'],
  ['c_cospa', 'コストパフォーマンス', 'experience'], ['c_recommend', '他人へのおすすめ度', 'experience'],
].map(([id, name, group], i) => ({
  id, name, group: group as Criterion['group'], order: i, enabled: true,
  neutral: id === 'c_difficulty',
  ranking: ['c_big', 'c_small', 'c_story', 'c_surprise', 'c_orig', 'c_emotion'].includes(id),
}));

export const DEFAULT_TAGS: Array<[string, boolean]> = [
  ['叙述トリック', true], ['メタ謎', true], ['認識反転', true], ['視点変更', true], ['思い込み', true], ['伏線回収', false],
  ['入れ子構造', true], ['ルールの再解釈', true], ['時間', false], ['空間', false], ['記憶', false], ['写真', false], ['音', false],
  ['言語', false], ['身体性', false], ['ARG', false], ['現実との接続', false], ['チーム連携', false], ['高難易度', false], ['エモい', false],
  ['ホラー', false], ['大謎重視', false], ['ストーリー重視', false], ['システム重視', false], ['ギミック重視', false], ['周遊ならでは', false],
  ['余韻が強い', false],
];

/** 初回起動時の初期データ投入（既存データがあれば何もしない） */
export async function ensureSeed() {
  const seeded = await db.settings.get('seeded');
  if (seeded) return;
  await db.transaction('rw', db.criteria, db.tags, db.settings, db.updateLogs, async () => {
    if ((await db.criteria.count()) === 0) {
      await db.criteria.bulkPut(DEFAULT_CRITERIA.map((c) => ({ ...c, updatedAt: now() })));
    }
    if ((await db.tags.count()) === 0) {
      await db.tags.bulkPut(DEFAULT_TAGS.map(([name, spoiler], i) => ({ id: 't_' + uid(8), name, spoiler, order: i, updatedAt: now() })));
    }
    await db.settings.put({ key: 'seeded', value: true, updatedAt: now() });
    await db.settings.put({ key: 'schemaVersion', value: SCHEMA_VERSION, updatedAt: now() });
    await db.updateLogs.put({ id: uid(), at: now(), type: 'migration', message: '初期データ（評価項目・タグ）を作成しました' });
  });
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return (s?.value as T) ?? fallback;
}
export async function setSetting(key: string, value: unknown) {
  await db.settings.put({ key, value, updatedAt: now() });
}

export async function log(type: UpdateLog['type'], message: string, detail?: unknown) {
  await db.updateLogs.put({ id: uid(), at: now(), type, message, detail });
}

/** 同期・バックアップ対象のテーブル（attachments は別扱い） */
export const SYNC_TABLES = ['workStates', 'participations', 'reviews', 'criteria', 'tags', 'ideaCards', 'rankings', 'userWorks', 'userEvents'] as const;
export type SyncTableName = (typeof SYNC_TABLES)[number];
