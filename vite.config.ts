import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/chico-ai/',
  plugins: [
    react(),
    VitePWA({
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'],
      manifest: {
        background_color: '#FFFFFF',
        description:
          'Todos os comércios de Francisco Dumont/MG num só lugar — peça, agende serviços e acompanhe a entrega em tempo real.',
        display: 'standalone',
        icons: [
          {
            purpose: 'any',
            sizes: '192x192',
            src: 'icons/icon-192.png',
            type: 'image/png',
          },
          {
            purpose: 'any',
            sizes: '512x512',
            src: 'icons/icon-512.png',
            type: 'image/png',
          },
          {
            purpose: 'maskable',
            sizes: '512x512',
            src: 'icons/maskable-512.png',
            type: 'image/png',
          },
        ],
        lang: 'pt-BR',
        name: 'Chico Aí — Comércio de Francisco Dumont',
        short_name: 'Chico Aí',
        start_url: '/chico-ai/',
        theme_color: '#007BC1',
      },
      registerType: 'autoUpdate',
      workbox: {
        // O app shell fica em cache na primeira visita (abre rápido como
        // app instalado). Os DADOS não ficam em cache: o app é online e
        // sempre lê do Supabase — sem modo offline, sem fallback local.
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Sem navegação offline para rotas desconhecidas: o app é uma SPA
        // com hash routing, então o index.html cobre todas as telas.
        navigateFallback: 'index.html',
        // Handler de Web Push (public/push-sw.js): mostra a notificação
        // quando um push chega, mesmo com o app fechado.
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['src/lib/**/*.ts', 'src/api/validation.ts'],
      // Ratchet medido na elevação de 18/12/2026 (piso A82): piso
      // logo abaixo do medido — só sobe, nunca desce. Meta registrada
      // em docs/MATRIZ-TESTES.md: linhas/funções >= 90, branches >= 85.
      thresholds: { lines: 89, functions: 90, branches: 75, statements: 85 },
    },
  },
});
