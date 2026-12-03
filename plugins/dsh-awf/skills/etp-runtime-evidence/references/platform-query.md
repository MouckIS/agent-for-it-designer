# R3 / R4 平台入口登记表

读者与使用时机：A0 建立分析基线（`runtime_channels`）时、A3/A5 要使用 R3（中间件平台数据）或 R4（可观测数据）之前，读本文件确认入口是否已登记。**未登记即不可用。**

---

## 1. 核心规则：未登记即不可用

| 规则 | 含义 |
| --- | --- |
| **先登记，后使用** | 一个平台查询入口只有在"登记表"中有一条完整记录，才算可用 |
| **不得即席尝试** | 不得"试试能不能查"、不得猜控制台地址、不得用浏览器/CLI 摸索未登记的接口 |
| **双重前提** | ① 该能力在 `etp-platform-capability/references/capability-index.md` 有 `capability_id`；② 本表有对应入口登记。缺任一即判不可用 |
| **不完整即未登记** | 下表中任一必填列缺失，该行视为未登记，不得使用 |
| **登记人负责** | 登记人对 `access_mode`、权限、脱敏要求的准确性负责；A3/A5 不自行补填 |

**为什么这么硬**：R3/R4 触碰的是生产侧数据与平台控制面。一个"看起来能用的地址"可能越权、可能查错环境、可能把 PII 带进产物。登记把这三类风险前置到人的判断上。

## 2. 登记表模板

```yaml
runtime_platform_entries:
  - channel: R3 | R4                 # R3 中间件平台数据；R4 可观测数据
    capability_id: HIS-CONFIG-01      # 必须存在于 capability-index.md
    entry: <逻辑名，如 配置中心查询控制台>   # 不写真实 URL 到公开产物；URL 写在团队内部基线
    access_mode: cli | console | api  # 必填；三选一，不得写"其他"
    auth_required: <权限要求>          # 角色/工号白名单/审批单号类型
    returned_fields: [<字段1>, <字段2>] # 允许读取的字段清单，超出即越界
    masking_rules: <脱敏要求>          # 哪些字段必须哈希化/截断/不返回
    readonly: true                     # R3/R4 一律 true；false 视为不可用
    environment: dev | test | staging | prod   # 明确环境，禁止指代不明
    registered_by: <登记人真实姓名>
    registered_at: <ISO8601>
    status: active | pending | disabled
```

必填：`channel`、`capability_id`、`entry`、`access_mode`、`auth_required`、`returned_fields`、`masking_rules`、`readonly`、`environment`、`registered_by`、`registered_at`、`status`。**缺任一项 → 未登记。**

## 3. 登记表（当前状态：全部待补）

| channel | capability_id | entry（逻辑名） | access_mode | 权限要求 | 返回字段 | 脱敏要求 | readonly | environment | 登记人 | 登记时间 | status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R3 | HIS-CONFIG-01/02/03 | 配置中心查询 | 待补 | 待补 | 待补 | key/值可读，含密钥类需屏蔽 | true | 待补 | 待补 | 待补 | pending |
| R3 | HIS-MQ-01/02/03/04 | MQ 订阅关系与堆积 | 待补 | 待补 | 待补 | 消息体不返回，仅拓扑与计数 | true | 待补 | 待补 | 待补 | pending |
| R3 | HIS-SCHED-01/02/03 | 调度平台任务状态 | 待补 | 待补 | 待补 | 参数值截断 | true | 待补 | 待补 | 待补 | pending |
| R3 | HIS-AUTH-01/02、HIS-GW-01 | 权限中心 / 网关路由 | 待补 | 待补 | 待补 | 用户标识哈希化 | true | 待补 | 待补 | 待补 | pending |
| R3 | HIS-CACHE-01/02 | 缓存实例指标 | 待补 | 待补 | 待补 | key 前缀化，不返回完整 key | true | 待补 | 待补 | 待补 | pending |
| R4 | HIS-OBS-01 | Trace 查询 | 待补 | 待补 | 待补 | 租户哈希化、去 PII | true | 待补 | 待补 | 待补 | pending |
| R4 | HIS-DAO-01/02 | SQL 审计查询 | 待补 | 待补 | 待补 | SQL 参数值屏蔽 | true | 待补 | 待补 | 待补 | pending |
| R4 | HIS-OBS-02 | API 访问日志 | 待补 | 待补 | 待补 | 访问方与租户哈希化、去 IP 末段 | true | 待补 | 待补 | 待补 | pending |

