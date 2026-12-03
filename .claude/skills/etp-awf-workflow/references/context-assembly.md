# 上下文装配与交接

**读者与使用时机**：A0 在派发 A1–A5 前装配 prompt 时、各子代理判断「我该读什么、不该读什么」时。目的有两个：避免检索到不同版本文档导致结论冲突，也避免上下文被无关代码淹没。子代理无跨调用记忆，缺一项它就会去猜。

## 1. 读取白名单

六行全部按最终方案改写。**关键变化**：A1 必须读 L0/L1（否则无法判断「哪些内容属于 ETP 后端」）；A3/A4/A5 增加平台能力目录与运行时证据通道。

| 阶段 | 必读 | 可读 | 禁止 |
| --- | --- | --- | --- |
| A0 | manifest、artifact-manifest、基线（含 `worktree`/`platform_context`/`runtime_channels`）、portfolio、各阶段产物 | 仓库状态、`git worktree list`、`git show`、校验脚本 | 写业务结论；替用户填审批 |
| A1 | US 标识/链接、`etp-requirement-fetch`、ART-01、**`AGENTS.md` 的 L0（财经云系统架构）与 L1（ETP 关联交易）**、已有 `01-source/` | 用户补充材料、`docs/knowledge/etp/glossary.md` | 解释业务规则、写 AC、读源码、评估可行性 |
| A2 | ART-10、ART-11、ART-01、`docs/knowledge/etp/glossary.md`、命中的 L2 模块文档 | 图谱的业务能力列表、历史 US、`etp-legacy-saas-analysis` | 大范围读源码、A3 及以后产物、给实现方案 |
| A3 | ART-20、ART-22、ART-01（含 `worktree`）、ART-04、`etp-code-graph-query`、**`etp-platform-capability`**、**`etp-runtime-evidence`**、L2 模块文档；运行时通道：R1 `dbx` 只读、R2 `ij-debugger` logpoint（按 `runtime_channels.available` 启用） | 相关历史设计、模块规范、R3/R4 已登记入口 | 读 A4 产物（不存在）、给实现方案、改需求 |
| A4 | ART-20/22/30/31/32、ART-01、**`etp-data-schema-design`**、**`etp-api-mq-design`**、**`etp-platform-capability`**（逐条比对 `constraints[]`）、`etp-design-doc-writing`、L0/L1 | 现有实现代码、类似功能、历史 ADR、编译态核查（`ide_diagnostics`） | 重读全仓库、扩大影响范围 |
| A5 | 全部正式产物、ART-01、ART-04、`etp-design-review`、`etp-data-schema-design`（`60-checkpoints` 全读）、`etp-api-mq-design`（`50-checkpoints` 全读）、`etp-legacy-saas-analysis`、`etp-platform-capability`；独立检索工具：L1 语义、L2 图谱、R1 `dbx`、R2 `ij-debugger` | 独立检索图谱与代码 | 把 A1–A4 结论当证据、复用 A3 的检索结果、直接改设计产物 |

**知识层三级强制阅读**：L0 平台级 = `AGENTS.md` 第 1 章；L1 子产品级 = `AGENTS.md` 第 2 章 + `docs/knowledge/etp/**`；L2 模块级 = `docs/knowledge/modules/<module>.md` + 模块内 `AGENTS.md`（按 `applicable_modules` 命中）。L0/L1 缺失时 workflow 停在 `CREATED`，不得开始 A1；每个阶段的产物必须写 `platform_context_ref`（含 `content_hash`），由八步校验第 8 步与 C12 检查。

**检索阶梯**（写进 `AGENTS.md`、Skills 与子代理 prompt 三处，只写一处等于没生效）：L1 `intellij-index` 语义检索 → L2 知识图谱 → L3 静态降级。找定义、找引用、找实现、找调用链**必须先 L1**；L1 结论仍要落 `path:line`；降级必须登记 `retrieval_mode` 与被禁用的级别。

**运行时证据四通道**：R1 `dbx` 数据库只读、R2 `ij-debugger` logpoint 实值、R3 平台 Skill 声明的中间件查询入口、R4 可观测平台。未登记入口的通道视为不可用，不得即席「试试能不能查」。

## 2. 版本纪律

- 只读 manifest 中登记的版本；发现磁盘上有更新文件但 manifest 未登记，先报告并让 A0 处理。
- 不允许把 `history`、`revision-history` 里的旧版本当作当前输入。
- 上游标 `STALE` 时，下游不得继续生成最终结论。
- 原始需求快照（`01-source/`）只读；需要修正必须重新获取并生成新版本。
- `worktree.head_commit` 与 `base_commit` 不一致时，任何阶段都不得开始（不是「先做再补」）。

## 3. 上下文预算

