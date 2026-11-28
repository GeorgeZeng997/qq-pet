import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function copyRuffleAssets(): Plugin {
  const sync = () => {
    const srcDir = path.resolve(__dirname, 'node_modules/@ruffle-rs/ruffle');
    const outDir = path.resolve(__dirname, 'public/ruffle');
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(outDir, { recursive: true });
    for (const file of fs.readdirSync(srcDir)) {
      if (file.endsWith('.wasm') || file === 'ruffle.js') {
        const src = path.join(srcDir, file);
        const dest = path.join(outDir, file);
        if (!fs.existsSync(dest) || fs.statSync(src).mtimeMs > fs.statSync(dest).mtimeMs) {
          fs.copyFileSync(src, dest);
        }
      }
    }
  };

  return {
    name: 'copy-ruffle-assets',
    buildStart() {
      sync();
    },
    configureServer() {
      sync();
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), copyRuffleAssets()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
