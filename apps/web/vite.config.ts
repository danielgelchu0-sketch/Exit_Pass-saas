import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Exit_Pass',
        short_name: 'Exit_Pass',
        display: 'standalone',
        theme_color: '#0F5C4D',
        background_color: '#F8F9FA',
        start_url: '/',
        icons: [],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,woff2}'] },
    }),
  ],
  build: {
    chunkSizeWarningLimit: 250,
  },
});
