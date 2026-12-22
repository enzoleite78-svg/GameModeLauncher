import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import lightTheme from './scripts/light-theme.mjs';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  css: { postcss: { plugins: [lightTheme()] } },
  plugins: [react(), {
    name: 'csp-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        .replace("connect-src 'self'", "connect-src 'self' ws://localhost:5173");
    },
  }],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
