# 02 · PRD（RepairKit v0.1）

## 架构：双层双件

```
repairkit/
├── mcp/      事实层（手）—— 查得准、给得省
└── skill/    纪律层（脑）—— 不许跳步、不许犯致命错
```

MCP 独用 = 会照做但犯错；Skill 独用 = 有纪律但没数据。**必须成对。**

## MCP：4 个工具

### `repair_diagnose(symptom, device?)`
**入口工具 —— 症状先于检索。**

- 输入：`"不充电"` / `"屏幕碎了"` / `"开不了机"` + 可选设备
- 输出：分叉决策树（JSON）
```json
{"symptom":"不充电","branches":[
  {"cause":"充电口脏污/氧化","verify":"手电筒看接口内是否有绒毛灰尘","if_yes":"清理后重试"},
  {"cause":"线材/充电器故障","verify":"换已知良好的线和头","if_yes":"更换线材 若无效见下"},
  {"cause":"电池老化","verify":"看设置-电池健康度是否<80%","then":"repair_find(电池更换)"}
],"safety":[]}
```
- 数据源：手写症状库（首批 20 条高频），映射到实测的 14,241 种任务类型

### `repair_find(device, task, lang="zh")`
**薄检索 —— 只返回候选，不返回正文。**
- 输出：`[{guideid, device, task, difficulty, step_count, time, url}]`（每条 < 200 B）
- 索引：56k 中文 URL 索引（本地 SQLite / JSON），无需实时请求 iFixit

### `repair_step(guideid, step_n, lang="zh")`
**单步精确注入 —— token 预算核心。**
- 输出：单步 `title` + `text` + 图片 URL（给多模态）+ 该步 `warning` + 所需工具
- 关键：252KB → **2–4KB**（体积压缩 ~60×）

### `repair_ledger(guideid)`
**螺丝 / 零件台账 —— 防回装事故。**
- 输出：全指南去重后的 `{规格, 数量, 出现在哪几步, 是否可选}`：
  `screws[]`、`tools[]`、`parts[]`
- 供 Agent 建物理分格并回装对账

## Skill：`repair-discipline`

不是科普，是 **hard gate**。四条规则：

| # | 规则 | 机制 |
|---|---|---|
| 1 | **安全门禁** | 锂电 / 高压电容 / 加热类操作，未确认「已断电」→ 拒绝给下一步 |
| 2 | **台账强制** | 任何拆解前必须先 `repair_ledger`，无台账不许给 step_n ≥ 2 |
| 3 | **诊断先于检索** | 症状输入必须先 `repair_diagnose`，禁止直接 `repair_find` 照做 |
| 4 | **不跳步** | `step_n` 必须连续；跳步须显式声明理由与验证方式 |

附：**送修判据**（何时必须停手：鼓包电池、进液通电、高压、无备件）。

## 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| 语言 | TypeScript | MCP SDK 一等公民；跨 Agent 通用 |
| 传输 | stdio | 零配置接入任意 Agent |
| 索引 | 本地 JSON + 倒排（v0.1）→ SQLite FTS5（v0.2） | 56k 条，JSON 够用，先跑通 |
| 依赖 | 零运行时依赖（除 MCP SDK） | 降低安装摩擦 |
| 数据更新 | `npm run sync`（拉 sitemap 重建索引） | 可复现，不落原文 |

## 验收标准（可量化）

| # | 标准 | 门槛 |
|---|---|---|
| A1 | 索引构建 | 从 sitemap 建出 ≥ 54,000 条，可重复执行 |
| A2 | 症状检索 | 30 条测试集命中率 ≥ 80% |
| A3 | 任务检索 | 20 条「设备+任务」查询 Top3 命中率 ≥ 90% |
| A4 | 体积 | `repair_step` P95 < 6 KB |
| A5 | 纪律 | 20 条危险序列 100% 拦截 |
| A6 | 端到端 | 3 个真实案例走通（含回装对账） |
| A7 | 合规 | 不含原文全量转载；每条输出带 iFixit 来源与许可标注 |

## 里程碑

- **v0.1**：MCP 4 工具 + 索引 + Skill 四条规则 → 可被 Pi 接入实测
- **v0.2**：SQLite FTS5 + 英文索引 + 症状库扩到 50 条
- **v0.3**：多源（YouTube 字幕 / 厂商手册）+ 图片多模态验证