**当前状态：8 行全部 `pending`，即 R3/R4 目前均不可用。** 这意味着：

- `S09` 触点：R3 无入口 → 若配置值影响分支，改走 R2（`ij-debugger` logpoint）；
- `S05` 触点：R3 不可得 → 写 `needs_runtime_confirm`；
- `S11` 触点：R4 不可得 → 走 R2；
- ART-01 应写 `R3_platform: {available: false, reason: 配置中心查询入口未登记}`、`R4_observability: {available: false, reason: 可观测入口未登记}`。

## 4. 待补项清单

| # | 待补内容 | 补齐责任人 | 影响 |
| --- | --- | --- | --- |
| R3-1 | 配置中心查询入口（CLI/控制台/API 三选一）与权限申请路径 | 平台组 + 配置管理员 | `S09` 证据；B3 盲区 |
| R3-2 | MQ 订阅关系/消费组/堆积的查询入口 | 消息平台组 | `S05`；B4 盲区 |
| R3-3 | 调度平台任务列表、启用状态、cron、最近执行 | 调度平台组 | B6 盲区 |
| R3-4 | 权限中心：权限点清单与角色映射查询 | 权限管理员 | `I02`、`S01` |
| R3-5 | 网关路由与限流策略查询 | 网关组 | `S04`、旁路入口 |
| R3-6 | 注册中心实例列表（用于确认部署形态） | 平台组 | 影响面评估 |
| R4-1 | Trace 查询入口与保留期 | 可观测性组 | `S11`、跨服务链路 |
| R4-2 | SQL 审计查询入口与保留期 | DBA / 数据平台 | B2、慢 SQL |
| R4-3 | API 访问日志查询入口（判断接口是否仍有流量） | 网关组 / 日志平台 | B8 盲区 |
| R4-4 | 各入口的字段清单与脱敏方案的书面约定 | 安全 + 平台组 | 合规、证据可用性 |
| R4-5 | 各环境的入口差异（dev/test/prod 是否同一入口） | 平台组 | 防止查错环境 |
| R4-6 | 每个入口的样例返回（脱敏后）与查询超时/行数上限 | 登记人 | 模板化与可复核 |

**合计：12 个待补主题（R3 侧 6 个、R4 侧 6 个）；登记表 8 行全部未登记。**

## 5. 使用流程（登记完成后）

1. 在 `capability-index.md` 确认 `capability_id` 存在且 `status=active`。
2. 在本表找到对应行，核对 `status=active`、`environment` 与本次目标一致、`readonly=true`。
3. 只取 `returned_fields` 内的字段；超出范围的字段不读、不问、不写进产物。
4. 按 `masking_rules` 脱敏后再落证据（格式见 `evidence-format.md`）。
5. 证据里写 `runtime:platform/<capability_id>/<key>@<read_at>` 或 `runtime:trace/<id>`，并注明"入口登记号"。
6. 若发现实际返回与登记不符（多字段/缺字段/环境不对）：**停止使用**，记 `ISSUE` 并要求登记人更新登记表。

## 6. 与 R1/R2 的优先级关系

| 问题类型 | 首选 | 次选 | 说明 |
| --- | --- | --- | --- |
| 配置实际值（全局） | R3（有登记时） | R2 logpoint | R2 只能观察被触发的代码路径 |
| 配置实际值（租户级） | R3（有登记时） | R1 查租户配置行 + R2 确认分支 | 两者都不行则 `needs_runtime_confirm` |
| 订阅关系/消费组 | R3 | L3 注解检索（只能作为线索） | 静态只见注解，B4 |
| Job 是否启用 | R3 / R1 调度表 | 无 | 代码注解不构成启用证据，B6 |
| 分支是否走到 | R2 | R4（有 Trace 时） | R2 更直接 |
| 接口是否仍有流量 | R4 | 无 | 无则 `evidence_gap`，不得判"无影响" |
