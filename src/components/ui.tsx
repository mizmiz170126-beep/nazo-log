import './kv.css';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { WorkView } from '../lib/types';
import { STATUS_LABEL } from '../lib/types';
import { effectiveStatus } from '../lib/actions';
import { hashHue, fmtPeriod } from '../lib/util';
import { Markdown } from './Markdown';

// ---------- KV（キービジュアル）
export function KV({ w, className = '' }: { w: Pick<WorkView, 'title' | 'organizerName' | 'kv' | 'id'>; className?: string }) {
  const [err, setErr] = useState(false);
  const [wide, setWide] = useState(false);
  // 最初は CORS 付きで読み込む（成功した応答だけを端末にキャッシュできる）。拒否する配信元は CORS なしで読み直す
  const [cors, setCors] = useState(true);
  useEffect(() => { setErr(false); setWide(false); setCors(true); }, [w.kv]);
  const hue = hashHue(w.title + w.id);
  const ph = (
    <div className="ph" style={{ background: `linear-gradient(155deg, hsl(${hue} 55% 34%), hsl(${(hue + 50) % 360} 60% 16%))` }}>
      <div className="glyph">{[...w.title.replace(/^[『「【\s]+/, '')][0] || '謎'}</div>
      <div className="t">{w.title}</div>
      <div className="o">{w.organizerName}</div>
    </div>
  );
  const cross = cors && w.kv && /^https?:/.test(w.kv) ? ('anonymous' as const) : undefined;
  return (
    <div className={className} style={{ position: 'absolute', inset: 0 }}>
      {w.kv && !err ? (
        <>
          {/* 横長の公式画像（OGP など）は切り取らずに全体を表示し、背景をぼかしで埋める */}
          {wide && <img key={'b' + cors} className="kv-back" src={w.kv} alt="" aria-hidden referrerPolicy="no-referrer" crossOrigin={cross} />}
          <img
            key={'f' + cors}
            className={wide ? 'kv-fit' : ''}
            src={w.kv}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            crossOrigin={cross}
            onLoad={(e) => { const i = e.currentTarget; setWide(i.naturalWidth > i.naturalHeight * 1.05); }}
            onError={() => (cors ? setCors(false) : setErr(true))}
          />
        </>
      ) : ph}
    </div>
  );
}

export function StatusBadges({ w }: { w: WorkView }) {
  const st = effectiveStatus(w);
  const last = w.participations.find((p) => !p.planned);
  return (
    <div className="badges">
      {st !== 'none' && st !== 'skip' && <span className={`badge ${st}`}>{STATUS_LABEL[st]}</span>}
      {w.state?.favorite && <span className="badge fav">★</span>}
      {last?.result === 'success' && <span className="badge done">成功</span>}
      {last?.result === 'fail' && <span className="badge fail">失敗</span>}
    </div>
  );
}

export function WorkCard({ w, sub }: { w: WorkView; sub?: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="kv-card" onClick={() => nav(`/work/${w.id}`)} role="link">
      <div className="kv">
        <KV w={w} />
        <StatusBadges w={w} />
        {w.review?.overall != null && <div className="score">{w.review.overall.toFixed(1)}</div>}
      </div>
      <div className="meta">
        {w.kv && <div className="t">{w.title}</div>}
        <div className="s">{sub ?? w.organizerName}</div>
      </div>
    </div>
  );
}

export function WorkRow({ w, right, sub, rank }: { w: WorkView; right?: React.ReactNode; sub?: React.ReactNode; rank?: number }) {
  const nav = useNavigate();
  const ev = w.events[w.events.length - 1];
  return (
    <div className="wrow" onClick={() => nav(`/work/${w.id}`)} role="link">
      {rank != null && <div className={`rank-no ${rank <= 3 ? 'top' : ''}`}>{rank}</div>}
      <div className="thumb kv">
        <KV w={w} />
      </div>
      <div className="body">
        <div className="title">{w.title}</div>
        <div className="s">{sub ?? `${w.organizerName} · ${w.format}${ev ? ' · ' + (ev.pref || '') : ''}`}</div>
        {!sub && ev && <div className="s">{fmtPeriod(ev.startDate, ev.endDate, ev.ongoing)}</div>}
      </div>
      <div className="right">{right ?? (w.review?.overall != null ? <div className="big-score">{w.review.overall.toFixed(1)}</div> : null)}</div>
    </div>
  );
}

