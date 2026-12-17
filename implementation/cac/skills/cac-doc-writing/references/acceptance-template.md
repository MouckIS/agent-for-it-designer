# ART-25 模板（A2 验收标准 · TDD 契约 · V6）

> **ART-25 是独立的事实源**：`02-requirement/acceptance-criteria.yaml`。全部 AC 只在 ART-25，**不写在 ART-20 内**。
> 它与 ART-20 同属 bundle `A2-001`、版本相同；`baseline_id` 在 A2 阶段可为 `null`，由 **B0 冻结时回填**。
> ART-25 是 A4 的 `ac_test_mapping[]` / A5 的 `ac_verification[]` / 未来 UT 生成器 / CI 的输入契约。

## ART-25 · `02-requirement/acceptance-criteria.yaml`

```yaml
artifact:
  id: ART-25
  bundle_id: A2-001
  type: acceptance-criteria
  version: 1
  baseline_id: null              # B0 冻结时回填为 BASE-<us>-<seq>
  status: draft                  # draft | final | SUPERSEDED | STALE
  content_hash: sha256:...

acceptance_criteria:
  - id: AC-004
    rule_ids: [R-004]            # 必填非空
    title: "余额渠道退款金额超过可用余额时拒绝"
    level: unit                  # unit | integration | contract
    preconditions:               # 每个前置条件是一行可 setup 的事实
      - given: "账户可用余额"
        value: 100
        unit: CNY
        setup_hint: "AccountFixture.givenBalance(tenantId, userId, 100)"
    steps:                       # 一个 step = 一次被测调用
      - action: "调用 RefundService.applyRefund"
        input:
          tenantId: "T-001"
          userId: "U-001"
          amount: 150
          channel: BALANCE
        stub:                    # 需要打桩的外部依赖（可选）
          - target: "AccountService.getAvailableBalance"
            returns: 100
    then:                        # 断言，逐条对应一个 assert
      - assertion_kind: exception  # exception|return|data|call_count|log|http_status
        target: "BizException"
        expected: "BALANCE_NOT_ENOUGH"
      - assertion_kind: data
        target: "account.available_balance"
        expected: 100
        compare: equals          # 可选：equals | gte | lte | delta
    role_scope: "财务"
    tenant_scope: "所有租户"
    automatable: true
    test_hint:
      class: "RefundServiceBalanceTest"
      method: "applyRefund_balanceChannel_amountExceedsBalance_throwsBalanceNotEnough"
      framework: junit5
      # 可选：fixtures: ["AccountFixture"]，base_class: "BaseServiceTest"
    non_automatable_reason: null
    manual_verification: null
    uncertainty: null
```

### 字段说明

| 字段 | 说明 |
| --- | --- |
| `id` | `AC-NNN`，编号不得复用/改义 |
| `rule_ids` | 非空；必须指向 ART-20 中存在的规则（C26），每条非 rejected 规则被至少一条 AC 覆盖（C01） |
| `title` | 一句可判定的验收标题 |
| `level` | `unit` / `integration` / `contract` 三值之一 |
| `preconditions[]` | 每条为一行可 setup 的事实（`given`/`value`/`unit`/`setup_hint`），不可写「系统正常运行」 |
| `steps[]` | 每个 step 一次被测调用（`action`/`input`/可选 `stub[]`）；不可把多次调用混在一个 step |
| `then[]` | 断言数组，至少一条；每项含 `assertion_kind`、`target`、`expected`，`data` 类可带 `compare` |
| `role_scope` / `tenant_scope` | 角色与租户范围 |
| `automatable` | `true` 必须有 `test_hint`；`false` 必须有 `non_automatable_reason` 与 `manual_verification` |
| `test_hint` | `{class, method, framework}`（必填）；可选 `fixtures` / `base_class`；供 A4 映射与 UT 生成器 |
| `non_automatable_reason` | `automatable=false` 必填 |
| `manual_verification` | `automatable=false` 必填：谁、在哪验证、看什么、什么算通过 |
| `uncertainty` | `{reason, blocking, renders_to}` 或 null；有 uncertainty 的 AC 不得标 confirmed，且必须关联一条 OQ |

### `assertion_kind` 六值（决定生成什么断言）

| 取值 | 生成什么 | 典型场景 |
| --- | --- | --- |
| `exception` | `assertThrows(X)` + 断言错误码 | 业务校验失败 |
| `return` | 断言返回值字段 | 查询类接口 |
| `data` | 断言库/对象状态（`compare` 可选） | 余额不变、状态流转 |
| `call_count` | `verify(mock, times(n))` | 幂等、缓存命中、不重复扣款 |
| `log` | 断言日志关键字 | 审计、告警埋点 |
| `http_status` | 断言 HTTP 状态码与响应体 | Controller 层契约 |

### `automatable` 的两条路

| `automatable` | 必须填 | 去向 |
| --- | --- | --- |
| `true` | `test_hint{class, method, framework}` | A4 必须给测试落点（C25）；未来 UT 生成器消费 |
| `false` | `non_automatable_reason` + `manual_verification` | 进 ART-26 非阻断项；G3 的 `notes` 必须列出 |

### `uncertainty`（把「可能不成立」写进 AC）

```yaml
uncertainty:
  reason: "余额校验是否包含冻结金额尚未确认"
  blocking: false
  renders_to: Q-007            # 关联到 ART-26 的条目
```

**有 `uncertainty` 的 AC 不得标 `confirmed`**，且必须关联一条 `OQ`。

### 边界与反例

| 反例 | 为什么不合格 | 改法 |
| --- | --- | --- |
| `expected: "正确处理了"` | 无法翻译成断言 | 拆成 `then[]`：返回码 + 数据状态 |
| `steps: ["测试退款功能"]` | 一个 step 里混了多次调用 | 拆成独立 step，每步一个 `action` |
| `preconditions: ["系统正常运行"]` | 不可 setup | 改成具体 fixture 调用或数据状态 |
| 只有正向用例 | 负向用例才是缺陷发现主力 | 每个 `R-NNN` 建议至少一条负向 AC；`category ∈ {billing, permission, tenant}` 强制 |
| `automatable: false` 但无 `manual_verification` | 等于放弃验证 | 补人工验证方法，或改为 `true` |

### C26 字段纪律（适配器机械校验）

- 每条 AC 有 `title`、`rule_ids` 非空、`preconditions[]` 非空、`steps[]` 非空、`then[]` 非空。
- `then[]` 每项有 `assertion_kind`（六值）与 `expected`。
- `automatable=true` 时 `test_hint{class,method,framework}` 齐全；`automatable=false` 时 `non_automatable_reason` 与 `manual_verification` 齐全。
- `level` ∈ 三值；每条 AC 的 `rule_ids` 均指向 ART-20 的规则。
- 非 `rejected` 规则必须被某条 AC 覆盖（C01），反向由 `rules[].ac_refs` 复算。
