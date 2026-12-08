---
name: cac-checklists
description: 项目特有检查项的登记与执行口径。A3–A5 逐条执行并留痕（pass/fail/not_applicable，not_applicable 需理由）。当前为占位实现，项目检查项来源待接在线文档。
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

**没有 `version`/`content_hash` 的检查项清单不得作为门禁依据**——清单变了等于基线变了（§3.2 硬规则 3），触发 `cac-rerun` 的 `checklist` 类型。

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

**不得复用 A4 的结论。**
