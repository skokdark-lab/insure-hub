import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const releaseNotesPath = path.resolve(__dirname, 'src/releaseNotes.json');
const releaseNotes = JSON.parse(fs.readFileSync(releaseNotesPath, 'utf8')) as {
  version: string;
  summary: string;
  highlights: string[];
};

const shortSha = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7);
const buildMeta = {
  version: releaseNotes.version,
  buildId: `${releaseNotes.version}-${shortSha || Date.now()}`,
  builtAt: new Date().toISOString(),
  summary: releaseNotes.summary,
  highlights: releaseNotes.highlights
};

function emitVersionJson(): Plugin {
  const payload = JSON.stringify(buildMeta, null, 2);
  return {
    name: 'insure-hub-emit-version-json',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload
      });
    },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.end(payload);
      });
    }
  };
}

export default defineConfig({
  define: {
    __APP_BUILD__: JSON.stringify(buildMeta)
  },
  plugins: [
    react(),
    emitVersionJson(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.jpg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'ตอบโจทย์ประกันภัย (INSURE-HUB)',
        short_name: 'ตอบโจทย์ประกันภัย',
        description: 'ระบบบริหารงานประกันภัยรถยนต์ พ.ร.บ. และอัคคีภัย ซิงค์คลาวด์ส่วนตัว',
        theme_color: '#FFE14D',
        background_color: '#FFFDF5',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['**/version.json'],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          }
        ]
      }
    })
  ]
});
