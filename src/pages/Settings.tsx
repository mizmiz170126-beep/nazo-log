import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '../lib/store';
import { db, setSetting } from '../lib/db';
import { deleteCriterion, deleteTag, reorder, saveCriterion, saveTag } from '../lib/actions';
import type { Criterion, Tag } from '../lib/types';
import { useToast } from '../components/ui';

const GROUP_LABEL = { puzzle: '謎解き', experience: '体験', custom: 'その他' } as const;

export default function Settings() {
  const { criteria, tags, catalog } = useData();
  const toast = useToast();
  const all = useLiveQuery(() => db.criteria.orderBy('order').filter((c) => !c.deleted).toArray(), [], [] as Criterion[]);
  const step = useLiveQuery(() => db.settings.get('scoreStep').then((s) => (s?.value as number) || 0.5), [], 0.5);
  const [newCrit, setNewCrit] = useState('');
  const [newGroup, setNewGroup] = useState<Criterion['group']>('custom');
  const [newTag, setNewTag] = useState('');

  const moveC = (i: number, d: number) => {
    const arr = [...all];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    reorder('criteria', arr);
  };
  const moveT = (i: number, d: number) => {
    const arr = [...tags];
    const j = i + d;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    reorder('tags', arr);
  };

  return (
    <div className="stack">
      <div className="page-head"><h1>設定</h1></div>

      <section className="card stack">
        <h2>評価項目</h2>
        <div className="sub">追加・名前変更・並べ替え・非表示・削除ができます。削除・非表示にしても、すでに入力した点数は保存されたままです。「中立」は難易度のように高低が質を意味しない項目です（平均や統計の質の評価から除外）。</div>
        <div className="row">
          <span className="sub">個別評価の刻み</span>
          <div className="seg">
            {[1, 0.5, 0.1].map((s) => <button key={s} className={step === s ? 'on' : ''} onClick={() => setSetting('scoreStep', s)}>{s}</button>)}
          </div>
        </div>
        <div className="list">
          {all.map((c, i) => (
            <div key={c.id} className="row" style={{ opacity: c.enabled ? 1 : 0.5 }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <button className="icon-btn" style={{ fontSize: 12, padding: 2 }} onClick={() => moveC(i, -1)}>▲</button>
                <button className="icon-btn" style={{ fontSize: 12, padding: 2 }} onClick={() => moveC(i, 1)}>▼</button>
              </div>
              <input type="text" defaultValue={c.name} onBlur={(e) => e.target.value && e.target.value !== c.name && saveCriterion({ ...c, name: e.target.value })} />
              <select value={c.group} onChange={(e) => saveCriterion({ ...c, group: e.target.value as Criterion['group'] })} style={{ width: 84 }}>
                {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <label className="check" title="中立（難易度など）"><input type="checkbox" checked={!!c.neutral} onChange={(e) => saveCriterion({ ...c, neutral: e.target.checked })} /><span className="sub">中立</span></label>
              <label className="check" title="表示"><input type="checkbox" checked={c.enabled} onChange={(e) => saveCriterion({ ...c, enabled: e.target.checked })} /><span className="sub">表示</span></label>
              <button className="icon-btn" onClick={() => confirm(`「${c.name}」を削除しますか？`) && deleteCriterion(c.id)} aria-label="削除">🗑</button>
            </div>
          ))}
        </div>
        <div className="row">
          <input type="text" value={newCrit} placeholder="新しい評価項目（例：音響）" onChange={(e) => setNewCrit(e.target.value)} />
          <select value={newGroup} onChange={(e) => setNewGroup(e.target.value as Criterion['group'])} style={{ width: 90 }}>
            {Object.entries(GROUP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="btn" onClick={async () => { if (newCrit.trim()) { await saveCriterion({ name: newCrit.trim(), group: newGroup }); setNewCrit(''); toast('追加しました'); } }}>追加</button>
        </div>
        <div className="sub">{criteria.length}項目が有効</div>
      </section>

      <section className="card stack">
        <h2>タグ</h2>
        <div className="sub">「ネタバレ」にしたタグは一覧などで伏せて表示されます。</div>
        <div className="list">
          {tags.map((t: Tag, i) => (
            <div key={t.id} className="row">
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <button className="icon-btn" style={{ fontSize: 12, padding: 2 }} onClick={() => moveT(i, -1)}>▲</button>
                <button className="icon-btn" style={{ fontSize: 12, padding: 2 }} onClick={() => moveT(i, 1)}>▼</button>
              </div>
              <input type="text" defaultValue={t.name} onBlur={(e) => e.target.value && e.target.value !== t.name && saveTag({ ...t, name: e.target.value })} />
              <label className="check"><input type="checkbox" checked={t.spoiler} onChange={(e) => saveTag({ ...t, spoiler: e.target.checked })} /><span className="sub">ネタバレ</span></label>
              <button className="icon-btn" onClick={() => confirm(`タグ「${t.name}」を削除しますか？`) && deleteTag(t.id)} aria-label="削除">🗑</button>
            </div>
          ))}
        </div>
        <div className="row">
          <input type="text" value={newTag} placeholder="新しいタグ" onChange={(e) => setNewTag(e.target.value)} />
          <button className="btn" onClick={async () => { if (newTag.trim()) { await saveTag({ name: newTag.trim() }); setNewTag(''); } }}>追加</button>
        </div>
      </section>

      <section className="card stack">
        <h2>表示</h2>
        <div className="seg">
          {(['dark', 'light', 'system'] as const).map((m) => (
            <button key={m} onClick={() => {
              if (m === 'system') { localStorage.removeItem('nazolog.theme'); document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; }
              else { localStorage.setItem('nazolog.theme', m); document.documentElement.dataset.theme = m; }
              toast('表示を切り替えました');
            }}>{m === 'dark' ? 'ダーク' : m === 'light' ? 'ライト' : '端末に合わせる'}</button>
          ))}
        </div>
      </section>

      <section className="card sub">
        NAZO LOG v{__APP_VERSION__} ／ カタログ {catalog?.version}<br />
        記録はこの端末のブラウザ内（IndexedDB）に保存され、同期を設定した場合のみ自分の非公開リポジトリへ送信されます。
      </section>
    </div>
  );
}
