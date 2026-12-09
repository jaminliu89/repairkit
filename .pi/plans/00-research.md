# 00 · 调研（RepairKit）

> 状态：已验证 · 2026-12-08
> 原则：每条结论标等级。**已验证** = 附实测命令输出；**猜想** = 未证。

## 1. 问题陈述

Agent 能写代码，但修不了实物。缺口不在智力，在**两样东西**：
1. **准确事实**（这台机器第 7 步该拆哪颗螺丝、什么规格）—— 类比 context7
2. **行为纪律**（锂电未放电不许撬、螺丝必须建台账）—— 类比 superpowers

现有 MCP 生态两者皆无。

## 2. 外部权威：iFixit 的授权边界（已验证，一手）

来源：`https://www.ifixit.com/robots.txt`（**非**第三方 README）

```
Content-Signal: search=yes, ai-input=yes, ai-train=no
Disallow: /guide/embed/*
```

| 信号 | 官方定义 | 我们的用法 | 判定 |
|---|---|---|---|
| `search=yes` | "building a search index and providing search results (e.g., returning hyperlinks and short excerpts)" | 自建本地索引，返回链接 + 短摘录 | ✅ 明文允许 |
| `ai-input=yes` | "inputting content into AI models (e.g., retrieval augmented generation, grounding)" | MCP 实时取内容喂 Agent | ✅ 明文允许 |
| `ai-train=no` | 训练 / 微调 | 不做 | ❌ 禁止 |

**结论（已验证）：做「检索即用、不训练、不转载原文」的维修 MCP，iFixit 用 Content-Signal 明文放行，无需申请任何授权。**
商用/训练才需联系 `api@ifixit.com`。

> 证伪记录：2026-12-08 初判为「商用需申请授权」。**已证伪** —— 该判断转述自第三方项目 README，
> 未读 iFixit 一手 robots.txt。一手证据推翻二手结论。

## 3. 数据可得性（全部实测，无一项推测）

### 3.1 REST API 2.0（匿名，无需 key）

| 端点 | 结果 |
|---|---|
| `GET /api/2.0/guides/145896?steps=true` | ✅ 200 · 252KB · 38 steps |
| `GET /api/2.0/guides/145896?langid=zh` | ✅ 200 · `iPhone 13 电池更换` |
| `GET /api/2.0/guides/145896?locale=zh` | ⚠️ **静默返回英文** —— 必须用 `langid` |
| `GET /api/2.0/search/电池` | ❌ 0 条（中文检索层是坏的） |
| `GET /api/2.0/search/iPhone` | ✅ 100 条 |

guide 详情结构（已验证）：`steps[].title / lines[].text_raw / media{type,data[]}`、
`tools[] / parts[] / prerequisites[] / difficulty / time_required / flags`、图片 CDN 多档尺寸。

### 3.2 sitemap：全量枚举入口（**无 API、无 key**）

```
https://zh.ifixit.com/sitemap/guide.xml    → 302 → dozuki-sitemaps.s3.amazonaws.com/2/zh/guide.xml
```

| 文件 | loc 数 | 大小 | 耗时 |
|---|---|---|---|
| `guide.xml` | 25,000 | 4.70 MB | 2.8s |
| `guide_2.xml` | 25,000 | 4.80 MB | 3.1s |
| `guide_3.xml` | 6,046 | 1.21 MB | 1.4s |
| **合计** | **56,046** | 10.7 MB | ~7s |

**56,046 篇中文指南**（已验证）。英文同法可得。

### 3.3 URL 自带结构（关键洞察，已验证）

```
https://zh.ifixit.com/Guide/<设备名> <任务名>/<guideid>
例：/Guide/Dell+Inspiron+15-3531+风扇更换/104868
```

- 解析成功率：**54,124 / 56,046 = 96.5%**
- 唯一任务类型：**14,241 种**
- ⚠️ 坑：URL 空格是 `+` 不是 `%20` → 必须 `unquote_plus`，`unquote` 解析出 0 条（实测踩过）

真实维修需求分布（Top，已验证）：

