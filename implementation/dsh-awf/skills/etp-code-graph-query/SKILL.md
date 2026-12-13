---
name: etp-code-graph-query
description: 在存量 Java/Spring Boot 仓库中做代码影响检索与证据定位，三级阶梯且语义检索优先：L1 `intellij-index` MCP 语义层 → L2 代码知识图谱层 → L3 ripgrep/Glob 静态层（降级路径，必须登记）。A3 影响分析与 A5 独立复核前必须读取。
---

# 代码检索与证据定位（三级阶梯）

读者与使用时机：A3 做影响分析、A5 做独立复核、A4 确认"改这个签名会破坏谁"时读本技能。目标：每个影响结论都能落到具体代码位置，并且能说明「用哪一级、怎么找到的、降级了没有」。

## 1. 选择检索模式

**按 L1 → L2 → L3 顺序判断，语义优先。** 静态搜索不是"另一种做法"，在语义问题上它是错误做法。

| 级 | 手段 | 适用问题 | 何时必须用 | 何时不得使用 |
| --- | --- | --- | --- | --- |
| **L1 语义层** | `intellij-index` MCP（`ide_find_definition`、`ide_find_references`、`ide_find_implementations`、`ide_call_hierarchy`、`ide_type_hierarchy`、`ide_find_super_methods`、`ide_find_symbol`、`ide_find_class`、`ide_symbol_info`、`ide_search_text`、`ide_diagnostics`） | 符号是否存在、谁引用、谁实现、调用链、继承关系、编译态是否成立 | 四类问题（见 §1.1）**必须**先用 L1 | 索引不可用且已走完 §1.2 的重试与降级登记之后 |
| **L2 图谱层** | 公司统一知识图谱 MCP（`blast_radius`、`table_field_usages`、`api_consumers`、`message_producers/consumers`、`config_references`、`permission_references`、`tenant_context_paths`、`jobs_touching`、`cross_module_calls`、`entities_by_capability`） | 跨模块/跨仓库扩散、表字段读写方、契约消费方、租户上下文路径 | 需要"全仓乃至跨仓"的广度时 | 图谱 node 无法复核到 `file:line` 时，只能作为线索 |
| **L3 静态层** | `rg` / `Grep` / `Glob` / `Read` | 配置文件、SQL/XML、注解、字符串常量、注释里的线索、全仓字面量搜索 | L1/L2 都无覆盖（如 MyBatis XML、`.properties`、脚本、YAML） | **不得**用它替代语义检索得出的"引用集合/实现集合"结论 |

### 1.1 L1 必须覆盖的四类问题

| 问题 | 必须调用的工具 |
| --- | --- |
| **找定义**（这个符号在哪、签名是什么） | `ide_find_definition`、`ide_symbol_info`、`ide_find_class`、`ide_find_symbol` |
| **找引用**（谁用了它） | `ide_find_references` |
| **找实现**（这个接口/抽象方法有几个实现） | `ide_find_implementations`、`ide_find_super_methods` |
| **找调用链/继承**（谁调谁、上下层关系） | `ide_call_hierarchy`（`direction` 取 `callers` 或 `callees`）、`ide_type_hierarchy` |

辅助与校验：`ide_search_text`（需要 IDE 上下文过滤的文本检索）、`ide_diagnostics`（改动点编译态是否成立）。

设计文档明确：**这四类问题未调用 L1 直接给 Grep 结果，视为检索违规**（见 §5）。

### 1.2 L1 使用前的准备（缺一步都会失败）

| 步骤 | 动作 | 失败处理 |
| --- | --- | --- |
| 1 | `ide_index_status` 确认 smart mode（`isDumbMode` 为真则轮询等待，间隔约 10s） | 禁止改用 grep 顶替；禁止改用内置 `mcp__intellij__*` |
| 2 | 工作树必须先 `ide_open_project`（传工作树**绝对路径**）——每个 US 工作树首次检索前都要做 | 失败记 `ide_index_unavailable` 并降级；工具未启用则记入团队环境前置条件 |
| 3 | 工作树没有 `.idea` 不影响：IntelliJ 会自建项目配置 | 不得以"没有 `.idea`"为理由跳过 L1 |
| 4 | 外部写入（Write/Edit）后，若检索结果稀疏，先 `ide_sync_files` 再重试**同一调用** | 仍稀疏才考虑符号真的不存在 |
| 5 | 定位类调用前用 `ide_file_structure` 或 `Read` 确认行号；行列 **1-based**，列要落在符号名上 | 列落在空白处会定位失败 |

**`symbolId` 会过期**（重启/关闭项目/1 小时无活动/文件变更）：遇 `SYMBOL_ID_EXPIRED` 重新发现。**`symbolId` 不得写进产物当证据**（见 §4）。

**分页**：`pageSize` ≤ 500；`hasMore: true` 且无 cursor 表示缓存上限，应收窄查询（限定模块/文件/前缀），**不得据此断言"只有这些引用"**。

## 2. L2 图谱查询

按需执行，参数用符号或业务词：

