# `.cac` —— AWF 技术方案设计工作流

**交付的是编排与校验资产，不是应用代码。** 不写业务代码、不做 Code Review、不做发布。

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
# 1. 启动（base_commit 由人定，只有 master 最新节点可默认；run_mode 无默认值）
/cac-awf:start US-2026-001 --run-mode final --tier T1 --worktree /abs/path/wt

# 2. 推进（按状态自动决定启动 WF1 还是 WF2）
/cac-awf:run

# 3. 门禁（先预览，再记录实名决定）
/cac-awf:gate G1
/cac-awf:gate G1 --decision APPROVED --approver 张工

# 4. 查进度（只读）
/cac-awf:status
```

入口约定见 [CAC.md](CAC.md)。产物在 `docs/awf/<US-ID>/`。

### 操作技能只能由用户手动调用

六个操作技能（`start` / `run` / `gate` / `status` / `rerun` / `batch`）带
`disable-model-invocation: true`：**模型不能自行触发它们**，只有用户能通过斜杠命令调用。

这不是限制，是本工作流的硬性规则：它们写全局状态、记录人工门禁。
如果模型能自己调 `cac-gate`，就能自己给自己放行——门禁就失效了（P6 人工最终决策）。

---

## 3. 组成

| 组成 | 位置 | 作用 |
| --- | --- | --- |
| 入口约定 | `CAC.md` | 三层责任、硬性规则、何时启用 |
| 配置根 | `cac-config.yaml` | 路径与默认值的**唯一**事实源 |
| 两个固定 Workflow | `workflows/wf1-requirement.js`、`wf2-design.js` | WF1：A1→A2→G1；WF2：A3→G2→A4→A5→G3 |
| 五个专业 Subagent | `agents/a1…a5-*.md` | 需求获取、需求澄清、影响分析、技术设计、独立评审 |
| 确定性校验适配器 | `lib/verify.mjs` + `lib/*.mjs` | C01–C20、规范化哈希、ART-43 机械生成、门禁阻断项 |
| 16 个技能 | `skills/cac-*/SKILL.md` | 10 个领域技能 + 6 个 A0 操作技能 |
| 自测 | `test/*.test.mjs` | 149 项 |

---


## 4. 确定性校验适配器

校验能力属于 Workflow Runtime 的确定性适配器，不能借 A0 或临时子代理冒充。这里是 Node 脚本，**零 npm 依赖**（目标仓库是 Java 项目，不该为它装 node_modules）。

```bash
# 校验某阶段（退出码 0 = 通过，1 = 有规则 FAIL，2 = 输入错误）
node .cac/lib/verify.mjs --us US-2026-001 --stage A3

# 只生成/复算覆盖矩阵（不写盘）
node .cac/lib/verify.mjs --us US-2026-001 --coverage

# 机械生成并写入 ART-43（仅 A4；保留 A4 写的 note）
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --write-coverage

# 只读 manifest 摘要
node .cac/lib/verify.mjs --us US-2026-001 --manifest

# C01–C20 与阶段归属
node .cac/lib/verify.mjs --list-checks
```

输出 `VERIFY_SCHEMA`：`{passed, stage, checks[], failures[], pendingHuman[], coverage, stateAfterSuggested: null}`。

### 三条纪律

| 纪律 | 实现 |
| --- | --- |
| 判不了 → 不默认通过 | 进 `pendingHuman`，在门禁里要求审批人逐条给结论 |
| 空集通过 → 标记 | `vacuous: true`，避免「没检查」被读成「检查通过」 |
| 适配器不提状态迁移 | `stateAfterSuggested` 恒为 `null`；路由由 Workflow 的固定表决定 |

### 机械可判定的事不交给 LLM（P9）

存在性、集合包含、相等比较、ID 引用闭合一律脚本判定。语义判断（「这个影响是否成立」「剔除理由是否成立」）进 `pendingHuman` 交人或 A5。

---

## 5. 自测

```bash
node .cac/test/run-all.mjs
```

| 套件 | 项数 | 覆盖 |
| --- | --- | --- |
| `adapter.test.mjs` | 82 | C01–C20 正负例、证据模型、状态迁移、门禁纪律、仅措辞判定 |
| `e2e.test.mjs` | 14 | 读盘链路、规范化哈希、手改检测、ART-43 写入与 note 保留 |
| `workflow.test.mjs` | 22 | 编排约束、返工与交接边界、路由覆盖 17 状态 |
| `structure.test.mjs` | 31 | 资产齐全性、唯一事实源、职责边界、路径登记 |

负例覆盖包括：

- 缺 AC 的需求 → C01 FAIL（G1 必须拦下）
- 假 `file:line`（证据缺 `reference`）→ 证据模型 FAIL
- 推断被当已确认需求 → C02 FAIL
- 代码现状写成需求 → C02 FAIL
- 图片整图判前端丢掉后端信号 → C13 FAIL
- 手改 Markdown → C18 FAIL
- 事实源被手改但未重算哈希 → C18 FAIL
- A5 独立检索不足 10 次 / 复用 A3 → FAIL
- 门禁空审批人 / 角色名 / Agent 代批 → 拒绝
- 阻断项未清零的 `APPROVED` → 拒绝
- 没有 `mitigation` 的 `accepted_gaps` → 拒绝

---

## 6. 设计取舍

1. **两个 Workflow 而不是一个大编排**：业务编排只有 WF1/WF2 两个固定流程，需求返工经 A0 交接而不是嵌套调用。
2. **校验用脚本不用子代理**：专业自检不能替代独立校验，且适配器必须确定性。子代理会「感觉」，脚本不会。
3. **A4 不自算 ART-43**：设计负责专业内容，编排只算引用，评审独立判断。
4. **C04/C10 是 post_gate**：它们需要 `approvals` 才能判，不能在阶段落盘时跑。
5. **零 npm 依赖**：YAML 子集自己实现（`lib/yaml.mjs`），目标仓库不需要 `node_modules`。
6. **`run_mode` 无默认值**：`cac-config.yaml` 里显式 `run_mode: null`，缺失即拒绝启动。

---

## 7. 与 `.claude/` 的关系

仓库里另有一套 `.claude/` 实现（单 `awf.js` + `etp-awf-controller` + C01–C24 + `verify_mode` 三值）。

**两者不是同一套规则的不同写法**：状态字段、门禁阻断项、产物路径、C 规则编号都有差异。**选定一套跑，不要混用。**

| 项 | `.cac`（本实现） | `.claude/` |
| --- | --- | --- |
| 编排 | 两个固定 Workflow | 单 `awf.js` + batch |
| 子代理 | A1–A5 五类，无 controller | 五类 + controller |
| 机械校验 | Node 脚本（确定性） | controller 子代理 |
| C 规则 | C01–C20 | C01–C24 |
| 模式 | `run_mode` + `change_tier` | `verify_mode` 三值 |
| 覆盖矩阵 | 适配器生成 | controller 计算 |

---

## 8. 非目标

- 不生成业务代码、不做 Code Review、不做发布
- 不替代人工需求判断与架构决策；只负责把决策过程结构化、把证据摆出来
- 不保证「一次生成即正确」；质量来自门禁、证据与独立评审，而不是模型自信
- M9/M10/M11（召回率、精确率、语义幻觉率）需回归集与语义校验器，**本期不可用**，不得作为门禁阈值
