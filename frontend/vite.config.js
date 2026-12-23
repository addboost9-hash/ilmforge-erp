import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { PUBLIC_PAGES } from './src/utils/seoPages.js';

// The desktop app (VITE_DESKTOP=1) is served by the server on the school's own
// computer and needs no service worker: it is never offline from itself.
const DESKTOP = process.env.VITE_DESKTOP === '1';
const SITE_URL = (process.env.VITE_SITE_URL || 'https://ilmforge-erp.vercel.app').replace(/\/$/, '');

/* Each public page (Register, Sign in) gets its own copy of index.html with
   its own title, description and address. A link to /register shared on
   WhatsApp showed the home page's title and text: link previews and some
   crawlers read the HTML without running the app. The app itself is the
   same file, and still sets them as it opens (src/utils/seo.js). */
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function publicPageCopies() {
  return {
    name: 'ilmforge-public-page-copies',
    apply: 'build',
    writeBundle(options) {
      const dir = options.dir;
      const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
      const set = (out, re, value) => {
        if (!re.test(out)) throw new Error(`public page copies: ${re} not found in index.html`);
        return out.replace(re, (_, a, b) => `${a}${value}${b}`);
      };
      for (const [route, page] of Object.entries(PUBLIC_PAGES)) {
        if (route === '/') continue;
        const title = attr(page.title);
        const desc = attr(page.description);
        let out = html;
        out = set(out, /(<title>)[^<]*(<\/title>)/, title);
        out = set(out, /(<meta name="description" content=")[^"]*(")/, desc);
        out = set(out, /(<meta property="og:title" content=")[^"]*(")/, title);
        out = set(out, /(<meta property="og:description" content=")[^"]*(")/, desc);
        out = set(out, /(<meta property="og:url" content=")[^"]*(")/, `${SITE_URL}${route}`);
        out = set(out, /(<meta name="twitter:title" content=")[^"]*(")/, title);
        out = set(out, /(<meta name="twitter:description" content=")[^"]*(")/, desc);
        out = set(out, /(<noscript>\s*<h1>)[^<]*(<\/h1>)/, title);
        out = out.replace(/\s*<\/head>/, `\n    <link rel="canonical" href="${SITE_URL}${route}" />\n  </head>`);
        fs.mkdirSync(path.join(dir, route.slice(1)), { recursive: true });
        fs.writeFileSync(path.join(dir, route.slice(1), 'index.html'), out);
      }
    },
  };
}

export default defineConfig({
  plugins: [
    react({
      // Fast refresh in dev
      fastRefresh: true,
    }),

    !DESKTOP && publicPageCopies(),

    /* ─── Progressive Web App (PWA) ─────────────────────────
       Install prompt on mobile/desktop + offline caching
    ─────────────────────────────────────────────────────── */
    !DESKTOP && VitePWA({
      registerType: 'autoUpdate',        // auto-update SW when new version deployed
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'icons/*.png'],
      injectRegister: 'auto',
      workbox: {
        // Pre-cache the app shell
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Face recognition (1.3 MB) is loaded only by the face attendance
        // page: not pre-downloaded by every phone that opens IlmForge.
        // The Excel library (0.9 MB) is only for imports and exports.
        // The manifest's store screenshots are only for the install sheet.
        globIgnores: ['**/vendor-face-*.js', '**/exceljs*.js', '**/screenshots/**'],
        // A link to a downloadable file (the Excel import template, a PDF)
        // must reach the file, not be answered with the app shell.
        navigateFallbackDenylist: [/^\/api\//, /\.[a-z0-9]{2,5}$/i],
        // Skip waiting & claim clients immediately
        skipWaiting: true,
        clientsClaim: true,
        // Cache strategies
        runtimeCaching: [
          // One rule for every API call, whatever origin it is served from.
          //
          // This replaces three rules that were each wrong in a different way:
          //   - classes and dashboard were StaleWhileRevalidate (5 min / 1 min),
          //     so after adding or deleting a class or subject the refetch was
          //     answered from cache and the change did not appear;
          //   - the general API rule hardcoded a single host, so it silently
          //     stopped matching whenever the API moved. Matching on the path
          //     instead keeps it correct regardless of which host serves it.
          //
          // Matching on the /api/v1/ path works for a same-origin deployment
          // and for a separate API host. NetworkFirst means a reachable server
          // always wins; the cache is only an offline fallback.
          {
            urlPattern: ({ url }) => url.pathname.startsWith('/api/v1/'),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'api-cache',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 100, maxAgeSeconds: 24 * 60 * 60 },
            },
          },
          {
            // Face recognition: its library and models (about 7 MB), once
            // downloaded kept on the phone, so the kiosk starts offline too.
            urlPattern: ({ url }) => url.pathname.startsWith('/models/face/') || /\/vendor-face-[^/]+\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'face-models',
              expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
          {
            // Cache static assets (fonts, images)
            urlPattern: /\.(png|jpg|jpeg|svg|gif|webp|ico|woff2?)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'static-assets',
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 30 * 24 * 60 * 60,  // 30 days
              },
            },
          },
          {
            // Cache Google Fonts
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 20, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
        ],
      },

      /* ─── Web App Manifest ─── */
      manifest: {
        name: 'IlmForge School ERP',
        short_name: 'IlmForge',
        description: 'Pakistan ka #1 School Management System — Ilm Ko Asaan Banaye',
        theme_color: '#1B2F6E',
        background_color: '#ffffff',
        display: 'standalone',          // full-screen, no browser UI
        orientation: 'portrait-primary',
        scope: '/',
        start_url: '/dashboard',         // open dashboard directly
        // The app's words are English (with Urdu names in it): 'ur' told
        // phones to treat it as an Urdu app.
        lang: 'en',
        dir: 'ltr',
        categories: ['education', 'productivity', 'business'],
        icons: [
          {
            src: '/icons/icon-72x72.png',
            sizes: '72x72',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-96x96.png',
            sizes: '96x96',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-128x128.png',
            sizes: '128x128',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-144x144.png',
            sizes: '144x144',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-152x152.png',
            sizes: '152x152',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-384x384.png',
            sizes: '384x384',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          // Android crops these to its own shape: navy to the edges, the
          // mark inside the middle 80%.
          {
            src: '/icons/maskable-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/icons/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Dashboard',
            short_name: 'Dashboard',
            description: 'Open school dashboard',
            url: '/dashboard',
            icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }],
          },
          {
            name: 'Mark Attendance',
            short_name: 'Attendance',
            description: 'Mark daily attendance',
            url: '/attendance',
            icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }],
          },
          {
            name: 'Collect Fee',
            short_name: 'Fees',
            description: 'Collect student fees',
            url: '/hub/fees',
            icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }],
          },
          {
            name: 'Admit Student',
            short_name: 'Admission',
            description: 'Admit new student',
            url: '/admissions/wizard',
            icons: [{ src: '/icons/icon-96x96.png', sizes: '96x96' }],
          },
        ],
        // Taken from the demo school (fictional data). These files were
        // missing, so the install sheet had nothing to show.
        screenshots: [
          {
            src: '/screenshots/dashboard.png',
            sizes: '1280x720',
            type: 'image/png',
            label: 'School dashboard: students, attendance and fees at a glance',
            form_factor: 'wide',
          },
          {
            src: '/screenshots/mobile.png',
            sizes: '390x844',
            type: 'image/png',
            label: 'Student portal on a phone',
            form_factor: 'narrow',
          },
        ],
      },

      devOptions: {
        enabled: false,  // disable in dev to avoid caching issues
      },
    }),
  ].filter(Boolean),

  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: process.env.VITE_API_URL
          ? process.env.VITE_API_URL.replace('/api/v1', '')
          : 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },

  build: {
    outDir: 'dist',
    target: 'esnext',               // emit modern JS, smaller output
    minify: 'esbuild',              // faster than terser
    sourcemap: false,               // no sourcemaps in prod = smaller files
    chunkSizeWarningLimit: 1000,    // raise warning threshold to 1 MB
    rollupOptions: {
      output: {
        // Pages are not grouped: each page is its own file, downloaded the
        // first time it is opened (App.jsx, lazyPage). Grouping them by
        // folder made the first visit download every page of the app.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('@vladmandic/face-api')) return 'vendor-face';
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) return 'vendor-react';
          if (id.includes('@tanstack/react-query')) return 'vendor-query';
          if (id.includes('recharts')) return 'vendor-charts';
          if (id.includes('lucide-react') || id.includes('react-hot-toast')) return 'vendor-ui';
          if (id.includes('axios') || id.includes('date-fns')) return 'vendor-utils';
          return;
        },
      },
    },
  },

  optimizeDeps: {
    include: ['react', 'react-dom', '@tanstack/react-query', 'axios'],
  },
});
