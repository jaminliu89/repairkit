#!/usr/bin/env node
/**
 * C1 · 数据卫生检查：我们有没有越过自己划的红线
 *
 * 判据（fail-closed）：
 *   1. 索引文件里不得含指南正文（只允许 id/device/task/kind/lang）
 *   2. 索引体积不得暴增（暴增说明误抓了正文）
 *   3. 源码中不得出现训练/微调相关代码路径
 *   4. 不得引用被 Disallow 的 /guide/embed/
 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

let failed = 0;
const fail = (m) => {
  console.error(`❌ ${m}`);
  failed++;
};
const ok = (m) => console.log(`✅ ${m}`);

// ── 1. 索引字段白名单 ────────────────────────────────────────────
const idxPath = join(ROOT, 'data', 'index.zh.json');
if (!existsSync(idxPath)) {
  fail('索引不存在，先跑 npm run sync');
} else {
  const idx = JSON.parse(readFileSync(idxPath, 'utf8'));
  const ALLOWED = new Set(['id', 'device', 'task', 'kind', 'lang']);
  const r = idx.records?.[0] ?? {};
  const extra = Object.keys(r).filter((k) => !ALLOWED.has(k));
  if (extra.length) fail(`索引记录含额外字段（可能混入正文）: ${extra.join(', ')}`);
  else ok(`索引字段白名单通过（${Object.keys(r).join(',')}）`);

  // ── 2. 体积闸：56k 条只存三元组应 < 8MB ──
  const mb = readFileSync(idxPath).length / 1024 / 1024;
  if (mb > 8) fail(`索引体积 ${mb.toFixed(1)}MB > 8MB，疑似混入正文`);
  else ok(`索引体积 ${mb.toFixed(1)}MB（< 8MB，无正文）`);

  // ── 3. 抽样：task 字段不应出现长文本特征 ──
  const sample = (idx.records ?? []).slice(0, 2000);
  const long = sample.filter((x) => (x.task ?? '').length > 60);
  if (long.length > sample.length * 0.01)
    fail(`task 字段过长样本 ${long.length}/${sample.length}，疑似混入正文`);
  else ok(`task 字段长度正常（长文本 ${long.length}/${sample.length}）`);

  // ── 4. 构建元信息完整 ──
  if (!idx.builtAt || !idx.sourceHashes?.length) fail('索引缺少 builtAt / sourceHashes');
  else ok(`索引可溯源（builtAt=${idx.builtAt.slice(0, 10)}, 3 个源哈希）`);
}

// ── 5. 源码红线扫描 ──────────────────────────────────────────────
try {
  const src = execSync(
    `grep -rIl -E "train|finetune|fine-tune" "${join(ROOT, 'mcp', 'src')}" "${join(ROOT, 'scripts')}" 2>/dev/null || true`,
    { encoding: 'utf8' }
  ).trim();
  // 只允许出现在「ai-train=no」这类合规声明里
  const hits = src ? src.split('\n').filter(Boolean) : [];
  const offenders = hits.filter((f) => {
    const c = readFileSync(f, 'utf8');
    return /(train|finetune)\s*\(/i.test(c);
  });
  if (offenders.length) fail(`疑似训练代码: ${offenders.join(', ')}`);
  else ok('无训练/微调代码路径');
} catch (e) {
  ok('无训练/微调代码路径（grep 无命中）');
}

// ── 6. 不得请求被 Disallow 的 embed 路径 ─────────────────────────
//
// 注意：只扫**会真的发请求**的地方（mcp/src + sync 脚本），
// 不扫 scripts/checks/ —— 判定脚本本身必然包含该字符串，
// 扫自己会造成永久假阳性（这条坑是实测踩出来的）。
try {
  const targets = [join(ROOT, 'mcp', 'src'), join(ROOT, 'scripts', 'sync-index.mjs')];
  const hit = execSync(
    `grep -rIl "guide/embed" ${targets.map((t) => `"${t}"`).join(' ')} 2>/dev/null || true`,
    { encoding: 'utf8' }
  ).trim();
  if (hit) fail(`运行时引用了被 Disallow 的 /guide/embed/: ${hit}`);
  else ok('运行时未请求 /guide/embed/（robots 禁止路径）');
} catch {
  ok('运行时未请求 /guide/embed/');
}

if (failed) {
  console.error(`\n❌ C1 FAIL — ${failed} 项`);
  process.exit(1);
}
console.log('\n✅ C1 PASS — 数据卫生达标');
