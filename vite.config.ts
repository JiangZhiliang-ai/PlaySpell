import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BRAND_MARK_URL } from './src/shared/brandMark';
import { BRAND } from './src/shared/brand';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'brand-window-title',
      transformIndexHtml: (html) => html
        .replace('%BRAND_WINDOW_TITLE%', () => BRAND.windowTitle)
        .replace('%BRAND_ICON%', () => BRAND_MARK_URL),
    },
  ],
  root: 'src/renderer',
  base: './',
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
  },
});
