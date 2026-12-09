# EVIDENCE · 需求 / 任务 / 证据三映射

> 对齐 Prism 证据契约：每一条 Requirement 必须挂到可复跑的 Task 与可核验的 Evidence。
> 无证据的结论一律标「猜想」，不许混进「已验证」。

## 状态图例

| 标记 | 含义 |
|---|---|
| ✅ VERIFIED | 有实测命令输出，可复跑 |
| 🟡 PARTIAL | 部分成立，边界已注明 |
| ⬜ UNVERIFIED | 未验证，列为待办 |
| ❌ REFUTED | 已证伪，附证伪方式（保留，不删） |

---

## R1 · 数据可获取且合规

| 项 | 内容 |
|---|---|
| Requirement | 能在不违反上游意愿的前提下，获得维修知识的结构化入口 |
| Task | `scripts/sync-index.mjs`；`scripts/checks/c3-compliance-signal.mjs` |
| Evidence | `00-research.md §2–3`；`data/index.zh.json.counts` |
| 状态 | ✅ VERIFIED |
| 复跑 | `npm run sync && node scripts/checks/c3-compliance-signal.mjs` |
| 关键数字 | 56,037 条 / 100% 解析 / 3 源哈希 / Content-Signal 三键实测 |
| 反驳记录 | ❌ REFUTED：「商用需申请授权」→ 读一手 robots.txt 后推翻（M2） |

## R2 · 中文检索可用

| 项 | 内容 |
|---|---|
| Requirement | 中文维修意图能被正确检索（上游自带检索是坏的） |
| Task | `repair_find` + `tests/smoke.mjs`（A3） |
| Evidence | `tests/smoke.mjs` 输出：任务 Top3 命中 6/6 |
| 状态 | ✅ VERIFIED（任务词）；❌ REFUTED（症状词直检） |
| 复跑 | `npm test` |
| 备注 | 症状词直检 0/3 → 正是 `repair_diagnose` 存在的理由 |

## R3 · 症状 → 诊断 → 才检索

| 项 | 内容 |
|---|---|
| Requirement | 用户描述症状时先诊断分叉，不可直接照指南拆 |
| Task | `repair_diagnose` + `data/symptoms.json` + `tests/smoke.mjs`（A2） |
| Evidence | A2 命中率 100%（8 条收录集） |
| 状态 | 🟡 PARTIAL |
| 边界 | 症状库仅 8 条 SEED，未收录症状退化为裸检索（已标注「未经诊断」）；未经专业技师复核 |
| 待办 | 扩至 30 条 + 专家复核 |

## R4 · 单步注入不爆上下文

| 项 | 内容 |
|---|---|
| Requirement | 给 Agent 的事实必须体积可控 |
| Task | `repair_step` + `tests/smoke.mjs`（A4） |
| Evidence | max **1.15KB** vs 整篇 252KB（压缩 ~219×） |
| 状态 | ✅ VERIFIED |
| 复跑 | `npm test` |

## R5 · 螺丝台账防回装事故

| 项 | 内容 |
|---|---|
| Requirement | 拆解前必须能拿到螺丝规格/数量/位置 |
| Task | `repair_ledger` |
| Evidence | iPhone 13 电池：6 种规格（6.8mm 五角P2×2 / 1.3mm×3 / 1.7mm 十字×1 / 1.3mm 十字×1 / 1.8mm Y000×1 / 1.7mm×4），与原文逐条核对一致 |
| 状态 | 🟡 PARTIAL |
| 边界 | 正则提取，可能有遗漏/误抽；已在输出里写明 caveat |
| 踩坑 | 中文单位是「毫米」非「mm」→ 首版 0 条；数量须取**最近**量词而非第一个（第22步「三颗螺钉：一颗 1.7mm…」） |

## R6 · 纪律门禁不可绕过

| 项 | 内容 |
|---|---|
| Requirement | Agent 跳过文档也要被拦住 |
| Task | `repair_step` 内建 `LEDGER_REQUIRED` / `gapWarning` |
| Evidence | A5：未建台账请求第 2 步 → `{"blocked":true,"reason":"LEDGER_REQUIRED"}`；跳步 → gapWarning |
| 状态 | ✅ VERIFIED |
| 复跑 | `npm test` |
| 设计要点 | 门禁写在**代码**里，不只写在 SKILL.md |

## R7 · 数据卫生（不越自己划的红线）

| 项 | 内容 |
|---|---|
| Requirement | 只存索引，不存正文；不训练 |
| Task | `scripts/checks/c1-data-hygiene.mjs` |
| Evidence | 字段白名单通过 / 体积 4.x MB / task 长文本 0/2000 / 无训练代码 / 未请求 embed 路径 |
| 状态 | ✅ VERIFIED |
| 复跑 | `node scripts/checks/c1-data-hygiene.mjs` |

## R8 · 上游策略漂移可感知

| 项 | 内容 |
|---|---|
| Requirement | Content-Signal 一变，当天必须知道 |
| Task | `scripts/checks/c3-compliance-signal.mjs`（实时拉取 + 断言） |
| Evidence | 当前三键：search=yes / ai-input=yes / ai-train=no |
| 状态 | ✅ VERIFIED（检测机制成立；依赖主动运行或 CI） |
| 待办 | 接入定时任务（cron/CI），使其真正「变更即告警」 |

---

## 未验证清单（诚实列出）

| # | 项 | 验证方法 |
|---|---|---|
| U1 | 症状库规模化能力 | 扩至 30 条，测覆盖 17,614 种任务类型的比例 |
| U2 | 螺丝提取对其他品牌的准确率 | 抽 10 个不同品牌指南人工核对 |
| U3 | 图片对多模态模型的实际价值 | 取 5 张步骤图，测能否识别螺丝规格 |
| U4 | 英文 / 其他语言索引 | 取 `dozuki-sitemaps/2/en/guide.xml`，同法构建 |
| U5 | 端到端真实维修可完成性 | 3 个真实案例（装电池/换硬盘/换屏幕）全流程走通 |
| U6 | 其他维修源（YouTube/厂商手册）结构化成本 | 各抽 5 条评估解析工时 |

---

## Prism 接入说明

本文件即 Evidence 层。Prism 审计时：

1. 每条 R 的 `Task` 字段给出可复跑命令
2. `状态` 字段区分 VERIFIED / PARTIAL / UNVERIFIED / REFUTED
3. `未验证清单` 是显式缺口，不隐藏
4. **不把 PARTIAL 当 VERIFIED** —— R3 / R5 明确标注边界