| 查询 | 用途 |
| --- | --- |
| entities_by_capability | 业务能力 → 关联类/方法/接口 |
| blast_radius | 符号 → 上下游扩散 |
| table_field_usages | 表/字段读写方 |
| api_consumers | API 调用方 |
| jobs_touching | 关联定时任务 |
| message_producers / message_consumers | 消息生产/消费 |
| config_references | 配置项引用 |
| permission_references | 权限点关联 |
| bean_dependencies | Spring Bean 依赖 |
| cross_module_calls | 跨模块调用 |
| tenant_context_paths | 租户上下文传递 |

约束（沿用，不得放宽）：

- 扩散必须设**深度（默认 3）**与**节点上限（200）**，超出记 `truncated`。
- 返回体必须含 `graph_version`、`graph_commit`、`truncated`；缺任一项视为无效证据。
- 结果必须带节点 ID；只有自然语言描述的返回不得作为证据。
- **图谱结果必须复核到 `file:line`**：打开 `file` 确认符号存在并记录行号。
- 图谱 commit 落后基线代码超出 `lag_policy` 时，结论只能作为线索，必须 L1/L3 复核，否则标 `evidence_gap`。

图谱由公司统一知识库通过 MCP 提供；后续迁到项目内自建时工具名、入参、返回结构不变，只替换 Server 实现与连接配置。

## 3. L3 静态检索（降级路径，不是默认路径）

**进入 L3 必须登记 `retrieval_mode: static` 与 `degraded: [ide_index|graph]` 及原因**（模板见 §7）。合规的 L3 使用场景：MyBatis XML/SQL、`.properties`/YAML 配置、脚本、注解与字符串常量、L1/L2 已给出结论后的补充核对。

### 3.1 定位定义

```bash
rg -n "class +<Name>|interface +<Name>|enum +<Name>" --glob '*.java'
rg -n "<method>\s*\(" --glob '*.java'
```

### 3.2 找调用方

```bash
rg -n "\b<method>\s*\(" --glob '*.java' | rg -v "void <method>|public .* <method>\("
rg -n "<ClassName>" --glob '*.java'
```

### 3.3 数据与表

```bash
rg -n "<table_name>" --glob '*.{java,xml,sql,yml,yaml}'
rg -n "<field_name>" --glob '*.{java,xml,sql}'
```

### 3.4 消息

```bash
rg -n "<topic_or_exchange>" -B3 -A6 --glob '*.{java,xml,yml,yaml}'
rg -n "@RabbitListener|@KafkaListener|@RocketMQMessageListener|MessagePublisher|send\(" --glob '*.java'
```

### 3.5 Job 与调度

```bash
rg -n "@Scheduled|@XxlJob|QuartzJobBean|implements Job" --glob '*.java'
```

### 3.6 配置与开关

```bash
rg -n "<config.key>|<config-key>|<CONFIG_KEY>" --glob '*.{java,yml,yaml,properties,xml}'
rg -n "@Value|@ConfigurationProperties|getProperty\(" --glob '*.java'
```

### 3.7 权限

```bash
rg -n "@RequirePermission|@PreAuthorize|hasPermission|permissionCode" --glob '*.java'
```

### 3.8 租户上下文

```bash
rg -n "TenantContext|tenantId|tenant_id|TENANT_ID" --glob '*.{java,xml,yml}'
```

### 3.9 跨模块与依赖

```bash
rg -n "^import .*\.<module>\." --glob '*.java'
rg -n "<InterfaceName>" --glob '*.java'
```

### 3.10 动态行为（盲区入口）

```bash
rg -n "Class\.forName|getBean\(|invoke\(|SpEL|#\{" --glob '*.java'
rg -n "@ConditionalOn|@Profile|@Conditional" --glob '*.java'
```

## 4. 证据写法

| 类型 | 写法 | 适用 |
| --- | --- | --- |
| `ide_index` | `ide:<symbol 全名>@<path>:<line>` + 关系（`reference`/`implementation`/`call`/`override`） | 语义级引用、实现、调用链、覆盖关系 |
| `graph_proven` | `graph:<node-id>` + 关系 + target | 图谱确认的调用/读写/消息关系 |
| `static_analysis` | `<path>:<line>` | 代码中可见的定义、调用、SQL、注解 |
| `configuration_proven` | `<config-path>#<key>` | 配置项与默认值 |
| `git_history` | `git:<commit>` + 文件 | 历史变更依据 |
| `runtime_proven` | `runtime:<channel>/<id>` | 运行时事实，四通道写法见 `etp-runtime-evidence/references/evidence-format.md` |
| `heuristic` | 说明推断链 | 无法直接验证但必须给出推理依据；**不得单独支撑 `HIGH` 及以上风险** |
| `needs_runtime_confirm` | 说明缺什么数据 | 动态/反射/租户差异 |

`ide_index` 示例：`ide:com.acme.etp.decl.DeclService#submit@module-declaration/src/main/java/com/acme/etp/decl/DeclService.java:118`，关系 `reference`。

禁止：