| 次数 | 任务 | 次数 | 任务 |
|---|---|---|---|
| 5,054 | 电池更换 | 948 | 键盘更换 |
| 2,228 | 主板更换 | 730 | 内存更换 |
| 1,761 | 屏幕更换 | 542 | 风扇更换 |
| 1,523 | 扬声器更换 | 371 | 充电口更换 |
| 1,134 | 硬盘更换 | 402 | 拆解 |

## 4. 检索质量实测（决定产品形状的核心实验）

用纯 URL 索引 + 朴素加权（任务词权重 > 设备词）测试 9 个真实查询：

| 查询 | 结果 | 样例命中 |
|---|---|---|
| iPhone 13 电池 | ✅ 5 | iPhone 13 · 电池更换 (#145896) |
| macbook pro 屏幕 | ✅ 5 | 2017款MacBook Pro 13英寸屏幕更换 (#104418) |
| 小米 电池 | ✅ 5 | 小米 Mi 9 · 电池更换 (#125727) |
| thinkpad 风扇 | ✅ 5 | IBM ThinkPad T42 · 散热风扇更换 (#3042) |
| Dell 硬盘 | ✅ 5 | Dell Inspiron E1705 · 硬盘更换 (#3990) |
| switch 摇杆 | ✅ 5 | 任天堂 Switch Lite · 右摇杆更换 (#137374) |
| **不充电** | ❌ **0** | — |
| **开不了机** | ❌ **0** | — |
| **屏幕碎了** | ❌ **0** | — |

**结论（已验证）：**
- 任务词检索质量足够（纯 URL 索引即可，无需抓全站）
- **症状词 100% 失效** —— URL 里只有「维修结果」，没有「用户症状」

## 5. 竞争格局

| 项目 | 状态 | 缺口 |
|---|---|---|
| `Dthen/ifixit-mcp` | 1★，Python 零依赖，8 tools，覆盖完整公开读面 | 纯 API wrapper；无中文索引（踩 `locale` 坑）；**无纪律层**；无诊断层 |
| `config7` / `superpowers` | 生态标杆 | 不涉及实物维修 |
| 维修论坛/YouTube/官方手册 | 散落 | 无统一入口，无结构化 |

**空白（= 我们的立足点）**：症状 → 诊断 → 分叉 → 才有资格查指南。这一层**没人做**。

## 6. 证伪表

| 猜想 | 证伪方式 | 结论 |
|---|---|---|
| 商用要申请授权 | 读 iFixit 一手 robots.txt | **已证伪**，ai-input=yes 明文放行 |
| 中文数据稀薄、需自建 | 取 zh sitemap 数条数 | **已证伪**，56,046 篇 |
| 中文检索不能用 | 纯 URL 索引 + 9 组查询实测 | **部分证伪**：任务词 6/6 命中，症状词 0/3 |
| 必须靠官方 API | 绕开 API 用 sitemap 建索引 | **已证伪**，API 只是取正文的便利通道 |
| `locale=zh` 取中文 | 实测返回 en | **已证伪**，只有 `langid=zh` 有效 |
| URL `unquote` 可解析 | 实测 0 条 | **已证伪**，须 `unquote_plus` |

## 7. 待验证清单

| 项 | 验证方法 |
|---|---|
| 症状→任务映射表能否规模化 | 先手写 20 条高频症状，测覆盖率 vs 14,241 任务类型 |
| 单步正文抓取速度 | 抓 50 篇，测 P95 延迟 |
| 英文/其他语言 sitemap 同法可得 | 取 `dozuki-sitemaps/2/en/guide.xml` |
| 其他维修源（YouTube/厂商手册）结构化成本 | 抽 3 个源各 5 条，评估解析工时 |
| 图片对 Agent 的实际价值 | 用多模态模型读 5 张步骤图，看能否识别螺丝规格 |

## 8. 经验回收接口

- **rekit**（手法台账）：本项目的取数手法是可判定取证资产 —— sitemap 绕开 API、`unquote_plus` 陷阱、
  `langid` vs `locale`、Content-Signal 判据、检索层自建。按 rekit 手法台账格式沉淀。
- **Prism**（证据链）：需求/任务/证据三映射，本文件即 Evidence 层，可被 Prism 审计。
