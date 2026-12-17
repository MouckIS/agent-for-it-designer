---
name: project-integration
description: 项目集成约定：MQ 生产消费模板、Feign、重试与幂等（占位槽位）。本版只预留槽位，未建设；缺失按 evidence-gap 降级。
metadata:
  slot: integration
  applicable_stages: [A3, A4, A5]
  applicable_modules: []
  priority: medium
  verified_against: null
  owner: 待架构组填写
  status: DRAFT
---

# project-integration · 集成约定（槽位占位）

**本版只预留槽位，未建设。** 缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 证据替代；按 §3.10 加载纪律执行（按槽位、每任务最多 3 个、不写具体 US 结论、A5 独立判断）。

## 1. 本槽位将提供什么（待建设）

- MQ Producer/Consumer 的平台封装模板（禁止自建 Producer）
- 事务消息、重试、死信与幂等键约定
- Feign 客户端封装、超时/重试/熔断与错误处理
- 调度平台任务注解与幂等声明要求（与外部 actor 登记衔接）
- 消息体兼容规则（新增可选字段、忽略未知字段、租户标识与幂等键）
- 与 `cac-api-mq` 契约检查项的衔接

## 2. 当前状态与降级

- `metadata.status: DRAFT`、`verified_against: null`：**不得被当作已建成的项目知识加载**。
- A3：集成封装/重试/幂等相关结论标 `evidence_gap`，不得写 `configuration_proven`；不得作为 `static_analysis` 替代；外部 actor（`scheduler`/`integration` 等）与 `data_contracts[]` 仍须按 C22/C23 登记。
- A4：只能按通用 Spring 习惯设计；`compatibility.deviations[]` 记 `project_skill_missing`，对应检查项置 `not_applicable` 并写理由。
- A5：L5 记 `project_skill_missing` 非阻断问题；G3 `notes` 写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 3. 加载纪律（§3.10）

1. 按槽位加载，不按目录扫描；
2. 每任务最多加载 3 个，超出按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]`；
3. 只提供「项目怎么做」，**不写具体 US 的结论**；
4. A5 可加载但不得据以复用 A4 的结论，独立判断。

## 4. 建设要求

填好 `verified_against{repo, commit, checked_at}`、`owner` 与正文后，仅当经架构组核对为 `ACTIVE` 且 commit 与 `ART-01.repository.base_commit` 偏差不超过 `project_skills.max_commit_lag` 时，才可作为项目惯例依据加载。
