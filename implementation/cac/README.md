# `.cac` —— AWF 技术方案设计工作流（V6）

**交付的是编排与校验资产，不是应用代码。** 不写业务代码、不做 Code Review、不做发布。
设计基线：仓库根 `Agent技术方案/README.md`（分章节文档位于 `Agent技术方案/`）。

---

## 1. 安装

本目录是一个 Claude Code 插件（`cac-awf`）。

```text
# 方式一：从本仓库的 marketplace 安装（推荐）
/plugin marketplace add <owner>/agent-for-it-designer
/plugin install cac-awf --marketplace <owner>/agent-for-it-designer

# 方式二：本地目录直接加载（开发/验证用，不写入配置）
claude --plugin-dir /path/to/agent-for-it-designer/.cac
```

安装后组件带 `cac-awf:` 命名空间前缀。

## 2. 快速开始

```text
# 1. 启动（base_commit 由人定；只有 master 最新节点可默认）
/cac-awf:start US-2026-001 --tier T1 --worktree /abs/path/wt

# 2. 推进（WF1：A1 → A2 → 渲染 ART-26 → WAITING_G1）
/cac-awf:run

# 3. 门禁：先预览阻断项与 ART-26 问题文档，再记录实名决定与答复
/cac-awf:gate G1
/cac-awf:gate G1 --decision APPROVED --approver 张工

# 4. G1 通过后推进：A0 执行 B0（baseline.mjs）冻结基线，再启动 WF2
/cac-awf:run

# 5. 查进度（只读）
/cac-awf:status
```

入口约定见 [CAC.md](CAC.md)。产物在 `docs/awf/<US-ID>/`。

### 操作技能只能由用户手动调用

六个操作技能（`start` / `run` / `gate` / `status` / `rerun` / `batch`）带
`disable-model-invocation: true`：**模型不能自行触发它们**，只有用户能通过斜杠命令调用。
它们写全局状态、记录人工门禁；如果模型能自己调 `cac-gate`，就能自己给自己放行（P6 人工最终决策）。

---

## 3. 组成

| 组成 | 位置 | 作用 |
| --- | --- | --- |
| 入口约定 | `CAC.md` | 三层责任 + 适配器、硬性规则、何时启用 |
| 配置根 | `cac-config.yaml` | 路径与默认值的**唯一**事实源（V6：预算/轮次/终止/B0 冻结/项目技能/AC） |
| 两个固定 Workflow | `workflows/wf1-requirement.js`、`wf2-design.js` | WF1：A1→A2→ART-26→G1；WF2：入口 C28→A3→G2→A4→A5→G3/终止 |
| 五个专业 Subagent | `agents/a1…a5-*.md` | 需求获取、需求结构化、影响分析、技术设计、独立评审 |
| 确定性校验适配器 | `lib/verify.mjs` + `lib/*.mjs` | C01–C29、规范化哈希、ART-43 机械生成、门禁阻断项、视图渲染 |
| B0 基线冻结器 | `lib/baseline.mjs` | 入口校验 → baseline_id → 逐文件哈希 → ART-05 + launch_manifest |
| 取数器 | `lib/fetch.mjs` | 确定性取回正文/附件并固化快照（纯 IO） |
| 派发记录器 | `lib/dispatch.mjs` | 派发前预算检查 + `ART-00.dispatches[]` 记录（C29） |
| 25 个技能 | `skills/cac-*/SKILL.md` + `skills/project-*/SKILL.md` | 10 领域 + 6 操作 + 9 个项目技能槽位（本版未建设） |
| 自测 | `test/*.test.mjs` | 适配器、取数、e2e、编排约束、结构一致性 |

---

## 4. 确定性 CLI

**零 npm 依赖**（目标仓库是 Java 项目，不该为它装 node_modules）。YAML 子集自己实现（`lib/yaml.mjs`）。

