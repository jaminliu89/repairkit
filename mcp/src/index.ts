/**
 * RepairKit MCP — 事实层
 *
 * 设计原则（每条都来自实测，见 .pi/plans/00-research.md）：
 *   1. 症状先于检索：repair_find 不该是入口，repair_diagnose 才是
 *   2. 分层注入：单步 2-4KB，而非整篇 252KB
 *   3. 纪律内建：把门禁写进代码，不只写在 SKILL.md（Agent 会跳过文档，不会跳过报错）
 *   4. 不落原文：正文实时取 + 短缓存，索引只存「设备+任务+id」
 *
 * 合规：iFixit robots.txt Content-Signal: search=yes, ai-input=yes, ai-train=no
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { request as httpsRequest } from 'node:https';
import { rootCertificates } from 'node:tls';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..', '..');

const IFIXIT_API = 'https://www.ifixit.com/api/2.0';
const UA = 'repairkit/0.1 (+https://github.com/jaminliu89/repairkit)';
const CACHE_TTL_MS = 30 * 60 * 1000; // 镜像 iFixit CDN TTL，不落盘
const MAX_CACHE = 128;

interface Rec {
  id: number;
  device: string;
  task: string;
  kind: 'guide' | 'teardown' | 'answers';
  lang: string;
}
interface Index {
  lang: string;
  builtAt: string;
  counts: Record<string, any>;
  tasks: [string, number][];
  records: Rec[];
}
interface Symptom {
  id: string;
  symptom: string;
  aliases: string[];
  confidence: string;
  branches: any[];
  safety: string[];
  escalate: string;
}

function loadJson<T>(p: string): T {
  return JSON.parse(readFileSync(p, 'utf8')) as T;
}

let index: Index;
let symptoms: { symptoms: Symptom[] };
try {
  index = loadJson<Index>(join(ROOT, 'data', `index.zh.json`));
  symptoms = loadJson(join(ROOT, 'data', 'symptoms.json'));
} catch (e: any) {
  console.error(
    `[repairkit] 索引未生成。先运行: npm run sync\n  原因: ${e.message}`
  );
  process.exit(1);
}

// ── 缓存 ────────────────────────────────────────────────────────────
/**
 * 系统 CA 兜底加载。
 *
 * 为什么需要：Agent 常用最小 env 启动 MCP 子进程，此时 NODE_EXTRA_CA_CERTS /
 * SSL_CERT_FILE 丢失，Node 只剩内置 118 个根证书。若目标站证书链依赖系统 CA，
 * 原生 fetch 会报 `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` —— 实测复现过，
 * 且外层只显示 "fetch failed"，极难排查。固在此显式并上系统 CA。
 */
const SYSTEM_CA: string[] = [];
for (const p of [
  '/etc/ssl/cert.pem',
  '/etc/ssl/certs/ca-certificates.crt',
  '/etc/pki/tls/certs/ca-bundle.crt',
]) {
  try {
    SYSTEM_CA.push(readFileSync(p, 'utf8'));
    break;
  } catch {
    /* 试下一个 */
  }
}
const CA = [...rootCertificates, ...SYSTEM_CA];

/** 零依赖 HTTPS GET → JSON。不用全局 fetch：它不支持传 ca 选项。 */
function getJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: 'GET',
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        ca: CA,
        timeout: 20_000,
      },
      (res) => {
        const code = res.statusCode ?? 0;
        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`iFixit API HTTP ${code}`));
          return;
        }
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(buf));
          } catch (e: any) {
            reject(new Error(`JSON 解析失败: ${e.message}`));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('请求超时 20s')));
    req.on('error', (e: any) => {
      const hint =
        e.code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'
          ? ' —— 证书链无法校验，请检查系统 CA'
          : '';
      reject(new Error(`网络错误: ${e.code || e.message}${hint}`));
    });
    req.end();
  });
}

const cache = new Map<number, { at: number; data: any }>();

