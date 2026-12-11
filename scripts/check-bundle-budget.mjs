// P0-03 / NFR-002: fail CI if the gzipped initial shell exceeds 250 KB.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, extname } from 'node:path';

const DIST = new URL('../apps/web/dist/', import.meta.url).pathname;
const BUDGET_BYTES = 250 * 1024;

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const shellFiles = walk(DIST).filter((f) => ['.html', '.js', '.css'].includes(extname(f)));
let total = 0;
for (const f of shellFiles) {
  const gz = gzipSync(readFileSync(f)).length;
  total += gz;
  console.log(`${gz.toString().padStart(8)} B  ${f.replace(DIST, '')}`);
}
console.log(`TOTAL gzipped shell: ${(total / 1024).toFixed(2)} KB (budget 250 KB)`);
if (total > BUDGET_BYTES) {
  console.error('FAIL: initial shell exceeds NFR-002 budget');
  process.exit(1);
}
console.log('PASS');
