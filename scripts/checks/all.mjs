#!/usr/bin/env node
/** 全量判定入口：任一 FAIL 即整体 FAIL（fail-closed） */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const checks = ['c1-data-hygiene.mjs', 'c2-index-integrity.mjs', 'c3-compliance-signal.mjs'];
let failed = 0;
for (const c of checks) {
  console.log(`\n─── ${c} ───`);
  const r = spawnSync('node', [join(__dirname, c)], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
console.log(`\n${failed === 0 ? '✅ 全部判定通过' : `❌ ${failed} 项判定失败`}`);
process.exit(failed === 0 ? 0 : 1);
