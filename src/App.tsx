import { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useData } from './lib/store';
import { getSyncConfig, isDirty, syncNow } from './lib/sync';
import { Sheet, useToast } from './components/ui';
import Home from './pages/Home';
import Library from './pages/Library';
import WorkDetail from './pages/WorkDetail';
import QuickRecord from './pages/QuickRecord';
import CalendarPage from './pages/Calendar';
import Rankings from './pages/Rankings';
import Notes from './pages/Notes';
import Stats from './pages/Stats';
import DataPage from './pages/DataPage';
import Settings from './pages/Settings';
import WorkEdit from './pages/WorkEdit';
import Candidates from './pages/Candidates';

const MORE = [
  ['/calendar', '📅', 'カレンダー'],
  ['/notes', '💡', '制作ノート'],
  ['/stats', '📊', '統計'],
  ['/data', '💾', 'データ管理・同期'],
  ['/settings', '⚙️', '設定'],
] as const;

export default function App() {
  const { ready } = useData();
  const [more, setMore] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const toast = useToast();
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW();

  useEffect(() => { window.scrollTo(0, 0); setMore(false); }, [loc.pathname]);

  // 自動同期：起動時・オンライン復帰時・画面復帰時・5分ごと（変更がある場合）
  useEffect(() => {
    let alive = true;
    const run = async (force = false) => {
      const cfg = await getSyncConfig();
      if (!alive || !cfg.auto || !cfg.token || !navigator.onLine) return;
      if (!force && !isDirty()) return;
      try { await syncNow(); } catch (e) { console.warn('auto sync failed', e); }
    };
    run(true);
    const onVis = () => document.visibilityState === 'visible' && run(true);
    const onHide = () => document.visibilityState === 'hidden' && run(false);
    const online = () => run(true);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('visibilitychange', onHide);
    const t = setInterval(() => run(false), 5 * 60 * 1000);
    return () => { alive = false; clearInterval(t); window.removeEventListener('online', online); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('visibilitychange', onHide); };
  }, []);

  return (
    <div className="app">
      <nav className="nav">
        <div className="brand">NAZO<b>LOG</b></div>
        <NavLink to="/" end><span className="ico">⌂</span>ホーム</NavLink>
        <NavLink to="/library"><span className="ico">▦</span>ライブラリ</NavLink>
        <button className="fab" onClick={() => nav('/quick')} aria-label="クイック記録">
          <span className="plus">＋</span>
          <span className="lbl">記録</span>
        </button>
        <NavLink to="/rankings"><span className="ico">♛</span>ランキング</NavLink>
        {MORE.map(([to, ico, label]) => (
          <NavLink key={to} to={to} className="desk-only"><span className="ico">{ico}</span>{label}</NavLink>
        ))}
        <button className="more-only" onClick={() => setMore(true)}><span className="ico">☰</span>その他</button>
      </nav>
      <main className="main">
        {needRefresh && (
          <div className="banner" style={{ marginBottom: 12 }}>
            <span className="grow">新しいバージョンがあります</span>
            <button className="btn sm primary" onClick={() => updateServiceWorker(true)}>更新</button>
          </div>
        )}
        {!ready ? (
          <div className="empty">読み込み中…</div>
        ) : (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/library" element={<Library />} />
            <Route path="/work/:id" element={<WorkDetail />} />
            <Route path="/work/:id/edit" element={<WorkEdit />} />
            <Route path="/new" element={<WorkEdit />} />
            <Route path="/quick" element={<QuickRecord />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/rankings" element={<Rankings />} />
            <Route path="/notes" element={<Notes />} />
            <Route path="/stats" element={<Stats />} />
            <Route path="/data" element={<DataPage />} />
            <Route path="/candidates" element={<Candidates />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<div className="empty">ページが見つかりません <button className="btn sm" onClick={() => nav('/')}>ホームへ</button></div>} />
          </Routes>
        )}
      </main>
      <Sheet open={more} onClose={() => setMore(false)} title="メニュー">
        <div className="list">
          {MORE.map(([to, ico, label]) => (
            <button key={to} className="btn block" style={{ justifyContent: 'flex-start', height: 50 }} onClick={() => nav(to)}>
              <span style={{ width: 24 }}>{ico}</span>
              {label}
            </button>
          ))}
          <button className="btn block" style={{ justifyContent: 'flex-start', height: 50 }} onClick={() => nav('/new')}>
            <span style={{ width: 24 }}>✚</span>公演を手動で追加
          </button>
          <button className="btn block ghost" onClick={() => { const cur = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = cur; localStorage.setItem('nazolog.theme', cur); toast(cur === 'light' ? 'ライトモード' : 'ダークモード'); }}>
            ◐ ライト／ダーク切替
          </button>
        </div>
      </Sheet>
    </div>
  );
}
