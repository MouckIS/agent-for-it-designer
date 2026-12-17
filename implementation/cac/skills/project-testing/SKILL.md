---
name: project-testing
description: 项目测试基建：测试基类、Mock 约定、数据准备（与 ART-25 对接）（占位槽位）。本版只预留槽位，未建设；缺失按 evidence-gap 降级。
metadata:
  slot: testing
  applicable_stages: [A2, A3, A4, A5]
  applicable_modules: []
  priority: medium
  verified_against: null
  owner: 待架构组填写
  status: DRAFT
---

# project-testing · 测试基建（槽位占位）

**本版只预留槽位，未建设。** 缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 证据替代；按 §3.10 加载纪律执行（按槽位、每任务最多 3 个、不写具体 US 结论、A5 独立判断）。

## 1. 本槽位将提供什么（待建设）

- 测试基类（如 `BaseServiceTest`）、断言工具与框架版本（JUnit5 等）
- Mock 约定（Mockito stub、外部依赖打桩方式）
- 数据准备/Fixture（fixture 类、租户隔离数据）
- 测试命名与包结构约定
- 与 `ART-25.test_hint{class,method,framework,fixtures,base_class}` 和 `ART-40.ac_test_mapping[]` 的对接约定

## 2. 当前状态与降级

- `metadata.status: DRAFT`、`verified_against: null`：**不得被当作已建成的项目知识加载**。
- A2：`test_hint` 只能按通用约定填写，并在需要项目测试基建时记 `evidence_gap`；不得因缺失而省略 `test_hint`（C26 仍要求 `automatable=true` 时 `class`/`method`/`framework` 齐全）。
- A4：`ac_test_mapping[]` 的 `test_files`/`stub_requirements`/`fixtures` 按通用约定给出；`compatibility.deviations[]` 记 `project_skill_missing`，对应检查项置 `not_applicable` 并写理由；C25（TDD 顺序）不因技能缺失而放宽。
- A5：L5 记 `project_skill_missing` 非阻断问题；`ac_verification[]` 仍需独立判断断言是否有效；G3 `notes` 写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 3. 加载纪律（§3.10）

1. 按槽位加载，不按目录扫描；
2. 每任务最多加载 3 个，超出按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]`；
3. 只提供「项目怎么做」，**不写具体 US 的结论**；
4. A5 可加载但不得据以复用 A4 的结论，独立判断。

## 4. 建设要求

填好 `verified_against{repo, commit, checked_at}`、`owner` 与正文后，仅当经架构组核对为 `ACTIVE` 且 commit 与 `ART-01.repository.base_commit` 偏差不超过 `project_skills.max_commit_lag` 时，才可作为项目惯例依据加载。