async function fetchGuide(guideid: number, lang: string): Promise<any> {
  const hit = cache.get(guideid);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data;

  const url = `${IFIXIT_API}/guides/${guideid}?steps=true&langid=${lang}`;
  const data = await getJson(url);

  if (cache.size >= MAX_CACHE) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) cache.delete(oldest[0]);
  }
  cache.set(guideid, { at: Date.now(), data });
  return data;
}

// ── 检索 ────────────────────────────────────────────────────────────
/** 任务词权重高于设备词：维修意图的核心是「要做什么」，不是「什么机器」 */
function score(r: Rec, toks: string[]): number {
  const dev = r.device.toLowerCase();
  const task = r.task.toLowerCase();
  let s = 0;
  let hit = 0;
  for (const t of toks) {
    let found = false;
    if (task.includes(t)) {
      s += 25;
      found = true;
    }
    if (dev.includes(t)) {
      s += 10;
      found = true;
    }
    if (found) hit++;
  }
  if (hit === 0) return 0;
  if (hit === toks.length) s += 25; // 全 token 命中加成
  if (r.kind === 'guide') s += 3; // 指南优先于拆解
  return s;
}

function search(q: string, limit: number, kind?: string): Rec[] {
  const toks = q
    .toLowerCase()
    .replace(/[，,。.、!！?？]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (toks.length === 0) return [];

  const out: { s: number; r: Rec }[] = [];
  for (const r of index.records) {
    if (kind && r.kind !== kind) continue;
    const s = score(r, toks);
    if (s > 0) out.push({ s, r });
  }
  out.sort((a, b) => b.s - a.s || a.r.id - b.r.id);
  return out.slice(0, limit).map((x) => x.r);
}

/** 症状匹配：精确 → 别名 → 子串 */
function matchSymptom(q: string): Symptom | null {
  const n = q.trim().toLowerCase();
  for (const s of symptoms.symptoms) {
    if (s.symptom.toLowerCase() === n) return s;
    if (s.aliases.some((a) => a.toLowerCase() === n)) return s;
  }
  for (const s of symptoms.symptoms) {
    const all = [s.symptom, ...s.aliases].map((x) => x.toLowerCase());
    if (all.some((a) => a.includes(n) || n.includes(a))) return s;
  }
  return null;
}

// ── 纪律状态（会话内）────────────────────────────────────────────────
/** 门禁写进代码：Agent 会跳过文档，但绕不过返回错误 */
const session = {
  ledgersBuilt: new Set<number>(),
  stepsVisited: new Map<number, Set<number>>(),
  safetyAcked: new Set<number>(),
};

function markStep(gid: number, n: number) {
  if (!session.stepsVisited.has(gid)) session.stepsVisited.set(gid, new Set());
  session.stepsVisited.get(gid)!.add(n);
}

function fmtBytes(n: number) {
  return n < 1024 ? `${n}B` : `${(n / 1024).toFixed(1)}KB`;
}

// ── Server ──────────────────────────────────────────────────────────
const server = new McpServer({
  name: 'repairkit',
  version: '0.1.0',
});

/* 1. 入口：症状诊断 */
server.registerTool(
  'repair_diagnose',
  {
    title: '症状诊断（维修入口）',
    description:
      '维修的唯一入口。用户描述症状（如"不充电""屏幕碎了""开不了机"）时先调用本工具，' +
      '得到分叉决策树：可能原因 → 如何验证 → 验证通过后做什么。' +
      '禁止跳过本步直接查指南照做——症状不等于任务，误判会拆错件。' +
      '数据来源 iFixit（CC BY-NC-SA）。',
    inputSchema: {
      symptom: z.string().describe('用户原话症状，中文，如"不充电"'),
      device: z.string().optional().describe('设备型号，如"iPhone 13"，可省略'),
    },
  },
  async ({ symptom, device }) => {
    const s = matchSymptom(symptom);

    if (!s) {
      // 未收录症状 → 退化为直接检索，但明确告知未经诊断
      const cands = search(`${device || ''} ${symptom}`, 5, 'guide');
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                matched: false,
                note: `症状库未收录「${symptom}」。以下为直接检索结果，未经诊断，请谨慎。`,
                fallbackGuides: cands.map((r) => compact(r)),
                suggestion:
                  '考虑用设备+任务词检索（如"iPhone 13 电池更换"），或先确认具体症状表现。',
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // 分支里的 then_task 直接转成可检索候选项
    const branches = s.branches.map((b: any) => {
      const o: any = { cause: b.cause, verify: b.verify };
      if (b.if_yes) o.ifYes = b.if_yes;
      if (b.note) o.note = b.note;
      if (b.escalate) o.escalate = b.escalate;
      if (b.then_task) {
        o.nextStep = `repair_find(device="${device || '机型'}", task="${b.then_task}")`;
        o.candidates = search(`${device || ''} ${b.then_task}`, 3, 'guide').map(compact);
      }
      return o;
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              matched: true,
              symptom: s.symptom,
              confidence: s.confidence,
              disclaimer:
                '症状库为 v0.1 SEED，未经专业技师逐条复核。验证优先于更换，勿直接跳到结论。',
              branches,
              safety: s.safety,
              escalate: s.escalate,
              nextAction:
                '按 branches 顺序逐条 verify；只有 verify 成立才执行 nextStep。' +
                '命中 escalate 条件立即停手并建议送修。',
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

/* 2. 检索：只返回候选，不返回正文 */
server.registerTool(
  'repair_find',
  {
    title: '查找维修指南（薄检索）',
    description:
      '在 5.6 万篇中文指南中按「设备+任务」检索，只返回轻量候选（id/难度/步数），不返回正文。' +
      '拿到 guideid 后配合 repair_step 与 repair_ledger 使用。数据来源 iFixit（CC BY-NC-SA）。',
    inputSchema: {
      query: z.string().describe('检索词，建议「设备 任务」，如"iPhone 13 电池"'),
      limit: z.number().min(1).max(20).default(5).describe('返回条数'),
      kind: z
        .enum(['guide', 'teardown'])
        .optional()
        .describe('guide=维修指南, teardown=拆解报告（更细）'),
    },
  },
  async ({ query, limit, kind }) => {
    const recs = search(query, limit, kind);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              query,
              hits: recs.length,
              indexBuiltAt: index.builtAt,
              results: recs.map(compact),
              nextAction: recs.length
                ? '先 repair_ledger 建螺丝台账，再逐步 repair_step。'
                : '换个说法：用「设备型号 + 任务词」，或先 repair_diagnose 确认任务。',
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

/* 3. 单步注入：token 预算核心 */
server.registerTool(
  'repair_step',
  {
    title: '取单步操作（分层注入）',
    description:
      '按需取某一单步的完整操作细节：文字、图片 URL、所需工具。' +
      '把整篇 250KB 指南压到 2-4KB，避免吃爆上下文。' +
      '纪律：step_n>1 前必须先 repair_ledger；跳步必须说明理由。数据来源 iFixit（CC BY-NC-SA）。',
    inputSchema: {
      guideid: z.number().describe('指南 id（来自 repair_find）'),
      step_n: z.number().min(1).describe('第几步，从 1 开始'),
      lang: z.string().default('zh').describe('语言，默认 zh'),
    },
  },
  async ({ guideid, step_n, lang }) => {
    const g = await fetchGuide(guideid, lang);
    const steps = g.steps || [];
    const total = steps.length;

    // ── 门禁 1：未建台账不许走到第 2 步 ──
    if (step_n > 1 && !session.ledgersBuilt.has(guideid)) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                blocked: true,
                reason: 'LEDGER_REQUIRED',
                message:
                  '拆解前必须建立螺丝/零件台账，否则回装时极易装错规格。' +
                  '请先调用 repair_ledger(guideid=' + guideid + ')。',
                totalSteps: total,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    if (step_n > total) {
      return {
        content: [
          {
            type: 'text',
            text: `❌ guide ${guideid} 只有 ${total} 步，请求第 ${step_n} 步越界。`,
          },
        ],
      };
    }

    const s = steps[step_n - 1];
    const text = (s.lines || [])
      .map((l: any) => (typeof l === 'string' ? l : l.text_raw || ''))
      .filter(Boolean)
      .join('\n');

    const images: string[] = [];
    const media = s.media || {};
    const arr = Array.isArray(media) ? media : media.data || [];
    for (const m of arr) {
      if (m && m.standard) images.push(m.standard);
      else if (m && m.large) images.push(m.large);
    }

    // 上一步已访问？
    const visited = session.stepsVisited.get(guideid) || new Set<number>();
    const gap = step_n > 1 && !visited.has(step_n - 1);

    markStep(guideid, step_n);

    const payload = {
      guideid,
      title: g.title,
      step: step_n,
      total,
      stepTitle: s.title || `第 ${step_n} 步`,
      text,
      images,
      warnings: s.warnings || s.warning || null,
      gapWarning: gap
        ? `⚠️ 你未经第 ${step_n - 1} 步。若确需跳步，请显式说明理由与验证方式。`
        : undefined,
      next: step_n < total ? `repair_step(${guideid}, ${step_n + 1})` : '全部步骤完成',
      source: g.url,
      license: 'iFixit content CC BY-NC-SA',
    };

    const body = JSON.stringify(payload, null, 2);
    // 图片以 CDN URL 形式放在 payload.images 里，由多模态模型自行拉取；
    // 不转 base64 —— 会膨胀数倍，且 MCP image 语义要求 inline 数据。
    return {
      content: [{ type: 'text', text: body }],
    };
  }
);

/* 4. 台账：防回装事故 */
server.registerTool(
  'repair_ledger',
  {
    title: '螺丝/零件台账（拆解前置）',
    description:
      '汇总整篇指南涉及的所有螺丝规格、工具、零件及其出现位置，供拆解时物理分格与回装对账。' +
      '任何拆解类操作前必须先调用本工具——不同规格螺丝装错会损坏主板。' +
      '数据来源 iFixit（CC BY-NC-SA）。',
    inputSchema: {
      guideid: z.number().describe('指南 id'),
      lang: z.string().default('zh'),
    },
  },
  async ({ guideid, lang }) => {
    const g = await fetchGuide(guideid, lang);
    const steps = g.steps || [];

    // 螺丝提取。
    //
    // 踩坑实录（用真实数据调出来的，不是猜的）：
    //   - 中文单位是「毫米」，不是「mm」→ 只认 mm 会得到 0 条
    //   - 数量在前面：「两颗 6.8 毫米长的五角 P2 螺丝」
    //   - 名词有两种：「螺丝」与「螺钉」
    //   - 假阳性陷阱：「插入深度不要超过 3 毫米」「量取 3 毫米」是撬片深度，不是螺丝
    //     → 判据：尺寸附近必须同时出现螺丝名词，否则丢弃
    const DIM_RE = /(\d+(?:\.\d+)?)\s*(?:毫米|mm|公釐)/gi;
    const NOUN_RE = /螺丝|螺钉|螺絲|螺釘|螺栓|screw/i;
    const TYPE_WORDS = [
      '五角', '十字', '一字', '六角', '内六角', '三角', '五星', '梅花',
      'pentalobe', 'phillips', 'torx', 'flathead', 'tri-point', 'y000', 'y00', 'standoff',
    ];
    const QTY_RE = /([一二两三四五六七八九十\d]+)\s*(?:颗|個|个)/g;
    const CN_NUM: Record<string, number> = {
      一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
    };

    function toQty(s: string | undefined): number {
      if (!s) return 1;
      if (/^\d+$/.test(s)) return Number(s);
      return CN_NUM[s] ?? 1;
    }

    function detectType(ctx: string): string {
      const low = ctx.toLowerCase();
      for (const t of TYPE_WORDS) {
        if (low.includes(t)) {
          // 同时抓紧随其后的型号（P2 / T5 / Y000），型号统一大写
          const m = ctx.match(new RegExp(t + '\\s*([A-Za-z]?\\d{1,3})', 'i'));
          const out = m ? `${t} ${m[1]}` : t;
          // 型号规范大写：y000 → Y000, t5 → T5, p2 → P2
          return out.replace(/\b([ytp]\d{1,4})\b/gi, (x) => x.toUpperCase());
        }
      }
      return '未标注';
    }

    const screws = new Map<
      string,
      { size: string; type: string; qty: number; steps: number[] }
    >();
    const stepScrews: Record<string, any[]> = {};

    steps.forEach((s: any, i: number) => {
      const t = (s.lines || [])
        .map((l: any) => (typeof l === 'string' ? l : l.text_raw || ''))
        .join(' ');
      if (!NOUN_RE.test(t)) return; // 整步没有螺丝名词 → 跳过

      for (const m of t.matchAll(DIM_RE)) {
        const size = `${m[1]}mm`;
        const at = m.index ?? 0;
        const before = t.slice(Math.max(0, at - 24), at);
        const after = t.slice(at, Math.min(t.length, at + 30));
        // 假阳性过滤：尺寸前后 30 字内必须出现螺丝名词
        if (!NOUN_RE.test(after) && !NOUN_RE.test(before)) continue;
        // 排除「插入/深度/量取/标记」等撬片语境
        if (/(插入|深度|量取|标记|不超过)[^。；]{0,10}$/.test(before)) continue;

        const type = detectType(after);
        // 数量取「最近」的一个量词，不是第一个。
        // 反例（真实数据）：第 22 步「三颗螺钉： 一颗 1.7 毫米十字螺丝 一颗 1.3 毫米…」
        //   —— 「三颗」是整组总数，每颗自己的数量是紧邻的「一颗」。
        //   取第一个匹配会把三颗螺丝全标成 ×3。
        const qtyHits = [...before.matchAll(QTY_RE)];
        const qty = toQty(qtyHits.length ? qtyHits[qtyHits.length - 1][1] : undefined);
        const key = `${size}|${type}`;

        if (!screws.has(key)) screws.set(key, { size, type, qty, steps: [] });
        const e = screws.get(key)!;
        if (!e.steps.includes(i + 1)) e.steps.push(i + 1);

        (stepScrews[String(i + 1)] ||= []).push({ size, type, qty });
      }
    });

    const tools = (g.tools || []).map((t: any) => ({
      name: t.text,
      optional: !!t.isoptional,
      url: t.url || null,
    }));
    const parts = (g.parts || []).map((p: any) => ({
      name: p.text,
      qty: p.quantity || 1,
      optional: !!p.isoptional,
      url: p.url || null,
    }));

    session.ledgersBuilt.add(guideid);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              guideid,
              title: g.title,
              totalSteps: steps.length,
              difficulty: g.difficulty,
              timeRequired: g.time_required || g.time_required_max || null,
              screws: [...screws.values()],
              screwsByStep: stepScrews,
              tools,
              parts,
              instructions: [
                '1. 按 screws 规格准备分格容器，每拆下一颗立即放入对应格',
                '2. 拍照留存拆卸前状态',
                '3. 回装时按 step 从大到小逆序对账，数量必须归零',
                '4. iFixit 原指南原话：「在整个维修过程中，请跟踪每个螺丝并确保它准确地回到原来的位置，以免损坏你的设备」',
              ],
              caveat:
                '螺丝规格由步骤文字自动提取，可能有遗漏或误抽。' +
                '关键设备请以 iFixit 原指南图文为准。',
              source: g.url,
              license: 'iFixit content CC BY-NC-SA',
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

function compact(r: Rec) {
  return {
    guideid: r.id,
    device: r.device || null,
    task: r.task,
    kind: r.kind,
    url: `https://zh.ifixit.com/${r.kind === 'teardown' ? 'Teardown' : 'Guide'}/${encodeURIComponent(
      (r.device ? r.device + ' ' : '') + r.task
    )}/${r.id}`,
  };
}

// ── 启动 ────────────────────────────────────────────────────────────
const transport = new StdioServerTransport();
await server.connect(transport);
console.error(
  `[repairkit] ready · ${index.records.length} 条索引 · ${symptoms.symptoms.length} 条症状 · built ${index.builtAt}`
);
