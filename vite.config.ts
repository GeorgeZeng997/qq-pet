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
    const srcFiles = fs
      .readdirSync(srcDir)
      .filter((file) => file.endsWith('.wasm') || file === 'ruffle.js');
    const expected = new Set(srcFiles);
    for (const existing of fs.readdirSync(outDir)) {
      if ((existing.endsWith('.wasm') || existing === 'ruffle.js') && !expected.has(existing)) {
        fs.unlinkSync(path.join(outDir, existing));
      }
    }
    for (const file of srcFiles) {
      const src = path.join(srcDir, file);
      const dest = path.join(outDir, file);
      if (!fs.existsSync(dest) || fs.statSync(src).mtimeMs > fs.statSync(dest).mtimeMs) {
        fs.copyFileSync(src, dest);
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

function injectProductionCsp(): Plugin {
  const metaCsp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${metaCsp}" />`
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), copyRuffleAssets(), injectProductionCsp()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
