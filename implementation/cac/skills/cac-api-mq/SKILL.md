---
name: cac-api-mq
description: 接口与消息契约设计规范：REST/内部接口、对外报文、MQ 事件、外部契约与调度消费方的规范、兼容策略与开发者交付文档。A4 契约设计与 A5 契约专项评审必须读取。
---

# 接口与消息契约设计

**读者**：A4（涉及接口/MQ/共享表变更时）、A5（L4 层契约专项）。Web 层与集成封装约定优先参考命中的 `project-web` / `project-integration` 技能（缺失按 `evidence-gap` 降级，不得作为 `static_analysis` 替代）。

## 1. 契约变更的风险

契约类触点（Controller/API/Listener/Producer/Consumer/MQ/Feign）变更命中 `RSK-07` → **HIGH**。

**契约变更必须两侧证据**：生产方 + 消费方各 ≥1 条，否则 `evidence_gap`。

**外部契约**：`contract=external`（对外接口/报文/共享字段）**只允许新增，禁止改语义**；改语义命中 RSK-13（BLOCKER），必须给 `change_policy=add_only` 的替代方案或人工签署的 `semantic_change_waiver`（C23 / G2-B08）。

**调度消费方**：接口存在 `external_actors[].kind=scheduler` 消费方时，必须核对平台快照（`configuration_proven`）与 `idempotent` 标记；非幂等调度消费方命中 RSK-14（HIGH），接口重试/重跑语义必须写清楚。

## 2. REST 接口

### 2.1 向后兼容规则

| 变更 | 是否兼容 | 要求 |
| --- | --- | --- |
| 新增**可选**请求字段 | ✅ | 旧客户端不传时行为不变 |
| 新增响应字段 | ✅ | 消费方应忽略未知字段 |
| 新增**必填**请求字段 | ❌ | 旧客户端调用失败 |
| 删除响应字段 | ❌ | 消费方取值失败 |
| 改字段类型 | ❌ | 反序列化失败 |
| 改字段语义（同类型） | ❌ | 最危险：编译通过但行为错 |
| 改错误码语义 | ❌ | 前端按旧码做分支 |
| 收紧校验（原本通过的现在拒绝） | ❌ | 存量调用失败 |
| 放宽校验（原本拒绝的现在通过） | ⚠️ | 需评估下游是否处理不了新输入 |

**向后兼容至少保留一个申报周期。**

### 2.2 兼容策略写法

```yaml
compatibility:
  required: true
  strategy: "新增字段可选，旧客户端不传时默认 ORIGINAL；旧错误码保持不变，新增 BALANCE_NOT_ENOUGH"
  contracts:
    - "POST /api/refund/apply 新增可选参数 channel（默认 ORIGINAL）"
    - "响应新增 400 BALANCE_NOT_ENOUGH，仅在 channel=BALANCE 且超额时返回"
  legacy_behavior:
    - "不传 channel 时走原有逻辑，行为完全不变"
    - "原有成功路径的响应结构不变"
  deviations: []
```

**C07 校验**：存在契约类触点时 `compatibility.required=true`、`strategy` 非空、`contracts[]` 覆盖这些触点（按符号名或文件名匹配）。

**C25/C26 联动**：接口契约变更若对应 `ART-25` 的 `http_status`/`return` 断言，A4 必须给出 `ac_test_mapping[]` 与 `kind=test` 文件落点（测试 `seq` 早于生产变更）；A5 用 `ac_verification[]` 复核断言是否真实有效。

### 2.3 统一返回体与异常

- 走平台统一返回体，**不自造响应体**
- 走统一异常体系，错误码有定义
- **不抛裸 `RuntimeException`**
- Controller 只做参数校验与响应封装，业务逻辑在 Service

## 3. MQ 消息

### 3.1 平台封装

**不得自建 Producer**，必须走平台封装（统一事务消息、幂等、重试、死信）。

### 3.2 消息体兼容