```bash
# 校验某阶段（退出码 0 = 通过，1 = 有规则 FAIL，2 = 输入错误）
node .cac/lib/verify.mjs --us US-2026-001 --stage A3
node .cac/lib/verify.mjs --us US-2026-001 --stage B0   # B0 / WF2 入口：C28 + C12 + C09
node .cac/lib/verify.mjs --us US-2026-001 --stage G1   # 问题文档闭环：C27

# 覆盖矩阵（ART-43）
node .cac/lib/verify.mjs --us US-2026-001 --coverage
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage

# 人读视图（不参与判定）
node .cac/lib/verify.mjs --us US-2026-001 --render ART-26   # 问题文档
node .cac/lib/verify.mjs --us US-2026-001 --render ART-53   # 终止报告（仅 TERMINATED）
node .cac/lib/verify.mjs --us US-2026-001 --render-all      # 全部可按需视图

# 只读 manifest 摘要
node .cac/lib/verify.mjs --us US-2026-001 --manifest

# C01–C29（C18 已退役，不列出）
node .cac/lib/verify.mjs --list-checks

# B0 需求基线冻结（仅 G1 APPROVED 后由 A0 执行）
node .cac/lib/baseline.mjs --us US-2026-001

# 派发预算检查 / 派发记录
node .cac/lib/dispatch.mjs --us US-2026-001 --check --stage A3 --role A3 --purpose produce
node .cac/lib/dispatch.mjs --us US-2026-001 --record --stage A3 --role A3 --purpose produce

# 确定性取数
node .cac/lib/fetch.mjs --us US-2026-001 --source <path-or-url>
```

`verify.mjs` 输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

### 三条纪律

| 纪律 | 实现 |
| --- | --- |
| 判不了 → 不默认通过 | 进 `pendingHuman`，在门禁里要求审批人逐条给结论 |
| 空集通过 → 标记 | `vacuous: true`，避免「没检查」被读成「检查通过」 |
| 适配器不提状态迁移 | `stateAfterSuggested` 恒为 `null`；路由由 Workflow 的固定表决定 |

### 机械可判定的事不交给 LLM（P9）

存在性、集合包含、相等比较、ID 引用闭合一律脚本判定。语义判断进 `pendingHuman` 交人或 A5。

---

## 5. 自测

```bash
node .cac/test/run-all.mjs
```

| 套件 | 覆盖 |
| --- | --- |
| `adapter.test.mjs` | 常量（18 状态/C01–C29/预算）、C 规则正负例、门禁纪律、状态/派发/终止、ART-26 投影 |
| `fetch.test.mjs` | 取数器幂等、快照只读、不猜、保留判断 |
| `e2e.test.mjs` | 各阶段 CLI、B0 冻结与 C28 篡改检测、重冻结 supersedes、ART-26/ART-53 渲染、ART-43、dispatch |
| `workflow.test.mjs` | 编排约束、派发预算、REBASELINE 交接、wf2_rework_round→TERMINATED、A5 独立性 |
| `structure.test.mjs` | 资产齐全性、唯一事实源、职责边界、配置路径、插件打包 |

---

## 6. 设计取舍

1. **两个 Workflow 而不是一个大编排**：业务编排只有 WF1/WF2；B0 是确定性适配器；需求返工经 A0 的 REBASELINE 交接而不是嵌套调用。
2. **校验用脚本不用子代理**：专业自检不能替代独立校验，且适配器必须确定性。只有 A1–A5 可被派发（C29）。
3. **A4 不自算 ART-43**：设计负责专业内容，适配器算引用，A5 独立判断。
4. **AC 独立成文件 ART-25**：TDD 输入契约；改一条 `expected` 等于改“什么算做对”，因此纳入 B0 冻结。
5. **冻结是哈希事实**：B0 生成 ART-05，WF2 入口 C28 复算；改一个字节即 BLOCKED。
6. **返工统一 3 轮，超限 TERMINATED**：不是可恢复的 BLOCKED；ART-53 终止报告保留部分产物并供下一次实例引用。
7. **没有运行模式**：门禁恒为必需；快慢只由 `change_tier` 表达，降级必须留痕并可见。
8. **零 npm 依赖**：YAML 子集自己实现（`lib/yaml.mjs`），目标仓库不需要 `node_modules`。

---

## 7. 与 `.claude/` 的关系

仓库里另有一套 `.claude/` 实现（单 `awf.js` + `etp-awf-controller` + `C01–C24` + `verify_mode` 三值）。
**两者不是同一套规则的不同写法**：状态字段、门禁阻断项、产物路径、C 规则编号都有差异。**选定一套跑，不要混用。**

---

## 8. 非目标

- 不生成业务代码、不做 Code Review、不做发布
- 不替代人工需求判断与架构决策；只负责把决策过程结构化、把证据摆出来
- 不保证「一次生成即正确」；质量来自门禁、证据与独立评审，而不是模型自信
- M9/M10/M11（召回率、精确率、语义幻觉率）需回归集与语义校验器，**本期不可用**，不得作为门禁阈值
