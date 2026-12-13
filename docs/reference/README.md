# 参考资料：五个开源仓库的中文研究资料

> **这份目录是什么**：本项目（agent-for-it-designer / AWF 技术方案设计工作流）在 GitHub 上选出的五个开源仓库，逐个建索引、写研究笔记、把核心材料译成中文。目的是让后续设计 AWF 时，能直接对照成熟做法，而不是重新发明。
>
> **怎么用**：
> - 想知道「某条需求该看哪个仓库」→ 看下面 §1 需求对照表
> - 想快速了解一个仓库值不值得细读 → 读该目录的 `README.md`（研究笔记，六节，含「不要照搬的地方」）
> - 想抄具体做法 → 读该目录下路径与上游一致的译稿
> - 要新增译稿 / 修改体例 → 先读 [`translation-spec.md`](translation-spec.md) 与 [`licenses.md`](licenses.md)

## 1. 需求对照表

| 你的需求 | 优先研究的项目 | 学习重点 | 本地入口 | 关键译稿 |
| --- | --- | --- | --- | --- |
| US 需求澄清 | **Superpowers** | Brainstorming | [`superpowers/`](superpowers/README.md) | [brainstorming/SKILL.md](superpowers/skills/brainstorming/SKILL.md) |
| 代码影响分析 | **Everything Claude Code** | Explore、Review、分析工作流 | [`everything-claude-code/`](everything-claude-code/README.md) | [change-impact](everything-claude-code/skills/change-impact/SKILL.md)、[code-explorer](everything-claude-code/agents/code-explorer.md)、[code-reviewer](everything-claude-code/agents/code-reviewer.md)、[java-reviewer](everything-claude-code/agents/java-reviewer.md) |
| 技术方案设计 | **Matt Pocock Skills** | Specification、Planning | [`matt-pocock-skills/`](matt-pocock-skills/README.md) | [to-spec](matt-pocock-skills/skills/to-spec/SKILL.md)、[to-tickets](matt-pocock-skills/skills/to-tickets/SKILL.md)、[codebase-design](matt-pocock-skills/skills/codebase-design/SKILL.md)、[grilling](matt-pocock-skills/skills/grilling/SKILL.md)、[domain-modeling](matt-pocock-skills/skills/domain-modeling/SKILL.md) |
| 技术方案独立评审 | **Trail of Bits** | 证据、验证、审查标准 | [`trail-of-bits/`](trail-of-bits/README.md) | [differential-review](trail-of-bits/differential-review/SKILL.md)、[spec-to-code-compliance](trail-of-bits/spec-to-code-compliance/SKILL.md)、[DIVERGENCE_RUBRIC](trail-of-bits/spec-to-code-compliance/DIVERGENCE_RUBRIC.md) |
| Java 技术实现 | **Spring Boot Skills** | Java 专业知识封装 | [`spring-boot-skills/`](spring-boot-skills/README.md) | [layered-architecture](spring-boot-skills/layered-architecture/SKILL.md)、[multi-tenancy](spring-boot-skills/multi-tenancy/SKILL.md)、[idempotency-patterns](spring-boot-skills/idempotency-patterns/SKILL.md) |

## 2. 核验到的上游事实（2026-12-13）

五个仓库全部通过 `git ls-remote` / `git clone --depth 1` 实际拉取核验，不是根据搜索结果推断。