```yaml
# 兼容：新增可选字段
{
  "refundId": 123,
  "amount": "100.00",
  "channel": "BALANCE"      # 新增，旧消费者忽略未知字段
}

# 不兼容：新增必填字段或改类型
{
  "refundId": 123,
  "amountCents": 10000      # 改类型：旧消费者反序列化失败
}
```

要求：

- 消费者必须**忽略未知字段**（配置 `FAIL_ON_UNKNOWN_PROPERTIES=false`）
- 消息体必须带租户标识与幂等键
- 消费失败必须有重试与死信策略
- topic 变更需评估存量消息

### 3.3 幂等

| 要求 | 说明 |
| --- | --- |
| 有幂等键 | 可落库、可查重 |
| 重复消费结果一致 | 不是「不报错」，是「结果相同」 |
| 不只靠前端防重 | 服务端必须能扛重复请求 |

## 4. 对外报文（税局等第三方）

| 要求 | 说明 |
| --- | --- |
| 版本策略 | 向后兼容至少保留一个申报周期 |
| 字段演进 | 只增不删不改类型 |
| 报文样 | 变更需对照改前/改后 |
| 失败重试 | 明确重试窗口与人工介入条件 |

## 5. 公共封装复用与偏离

存量系统有自研的统一返回体、统一异常、审计切面、租户上下文工具、分布式锁。**必须优先复用。**

复用的依据是命中的 `project-web` / `project-integration` 等 `project-*` 技能；技能未建设时，只能按通用 Spring 习惯设计，必须新增 ADR 说明「按通用习惯设计，未核对项目公共封装」，在 `compatibility.deviations[]` 登记 `reason: project_skill_missing`，并由 G3 架构师签署 `waiver_ref`（未签署不得置 `final`）。

无法复用时三件齐全：

1. 新增 ADR，说明为什么不能复用、不复用的影响范围
2. 在 `compatibility.deviations[]` 登记
3. **G3 需架构师签署 `waiver_ref`**，未签署不得 `final`

```yaml
compatibility:
  deviations:
    - component: "统一重试组件 RetryTemplate"
      reason: "退款需要幂等键 + 指数退避，现有组件不支持幂等键"
      adr_ref: ADR-005
      waiver_ref: null          # G3 签署后填 WAIVER-001
```

## 6. 契约检查项（I01–I12）

| ID | 检查什么 |
| --- | --- |
| I01 | 契约类触点是否全部识别（生产方 + 消费方） |
| I02 | 是否给了改前/改后对照 |
| I03 | 新增字段是否可选且有默认值 |
| I04 | 是否避免了删除字段/改类型/改语义 |
| I05 | 错误码是否新增而非复用 |
| I06 | 是否走统一返回体与异常体系 |
| I07 | 是否给了向后兼容策略 |
| I08 | 兼容窗口是否至少一个申报周期 |
| I09 | MQ 消息体是否带租户标识与幂等键 |
| I10 | 消费失败是否有重试与死信 |
| I11 | 公共封装是否优先复用，偏离是否有 ADR |
| I12 | 契约两侧是否都有证据 |
| I13 | `contract=external` 字段/报文语义是否保持不变，替代方案或 waiver 是否有据 |
| I14 | 调度类消费方是否与平台快照核对，非幂等消费方是否有重试/幂等结论 |

逐条给 `pass`/`fail`/`not_applicable`，后者必须给理由。

## 7. A5 的契约专项

A5 独立复核时：

- **自己检索消费方**（≥1 次），不复用 A3 的结果
- 自己比对改前/改后契约
- 自己确认兼容策略是否覆盖全部契约触点
- 独立确认 `deviations[]` 的 `waiver_ref` 是否已由架构师签署
- 独立核对 `external_actors[]` 中调度/外部消费方与平台快照是否一致，以及 `contract=external` 的 `add_only` 替代方案/`semantic_change_waiver`
