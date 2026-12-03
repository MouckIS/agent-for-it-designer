# ART-04 批次登记（模板）

> **读者与使用时机**：`/etp-awf-batch` 与 `/etp-awf-run` 的 Preflight；A3 的冲突检测；A5 的跨 US 一致性复核。
> **放置位置**：`docs/awf/portfolio.yaml`（批次模式下必需；单 US 不需要）。
> **由谁维护**：**人工**（批次负责人）。Agent 只读，发现未登记的重叠时输出 `CONFLICT-NNN` 建议，不自行改本文件。
> 字段口径见 `.claude/skills/etp-awf-workflow/references/artifact-protocol.md` 的 ART-04。

```yaml
# 复制为 docs/awf/portfolio.yaml 后填写；下面的值全部是示例，必须替换
batch_id: BATCH-001
created_at: 2026-12-04T09:00:00+08:00
batch_owner: <批次负责人真实姓名>
verify_mode: iterative          # quick | iterative | final；批次内各 US 可单独覆盖
parallel_limit: 3               # 本轮最多同时推进几个 US
resource_limits:
  ide_windows: 2                # IntelliJ 每棵工作树一个窗口，按内存给值
  dbx_connections: [etp_dev_readonly]
  max_concurrent_runtime_queries: 4

us_list:
  - us_id: US-2026-011
    title: <一句话>
    priority: 1                 # 1 最高
    verify_mode: iterative      # 可覆盖批次默认值
    worktree:
      path: /abs/path/etp-wt-US-2026-011
      branch: awf/US-2026-011
      base_commit: <40 位或短 hash>
    depends_on: []              # 上游 US 的 us_id；上游未完成时本 US 不派发
    conflicts_with: [US-2026-013]
    status: CREATED

  - us_id: US-2026-013
    title: <一句话>
    priority: 2
    verify_mode: iterative
    worktree:
      path: /abs/path/etp-wt-US-2026-013
      branch: awf/US-2026-013
      base_commit: <hash>
    depends_on: []
    conflicts_with: [US-2026-011]
    status: CREATED

# 冲突登记：决定两个 US 能不能同时进入 A4
conflict_registry:
  - conflict_id: CONFLICT-001
    us_pair: [US-2026-011, US-2026-013]
    overlap_type: table          # table | api | mq | file | config | permission | tenant_rule | report_schema
    overlap_key: <表名 / 契约名 / topic / 配置 key / 权限点 / 报文名>
    resolution: serial           # serial | merge_gate | ignore
    decided_by: <真实姓名>
    decided_at: 2026-12-04T10:00:00+08:00
    note: <为什么这样定；ignore 必须写理由>
```

## 字段的硬性含义（不要按字面理解就填）

| 字段 | 含义 | 填错会怎样 |
| --- | --- | --- |
| `depends_on` | 上游 US 的**产物**是本 US 的输入。上游未 `COMPLETED`/`COMPLETED_AUTO` 时本 US 停在 `WAITING_DEPENDENCY` | 越序派发，下游读到未冻结的接口/表 |
| `conflicts_with` ↔ `conflict_registry` | 两者必须一一对应：`conflicts_with` 里出现的对，必须有 `conflict_registry` 条目 | C16 失败 |
| `resolution: serial` | 两个 US **不得同时进入 A4**；一个进 A4 时另一个延后 | 同一张表被两份设计同时改 |
| `resolution: merge_gate` | 允许并行分析，但 **G2 必须合并评审** | 分别确认后互相推翻 |
| `resolution: ignore` | 确认无实质重叠 | 必须有 `note`，否则人工复核时被退回 |
| `resource_limits` | 真实瓶颈，不是装饰：`ide_windows` 决定能同时开几棵树；`dbx_connections` 决定运行时查询通道带宽 | 多 US 并行时互相拖死 |

## 批次完成条件

1. 每个 US 各自达到 DoD（`COMPLETED`；`quick` 的 `COMPLETED_AUTO` **不算**）；
2. `conflict_registry` 全部 `closed`（由人确认后置位，Agent 不改）；
3. `depends_on` 链全部完成，或人工显式声明不在本期。

## 与工作树的关系

`us_list[].worktree` 必须与各 US 的 `00-workflow/analysis-baseline.yaml` 里 `worktree` 段一致；不一致时 Preflight 判基线无效（C12），流程停在 `CREATED`。工作树由 `/etp-awf-start` 创建，本文件只登记结果。
