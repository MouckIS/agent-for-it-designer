---
name: project-index
description: 项目通用代码技能索引（占位）。回答某个 US 应加载哪几个 project-* 技能（八个槽位：starter/web/tenant/persistence/integration/observability/testing/conventions），以及加载顺序、上限与缺失降级规则。
metadata:
  slot: index
  applicable_stages: [A0, A1, A2, A3, A4, A5]
  applicable_modules: []
  priority: high
  verified_against: null
  owner: 待架构组填写
  status: DRAFT
---

# project-index · 项目技能索引（槽位占位）

**本版只预留槽位，未建设。** 索引自身也是占位：缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 证据替代。

## 1. 这个技能回答什么

`project-index` 是 A0 无条件加载的唯一项目技能，回答：**这个 US 应该加载哪几个 `project-*` 技能**。其余项目技能一律按槽位按需加载，不按目录扫描。

## 2. 八个槽位

| 槽位 | 技能文件 | 管什么（待建设） |
| --- | --- | --- |
| `starter` | `project-starter/SKILL.md` | 自研 Starter 与自动装配 |
| `web` | `project-web/SKILL.md` | Web 层约定：统一返回体 / 全局异常 / 参数校验 |
| `tenant` | `project-tenant/SKILL.md` | 多租户与上下文传递 |
| `persistence` | `project-persistence/SKILL.md` | 持久层：MyBatis/JPA 用法、分页、审计字段、逻辑删除 |
| `integration` | `project-integration/SKILL.md` | 集成：MQ 生产消费模板、Feign、重试与幂等 |
| `observability` | `project-observability/SKILL.md` | 可观测：日志规范、Trace、指标、审计切面 |
| `testing` | `project-testing/SKILL.md` | 测试基建：测试基类、Mock 约定、数据准备（与 `ART-25` 对接） |
| `conventions` | `project-conventions/SKILL.md` | 编码与命名规范、包结构、错误码表 |

## 3. 加载纪律（§3.10，四条）

1. **按槽位加载，不按目录扫描**：槽位由 US 的模块与变更类型决定；其余技能按 `applicable_modules` 与 `priority` 命中。
2. **每个任务最多加载 3 个**（配置根 `project_skills.max_load_per_task`）：超出按 `priority` 截断，并在 `STAGE_SCHEMA` 记 `skills_skipped[]`。
3. **技能只提供「项目怎么做」，不提供「这次该怎么做」**：技能中出现具体 US 的结论即判失效，不得把技能写成第二份设计。
4. **A5 可加载但不得据以复用 A4 的结论**：A5 用技能判断「设计是否符合项目惯例」，是独立的第二意见，不是引用。

## 4. 缺失与过期时的降级（`missing: evidence-gap`）

- **本索引缺失/未建设**：A0 无法确定命中槽位；A1–A5 记 `project_skill_missing` 与 `skills_skipped[]`，按通用 Spring 习惯处理相关结论并标 `evidence_gap`。
- **单个槽位缺失**：A3 相关触点照常产出，但 `evidence.type` 不得写 `configuration_proven`，公共封装相关结论标 `evidence_gap`；A4 只能按通用 Spring 习惯设计，`compatibility.deviations[]` 的「复用公共封装」结论改为「待确认」并记 `project_skill_missing`，对应检查项置 `not_applicable` 且写理由；A5 在 L5 增加固定非阻断问题 `project_skill_missing`；G3 `notes` 必须写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。
- **版本过期**：`verified_against.commit` 与 `ART-01.repository.base_commit` 相差超过配置的 `project_skills.max_commit_lag` 时，该技能降级为 `evidence-gap`，不得作为 `static_analysis` 证据替代。
- 技能缺失**不是阻断项**，但必须留痕。

## 5. 技能元数据要求（待建设时填写）

每个 `project-*` 技能必须声明 `name`（与目录名一致）、`description`，以及 `metadata`：`slot`（八个槽位之一）、`applicable_stages`、`applicable_modules`（空 = 全模块）、`priority`（high/medium/low）、`verified_against`（repo/commit/checked_at，**能进流程的前提**）、`owner`、`status`（`ACTIVE` | `DEPRECATED` | `DRAFT`；当前全部为 `DRAFT`）。只有 `ACTIVE` 且 commit 锚点有效的技能可被实际加载。
