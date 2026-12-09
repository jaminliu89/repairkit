# METHODS · 取数手法台账

> 每一手都可被机器判定。格式对齐 rekit 手法台账语义：
> **手法 / 触发场景 / 判据 / 失效条件 / 证据 / 校验命令**
> 校验命令退出码非 0 即该手法在当前环境不再成立。

这不是本项目专属经验 —— 任何「有 API 限制但不完全封闭」的数据源都适用。

---

## M1 · sitemap 绕开 API 做全量枚举

| 项 | 内容 |
|---|---|
| **触发场景** | 官方 API 有速率限制 / 需要 key / 或检索能力很弱，但站点本身是公开可读的 |
| **手法** | 取 `robots.txt` 里的 `Sitemap:` 声明 → sitemap index → 各分片 `<loc>` 全量 URL。URL 本身常带结构化信息（分类/ID/标题），足以建索引而无需抓正文 |
| **判据** | sitemap 可匿名 GET 且返回 XML；分片 `<loc>` 数量稳定 |
| **实测** | iFixit `zh.ifixit.com/sitemap/guide.xml` → 302 → `dozuki-sitemaps.s3.amazonaws.com/2/zh/guide.xml`；3 分片共 **56,046** 条，10.7MB，8.7s |
| **失效条件** | ① robots.txt 移除 Sitemap 声明 ② sitemap 改为需鉴权 ③ URL 结构变更导致解析率骤降 ④ 数量跌破阈值 |
| **避坑** | `www.ifixit.com/sitemap.xml` 是 302 需跟随；子站路径 `/sitemap/guide.xml` 不是 `sitemap_guide.xml` |
| **校验** | `node scripts/checks/c2-index-integrity.mjs` |

**为什么比抓页面强**：10.7MB / 8.7 秒拿到全站索引，而逐页抓 56k 篇需数小时且触发反爬。

---

## M2 · 合规判据必须读一手 Content-Signal，不读二手转述

| 项 | 内容 |
|---|---|
| **触发场景** | 需要给 AI 使用第三方站点的内容，判断「能不能用」 |
| **手法** | 直接读目标站 `robots.txt`，找 `Content-Signal:` 行，逐键判断。**不采信任何第三方项目 README 的许可描述** |
| **判据** | `search=yes` → 可建索引返回链接/短摘录；`ai-input=yes` → 可做 RAG 实时取数；`ai-train=no` → 不可训练 |
| **实测** | iFixit `Content-Signal: search=yes, ai-input=yes, ai-train=no` |
| **失效条件** | 任一键值变化 → **立即停止对应能力**，非「以后再说」 |
| **踩坑实录** | 首轮判断为「商用需申请授权」——**已证伪**。该结论转述自 `Dthen/ifixit-mcp` README，未读一手 robots.txt。一手证据显示 `ai-input=yes` 明文放行 |
| **校验** | `node scripts/checks/c3-compliance-signal.mjs`（实时拉取并断言，上游一变更即 FAIL） |

### 这条手法的通用价值

`Content-Signal` 是 EU DSM Directive 2019/790 第 4 条下的**明示保留权利**声明。它的语义比 CC 协议更精确地对准「AI 怎么用」这个问题：

- CC BY-NC-SA 回答「能不能复制/分发/改编」
- Content-Signal 回答「能不能喂给模型 / 能不能训练 / 能不能建索引」

**给 AI 用内容，后者才是对口判据。** 只看 CC 协议会得出过度保守的结论（本项目第一轮就是这样）。

---

## M3 · 上游检索坏 ≠ 数据缺失（最危险的误判）

| 项 | 内容 |
|---|---|
| **触发场景** | 官方搜索 API 对某语言返回 0 条，容易推断「该语言数据稀少，需要自建」 |
| **手法** | 用**不依赖上游检索**的方式统计实际数据量（sitemap 计数 / 分类遍历），再判断 |
| **判据** | 若 sitemap 计数 ≫ 搜索命中数，则问题在检索层，不在数据层 |
| **实测** | iFixit 搜索 API：`/search/电池` → **0 条**；`/search/换屏` → 2 条。但 sitemap 中中文指南 **56,037 条**。结论：中文分词/索引坏了，数据全在 |
| **失效条件** | sitemap 计数与搜索命中同量级时，说明数据本身确实稀少 |
| **代价** | 若误判，产品决策会完全走偏（会去做「从零建中文库」这种十倍工作量的事） |
| **校验** | 对比 `c2` 的 unique 数与上游 search API 的 totalResults |

---

## M4 · URL 结构即索引（注意 `+` 编码陷阱）

| 项 | 内容 |
|---|---|
| **触发场景** | URL slug 形如 `/<分类>/<设备名> <任务名>/<id>` |
| **手法** | 直接解析 slug 拆出「设备 + 任务」，零额外请求建倒排索引 |
| **踩坑** | iFixit 用 **`+` 表示空格**（form encoding）。`decodeURIComponent`/Python `unquote` 不处理 `+` → **解析出 0/56046 条**（实测踩过，一度以为格式不匹配） |
| **正解** | `decodeURIComponent(raw).replace(/\+/g, ' ')` 或 Python `unquote_plus` |
| **判据** | 解析率 ≥ 99% |
| **实测** | 修正后 56,037/56,046 = **100%**（另 3 条是 `zh.ifixit.com/Guide` 根 URL，非指南） |
| **校验** | `node scripts/checks/c2-index-integrity.mjs` |

### 衍生坑：`/Teardown/` 被漏掉

iFixit 有三类内容路径：`/Guide/`、`/Teardown/`、`/Answers/`。
只匹配 `/Guide/` 会漏掉 **1,921 篇 teardown**（拆解报告，常含芯片级信息，比维修指南更细）。
解析率从 91.1% → 100% 就是靠补上这一条。

### 衍生坑：中文 slug 常无空格

`/Guide/初代iPod后盖更换/364` —— 设备名与任务名之间没有空格，`lastIndexOf(' ')` 返回 -1。
**不能丢弃**（会误杀大量中文指南），应设 `device=''`、`task=整个 slug`。
当前索引含设备名比例 94.4%，其余 5.6% 属此类。

---

## M5 · 判定器不得扫描自身（自指假阳性）

| 项 | 内容 |
|---|---|
| **触发场景** | 写合规扫描脚本，检查「代码里有没有引用禁止路径」 |
| **踩坑** | 脚本本身必然包含该路径字符串 → 永久假阳性，判定永远 FAIL |
| **正解** | 只扫**会真的发起请求**的目录（运行时源码），排除 `scripts/checks/` |
| **实测** | `c1-data-hygiene.mjs` 第一版扫全仓，抓到自己的 `c3` 和 `c1`，报 FAIL |
| **通用教训** | 任何「扫描违规模式」的判定器都要先回答：**它会不会扫到自己？** |

---

## 回收接口

| 消费方 | 入口 |
|---|---|
| rekit | 每条手法的「校验命令」即 fail-closed 断言，可直接作为 case check 接入 |
| Prism | 见 `docs/EVIDENCE.md` 的 Requirement / Task / Evidence 三映射 |
| 其他 Agent | 按 M1–M5 的场景表复用，不限于维修领域 |
