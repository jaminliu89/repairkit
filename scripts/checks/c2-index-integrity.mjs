#!/usr/bin/env node
/**
 * C2 · 索引完整性（防上游静默损坏）
 *
 * 判据（fail-closed）：
 *   1. 唯一记录 ≥ 50,000
 *   2. 解析率 ≥ 99%
 *   3. 任务类型 ≥ 15,000
 *   4. 分布合理性：电池更换必须是 Top 任务之一（真实世界分布锚点）
 *   5. 幂等性：重跑产出条数一致（由 sync 脚本保证，此处校验元信息）
 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');
const p = join(ROOT, 'data', 'index.zh.json');

let failed = 0;
const fail = (m) => {
  console.error(`❌ ${m}`);
  failed++;
};
const ok = (m) => console.log(`✅ ${m}`);

if (!existsSync(p)) {
  console.error('❌ 索引不存在，先跑 npm run sync');
  process.exit(1);
}
const idx = JSON.parse(readFileSync(p, 'utf8'));
const c = idx.counts;

c.unique >= 50_000 ? ok(`唯一记录 ${c.unique} ≥ 50,000`) : fail(`记录数 ${c.unique} < 50,000`);
c.parseRate >= 99 ? ok(`解析率 ${c.parseRate}% ≥ 99%`) : fail(`解析率 ${c.parseRate}% < 99%`);
c.uniqueTasks >= 15_000
  ? ok(`任务类型 ${c.uniqueTasks} ≥ 15,000`)
  : fail(`任务类型 ${c.uniqueTasks} < 15,000`);

// 分布锚点：真实世界维修需求以电池/屏幕/主板为主。若这些消失，说明上游结构变了。
const top = idx.tasks.slice(0, 20).map(([t]) => t);
const anchors = ['电池更换', '屏幕更换', '主板更换'];
const missing = anchors.filter((a) => !top.includes(a));
missing.length === 0
  ? ok(`分布锚点在 Top20（${anchors.join('/')}）`)
  : fail(`分布锚点缺失: ${missing.join(',')} —— 上游结构疑似变更`);

// kind 覆盖
const k = c.byKind || {};
k.guide > 50_000 ? ok(`guide ${k.guide}`) : fail(`guide 数异常: ${k.guide}`);
k.teardown > 1000 ? ok(`teardown ${k.teardown}`) : fail(`teardown 数异常: ${k.teardown}`);

// 溯源
idx.sourceHashes?.length === 3
  ? ok(`源哈希 3 个（${idx.sourceHashes.join(' ')}）`)
  : fail('源哈希缺失');

// 含设备名比例（中文 slug 无空格时 device 为空，属正常）
const ratio = (c.withDevice / c.unique) * 100;
ratio > 85
  ? ok(`含设备名 ${ratio.toFixed(1)}% > 85%`)
  : fail(`含设备名比例 ${ratio.toFixed(1)}% 过低`);

if (failed) {
  console.error(`\n❌ C2 FAIL — ${failed} 项`);
  process.exit(1);
}
console.log('\n✅ C2 PASS — 索引完整');
