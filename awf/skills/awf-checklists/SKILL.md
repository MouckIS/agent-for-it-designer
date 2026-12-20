---
name: awf-checklists
description: AWF 阶段检查项清单占位（C15 的适用检查项来源）。真实项目由使用方替换为项目特有检查项；缺失时 C15 只需对已声明的 checklist 条目核验结论与理由。
---

# AWF Checklists（占位）

> 本文件是检查项清单的**占位**。每个阶段产物在自己的 `checklist[]` 中逐条给出结论：
> `{id, result: 通过|失败|不适用, reason}`。`不适用` 必须写理由；`失败` 必须写清问题。

## 通用基线检查项（占位编号，可由项目替换）

| ID | 适用阶段 | 检查什么 |
| --- | --- | --- |
| CHK-SRC | A1 | 来源/快照/附件可追溯；图片非已解析有 missing_parts 与 GAP |
| CHK-SCOPE | A1 | 每个内容块有 scope；图片后端信号单独成块 |
| CHK-AC | A2 | 每条 AC 可断言（assertion_kind + expected + test_hint） |
| CHK-RULE | A2 | 规则来源可追溯；推断不当已确认；存量行为分离 |
| CHK-DUAL | A3 | 双中枢（接口 + 表.字段）均锚定；横向七类逐项留痕 |
| CHK-EVID | A3 | 必改触点有效证据；evidence_gap 四要素；风险由 RSK 算出 |
| CHK-SENS | A3 | 六维度敏感性逐点裁决；false 有 insensitive_reason |
| CHK-EXT | A3 | 外部 actor 台账与通知机制；unmodeled[] 与四类检查 |
| CHK-LAYER | A4 | 分层、事务、幂等、异常、复用、复杂度 |
| CHK-TDD | A4 | 每条 automatable AC 有测试落点，测试 seq 早于生产 |
| CHK-MIG | A4 | 迁移/回滚成对；不可逆 DDL 有人工 risk_acceptance |
| CHK-COMPAT | A4 | 契约类触点有兼容策略；deviations 有 waiver_ref |
| CHK-OBS | A4 | 日志/指标/Trace/审计四段非空 |
| CHK-A5-IND | A5 | 独立检索下限与各必改/契约/租户/配置检索 |
| CHK-A5-AC | A5 | ac_verification 覆盖所有 automatable AC，无 错误 |

CLI：`node awf/lib/verify.mjs --us <US> --stage A4 --applicable CHK-LAYER,CHK-TDD,...` 可强制要求指定检查项有结论。

**纪律**：检查项是专业自查清单，不替代机械 C 规则或 A5 语义评审。技能缺失（如 project-* 未加载）时对应项置 `不适用` 并在理由中写 `project_skill_missing`。
