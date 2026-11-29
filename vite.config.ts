import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// GitHub Pages のサブパス配信時は BASE_PATH=/リポジトリ名/ を指定（.github/workflows/deploy.yml 参照）
const base = process.env.BASE_PATH || './';

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: 'NAZO LOG',
        short_name: 'NAZO LOG',
        description: '謎解き公演の記録・レビュー・制作ノート',
        lang: 'ja',
        theme_color: '#0f1115',
        background_color: '#0f1115',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/catalog/catalog.json') || url.pathname.endsWith('/catalog/candidates.json'),
            handler: 'NetworkFirst',
            options: { cacheName: 'catalog', networkTimeoutSeconds: 4 },
          },
          {
            // CORS で取得できた画像のうち成功（200）したものだけを保存する。
            // 以前の設定は「不透明な応答（成功か失敗か判別できない）」も半年間保存しており、一度読み込みに失敗した画像が直らなかった
            urlPattern: ({ request, sameOrigin }) => !sameOrigin && request.destination === 'image' && request.mode === 'cors',
            handler: 'CacheFirst',
            options: { cacheName: 'kv-images-v2', expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 90, purgeOnQuotaError: true }, cacheableResponse: { statuses: [200] } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
} as any);
