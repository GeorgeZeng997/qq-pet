'use strict';

const fs = require('node:fs');
const path = require('node:path');

const srcDir = path.join(__dirname, '..', 'node_modules', '@ruffle-rs', 'ruffle');
const destDir = path.join(__dirname, '..', 'public', 'ruffle');

if (!fs.existsSync(srcDir)) {
  console.error('[copy-ruffle] Source directory not found:', srcDir);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });

const files = fs
  .readdirSync(srcDir)
  .filter((name) => name === 'ruffle.js' || name.endsWith('.wasm'));

const expected = new Set(files);
for (const existing of fs.readdirSync(destDir)) {
  if ((existing === 'ruffle.js' || existing.endsWith('.wasm')) && !expected.has(existing)) {
    fs.unlinkSync(path.join(destDir, existing));
  }
}

for (const name of files) {
  const src = path.join(srcDir, name);
  const dest = path.join(destDir, name);
  fs.copyFileSync(src, dest);
}

console.log(`[copy-ruffle] Synced ${files.length} runtime files to public/ruffle`);
