# CLAUDE.md — 開発引き継ぎメモ

NAZO LOG：謎解き公演の個人用記録 PWA。React 18 + TypeScript + Vite 5 + Dexie 4 + vite-plugin-pwa。UI は日本語。

## 最重要ルール
- **個人データを公開リポジトリに入れない**。個人データは IndexedDB と利用者の非公開同期リポジトリだけ。`public/` と `data/` には公開情報のみ
- **カタログ更新で個人の記録を上書きしない**。個人データはカタログの作品 ID を参照するだけ。ID は `data/id-map.json` で固定し、既存 ID を変えない
- 公演情報は推測で埋めない。不明は空欄、怪しいものは `note` に「要確認」
- 新規公演は自動追加せず、候補（candidates）として承認制
- 画像は URL 参照のみ。保存・再配布しない
- スキーマ変更時は `db.ts` の version を上げ upgrade を書く。`backup.ts` の `migrateRecord` も更新

## 構成
- `src/lib/types.ts` 型定義（Work/CatalogEvent/Participation/Review/…、ネタバレ・制作メモ項目の定義）
- `src/lib/db.ts` Dexie スキーマ・初期評価項目・初期タグ
- `src/lib/store.tsx` カタログ＋個人データを統合した `WorkView` を提供（useData）
- `src/lib/actions.ts` すべての書き込み（updatedAt/deleted を必ず設定 → 同期の LWW に必要）
- `src/lib/backup.ts` エクスポート/復元/CSV/候補取り込み、`mergeLWW`
- `src/lib/sync.ts` GitHub Contents API 同期
- `src/pages/*` 画面、`src/components/*` 共通 UI
- `scripts/build-catalog.mjs` research JSONL → catalog.json、`scripts/check-updates.mjs` 巡回・候補生成
- `data/research/*.jsonl` 調査データ（1 行 1 開催）。キー：title, fullTitle, aliases, org, producer, series, format, pref, venue, start, end, status('running'), revival, isRemake, isParent, parent, timeLimit, duration, team, price, difficulty, url, ticket, kv, summary, src[], note, designated

## コマンド
`npm run dev` / `npm test` / `npm run build` / `npm run catalog`

## 進捗
`PROGRESS.md` を参照・更新すること。調査範囲は `DATA_SOURCES.md`。
