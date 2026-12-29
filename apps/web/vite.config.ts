import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const apiProxyTarget = process.env['VITE_API_PROXY_TARGET'] ?? 'http://127.0.0.1:3000';

const sharedProxyConfig = {
  '/v1': {
    target: apiProxyTarget,
    changeOrigin: true,
  },
  '/health': {
    target: apiProxyTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  resolve: {
    alias: {
      '@exit-pass/shared': path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../packages/shared/src/index.ts',
      ),
    },
  },
  server: {
    host: true,
    allowedHosts: ['.trycloudflare.com', 'localhost', '127.0.0.1'],
    proxy: sharedProxyConfig,
  },
  preview: {
    host: true,
    allowedHosts: ['.trycloudflare.com', 'localhost', '127.0.0.1'],
    proxy: sharedProxyConfig,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Exit_Pass',
        short_name: 'Exit_Pass',
        description: 'Ethiopian National Exit Exam Practice & Offline Study',
        display: 'standalone',
        theme_color: '#0F5C4D',
        background_color: '#F8F9FA',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg}'],
        globIgnores: [
          '**/{About,Admin,Checkout,CheckoutStatus,DeleteAccount,Help,Legal,Onboarding,Readiness}Page-*',
        ],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/v1\//, /^\/health$/, /^\/\.well-known\//],
        runtimeCaching: [
          {
            urlPattern: /\.(?:js|css|woff2?)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'exit-pass-deferred-assets-v1',
              expiration: {
                maxEntries: 48,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    manifest: true,
    chunkSizeWarningLimit: 250,
  },
});