- 只写「参考 XX 服务」而不给文件与行号；
- 把注释或 README 当代码事实；
- **把 `symbolId` 当证据**——它是不透明且会过期的句柄，证据只认 `path:line`。

## 5. 检索纪律（强制）

1. **先 L1 后 L3**。找引用、找实现、找调用链、找定义这四类问题，**未调用 L1 直接给 Grep 结果，视为检索违规；该证据不得进入 A5 独立复核**（按未证据化处理）。
2. **L1 结论也必须落 `path:line`**。`ide_find_references` 返回的是符号位置，产物里仍要写文件行号，因为证据校验只认文件行号。
3. **降级必须登记**。每份产物记录 `retrieval_mode: ide_index | graph | graph_export | static`，以及降级原因与被禁用的级别；降级导致结论置信度不足时，写 `needs_runtime_confirm` 或 `evidence_gap`。
4. **一次结论可多级并用**。例如"IMPACT-003 影响 5 个调用方"应同时给 `ide_index`（引用集合）与 `graph`（跨模块扩散）；两级一致的置信度最高，冲突时以 L1 + 代码复核为准。
5. **A5 必须独立检索**：不读 A3 的检索清单与结论，自己跑 L1（≥10 次）+ L2（≥3 次），差异写入 ART-50 `independent_verification.findings[]`。

## 6. 图谱与代码不一致

1. 以基线 commit 代码为准。
2. 记录 `graph_drift`：节点、图谱声明、代码实际。
3. 相关结论不得标 `final`，并建议更新图谱版本。
4. L1 与 L2 冲突时，以 L1 + 代码复核为准，并把冲突写进产物。

## 7. 降级登记模板

可直接抄进产物（ART-31/ART-30/ART-50 均可）：

```yaml
retrieval:
  retrieval_mode: static            # ide_index | graph | graph_export | static
  degraded: [ide_index, graph]      # 本次被禁用的级别；无降级写 []
  reasons:
    ide_index: "ide_index_status 返回 isDumbMode=true，轮询 5 分钟后仍为真"
    graph: "图谱 commit 落后基线超出 lag_policy，node 无法复核到 file:line"
  attempts:                          # 证明"走完了重试"而不是"直接降级"
    - "ide_index_status 轮询 5 次（间隔 10s）"
    - "ide_open_project {path: /abs/worktree} → 失败：工具未启用"
    - "ide_sync_files 后重试同一调用 → 仍为空"
  confidence_impact: low             # high | medium | low
  affected_conclusions: [IMPACT-004, IMPACT-007]   # 因降级而置信度不足的结论
  needs_runtime_confirm: [IMPACT-007]              # 转运行时确认的条目
  reviewer_action: "A5 需独立复核 IMPACT-004/007，或由人关闭"
```

规则：

- `degraded` 为空时 `reasons` 也为空；有 `degraded` 必须有 `reasons` 与 `attempts`。
- `confidence_impact: low` 时不得支撑 `HIGH`/`BLOCKER`。
- 降级不是失败，但**静默降级是失败**：没有这段登记的产物，A0 结构校验应阻断。

## 8. 盲区提示（必须在产物中披露）

以下场景 L1/L2/L3 都可能给出"看起来完整"的错误结论。命中任一，**不得给 `VERIFIED`**，须写 `needs_runtime_confirm` 或 `evidence_gap`。

| # | 盲区 | 为什么盲 | 强制动作 |
| --- | --- | --- | --- |
| B1 | 反射 / 动态代理 / AOP 织入 | 静态引用看不到运行期调用 | `needs_runtime_confirm` 或 R2 |
| B2 | MyBatis XML / 动态 SQL 的表与字段 | 表名可能拼接、`<if>` 分支 | 读 XML + R1 比对表结构 |
| B3 | 按配置条件装配的 Bean（`@ConditionalOn*`） | 实际装配由外部配置决定 | R3 取配置值 + R2 确认分支 |
| B4 | MQ 运行时订阅拓扑（谁真的在消费） | 静态只见注解，消费组与实例在平台侧 | R3；无入口则 `needs_runtime_confirm` |
| B5 | 多租户分支与租户级配置覆盖 | 代码按租户走不同分支 | R1/R3 + `S01` 检查项 |
| B6 | 定时任务的启用状态在数据库 | 代码有 Job，是否启用看表 | R1（调度表） |
| B7 | 外部系统回调进来 | 入口在别的系统 | 记 `evidence_gap`，不得判"无影响" |
| B8 | 已无调用但仍存在的历史接口 | 静态能找到，实际已下线 | R4（访问日志）确认是否仍有流量 |
| B9 | 跨仓库 / 跨产品契约 | 本仓库看不到对方 | L2 图谱（若覆盖）+ 人工确认 |
| B10 | 平台封装的隐式行为（如 Jalor 拦截器统一加租户条件） | 框架行为不写在业务代码里 | `etp-platform-capability` 的 `constraints[]` + R2 |

**R2/R3/R4 的用法与授权红线**见 `etp-runtime-evidence/SKILL.md`；平台能力的识别与"是否绕过封装"见 `etp-platform-capability/SKILL.md`。
