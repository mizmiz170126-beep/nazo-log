import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { DataProvider } from './lib/store';
import { ToastProvider } from './components/ui';
import { installDirtyTracking } from './lib/sync';
import './styles.css';

// 端末のストレージを「永続」扱いにしてもらい、ブラウザによる自動削除を防ぐ
navigator.storage?.persist?.().catch(() => {});
installDirtyTracking();
// 旧バージョンの KV 画像キャッシュ（読み込みに失敗した画像も長期間残す設定だった）を捨てる。個人データ（IndexedDB）には触れない
try { void caches?.delete('kv-images'); } catch { /* 非対応環境 */ }

const theme = localStorage.getItem('nazolog.theme');
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
else if (window.matchMedia('(prefers-color-scheme: light)').matches) document.documentElement.dataset.theme = 'light';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ToastProvider>
        <DataProvider>
          <App />
        </DataProvider>
      </ToastProvider>
    </HashRouter>
  </React.StrictMode>,
);