// ---------- 総合評価入力（0.0〜10.0、0.1刻み）
export function RatingInput({ value, onChange }: { value: number | null | undefined; onChange: (v: number | null) => void }) {
  const v = value ?? null;
  const set = (n: number) => onChange(Math.round(Math.min(10, Math.max(0, n)) * 10) / 10);
  return (
    <div className="rating">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div className={`num ${v == null ? 'empty' : ''}`}>
          {v == null ? '—' : v.toFixed(1)}
          <small> / 10</small>
        </div>
        <div className="row">
          <button className="btn icon" type="button" onClick={() => set((v ?? 5) - 0.1)} aria-label="0.1下げる">−</button>
          <button className="btn icon" type="button" onClick={() => set((v ?? 5) + 0.1)} aria-label="0.1上げる">＋</button>
          {v != null && <button className="btn sm ghost" type="button" onClick={() => onChange(null)}>クリア</button>}
        </div>
      </div>
      <input
        type="range" min={0} max={10} step={0.1} value={v ?? 5}
        style={{ ['--p' as any]: `${(v ?? 0) * 10}%`, opacity: v == null ? 0.5 : 1 }}
        onChange={(e) => set(Number(e.target.value))}
        onPointerDown={() => { if (v == null) set(5); }}
      />
      <div className="ticks">
        {Array.from({ length: 11 }, (_, i) => (
          <button key={i} type="button" onClick={() => set(i)}>{i}</button>
        ))}
      </div>
    </div>
  );
}

export function CriterionSlider({ name, value, onChange, neutral, step = 0.5 }: { name: string; value?: number; onChange: (v: number | null) => void; neutral?: boolean; step?: number }) {
  return (
    <div className="crit">
      <div className="name">
        {name}
        {neutral && <span className="sub">（低い⇄高い・質とは別）</span>}
      </div>
      <div className="row">
        <span className={`val ${value == null ? 'none' : ''}`}>{value == null ? '未' : value.toFixed(step < 1 ? 1 : 0)}</span>
        {value != null && <button className="icon-btn" type="button" onClick={() => onChange(null)} aria-label="クリア">×</button>}
      </div>
      <input
        type="range" min={0} max={10} step={step} value={value ?? 5}
        style={{ ['--p' as any]: `${(value ?? 0) * 10}%`, opacity: value == null ? 0.45 : 1 }}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => { if (value == null) onChange(5); }}
      />
    </div>
  );
}

// ---------- シート（モーダル）
export function Sheet({ open, onClose, title, children, actions }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode; actions?: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="grab hide-lg" />
        {(title || actions) && (
          <div className="sheet-head">
            <h2>{title}</h2>
            {actions}
            <button className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

// ---------- トースト
const ToastCtx = createContext<(msg: string) => void>(() => {});
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout>>();
  const show = useCallback((m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(null), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- Markdown入力（下書き→保存はデバウンスで自動）
export function MdField({ label, value, onSave, placeholder, rows = 4, big }: { label: string; value?: string; onSave: (v: string) => void; placeholder?: string; rows?: number; big?: boolean }) {
  const [v, setV] = useState(value || '');
  const [preview, setPreview] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const ref = useRef<HTMLTextAreaElement>(null);
  const dirty = useRef(false);
  useEffect(() => { if (!dirty.current) setV(value || ''); }, [value]);
  const commit = (nv: string) => {
    dirty.current = true;
    setV(nv);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { onSave(nv); dirty.current = false; }, 600);
  };
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); if (dirty.current) onSave(ref.current?.value ?? v); } }, []); // eslint-disable-line
  const wrap = (before: string, after = '') => {
    const el = ref.current;
    if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd;
    const nv = v.slice(0, s) + before + v.slice(s, e) + after + v.slice(e);
    commit(nv);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + before.length, e + before.length); });
  };
  return (
    <label className="field md-edit">
      <span className="row" style={{ justifyContent: 'space-between' }}>
        <span style={{ color: big ? 'var(--accent)' : undefined }}>{label}</span>
        <span className="row" style={{ gap: 4 }}>
          {!preview && (
            <span className="toolbar" style={{ margin: 0 }}>
              <button type="button" onClick={(e) => { e.preventDefault(); wrap('- '); }}>・箇条</button>
              <button type="button" onClick={(e) => { e.preventDefault(); wrap('**', '**'); }}>太字</button>
              <button type="button" onClick={(e) => { e.preventDefault(); wrap('> '); }}>引用</button>
            </span>
          )}
          <button type="button" className="btn sm ghost" onClick={(e) => { e.preventDefault(); setPreview(!preview); }}>{preview ? '編集' : 'プレビュー'}</button>
        </span>
      </span>
      {preview ? (
        <div className="muted-box" style={{ minHeight: 60 }}>{v ? <Markdown text={v} /> : <span className="faint">（未入力）</span>}</div>
      ) : (
        <textarea ref={ref} value={v} rows={big ? rows + 3 : rows} placeholder={placeholder} onChange={(e) => commit(e.target.value)} onBlur={() => { if (dirty.current) { if (timer.current) clearTimeout(timer.current); onSave(v); dirty.current = false; } }} />
      )}
    </label>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Lightbox({ src, onClose }: { src: string | null; onClose: () => void }) {
  if (!src) return null;
  return (
    <div className="lightbox" onClick={onClose}>
      <img src={src} alt="" />
    </div>
  );
}

export function useObjectUrl(blob?: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob || !blob.size) { setUrl(null); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function confirmAsync(msg: string) {
  return Promise.resolve(window.confirm(msg));
}
