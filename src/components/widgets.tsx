import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { addAttachment, deleteAttachment, saveTag } from '../lib/actions';
import { compressImage } from '../lib/image';
import type { Attachment, Tag, WorkView } from '../lib/types';
import { useData } from '../lib/store';
import { searchKey } from '../lib/normalize';
import { Lightbox, useObjectUrl, WorkRow } from './ui';

function Thumb({ a, onOpen, onDelete }: { a: Attachment; onOpen: (u: string) => void; onDelete?: () => void }) {
  const url = useObjectUrl(a.blob);
  return (
    <div className="ph-item" onClick={() => url && onOpen(url)}>
      {url && <img src={url} alt={a.name} loading="lazy" />}
      {a.kind === 'sticker' && <span className="badge" style={{ position: 'absolute', left: 4, bottom: 4 }}>ステッカー</span>}
      {onDelete && (
        <button className="x" onClick={(e) => { e.stopPropagation(); if (confirm('この写真を削除しますか？')) onDelete(); }} aria-label="削除">×</button>
      )}
    </div>
  );
}

/** 写真の一覧・追加（参加記録 or 作品に紐づけ） */
export function PhotoGrid({ workId, participationId, kind = 'photo', editable = true }: { workId: string; participationId?: string | null; kind?: Attachment['kind']; editable?: boolean }) {
  const items = useLiveQuery(
    () => db.attachments.where('workId').equals(workId).filter((a) => !a.deleted && a.kind !== 'kv' && (participationId === undefined || a.participationId === participationId)).toArray(),
    [workId, participationId],
    [] as Attachment[],
  );
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [addKind, setAddKind] = useState<Attachment['kind']>(kind);
  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) {
        const { blob, width, height } = await compressImage(f);
        await addAttachment({ blob, mime: blob.type || f.type, name: f.name, kind: addKind, workId, participationId: participationId ?? null, width, height });
      }
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div>
      <div className="photos">
        {items.map((a) => (
          <Thumb key={a.id} a={a} onOpen={setOpen} onDelete={editable ? () => deleteAttachment(a.id) : undefined} />
        ))}
        {editable && (
          <>
            <div className="ph-item add" onClick={() => { setAddKind('photo'); input.current?.click(); }} title="写真を追加">{busy ? '…' : '＋'}</div>
            <div className="ph-item add" style={{ fontSize: '0.72rem', textAlign: 'center' }} onClick={() => { setAddKind('sticker'); input.current?.click(); }}>
              成功/失敗
              <br />
              ステッカー
            </div>
          </>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      <Lightbox src={open} onClose={() => setOpen(null)} />
    </div>
  );
}

/** タグ選択（ネタバレタグは伏せ字表示・その場で新規作成可） */
export function TagPicker({ selected, onChange, showSpoiler = false }: { selected: string[]; onChange: (ids: string[]) => void; showSpoiler?: boolean }) {
  const { tags } = useData();
  const [reveal, setReveal] = useState(showSpoiler);
  const [name, setName] = useState('');
  const toggle = (t: Tag) => onChange(selected.includes(t.id) ? selected.filter((x) => x !== t.id) : [...selected, t.id]);
  const add = async () => {
    const n = name.trim();
    if (!n) return;
    const exist = tags.find((t) => t.name === n);
    const t = exist || (await saveTag({ name: n }));
    if (!selected.includes(t.id)) onChange([...selected, t.id]);
    setName('');
  };
  return (
    <div className="stack">
      <div className="chips wrap">
        {tags.map((t) => (
          <button key={t.id} type="button" className={`chip ${selected.includes(t.id) ? 'on' : ''} ${t.spoiler ? 'spoil' : ''}`} onClick={() => toggle(t)}>
            {t.spoiler && !reveal && !selected.includes(t.id) ? '🔒 ネタバレタグ' : t.name}
          </button>
        ))}
      </div>
      <div className="row">
        <input type="text" value={name} placeholder="新しいタグ" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        <button className="btn" type="button" onClick={add}>追加</button>
        <button className="btn ghost sm" type="button" onClick={() => setReveal(!reveal)}>{reveal ? '伏せる' : 'ネタバレタグを表示'}</button>
      </div>
    </div>
  );
}

export function TagList({ ids, revealSpoiler }: { ids: string[]; revealSpoiler?: boolean }) {
  const { tagById } = useData();
  const [show, setShow] = useState(!!revealSpoiler);
  const tags = ids.map((id) => tagById.get(id)).filter(Boolean) as Tag[];
  const hidden = tags.filter((t) => t.spoiler).length;
  if (!tags.length) return null;
  return (
    <div className="chips wrap">
      {tags.filter((t) => show || !t.spoiler).map((t) => <span key={t.id} className="tag">#{t.name}</span>)}
      {!show && hidden > 0 && <button className="tag" style={{ border: 0, cursor: 'pointer' }} onClick={() => setShow(true)}>🔒 ネタバレタグ {hidden}件</button>}
    </div>
  );
}

/** 作品検索（クイック記録・アイデアカード紐づけ用） */
export function useWorkSearch(q: string, limit = 30) {
  const { works } = useData();
  return useMemo(() => {
    const k = searchKey(q);
    if (!k) return [] as WorkView[];
    const scored: [number, WorkView][] = [];
    for (const w of works) {
      const hay = [w.title, w.fullTitle, ...w.aliases, w.organizerName, w.series].map(searchKey);
      let s = 0;
      for (const h of hay) {
        if (!h) continue;
        if (h === k) s = Math.max(s, 100);
        else if (h.startsWith(k)) s = Math.max(s, 60);
        else if (h.includes(k)) s = Math.max(s, 40);
      }
      if (s) {
        // 開催中・最近の公演を優先
        const today = new Date().toISOString().slice(0, 10);
        if (w.events.some((e) => (!e.endDate || e.endDate >= today) && (!e.startDate || e.startDate <= today))) s += 8;
        scored.push([s, w]);
      }
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1]);
  }, [q, works, limit]);
}

export function WorkPicker({ onPick, placeholder = '公演名・団体名で検索', autoFocus }: { onPick: (w: WorkView) => void; placeholder?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState('');
  const res = useWorkSearch(q, 12);
  return (
    <div className="stack">
      <div className="search-wrap">
        <input type="search" value={q} autoFocus={autoFocus} placeholder={placeholder} onChange={(e) => setQ(e.target.value)} />
      </div>
      {q && (
        <div className="list">
          {res.map((w) => (
            <div key={w.id} onClickCapture={(e) => { e.stopPropagation(); e.preventDefault(); onPick(w); setQ(''); }}>
              <WorkRow w={w} />
            </div>
          ))}
          {!res.length && <div className="sub">見つかりません</div>}
        </div>
      )}
    </div>
  );
}
