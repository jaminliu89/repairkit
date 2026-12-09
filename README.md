# RepairKit

**给 AI Agent 的实物维修能力层** —— MCP 提供准确事实，Skill 提供安全纪律。

> **当前定位：作者自用的工具，开源于此供他人参考。** 不商业化，不追求功能完整，
> 只保证「我自己修一次东西能靠它跑通」。因此 iFixit 内容使用无需任何授权申请
> （非商用 + 其 `Content-Signal` 明文允许 `ai-input`）。

> 类比：写代码时 Agent 用 `context7` 查 API、用 `superpowers` 守方法论。
> 修实物时，它需要同样的两件东西：**查得准** + **不犯致命错**。

```
MCP（手）  →  fact layer    ：56,037 篇中文指南索引，单步精确注入 1.2KB
Skill（脑）→  discipline    ：安全门禁 / 螺丝台账 / 诊断优先 / 不许跳步
```

单独用 MCP = 会照做但拆坏；单独用 Skill = 有纪律但没数据。**必须成对。**

---

## 为什么不是「又一个 iFixit wrapper」

| 能力 | 现有 iFixit MCP | RepairKit |
|---|---|---|
| 公开读面 | ✅ 已覆盖 | 复用 |
| 中文检索 | ❌ 踩 `locale` 坑，返回英文 | ✅ 自建 56k 中文索引 |
| 症状 → 诊断 | ❌ 无 | ✅ 决策树（症状词实测 0/3 → 100%） |
| 螺丝台账 | ❌ 无 | ✅ 规格/数量/出现步骤 |
| 安全门禁 | ❌ 无 | ✅ 代码层拦截（绕不过） |
| 单步注入 | ⚠️ 返回整篇 252KB | ✅ 单步 1.2KB（压缩 200×） |

---

## 快速开始

```bash
git clone https://github.com/jaminliu89/repairkit
cd repairkit
npm install
npm run sync      # 从 iFixit sitemap 构建索引（~9s，56k 条）
npm run build
npm test          # 23 项冒烟验收
```

### 接入 Agent

```jsonc
// Claude Code / Cursor / Pi 等 MCP 客户端
{
  "mcpServers": {
    "repairkit": {
      "command": "node",
      "args": ["/absolute/path/to/repairkit/mcp/dist/index.js"]
    }
  }
}
```

Skill 侧：把 `skill/repair-discipline/` 加入你的 skills 目录（或软链）。

---

## 四个工具

| 工具 | 作用 | 输出 |
|---|---|---|
| `repair_diagnose` | **入口**。症状 → 分叉决策树（可能原因 / 如何验证 / 验证后做什么） | ~2KB |
| `repair_find` | 薄检索。设备+任务 → 候选（id/难度/步数） | ~1KB |
| `repair_step` | **单步注入**。第 N 步正文 + 图 URL + 该步警告 | ~1.2KB |
| `repair_ledger` | **拆解前置**。螺丝规格/数量/出现步骤 + 工具 + 零件 | ~2KB |

### 代码层门禁（不只写在文档里）

```
repair_step(guideid, step_n=2)  →  {"blocked": true, "reason": "LEDGER_REQUIRED"}
repair_step(guideid, step_n=20) →  {"gapWarning": "你未经第 19 步…"}
```

Agent 会跳过文档，但绕不过返回错误。

---

## 实测数据

| 指标 | 结果 | 测量方式 |
|---|---|---|
| 中文指南索引 | **56,037 条**（100% 解析） | 3 个 sitemap，8.7s |
| 内容构成 | 54,116 guide + 1,921 teardown | — |
| 任务类型 | 17,614 种 | — |
| 症状命中率（8 条收录集） | **100%** | `npm test` |
| 任务检索 Top3 命中 | **100%**（6/6） | `npm test` |
| 单步体积 | **1.15KB**（vs 整篇 252KB） | `npm test` |
| 螺丝台账准确度 | iPhone 13 电池：6 种规格，与原文一致 | 人工核对 |

---

## 数据来源与合规

维修正文与图片来自 **iFixit**，内容许可 **CC BY-NC-SA**。

本项目的合规依据是 iFixit 自己的 `robots.txt`（2026-12 实测）：

```
Content-Signal: search=yes, ai-input=yes, ai-train=no
```

| 信号 | 我们的用法 | 判定 |
|---|---|---|
| `search=yes` | 建本地检索索引（只存「设备+任务+id」，不存正文） | ✅ 明文允许 |
| `ai-input=yes` | 运行时实时取单步喂给 AI（RAG） | ✅ 明文允许 |
| `ai-train=no` | 从不训练/微调 | ✅ 不涉及 |

**本项目不做**：正文批量转载、语料分发、模型训练。
**商业使用** iFixit 内容需联系 `api@ifixit.com` 单独授权。

代码：MIT。数据：iFixit CC BY-NC-SA（不因代码许可而改变）。

---

## 项目结构

```
repairkit/
├── mcp/src/index.ts               MCP server（4 工具 + 内建门禁）
├── scripts/sync-index.mjs         sitemap → 本地索引（幂等 + 断言）
├── data/symptoms.json             症状库 v0.1（8 条 SEED，待专家复核）
├── skill/repair-discipline/       纪律层（四条门禁）
├── tests/smoke.mjs                23 项验收（真实走 MCP 协议）
└── .pi/plans/                     调研 / 定位 / PRD / 计划
```

---

## 已知限制（诚实声明）

- **症状库只有 8 条**，是 SEED 状态，未经专业技师复核。未收录症状会退回裸检索并标注「未经诊断」
- 螺丝提取基于文本正则，可能有遗漏/误抽；关键设备以 iFixit 原图文为准
- 仅中文索引（英文 sitemap 同法可得，未接入）
- 不含汽车 / 燃气 / 医疗 / 微波炉高压区指导（有意排除）

---

## 致谢

- [iFixit](https://www.ifixit.com) —— 全球最大的开放维修社区，56k 中文指南的实际作者
- [Dthen/ifixit-mcp](https://github.com/Dthen/ifixit-mcp) —— 早于此项目覆盖 iFixit 公开读面的探索

MIT © jaminliu89
