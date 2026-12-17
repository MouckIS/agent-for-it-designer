---
name: cac-checklists
description: 项目特有检查项与项目技能槽位的登记与执行口径。A3–A5 逐条执行并留痕（pass/fail/not_applicable，not_applicable 需理由）；项目检查项来源与 project-* 技能槽位当前为占位，按 evidence-gap 降级。
---

# 项目检查项

**读者**：A3、A4、A5（按阶段执行并留痕）。

## 1. 两类检查项

| 类 | 来源 | ID 前缀 |
| --- | --- | --- |
| 通用 SaaS 检查 | `.cac/skills/cac-legacy-saas/SKILL.md` §11 | `S01`–`S15` |
| 数据设计检查 | `.cac/skills/cac-data-schema/SKILL.md` §5 | `D01`–`D12` |
| 接口/MQ 检查 | `.cac/skills/cac-api-mq/SKILL.md` §6 | `I01`–`I12` |
| **项目特有检查** | 在线文档（**当前占位，待接**） | `P01`–`Pnn` |
| **项目代码约定** | `.cac/skills/project-*/SKILL.md`（**当前占位，待建设**） | 槽位：`starter`/`web`/`tenant`/`persistence`/`integration`/`observability`/`testing`/`conventions` |

## 2. 项目特有检查项（占位）

**当前状态：来源待接。** 接入后在此登记：

```yaml
project_checklist:
  source: <在线文档 URL 或本地路径>
  version: <版本或 content_hash>
  fetched_at: <时间>
  items:
    - id: P01
      title: <检查什么>
      applicable_stages: [A3, A4, A5]
      applicable_modules: [refund]
      judgement: <怎么判 pass/fail>
```

**没有 `version`/`content_hash` 的检查项清单不得作为门禁依据**——清单变了等于基线变了，触发 `cac-rerun` 的 `checklist` 类型。

**`checklist` 类型变化属于需重过 B0 的变化类别**（`source`/`a1_scope`/`a2_rules`/`a2_ac`/`a2_decision`/`checklist`）：清单版本变化后按适用阶段重跑，并重新过 B0。

## 2.1 项目技能槽位（`project-*`）

项目通用代码知识（自研 Starter、统一返回体、租户上下文、持久层、集成、可观测、测试基建、编码规范）已预留 8 个槽位，索引见 `.cac/skills/project-index/SKILL.md`。

- 加载纪律：按槽位加载、每任务最多 3 个、技能只写「项目怎么做」不写具体 US 结论、A5 独立判断；超出按 `priority` 截断并在 `STAGE_SCHEMA` 记 `skills_skipped[]`。
- **未建设/缺失降级（`missing: evidence-gap`）**：A3 公共封装结论标 `evidence_gap` 且不得写 `configuration_proven`；A4 只能按通用 Spring 习惯设计，`compatibility.deviations[]` 记 `project_skill_missing`，对应检查项置 `not_applicable` 并写理由；A5 在 L5 记 `project_skill_missing` 非阻断问题；G3 `notes` 写「本次未加载 N 个项目技能，公共封装一致性未机械核对」。
- 技能不得作为 `static_analysis` 证据的替代；`verified_against.commit` 与 `ART-01.repository.base_commit` 偏差过大时按 `evidence-gap` 降级。

## 3. 执行与留痕

每条适用检查项必须给结论：

```yaml
checklist:
  - id: S05
    result: pass                   # pass | fail | not_applicable
    reason: null
  - id: S08
    result: not_applicable
    reason: "本次不涉及 MQ，无 topic 或消息体变更"
  - id: D01
    result: not_applicable
    reason: "无 DDL 变更"
  - id: S11
    result: fail
    reason: "RefundService 新增查询未带 tenant_id，命中 RSK-01"
```

### 三条纪律

1. **适用当前阶段的检查项全部要有结论**（C15）。缺项即 FAIL。
2. **`not_applicable` 必须给理由**。没理由的 `not_applicable` 等于没执行。
3. **`fail` 必须写清问题**，不能只写「不符合」。
4. **G3 前**：`missing`/`not_applicable` 的理由与 `project_skill_missing` 记录必须能在 `ART-40.checklist` 与 `ART-50` 中一一对应。

## 4. 适用清单怎么定

按阶段与内容判定：

| 阶段 | 适用 |
| --- | --- |
| A3 | 涉及触点类型的检查项（是否查了 DB/MQ/权限/租户…） |
| A4 | 涉及设计内容的检查项（分层、事务、幂等、DDL、契约…） |
| A5 | 全部（复核 A4 结论 + 查漏项 + 查虚假 `not_applicable`） |

用 `--applicable` 传给适配器复算：

```bash
node .cac/lib/verify.mjs --us US-2026-001 --stage A4 --applicable S01,S05,D01,I03
```

## 5. A5 的复核职责

A5 **独立复核** A4 的检查项结论：

- 自己跑一遍适用检查项，比对差异
- 识别**虚假 `not_applicable`**：写「不涉及」但实际涉及
- 查漏项：适用但没写结论的
- 独立跑 D01–D12 与 I01–I12 并比对差异
- 复核 `project-*` 技能缺失时的降级留痕（`project_skill_missing` 非阻断问题）
- 核对 `checklist` 版本与 `ART-01` 基线是否一致（清单版本变化触发 `checklist` 类重跑与重过 B0）

**不得复用 A4 的结论。**