| 目录 | 上游仓库 | Star | 许可证 | 核验 commit | 核验日期 |
| --- | --- | --- | --- | --- | --- |
| `superpowers/` | [obra/superpowers](https://github.com/obra/superpowers) | 337k | MIT | `522986dabe61`（v7.1.0, 2026-12-11） | 2026-12-13 |
| `everything-claude-code/` | [affaan-m/ECC](https://github.com/affaan-m/ECC)（原 `everything-claude-code`） | 322k | MIT | `4adeee6732a1`（2026-11-19） | 2026-12-13 |
| `matt-pocock-skills/` | [mattpocock/skills](https://github.com/mattpocock/skills) | 346k | MIT | `7dd7987c1ed6`（2026-12-13） | 2026-12-13 |
| `trail-of-bits/` | [trailofbits/skills](https://github.com/trailofbits/skills) | 8.8k | **CC BY-SA 4.0** | `c8b882174a4a`（2026-12-10） | 2026-12-13 |
| `spring-boot-skills/` | [rrezartprebreza/spring-boot-skills](https://github.com/rrezartprebreza/spring-boot-skills) | 383 | MIT | `073e445f63d1`（2026-12-12） | 2026-12-13 |

> **关于 `everything-claude-code`**：用户给出的名字对应仓库已改名为 `affaan-m/ECC`（旧地址 301 跳转）。GitHub 上还有多个同名 fork（如 `WorldFlowAI/everything-claude-code`，仅 7452 star 且内容更少），本目录只认上游原作 `affaan-m/ECC`。选择依据见该目录 README §3。

## 3. 目录结构

```text
docs/reference/
├── README.md                     ← 本文件：索引与对照表
├── translation-spec.md           ← 译文体例与术语对照（译稿必读）
├── licenses.md                   ← 许可证义务与合规红线
├── licenses/
│   ├── MIT.txt                   ← MIT 正文 + 四个上游的版权行
│   └── CC-BY-SA-4.0.txt          ← CC BY-SA 4.0 法律文本
├── superpowers/
│   ├── README.md                 ← 研究笔记（六节）
│   └── skills/brainstorming/SKILL.md
├── everything-claude-code/
│   ├── README.md
│   ├── skills/change-impact/SKILL.md
│   └── agents/{code-explorer,code-reviewer,java-reviewer}.md
├── matt-pocock-skills/
│   ├── README.md
│   └── skills/{to-spec,to-tickets,codebase-design,grilling,domain-modeling}/SKILL.md
├── trail-of-bits/
│   ├── LICENSE                   ← 本目录独立按 CC BY-SA 4.0 发布
│   ├── README.md
│   ├── differential-review/{SKILL,methodology,reporting}.md
│   └── spec-to-code-compliance/{SKILL.md,DIVERGENCE_RUBRIC.md}
└── spring-boot-skills/
    ├── README.md
    └── {layered-architecture,domain-driven-design,multi-tenancy,idempotency-patterns,
        event-driven-messaging,rest-api-conventions,flyway-migrations}/SKILL.md
```

译稿目录结构刻意与上游保持一致（`skills/<name>/SKILL.md`、`agents/<name>.md`），这样对照上游 diff 时路径不变。

## 4. 五个仓库分别补 AWF 的哪块

AWF 与上游最大的结构差异：**上游是「让 agent 把代码写出来」，AWF 是「让 agent 把设计文档写出来且不改业务代码」**。所以下面按「能借什么」而不是「能装什么」来说。

| AWF 阶段 | 现状（本项目已有） | 上游补的缺口 | 来源 |
| --- | --- | --- | --- |
| A1 获取 | 确定性取数器 + 快照固化 | 边界判定没有「先读再问」的纪律条文 | superpowers `brainstorming` 的 *Look Before You Ask* |
| A2 澄清 | `open_questions` 平铺清单 + CE/AE 要素 | 问题之间没有依赖关系，一轮问不全 | mattpocock `grilling` 的**设计树 + 前沿** |
| A3 影响 | 三级检索阶梯 + 证据九型 | 六问里缺「发布」与「文档」两类；未知项词表不统一 | ECC `change-impact` 的六问 + `unverified` |
| A4 设计 | 产物模板 + D/I 检查项 | 规格说明的「不适用项必须显式写出」；术语表事后填 | mattpocock `to-spec`、`domain-modeling` |
| A5 评审 | 八层评审 + findings 四档 | 证据强度分级、「规格 vs 实现」的语义分类 | Trail of Bits `DIVERGENCE_RUBRIC`、`spec-to-code-compliance` |
| 全域 | HIS 五个封装（common-*） | 私有封装之前的地基、识别「绕过框架」的对照基线 | spring-boot-skills 46×2 个技能 |

## 5. 三条跨仓库共同结论

读完五个仓库后，有几条是**多个仓库独立指向同一方向**的，可信度最高：

1. **技能要「可判定」而不是「可理解」**。spring-boot-skills 的每个技能把「违反后果」写成可检查的形态（如「响应里出现实体类 = 失败」），Trail of Bits 把分歧写成评分表。AWF 的 C 规则与检查项已经是这个方向，但模板层面的措辞仍偏描述性。

2. **「证据」必须分级，否则等于没有证据**。ECC 用 `unverified` 标未知、AWF 用 `evidence_gap`/`needs_runtime_confirm`、Trail of Bits 用严重度 + 「命名不算证明」。三家都在解决同一个问题：**模型倾向于把「看起来像」当「是」**。

3. **上游的技能普遍假设「执行能力」，AWF 必须假设「只读」**。superpowers 的 `subagent-driven-development`、mattpocock 的 `implement-spec`、spring-boot-skills 的代码生成意图，在 AWF 里都无处落地。这不是缺陷，是载体不同——所以本目录每份研究笔记都有「不要照搬的地方」一节，且多数条目都落在这条上。

## 6. 维护

| 动作 | 怎么做 |
| --- | --- |
| 新增一个仓库 | 建目录 → 写六节 README → 在 §1/§2 登记 → 在 `licenses.md` §1 登记许可证 |
| 上游更新 | 按 `licenses.md` §5 的四个步骤做，`git diff` 已译文件后重译受影响小节 |
| 校对译稿 | 修改译稿头部「校对状态」为 `已人工校对 <日期> <校对者>` |
| 发现误译 | 直接改，并在文件末尾加一行 `<!-- 修订：<日期> <说明> -->` |

**当前状态**：五份研究笔记与全部译稿均为 **AI 初译，待人工校对**。术语一致性与技术准确性需要按 `translation-spec.md` §3 逐条核对后才能作为对外材料使用。
