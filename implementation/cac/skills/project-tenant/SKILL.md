---
name: project-tenant
description: 多租户与上下文传递：TenantContext 注入、租户拦截器顺序、特殊租户逻辑与跨租户查询红线（占位槽位）。本版只预留槽位，未建设；缺失按 evidence-gap 降级。
metadata:
  slot: tenant
  applicable_stages: [A3, A4, A5]
  applicable_modules: []
  priority: high
  verified_against: null
  owner: 待架构组填写
  status: DRAFT
---

# project-tenant · 多租户与上下文传递（槽位占位）

**本版只预留槽位，未建设。** 缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 证据替代；按 §3.10 加载纪律执行（按槽位、每任务最多 3 个、不写具体 US 结论、A5 独立判断）。

## 1. 本槽位将提供什么（待建设）

- `TenantContext` 的注入方式、线程透传（含异步/线程池）与清理
- 租户拦截器/过滤器链的顺序与生效范围
- 跨租户查询红线与特殊租户（`special_tenant_logic`）识别方式
- 写库前租户非空校验与审计字段约定
- 与 `project-persistence` 租户索引要求的衔接

## 2. 当前状态与降级

- `metadata.status: DRAFT`、`verified_against: null`：**不得被当作已建成的项目知识加载**。
- A3：租户上下文/拦截器/特殊租户相关结论标 `evidence_gap`，不得写 `configuration_proven`；不得作为 `static_analysis` 替代；RSK 命中（如 `RSK-01` 租户写路径）仍按 `constants.mjs` 由规则算出，不因技能缺失降级。
- A4：只能按通用 Spring 习惯设计；`compatibility.deviations[]` 记 `project_skill_missing`，相关检查项置 `not_applicable` 并写理由。
- A5：L5 记 `project_skill_missing` 非阻断问题；G3 `notes` 写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 3. 加载纪律（§3.10）

1. 按槽位加载，不按目录扫描；
2. 每任务最多加载 3 个，超出按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]`；
3. 只提供「项目怎么做」，**不写具体 US 的结论**；
4. A5 可加载但不得据以复用 A4 的结论，独立判断。

## 4. 建设要求

填好 `verified_against{repo, commit, checked_at}`、`owner` 与正文后，仅当经架构组核对为 `ACTIVE` 且 commit 与 `ART-01.repository.base_commit` 偏差不超过 `project_skills.max_commit_lag` 时，才可作为项目惯例依据加载。
