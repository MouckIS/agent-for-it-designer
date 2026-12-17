---
name: project-starter
description: 项目自研 Starter 与自动装配约定（占位槽位）。本版只预留槽位，未建设；缺失按 evidence-gap 降级。
metadata:
  slot: starter
  applicable_stages: [A3, A4, A5]
  applicable_modules: []
  priority: high
  verified_against: null
  owner: 待架构组填写
  status: DRAFT
---

# project-starter · 自研 Starter 与自动装配（槽位占位）

**本版只预留槽位，未建设。** 缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 证据替代；按 §3.10 加载纪律执行（按槽位、每任务最多 3 个、不写具体 US 结论、A5 独立判断）。

## 1. 本槽位将提供什么（待建设）

- 公司自研 Starter 清单与坐标/包名/自动装配入口
- 各 Starter 提供的能力与默认配置、条件装配开关
- 常见「以为引入了其实没生效」的坑与核实方法
- 版本与 `base_commit` 关联（`verified_against`）

## 2. 当前状态与降级

- `metadata.status: DRAFT`、`verified_against: null`：**不得被当作已建成的项目知识加载**。
- A3：公共封装相关结论标 `evidence_gap`，不得写 `configuration_proven`；不得用本技能文本替代 `static_analysis`。
- A4：只能按通用 Spring 习惯设计；`compatibility.deviations[]` 中「复用公共封装」结论改为「待确认」，`reason` 记 `project_skill_missing`；相关检查项置 `not_applicable` 并写理由。
- A5：L5 记 `project_skill_missing` 非阻断问题；G3 `notes` 写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 3. 加载纪律（§3.10）

1. 按槽位加载，不按目录扫描；
2. 每任务最多加载 3 个，超出按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]`；
3. 只提供「项目怎么做」，**不写具体 US 的结论**；
4. A5 可加载但不得据以复用 A4 的结论，独立判断。

## 4. 建设要求

填好 `verified_against{repo, commit, checked_at}`、`owner` 与正文后，仅当经架构组核对为 `ACTIVE` 且 commit 与 `ART-01.repository.base_commit` 的偏差不超过 `project_skills.max_commit_lag` 时，才可作为项目惯例依据加载。