A3 与 A5 的检索预算是硬性的：A5 是**下限**（不足即 C15 失败），A3 是上限（超限要登记 `truncated` 并降级置信度）。

| 阶段 | 输入预算 | 检索预算 | 超限处理 |
| --- | --- | --- | --- |
| A1 | US 全文 + ≤30 张图片/附件 + ≤10 个外部链接 | — | 图片逐张多模态识读，读一张立即落盘识读卡；超 30 张按「正文直接引用 → 流程图/原型/表格 → 装饰图」分批，分批评不完的登记 gap |
| A2 | ART-10 全文 + ≤5 份规范 + ≤20 个能力节点 | — | 规范只取命中条款 |
| A3 | ART-20 全文 + 图谱摘要 | **L1 ≤60 次、L2 ≤20 次、R1 ≤10 次、R2 ≤5 次** | 按模块分批，先宽后窄；超限记 `truncated` 并降级置信度，写入 `retrieval_stats` |
| A4 | ART-30 全文 + 相关文件片段 + D/I 规范 | L1 ≤30 次、R1 ≤5 次 | 代码只读涉及的方法与相邻封装；规范按渐进式只读命中文件 |
| A5 | 全部产物 | **L1 ≥10 次（下限）、L2 ≥3、R1 ≥1、R2 ≥1（通道可用时）** | 独立预算不得压缩、不得借用 A3 的检索结果 |

A3/A5 的检索次数必须写进产物（ART-30 `retrieval_stats`、ART-50 `independent_verification`），否则 C15 判 `fail`。理由很直接：没有这个数字，「独立检索」就会退化成一句话。

## 4. 派发 prompt 装配清单（12 项，不得省略任一项）

- [ ] 1. Agent 名称与阶段号
- [ ] 2. 必读文件绝对路径（含 Skill 与 references 的渐进式加载指令）
- [ ] 3. 输入产物路径与版本（`A2-001:v2`）
- [ ] 4. 基线四项 + `worktree.path/branch/base_commit/head_commit`
- [ ] 5. **知识层路径与哈希**（L0/L1 的 `path`、`section`、`content_hash`；命中的 L2 模块）
- [ ] 6. 本阶段输出目录（只许写这里）
- [ ] 7. 适用检查项清单（S/D/I 三类，按 `change_tier` 裁剪；C 规则按 `verify_mode` 裁剪）
- [ ] 8. **运行时通道状态**（R1–R4 哪些可用、连接名、未登记入口的通道名称）
- [ ] 9. 批次依赖与冲突（ART-04 摘要，含 `conflict_registry` 相关条目）
- [ ] 10. 本轮修订指令（`REV-NNN` 原文与轮次）
- [ ] 11. 硬约束（不写代码、证据格式九型、双产物纪律、检索阶梯、模式行为）
- [ ] 12. 返回格式（`STAGE_SCHEMA`，≤15 行摘要）

## 5. 子代理返回契约

只返回摘要，不回传全文：

```text
stage: A3
artifacts: impact-package.yaml(A3-001:v1), impact-analysis.md, evidence-manifest.yaml
counts: mandatory=4, potential=8, high_risk=10, evidence_gaps=2
retrieval: ide_index=42, graph=11, static=8, dbx=3, logpoint=1, degraded=[]
channels: R1 used(etp_dev_readonly), R2 used, R3 unavailable(入口未登记), R4 unused
elements: CE-01 命中, AE-07 命中（needs_runtime_confirm 未关闭）
blocked: IMPACT-007 缺少运行时证据
need_human: 确认关联交易变更事件的消费者是否在本次范围
next: A0 校验 C03/C04/C19，随后进入 G2
```

A0 收到摘要后必须自行读文件复核，摘要不作为验收依据。

## 6. 常见反模式

- 把所有历史文档一股脑塞给 A2 → 引用过期规范，稀释关键条款。
- A1 顺手解释业务规则 → 越过获取边界，产生未经确认的「需求」。
- A1 完全不读 L0/L1 → 无法判断子产品边界，把相邻产品的功能当成 ETP 后端（本方案已把这条从「禁止」改成「必读」）。
- **跳过 L1 直接用 grep** → 语义结论缺失，引用集合不可信，该证据不得进入 A5 独立复核。
- **把 `quick` 产物当交付依据** → 无评审的 `DRAFT` 被当设计交接，缺口只在 ART-49 里。
- **未登记平台入口就即席查询**（配置中心、MQ 控制台）→ 结果不可复现、可能越权；正确做法是写 `evidence_gap` 或走人工门禁。
- A3 只查图谱不查代码 → 图谱漂移未发现。
- A5 复用 A3 的检索结果 → 共同盲区。
- 把 Markdown 当唯一产物 → 无法机器校验覆盖与追溯；反之把渲染件当事实源也一样错。
- 子代理顺手改了别的阶段文件 → 版本与责任混乱。
