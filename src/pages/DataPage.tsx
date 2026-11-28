import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getSetting } from '../lib/db';
import { useData } from '../lib/store';
import { collectExport, exportZip, importBackupFile, importCandidates, participationsCSV, worksCSV } from '../lib/backup';
import { DEFAULT_SYNC, getSyncConfig, saveSyncConfig, syncNow, testConnection, type SyncConfig } from '../lib/sync';
import { downloadBlob, stamp } from '../lib/util';
import { Field, useToast } from '../components/ui';
import type { CatalogDiff } from '../lib/catalog';

export default function DataPage() {
  const { works, criteria, catalog } = useData();
  const toast = useToast();
  const logs = useLiveQuery(() => db.updateLogs.orderBy('at').reverse().limit(60).toArray(), [], []);
  const pending = useLiveQuery(() => db.candidates.where('state').equals('pending').count(), [], 0);
  const lastSync = useLiveQuery(() => db.settings.get('lastSyncAt').then((s) => s?.value as number | undefined), [], undefined);
  const [diff, setDiff] = useState<CatalogDiff | null>(null);
  const [cfg, setCfg] = useState<SyncConfig>(DEFAULT_SYNC);
  const [syncMsg, setSyncMsg] = useState('');
  const [usage, setUsage] = useState('');
  const restore = useRef<HTMLInputElement>(null);
  const candFile = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');

  useEffect(() => {
    getSyncConfig().then(setCfg);
    getSetting<CatalogDiff | null>('lastCatalogDiff', null).then(setDiff);
    navigator.storage?.estimate?.().then((e) => setUsage(`${((e.usage || 0) / 1024 / 1024).toFixed(1)}MB 使用中`));
  }, []);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); } catch (e: any) { toast(`${label}に失敗：${e.message || e}`); console.error(e); }
  };

  return (
    <div className="stack">
      <div className="page-head"><h1>データ管理・同期</h1></div>

      <section className="card stack">
        <h2>バックアップ</h2>
        <div className="sub">長期の記録を守るため、定期的にバックアップを保存してください（{usage}）。バックアップファイルには個人の記録が含まれるため、公開リポジトリには置かないでください。</div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => run('バックアップ', async () => { downloadBlob(await exportZip(), `nazolog-backup-${stamp()}.zip`); toast('写真込みのバックアップを保存しました'); })}>写真込みバックアップ（ZIP）</button>
          <button className="btn" onClick={() => run('エクスポート', async () => { const d = await collectExport(true); downloadBlob(new Blob([JSON.stringify(d)], { type: 'application/json' }), `nazolog-backup-${stamp()}.json`); })}>全データJSON</button>
          <button className="btn" onClick={() => downloadBlob(new Blob([participationsCSV(works, new Map(criteria.map((c) => [c.id, c.name])))], { type: 'text/csv' }), `nazolog-participations-${stamp()}.csv`)}>参加記録CSV</button>
          <button className="btn" onClick={() => downloadBlob(new Blob([worksCSV(works.filter((w) => w.state || w.participations.length || w.review))], { type: 'text/csv' }), `nazolog-works-${stamp()}.csv`)}>作品一覧CSV</button>
        </div>
        <hr />
        <h3>バックアップから復元・取り込み</h3>
        <div className="seg">
          <button className={mode === 'merge' ? 'on' : ''} onClick={() => setMode('merge')}>統合（新しい方を残す）</button>
          <button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>置き換え</button>
        </div>
        <div className="row">
          <button className="btn" onClick={() => restore.current?.click()}>ファイルを選択（.zip / .json）</button>
        </div>
        <input ref={restore} type="file" accept=".zip,.json,application/zip,application/json" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          if (mode === 'replace' && !confirm('現在の端末のデータをすべて置き換えます。よろしいですか？（念のため先にバックアップを取ってください）')) return;
          run('復元', async () => { const n = await importBackupFile(f, mode); toast(`${n}件を${mode === 'replace' ? '復元' : '取り込み'}しました`); });
          e.target.value = '';
        }} />
      </section>

      <section className="card stack">
        <h2>PC・スマホ間の同期</h2>
        <div className="sub">自分専用の <b>非公開</b> GitHubリポジトリに記録を保存して、複数端末で同期します（無料）。手順は README の「同期の設定」を参照してください。トークンはこの端末内にだけ保存されます。</div>
        <div className="grid2">
          <Field label="GitHubユーザー名"><input type="text" value={cfg.owner} autoCapitalize="off" onChange={(e) => setCfg({ ...cfg, owner: e.target.value.trim() })} /></Field>
          <Field label="非公開リポジトリ名"><input type="text" value={cfg.repo} autoCapitalize="off" onChange={(e) => setCfg({ ...cfg, repo: e.target.value.trim() })} /></Field>
          <Field label="ブランチ"><input type="text" value={cfg.branch} onChange={(e) => setCfg({ ...cfg, branch: e.target.value.trim() })} /></Field>
          <Field label="保存フォルダ"><input type="text" value={cfg.dir} onChange={(e) => setCfg({ ...cfg, dir: e.target.value.trim() })} /></Field>
        </div>
        <Field label="Fine-grained Personal Access Token（Contents: Read and write）"><input type="password" value={cfg.token} autoComplete="off" onChange={(e) => setCfg({ ...cfg, token: e.target.value.trim() })} placeholder="github_pat_..." /></Field>
        <label className="check"><input type="checkbox" checked={cfg.auto} onChange={(e) => setCfg({ ...cfg, auto: e.target.checked })} />自動同期（起動時・復帰時・変更後）</label>
        <div className="row wrap">
          <button className="btn" onClick={() => run('保存', async () => { await saveSyncConfig(cfg); toast('同期設定を保存しました'); })}>設定を保存</button>
          <button className="btn" onClick={() => run('接続テスト', async () => { const n = await testConnection(cfg); toast(`接続OK：${n}（非公開）`); })}>接続テスト</button>
          <button className="btn primary" onClick={() => run('同期', async () => { await saveSyncConfig(cfg); const m = await syncNow(setSyncMsg); setSyncMsg(m); toast(m); })}>今すぐ同期</button>
        </div>
        <div className="sub">{syncMsg || (lastSync ? `最終同期：${new Date(lastSync).toLocaleString('ja-JP')}` : '未同期')}</div>
      </section>

      <section className="card stack">
        <h2>公演カタログ</h2>
        <div className="sub">バージョン {catalog?.version} ／ 作品 {catalog?.works.length} ／ 開催情報 {catalog?.events.length}。カタログの更新で自分の記録が上書きされることはありません。カタログから消えた公演も、記録をつけた作品は情報が保存されています。</div>
        {diff && (
          <details className="fold" open>
            <summary>直近の更新差分（{diff.from} → {diff.to}）</summary>
            <div className="sub">新規作品 {diff.added.length}・開催追加 {diff.eventsAdded.length}・開催変更 {diff.eventsChanged.length}・削除 {diff.removed.length}</div>
            <ul style={{ paddingLeft: 18, margin: '6px 0' }}>
              {diff.added.slice(0, 30).map((a) => <li key={a.id}><Link to={`/work/${a.id}`}>＋ {a.title}</Link></li>)}
              {diff.eventsAdded.slice(0, 30).map((e) => <li key={e.id}><Link to={`/work/${e.workId}`}>開催追加：{e.title}（{e.venue} {e.startDate}）</Link></li>)}
              {diff.eventsChanged.slice(0, 30).map((c) => <li key={c.id}>変更：{c.title} — {Object.keys(c.after).map((k) => `${k}: ${(c.before as any)[k] ?? '—'} → ${(c.after as any)[k] ?? '—'}`).join(', ')}</li>)}
              {diff.removed.map((r) => <li key={r.id} className="faint">削除：{r.title}</li>)}
            </ul>
          </details>
        )}
        <div className="row wrap">
          <Link className="btn" to="/candidates">新規公演の候補 {pending ? `（未確認 ${pending}）` : ''}</Link>
          <Link className="btn" to="/new">✚ 公演を手動追加</Link>
          <button className="btn" onClick={() => candFile.current?.click()}>CSV/JSONから一括取り込み</button>
        </div>
        <input ref={candFile} type="file" accept=".csv,.json,.jsonl,text/csv,application/json" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) run('取り込み', async () => { const n = await importCandidates(f); toast(`${n}件を候補として取り込みました。「新規公演の候補」で確認・承認してください`); });
          e.target.value = '';
        }} />
        <div className="sub">一括取り込みの列名：title（公演名）, organizer（制作団体）, format（形式）, pref（都道府県）, venue（会場）, start, end（YYYY-MM-DD）, url。取り込んだ公演はすぐには追加されず、候補として確認してから承認します。</div>
      </section>

      <section className="card">
        <h2 style={{ marginBottom: 6 }}>更新履歴</h2>
        {logs.length ? (
          <div className="list">
            {logs.map((l) => (
              <div key={l.id} className="row" style={{ alignItems: 'flex-start', fontSize: '0.85rem' }}>
                <span className="faint" style={{ flex: '0 0 auto', width: 108 }}>{new Date(l.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                <span className="grow">{l.message}</span>
              </div>
            ))}
          </div>
        ) : <div className="sub">—</div>}
      </section>
    </div>
  );
}
