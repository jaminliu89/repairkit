#!/usr/bin/env node
/**
 * RepairKit 索引构建器
 *
 * 从 iFixit 的公开 sitemap 构建本地检索索引，**不下载任何指南正文**。
 *
 * 合规依据（iFixit robots.txt，2026-12 实测）：
 *   Content-Signal: search=yes, ai-input=yes, ai-train=no
 *   - search=yes   → 允许建搜索索引并返回链接与短摘录  ✅ 本脚本
 *   - ai-input=yes → 允许 RAG 实时取内容喂给 AI        ✅ MCP 运行时
 *   - ai-train=no  → 禁止训练/微调                     ❌ 从不涉及
 *
 * 设计要点：
 *   1. 只保留「设备名 + 任务名 + guideid」，不存正文 → 体积小、无转载风险
 *   2. 幂等：重跑产出一致，记录源哈希与构建时间
 *   3. 断言条数阈值，跌破即 fail（防上游结构变更静默损坏）
 */

import { createHash } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

/** Dozuki 平台 sitemap（zh.ifixit.com/sitemap/* 均为 302 指向此 S3 桶） */
const SITEMAP_BASE = 'https://dozuki-sitemaps.s3.amazonaws.com/2';
const SHARDS = ['guide.xml', 'guide_2.xml', 'guide_3.xml'];
const MIN_RECORDS = 50_000; // 断言阈值：低于此视为上游损坏
const UA = 'repairkit/0.1 (index builder; https://github.com/jaminliu89/repairkit)';

/**
 * 解析单个 sitemap 分片。
 *
 * 坑（实测踩过）：iFixit 的 URL 用 `+` 表示空格（form encoding）。
 * 用 decodeURIComponent / unquote 会得到 "Dell+Inspiron+15-3531" 而匹配失败（实测 0/56046）。
 * 必须用 unquote_plus 语义。
 */
function parseShard(xml, lang) {
  const out = [];
  const skipped = [];
  const re = /<loc>([\s\S]*?)<\/loc>/g;
  let m;

  while ((m = re.exec(xml)) !== null) {
    const raw = m[1].trim();
    // 先还原 %XX，再把 + 还原成空格
    const url = decodeURIComponent(raw).replace(/\+/g, ' ');

    // iFixit 有三类内容，都是维修知识：
    //   Guide    = 维修/更换指南（主体）
    //   Teardown = 拆解报告（更细，常含芯片级信息）
    //   Answers  = 问答
    const m2 = url.match(/^https:\/\/zh\.ifixit\.com\/(Guide|Teardown|Answers)\/(.+)\/(\d+)$/);
    if (!m2) {
      skipped.push(raw);
      continue;
    }

    const kind = m2[1].toLowerCase();
    const slug = m2[2];
    const gid = Number(m2[3]);

    // slug 约定为 "<设备名> <任务名>"，但中文常无空格分隔
    // （例："初代iPod后盖更换"）—— 此时 device 留空，task 取整段，
    // 不能丢弃，否则会误杀大量有效中文指南。
    const cut = slug.lastIndexOf(' ');
    let device = '';
    let task = slug;
    if (cut > 0) {
      device = slug.slice(0, cut).trim();
      task = slug.slice(cut + 1).trim();
    }

    if (!task) {
      skipped.push(raw);
      continue;
    }

    out.push({ id: gid, device, task, kind, lang });
  }
  return { out, skipped };
}

async function fetchShard(shard, lang) {
  const url = `${SITEMAP_BASE}/${lang}/${shard}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return await res.text();
}

async function main() {
  const lang = process.argv[2] || 'zh';
  console.log(`[repairkit] 构建索引 lang=${lang}`);

  const all = [];
  const allSkipped = [];
  const sourceHashes = [];

  for (const shard of SHARDS) {
    process.stdout.write(`  ${shard} … `);
    const xml = await fetchShard(shard, lang);
    sourceHashes.push(createHash('sha256').update(xml).digest('hex').slice(0, 12));
    const { out, skipped } = parseShard(xml, lang);
    all.push(...out);
    allSkipped.push(...skipped);
    console.log(`${out.length} 条（跳过 ${skipped.length}）`);
  }

  // 去重（sitemap 可能重复 gid）
  const seen = new Set();
  const records = [];
  for (const r of all) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    records.push(r);
  }
  records.sort((a, b) => a.id - b.id);

  // 任务类型字典 —— 检索层用作词权重来源
  const taskCounts = new Map();
  for (const r of records) taskCounts.set(r.task, (taskCounts.get(r.task) || 0) + 1);
  const tasks = [...taskCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([t, n]) => [t, n]);

  const parseRate = (all.length / (all.length + allSkipped.length) * 100).toFixed(1);
  const byKind = {};
  for (const r of records) byKind[r.kind] = (byKind[r.kind] || 0) + 1;

  const index = {
    lang,
    builtAt: new Date().toISOString(),
    source: 'https://www.ifixit.com (sitemap, CC BY-NC-SA)',
    sourceHashes,
    counts: {
      total: all.length,
      unique: records.length,
      skipped: allSkipped.length,
      parseRate: Number(parseRate),
      uniqueTasks: tasks.length,
      byKind,
      withDevice: records.filter((r) => r.device).length,
    },
    tasks,
    records,
  };

  await mkdir(join(ROOT, 'data'), { recursive: true });
  const outPath = join(ROOT, 'data', `index.${lang}.json`);
  await writeFile(outPath, JSON.stringify(index), 'utf8');

  console.log(`\n[repairkit] 完成`);
  console.log(`  唯一记录 : ${records.length}`);
  console.log(`  解析率   : ${parseRate}%`);
  console.log(`  任务类型 : ${tasks.length}`);
  console.log(`  分类     : ${JSON.stringify(byKind)}`);
  console.log(`  含设备名 : ${index.counts.withDevice}`);
  console.log(`  输出     : ${outPath}`);
  console.log(`  源哈希   : ${sourceHashes.join(' ')}`);

  // 断言：防上游静默损坏
  if (records.length < MIN_RECORDS) {
    console.error(`\n❌ 断言失败：记录数 ${records.length} < 阈值 ${MIN_RECORDS}`);
    process.exit(1);
  }
  console.log(`\n✅ 断言通过（≥ ${MIN_RECORDS}）`);
}

main().catch((e) => {
  console.error('❌ 构建失败:', e.message);
  process.exit(1);
});
