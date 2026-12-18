// P0-03 / NFR-002: fail CI if the gzipped initial route exceeds 250 KB.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { extname, join } from 'node:path';

const DIST = new URL('../apps/web/dist/', import.meta.url).pathname;
const BUDGET_BYTES = 250 * 1024;
const manifestPath = join(DIST, '.vite/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const entryKey = 'index.html';
const visitedEntries = new Set();
const shellFiles = new Set([entryKey]);

function collectInitialEntry(key) {
  if (visitedEntries.has(key)) return;
  visitedEntries.add(key);

  const entry = manifest[key];
  if (entry === undefined) {
    throw new Error(`Build manifest is missing "${key}"`);
  }

  shellFiles.add(entry.file);
  for (const cssFile of entry.css ?? []) {
    shellFiles.add(cssFile);
  }
  for (const asset of entry.assets ?? []) {
    if (/^assets\/inter-latin-[^/]+\.woff2$/.test(asset)) {
      shellFiles.add(asset);
    }
  }
  for (const importedEntry of entry.imports ?? []) {
    collectInitialEntry(importedEntry);
  }
}

if (manifest[entryKey]?.isEntry !== true) {
  throw new Error(`Build manifest does not mark "${entryKey}" as the application entry`);
}
collectInitialEntry(entryKey);
for (const dynamicImport of manifest[entryKey].dynamicImports ?? []) {
  if (dynamicImport.includes('workbox-window')) {
    collectInitialEntry(dynamicImport);
  }
}

let total = 0;
for (const file of shellFiles) {
  if (!['.html', '.js', '.css', '.woff2'].includes(extname(file))) continue;
  const gz = gzipSync(readFileSync(join(DIST, file))).length;
  total += gz;
  console.log(`${gz.toString().padStart(8)} B  ${file}`);
}
console.log(`TOTAL gzipped initial route: ${(total / 1024).toFixed(2)} KB (budget 250 KB)`);
if (total > BUDGET_BYTES) {
  console.error('FAIL: initial route exceeds NFR-002 budget');
  process.exit(1);
}
console.log('PASS');
