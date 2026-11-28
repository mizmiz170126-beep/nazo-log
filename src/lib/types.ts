// ===== 公演カタログ（公開データ・読み取り専用。public/catalog/catalog.json） =====
export type WorkFormat =
  | 'ホール型' | 'ルーム型' | 'スタジアム型' | '周遊型謎解き' | '街歩き謎解き' | '鉄道謎解き' | 'テーマパーク謎解き'
  | '商業施設周遊型' | '施設内周遊型' | '屋内周遊型' | '謎解きフェス' | '演劇型謎解き' | 'イマーシブ謎解き' | 'マーダーミステリー'
  | 'カフェ謎' | '宝探し' | '持ち帰り謎' | 'オンライン謎解き' | '書籍型謎解き' | 'その他';

export const FORMATS: WorkFormat[] = [
  'ホール型', 'ルーム型', 'スタジアム型', '周遊型謎解き', '街歩き謎解き', '鉄道謎解き', 'テーマパーク謎解き', '商業施設周遊型',
  '施設内周遊型', '屋内周遊型', '謎解きフェス', '演劇型謎解き', 'イマーシブ謎解き', 'マーダーミステリー', 'カフェ謎', '宝探し',
  '持ち帰り謎', 'オンライン謎解き', '書籍型謎解き', 'その他',
];

export interface Organizer { id: string; name: string }
export interface Source { id: string; url: string; accessedAt: string; title?: string }

export interface Work {
  id: string;
  title: string;
  fullTitle?: string | null;
  aliases: string[];
  organizerId: string;
  producer?: string | null;
  series?: string | null;
  format: WorkFormat;
  kind: 'work' | 'festival';
  parentId?: string | null;
  /** 同一作品の別バージョン（リメイク・大幅改変）の元作品 */
  versionOf?: string | null;
  kvUrl?: string | null;
  /** KV 画像 URL を見つけたページ（画像の出典表示用） */
  kvPage?: string | null;
  officialUrl?: string | null;
  synopsis?: string | null;
  timeLimit?: string | null;
  duration?: string | null;
  teamSize?: string | null;
  difficulty?: string | null;
  isRemake?: boolean;
  designated?: boolean;
  notes: string[];
  sourceIds: string[];
  lastVerified: string;
  /** 'catalog' = 公式カタログ由来 / 'user' = 自分で追加 */
  origin?: 'catalog' | 'user';
}

export interface CatalogEvent {
  id: string;
  workId: string;
  pref?: string | null;
  area: string;
  venue?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  ongoing?: boolean;
  isRevival?: boolean;
  price?: string | null;
  ticketUrl?: string | null;
  officialUrl?: string | null;
  note?: string | null;
  sourceIds: string[];
  lastVerified: string;
  origin?: 'catalog' | 'user';
}

export interface Catalog {
  schema: number;
  version: string;
  generatedAt: string;
  organizers: Organizer[];
  works: Work[];
  events: CatalogEvent[];
  sources: Source[];
}

// ===== 個人データ（IndexedDB・非公開。すべて同期対象のレコードは updatedAt / deleted を持つ） =====
export interface Syncable {
  id: string;
  updatedAt: number;
  deleted?: boolean;
}

export type WatchStatus = 'none' | 'interested' | 'planned' | 'done' | 'again' | 'skip';
export const STATUS_LABEL: Record<WatchStatus, string> = {
  none: '未参加', interested: '気になる', planned: '参加予定', done: '参加済み', again: '再参加したい', skip: '見送り',
};
export const STATUS_ORDER: WatchStatus[] = ['none', 'interested', 'planned', 'done', 'again', 'skip'];

/** 作品ごとの自分用メタ情報（状態・お気に入り・自分で設定したKV・タグ） */
export interface WorkState extends Syncable {
  // id = workId
  status: WatchStatus;
  favorite: boolean;
  customKvUrl?: string | null;
  customKvAttachmentId?: string | null;
  tagIds: string[];
  /** カタログから消えても表示できるよう、関わった作品の情報を保存しておく */
  snapshot?: { work: Work; events: CatalogEvent[]; organizerName: string } | null;
}

export type Result = 'success' | 'fail' | 'unknown';

export interface Participation extends Syncable {
  workId: string;
  eventId?: string | null;
  date?: string | null; // YYYY-MM-DD
  time?: string | null; // HH:MM
  venue?: string | null;
  companions?: string | null;
  partySize?: number | null;
  result?: Result | null;
  remainingTime?: string | null;
  extended?: boolean | null;
  clearTime?: string | null;
  hintCount?: number | null;
  price?: number | null;
  contribution?: number | null; // 0-10
  teamMood?: string | null;
  memo?: string | null;
  photoIds: string[];
  planned?: boolean; // 参加予定として登録したもの
  createdAt: number;
}

