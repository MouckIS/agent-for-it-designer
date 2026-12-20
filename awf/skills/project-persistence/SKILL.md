---
name: project-persistence
description: 槽位 4：持久层用法——ORM/MyBatis 封装、分页、审计字段、逻辑删除、租户插件（占位，由使用方填充）。
metadata:
  slot: persistence
  applicable_stages: [A3, A4, A5]
  priority: 80
  last_verified_commit: null
  status: 占位
---

# project-persistence（占位技能）

> **占位，后续由使用方实现**（§3.1 INF-03 / §17.2）。本文件只声明槽位、元数据、加载纪律与缺失降级，不提供目标项目的具体结论。

## 槽位元数据

```yaml
slot: persistence
applicable_stages: [A3, A4, A5]
priority: 80
last_verified_commit: null   # 填充后写实际验证过的 commit
status: 占位                 # 有效 | 已过期 | 占位
```

## 这个技能应提供什么（由使用方填充）

- 只写「这个项目里通常怎么做」：封装入口、注解、基类、工具类、常见坑与检索关键词。
- **不写任何具体 US 的结论**；出现具体 US 结论即判失效。
- 给出可复核的位置（文件/类/方法）与适用范围，便于 A3/A4/A5 独立复核。
- 与 `last_verified_commit` 对齐；代码基线变化超过 `project_skills.max_commit_lag` 时降级为 `evidence-gap`。

## 缺失/占位时的降级（§3.12.4）

| 阶段 | 行为 |
| --- | --- |
| A3 | 相关触点照常产出，但 `evidence.type` 不得写 `配置证明`；公共封装相关结论标 `evidence_gap` |
| A4 | 只能按通用 Spring 习惯设计；`compatibility.deviations[]` 里「复用公共封装」的结论必须改为「待确认」，对应 `checklist` 项置 `不适用` 并写理由 |
| A5 | L5 层增加固定问题 `project_skill_missing`，记录为提示问题 |
| 门禁 | G3 的 `notes` 必须出现「本次未加载 N 个项目技能，公共封装一致性未机械核对」 |

## 加载纪律

1. 按槽位加载，不按目录扫描（槽位由 US 的模块与变更类型决定）。
2. 每个任务最多加载 3 个（`project_skills.max_load_per_task`）；超出按 `priority` 截断并记 `skills_skipped[]`。
3. 技能只提供「项目怎么做」，不提供「这次该怎么做」。
4. A5 可加载但不得据以复用 A4 的结论。
