---
name: project-index
description: AWF 项目通用代码知识索引：回答这个 US 应加载哪几个 project-* 技能（按 US 模块与变更类型决定槽位），并声明各槽位元数据与缺失降级。
metadata:
  slot: index
  applicable_stages: [A0, A1, A2, A3, A4, A5]
  priority: 100
  last_verified_commit: null
  status: 占位
---

# Project Index（占位）

> **占位技能**：由使用方按目标系统填充。在填充之前，加载纪律与缺失降级按 §3.12 执行：`missing: evidence-gap`。

## 加载纪律（§3.12.3）

1. **按槽位加载，不按目录扫描**：槽位由 US 的模块与变更类型决定。
2. **每个任务最多加载 3 个**（`project_skills.max_load_per_task`）：超出按 `priority` 截断，并在 `STAGE_SCHEMA.skills_skipped[]` 记留痕。
3. **技能只提供「项目怎么做」，不提供「这次该怎么做」**：技能里出现具体 US 的结论即判失效。
4. **A5 可加载但不得据以复用 A4 的结论**：A5 用技能判断是否符合项目惯例，作为独立第二意见。

## 槽位与元数据（登记在 `awf/awf-config.yaml` 的 `project_skills.slots`）

| 槽位 | 路径 | applicable_stages | priority | 说明 |
| --- | --- | --- | --- | --- |
| starter | `awf/skills/project-starter/SKILL.md` | A3,A4,A5 | 90 | 自研 Starter / 自动装配 / 拦截器 |
| web | `awf/skills/project-web/SKILL.md` | A3,A4,A5 | 80 | 统一返回体 / 全局异常 / 参数校验 |
| tenant | `awf/skills/project-tenant/SKILL.md` | A3,A4,A5 | 95 | 多租户与上下文传递 |
| persistence | `awf/skills/project-persistence/SKILL.md` | A3,A4,A5 | 85 | 持久层用法 / 分页 / 审计字段 |
| integration | `awf/skills/project-integration/SKILL.md` | A3,A4,A5 | 85 | MQ / Feign / 重试与幂等 |
| observability | `awf/skills/project-observability/SKILL.md` | A3,A4,A5 | 70 | 日志 / Trace / 指标 / 审计 |
| testing | `awf/skills/project-testing/SKILL.md` | A2,A4,A5 | 75 | 测试基类 / Mock / fixture |
| conventions | `awf/skills/project-conventions/SKILL.md` | A3,A4,A5 | 75 | 编码规范 / 包结构 / 错误码 |

## 元数据（每个技能必须有，§3.12.1）

```yaml
slot: tenant                 # 槽位
applicable_stages: [A3, A4, A5]
priority: 95                 # 同一槽位多个技能时取高者
last_verified_commit: "8f3a9c2"
status: 有效                 # 有效 | 已过期 | 占位
```

- `last_verified_commit` 与 `ART-00.environment_baseline.repository.base_commit` 相差超过 `project_skills.max_commit_lag` 时，该技能降级为 `evidence-gap`，不得作为 `静态分析` 证据的替代。
- 技能缺失的降级（§3.12.4）：A3 相关结论标 `evidence_gap` 且不得写 `配置证明`；A4 只能按通用 Spring 习惯设计并在 `compatibility.deviations[]` 记 `project_skill_missing`，对应 checklist 置 `不适用` 并写理由；A5 的 L5 增加 `project_skill_missing` 问题；G3 `notes` 必须出现「本次未加载 N 个项目技能，公共封装一致性未机械核对」。

## 选择流程（占位实现）

1. 读取 `ART-20` 与 US 模块列表（`environment_baseline.modules`）。
2. 对每个槽位取 `applicable_stages` 命中当前阶段且 `priority` 最高、`status=有效` 的技能。
3. 最多加载 3 个；截断的记入 `skills_skipped[]`。
4. 记录 `skills_used[]`（含每个技能的 `last_verified_commit`）。
