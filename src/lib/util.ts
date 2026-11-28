export function uid(len = 16): string {
  const a = new Uint8Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

export const todayISO = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export function isoOf(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoOf(new Date(y, m - 1, d + n));
}

export function fmtDate(iso?: string | null, withYear = true): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y) return iso;
  return withYear ? `${y}.${m}.${d ?? ''}`.replace(/\.$/, '') : `${m}/${d}`;
}

export function fmtPeriod(start?: string | null, end?: string | null, ongoing?: boolean): string {
  if (!start && !end) return ongoing ? '常設・期間未確認' : '期間未確認';
  if (start && !end) return `${fmtDate(start)} 〜${ongoing ? '（常設）' : ''}`;
  if (!start && end) return `〜 ${fmtDate(end)}`;
  if (start === end) return fmtDate(start);
  const sy = start!.slice(0, 4), ey = end!.slice(0, 4);
  return `${fmtDate(start)} 〜 ${sy === ey ? fmtDate(end).slice(5) : fmtDate(end)}`;
}

export type EventPhase = 'ended' | 'running' | 'upcoming' | 'unknown';
export function eventPhase(start?: string | null, end?: string | null, today = todayISO(), ongoing?: boolean): EventPhase {
  if (end && end < today) return 'ended';
  if (start && start > today) return 'upcoming';
  if ((start && start <= today) || ongoing) return 'running';
  if (end && end >= today) return 'running';
  return 'unknown';
}
export const PHASE_LABEL: Record<EventPhase, string> = { ended: '終了', running: '開催中', upcoming: '開催予定', unknown: '期間未確認' };

export function clamp(n: number, a: number, b: number) {
  return Math.min(b, Math.max(a, n));
}
export const round1 = (n: number) => Math.round(n * 10) / 10;

export function hashHue(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
}

export function debounce<T extends (...args: any[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...args: Parameters<T>) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const yen = (n?: number | null) => (n == null ? '' : '¥' + n.toLocaleString('ja-JP'));

export function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
