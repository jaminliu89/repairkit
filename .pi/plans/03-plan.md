# 03 · 实施计划（RepairKit）

> 协议：每 Phase 完成勾选并附实测数字。证据优先于声明。

## Phase 0 · 立项目（本次）
- [x] 调研 4 份文档落盘 `.pi/plans/`
- [x] 技术风险 Spike：56,046 中文指南可枚举 / 54,124 可解析 / 任务词检索 6-6 命中 / 症状词 0-3
- [ ] GitHub 仓库 `jaminliu89/repairkit` 建立
- [ ] 目录骨架 + README + 数据许可声明

**验收**：仓库可 clone，README 讲清「是什么/为什么两层/合规边界」

## Phase 1 · 索引层（最高风险，先做）
- [ ] `scripts/sync-index.mjs`：拉 3 个 sitemap → 解析 → 输出 `data/index.zh.json`
- [ ] 容错：`unquote_plus`、跳过不可解析、统计跳过量
- [ ] 可重复执行（幂等）+ 记录构建时间与源哈希

**验收**：A1 —— ≥ 54,000 条，重跑结果一致

## Phase 2 · 检索层
- [ ] `search()`：任务词权重 > 设备词；支持中文分词兜底（bigram）
- [ ] 30 条症状测试集 + 20 条任务测试集落 `tests/`
- [ ] 输出体积闸：断言单条 < 200B

**验收**：A2 ≥ 80% / A3 ≥ 90%

## Phase 3 · MCP 四工具
- [ ] `repair_find` / `repair_step` / `repair_ledger` / `repair_diagnose`
- [ ] `repair_step` 实时取 iFixit（带 30min 内存缓存，不落盘）
- [ ] `repair_ledger` 从 steps[].tools/parts 去重聚合
- [ ] 症状库首批 20 条

**验收**：A4 P95 < 6KB；MCP Inspector 可跑通

## Phase 4 · Skill 纪律层
- [ ] `skill/repair-discipline/SKILL.md`
- [ ] 四条 hard gate 写成可执行判据（Agent 可自检）
- [ ] 送修判据清单

**验收**：A5 20 条危险序列 100% 拦截

## Phase 5 · 端到端 + 回收
- [ ] 3 个真实案例（装电池 / 换硬盘 / 换屏幕）在 Pi 内跑通
- [ ] 接入 `~/.pi/agent/AGENTS.md` 或 MCP 配置
- [ ] **rekit 回收**：取数手法按台账格式沉淀
- [ ] **Prism 回收**：Requirement/Task/Evidence 映射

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
