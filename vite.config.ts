import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // The app decides when to restart (src/pwa.ts), so an update never wipes unsaved numbers
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: "Aunty's Tiffin Ledger",
        short_name: 'Tiffin Ledger',
        description: 'Tiffin meals, bills and payments for each room. Works without internet.',
        lang: 'gu',
        dir: 'ltr',
        categories: ['food', 'finance', 'business'],
        theme_color: '#a8431f',
        background_color: '#fff8ee',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        screenshots: [
          {
            src: 'screenshot-today.png',
            sizes: '750x1624',
            type: 'image/png',
            form_factor: 'narrow',
            label: "Today's meals for every room",
          },
          {
            src: 'screenshot-wide.png',
            sizes: '1280x800',
            type: 'image/png',
            form_factor: 'wide',
            label: "Today's meals for every room",
          },
        ],
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Screenshots are only shown while installing; push-sw.js is part of the worker itself
        globIgnores: ['**/screenshot-*.png', 'push-sw.js'],
        importScripts: ['push-sw.js'],
        // API answers are private and must always be fresh, so they are never cached
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest,woff2}'],
      },
    }),
  ],
});
