/**
 * RepairKit 冒烟测试 —— 真实走 MCP 协议调 4 个工具
 *
 * 不是单测：这是对 PRD 验收标准 A2/A3/A4 的实际测量。
 * 运行：node tests/smoke.mjs
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVER = join(__dirname, '..', 'mcp', 'dist', 'index.js');

const transport = new StdioClientTransport({
  command: 'node',
  args: [SERVER],
  stderr: 'pipe',
});
const client = new Client({ name: 'repairkit-smoke', version: '1.0.0' });

await client.connect(transport);

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

// ── 工具清单 ──────────────────────────────────────────────────────
const { tools } = await client.listTools();
check(
  '4 个工具注册',
  tools.length === 4,
  tools.map((t) => t.name).join(', ')
);

async function call(name, args) {
  const r = await client.callTool({ name, arguments: args });
  return { text: r.content?.[0]?.text ?? '', json: safeParse(r.content?.[0]?.text) };
}
function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

// ── A2 症状检索 ───────────────────────────────────────────────────
const symptomCases = [
  ['不充电', true],
  ['充不进电', true], // 别名
  ['开不了机', true],
  ['屏幕碎了', true],
  ['电池不耐用', true],
  ['键盘失灵', true],
  ['电脑很卡', true],
  ['手机没声音', true],
  ['手机进水了', false], // 应落到 fallback，不算错但也未覆盖
];
let hit = 0;
for (const [q, expectMatched] of symptomCases) {
  const { json } = await call('repair_diagnose', { symptom: q, device: 'iPhone' });
  const matched = json?.matched === true;
  if (matched) hit++;
  const branches = json?.branches?.length ?? 0;
  check(
    `  症状「${q}」`,
    matched === expectMatched,
    matched ? `${branches} 个分叉` : 'fallback 检索'
  );
}
const a2 = (hit / 8) * 100; // 前 8 条是收录集
check('A2 症状命中率 ≥80%', a2 >= 80, `${a2.toFixed(0)}%`);

// ── A3 任务检索 ───────────────────────────────────────────────────
const taskCases = [
  ['iPhone 13 电池', 'iPhone 13', '电池'],
  ['macbook pro 屏幕', 'MacBook', '屏幕'],
  ['小米 电池', '小米', '电池'],
  ['thinkpad 风扇', 'ThinkPad', '风扇'],
  ['Dell 硬盘', 'Dell', '硬盘'],
  ['switch 摇杆', 'Switch', '摇杆'],
];
let top3 = 0;
for (const [q, devWord, taskWord] of taskCases) {
  const { json } = await call('repair_find', { query: q, limit: 5 });
  const res = json?.results ?? [];
  // device 可能为 null：中文 slug 无空格分隔时（如「初代iPod后盖更换」），
  // 设备名无法从 URL 拆出，此时该记录仍然有效 —— 只要 task 命中即算。
  const ok =
    res.length > 0 &&
    res.slice(0, 3).some(
      (r) =>
        r.task.includes(taskWord) &&
        (!r.device || r.device.toLowerCase().includes(devWord.toLowerCase()) || r.device === '')
    );
  if (ok) top3++;
  check(
    `  检索「${q}」`,
    ok,
    res[0] ? `${res[0].device} · ${res[0].task}` : '无结果'
  );
}
const a3 = (top3 / taskCases.length) * 100;
check('A3 Top3 命中率 ≥90%', a3 >= 90, `${a3.toFixed(0)}%`);

// ── A5 纪律门禁 ───────────────────────────────────────────────────
const GID = 145896; // iPhone 13 电池更换
const blocked = await call('repair_step', { guideid: GID, step_n: 2 });
check(
  'A5 未建台账 → 拒给第 2 步',
  blocked.json?.blocked === true && blocked.json?.reason === 'LEDGER_REQUIRED',
  blocked.json?.reason ?? blocked.text.slice(0, 60)
);

const ledger = await call('repair_ledger', { guideid: GID });
const lg = ledger.json;
check(
  '台账产出',
  !!lg && lg.totalSteps > 20,
  `${lg?.totalSteps} 步 / ${lg?.screws?.length ?? 0} 种螺丝 / ${lg?.tools?.length ?? 0} 工具 / ${lg?.parts?.length ?? 0} 零件`
);

// ── A4 单步体积 ───────────────────────────────────────────────────
const sizes = [];
for (const n of [1, 2, 5, 10]) {
  const r = await call('repair_step', { guideid: GID, step_n: n });
  sizes.push(Buffer.byteLength(r.text, 'utf8'));
}
const maxSize = Math.max(...sizes);
check(
  'A4 单步体积 < 6KB',
  maxSize < 6144,
  `max ${(maxSize / 1024).toFixed(2)}KB (steps 1,2,5,10)`
);

// 跳步警告
const jump = await call('repair_step', { guideid: GID, step_n: 20 });
check('跳步警告出现', !!jump.json?.gapWarning, jump.json?.gapWarning?.slice(0, 40) ?? '无');

// 越界保护
const oob = await call('repair_step', { guideid: GID, step_n: 9999 });
check('越界拒绝', oob.text.includes('越界'), oob.text.slice(0, 40));

// ── 汇总 ──────────────────────────────────────────────────────────
await client.close();

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${failed.length === 0 ? '✅ 全部通过' : '❌ ' + failed.length + ' 项失败'} (${results.length - failed.length}/${results.length})`
);
process.exit(failed.length === 0 ? 0 : 1);
