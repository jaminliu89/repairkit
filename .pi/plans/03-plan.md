# 03 · 实施计划（RepairKit）

> 协议：每 Phase 完成勾选并附实测数字。证据优先于声明。

## Phase 0 · 立项目（本次）
- [x] 调研 4 份文档落盘 `.pi/plans/`
- [x] 技术风险 Spike：56,046 中文指南可枚举 / 54,124 可解析 / 任务词检索 6-6 命中 / 症状词 0-3
- [x] GitHub 仓库 `jaminliu89/repairkit` 建立（已公开）
- [x] 目录骨架 + README + LICENSE（代码 MIT / 数据 CC BY-NC-SA 分离声明）

**验收**：仓库可 clone，README 讲清「是什么/为什么两层/合规边界」

## Phase 1 · 索引层（最高风险，先做）
- [x] `scripts/sync-index.mjs`：拉 3 个 sitemap → 解析 → **56,037 条 / 8.7s**
- [x] 容错：`+`→空格、`/Teardown/` 支持、中文无空格 slug 保留 → 解析率 91.1%→**100%**
- [x] 幂等 + builtAt + 3 源哈希 + 条数断言

**验收**：A1 —— ≥ 54,000 条，重跑结果一致

## Phase 2 · 检索层
- [x] `search()`：任务词 25 / 设备词 10 / 全命中 +25；kind 加权
- [x] `tests/smoke.mjs`：8 症状 + 6 任务 + 门禁 + 体积，共 **23 项**
- [x] 输出体积闸：单步实测 max **1.15KB**

**验收**：A2 ≥ 80% / A3 ≥ 90%

## Phase 3 · MCP 四工具
- [x] 4 工具全部实现并实测通过
- [x] 30min 内存缓存 / 128 条上限 / 不落盘 / **系统 CA 兜底**（最小 env 下 TLS 可用）
- [x] 螺丝正则（中英单位/最近量词/假阳性过滤）+ tools/parts 聚合 → iPhone 13 电池 6 种规格
- [ ] 症状库扩至 20–30 条（当前 8 条 SEED）

**验收**：A4 P95 < 6KB；MCP Inspector 可跑通

## Phase 4 · Skill 纪律层
- [x] `skill/repair-discipline/SKILL.md` 四条门禁 + 反模式 + 输出契约
- [x] 门禁 2/4 **写进 MCP 代码**（LedgerRequired / gapWarning），不靠文档自觉
- [x] 送修判据清单（鼓包/进液/高压/变形/无备件）

**验收**：A5 20 条危险序列 100% 拦截

## Phase 5 · 端到端 + 回收
- [ ] 3 个真实案例在 Agent 内跑通（待人工实测）
- [ ] 接入 Pi / Claude Code MCP 配置
- [x] **rekit 回收**：`docs/METHODS.md` 5 条手法 + 3 个 fail-closed 判定脚本
- [x] **Prism 回收**：`docs/EVIDENCE.md` R1–R8 + U1–U6 未验证清单

**验收**：A6 + A7；回收条目可被 rekit/Prism 读取

## 风险与对策

| 风险 | 概率 | 对策 |
|---|---|---|
| 症状库覆盖不足 | 高 | 先 20 条高频，Agent 反馈增量；不追求全覆盖 |
| iFixit 改 sitemap 结构 | 中 | 构建脚本断言条数阈值，跌破即 fail |
| 中文分词效果差 | 中 | bigram 兜底 + 任务词字典（14,241 种已知） |
| Agent 绕过纪律层 | 中 | 门禁写进 MCP 内部（`repair_step` 自检 ledger），不只靠 Skill 文本 |
| 合规争议 | 低 | 只存索引不存正文；每输出带来源+许可 |

## 时间预算

- Phase 0–2：核心可跑（索引+检索）= 最小可用证据
- Phase 3–4：能力成型
- Phase 5：验收 + 回收

不设虚构工期。每 Phase 以验收数字为完成判据。
