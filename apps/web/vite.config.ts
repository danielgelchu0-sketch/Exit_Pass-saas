import { defineConfig } from 'vite';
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
      registerType: 'prompt',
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
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/v1\//, /^\/health$/, /^\/\.well-known\//],
        runtimeCaching: [],
      },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 250,
  },
});