export interface Review extends Syncable {
  // id = workId（1作品1レビュー）
  workId: string;
  overall?: number | null; // 0.0〜10.0
  scores: Record<string, number>; // criterionId -> 0〜10
  // ネタバレなし
  oneLiner?: string;
  overallText?: string;
  good?: string;
  bad?: string;
  recommendFor?: string;
  // ネタバレあり
  spoiler: Partial<Record<SpoilerField, string>>;
  // 制作者視点
  creator: Partial<Record<CreatorField, string>>;
  createdAt: number;
}

export const SPOILER_FIELDS = [
  ['bigNazo', '大謎について'],
  ['smallNazo', '小謎について'],
  ['midNazo', '中謎について'],
  ['impressiveNazo', '特に印象に残った謎'],
  ['impressiveGimmick', '印象に残った仕掛け'],
  ['unexpected', '意外だった展開'],
  ['foreshadowing', '伏線とその回収方法'],
  ['stuck', '自分が詰まった箇所'],
  ['whyFailed', 'どうして解けなかったのか'],
  ['bestAha', '最も気持ちよかったひらめき'],
  ['unfair', '理不尽に感じた点'],
  ['story', 'ストーリーの感想'],
  ['other', 'その他の自由記述'],
] as const;
export type SpoilerField = (typeof SPOILER_FIELDS)[number][0];

export const CREATOR_FIELDS = [
  ['fun', '何が面白さを生んでいたのか'],
  ['assumption', 'プレイヤーにどのような思い込みをさせていたか'],
  ['reversal', 'どのように認識を反転させていたか'],
  ['foreshadowTiming', '伏線がどの段階で提示されていたか'],
  ['selfDiscovery', 'プレイヤーが自発的に気づくようにする工夫'],
  ['storyLink', '謎とストーリーの接続方法'],
  ['integration', '複数の情報を統合する方法'],
  ['realSpace', '現実空間の活用方法'],
  ['emotion', '感情を動かす仕組み'],
  ['abstract', '自分の制作に応用できそうな抽象的な構造'],
  ['improve', '自分ならどう改善するか'],
] as const;
export type CreatorField = (typeof CREATOR_FIELDS)[number][0];

export interface Criterion extends Syncable {
  name: string;
  group: 'puzzle' | 'experience' | 'custom';
  order: number;
  enabled: boolean;
  /** 難易度のように「高い＝良い」ではない中立的な軸 */
  neutral?: boolean;
  /** ランキング画面のショートカットに出すか */
  ranking?: boolean;
}

export interface Tag extends Syncable {
  name: string;
  spoiler: boolean;
  color?: string | null;
  order: number;
}

export interface IdeaCard extends Syncable {
  title: string;
  body: string; // Markdown
  principle?: string; // 抽象化した設計原理
  workIds: string[];
  tagIds: string[];
  spoiler: boolean;
  createdAt: number;
}

export interface Attachment {
  id: string;
  blob: Blob;
  mime: string;
  name: string;
  kind: 'photo' | 'sticker' | 'kv' | 'note' | 'other';
  workId?: string | null;
  participationId?: string | null;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  width?: number;
  height?: number;
}

export interface MyRanking extends Syncable {
  name: string;
  workIds: string[];
  note?: string;
  createdAt: number;
}

export interface Candidate {
  id: string;
  title: string;
  organizer?: string;
  url?: string;
  pref?: string;
  venue?: string;
  startDate?: string;
  endDate?: string;
  format?: string;
  detectedAt: string;
  source: string;
  kind: 'new' | 'revival' | 'update';
  matchWorkId?: string | null;
  state: 'pending' | 'approved' | 'rejected';
}

export interface UpdateLog {
  id: string;
  at: number;
  type: 'catalog' | 'import' | 'restore' | 'sync' | 'work' | 'candidate' | 'migration';
  message: string;
  detail?: unknown;
}

export interface Setting {
  key: string;
  value: unknown;
  updatedAt: number;
}

/** カタログ作品＋自分で追加した作品を統合した表示用の作品 */
export interface WorkView extends Work {
  organizerName: string;
  events: CatalogEvent[];
  state?: WorkState;
  review?: Review;
  participations: Participation[];
  kv?: string | null;
  firstDate?: string | null;
  lastDate?: string | null;
  years: number[];
  missingFromCatalog?: boolean;
}
