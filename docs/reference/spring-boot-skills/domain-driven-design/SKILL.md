> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/domain-driven-design/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: domain-driven-design
description: >
  Use when evolving aggregate invariants, value objects or domain events in an existing
  DDD-style Spring Boot 3 application, or when DDD is explicitly requested. Preserve existing
  API identifiers and architecture when changing domain behavior.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：代理改领域行为时倾向于建贫血模型、把判断写进 service、顺手把对外 ID 类型换掉。这份技能划定「聚合、值对象、领域事件、防腐层」四类边界，并要求保留既有契约。
- **聚合规则**：一个聚合根一个 Repository；外部只能经聚合根访问子实体；跨聚合优先按 ID 引用；聚合边界由「必须原子提交的不变量 + 预期并发」决定，而不是「子实体不超过 N 个」。
- **值对象**：不可变、无标识、按值相等；用 record + 紧凑构造器做不变量校验（`Money` 校验非负与币种一致）。
- **领域事件**：在聚合内收集、在 `save()` 后发布；监听端用 `@TransactionalEventListener(phase = AFTER_COMMIT)` 绑事务提交，而不是裸 `@EventListener`。
- **关键警告**：`save()` 不等于 commit；两种发布机制都不保证持久投递，要求必达的外部副作用必须落发件箱（outbox）。
- **末节 `Gotchas`** 七条，其中「用值对象替换既有 Long/UUID 对外 ID」是本项目最需要防的一条（会造成契约破坏）。
- **在 AWF 里的位置**：主战场是 **A4 领域对象设计**与 **`docs/knowledge/etp/glossary.md` 的聚合根 / 值对象划分**；「保留既有公开标识符」这条可直接吸收为 A4 的一条硬约束。

# 领域驱动设计（Domain-Driven Design）

## 聚合规则

- 一个聚合根对应一个 repository
- 外部代码只能经聚合根访问聚合——绝不直接访问子实体
- 跨聚合边界优先按 ID 引用；保留既有刻意设计的映射关系
- 边界由「必须原子提交的不变量」与「预期并发」来选，不是由固定的子实体数量来选。拆分必须给出明确的一致性方案。

以下代码片段是示意性的，需要应用自身的领域类型与 import。除非任务里包含迁移，保留既有的公开标识符与持久化映射。

```java
// GOOD: Aggregate root controls all access to children
order.addItem(productId, quantity); // through root
order.removeItem(itemId);           // through root

// BAD: Direct child access from outside
order.getItems().add(new OrderItem(...)); // bypasses invariants
```

> 注释译文：`// GOOD: Aggregate root controls all access to children`——聚合根控制对子对象的一切访问，所以增删都走根上的方法。`// BAD: Direct child access from outside`——外部直接拿到子集合再 `add`，绕过了聚合根的不变量校验。

## 值对象

不可变、无标识、按值相等：

```java
public record Money(BigDecimal amount, Currency currency) {
    public Money {
        if (amount.compareTo(BigDecimal.ZERO) < 0)
            throw new IllegalArgumentException("Amount cannot be negative");
        Objects.requireNonNull(currency);
    }

    public Money add(Money other) {
        if (!currency.equals(other.currency))
            throw new CurrencyMismatchException(currency, other.currency);
        return new Money(amount.add(other.amount), currency);
    }

    public static Money of(String amount, String currency) {
        return new Money(new BigDecimal(amount), Currency.getInstance(currency));
    }
}

public record EmailAddress(String value) {
    public EmailAddress {
        if (!value.matches("^[\\w.-]+@[\\w.-]+\\.[a-z]{2,}$"))
            throw new InvalidEmailException(value);
    }
}
```

> 注释译文：两个 record 都用**紧凑构造器**在构造期校验不变量——`Money` 校验金额非负与币种非空，`add` 里校验币种一致；`EmailAddress` 校验格式。值对象一旦构造成功就必然合法，这消除了「半成品对象」在层级间流动的可能。

## 领域事件

```java
// Event — immutable record
public record OrderPlaced(OrderId orderId, CustomerId customerId, Money total, Instant occurredAt) {
    public static OrderPlaced of(Order order) {
        return new OrderPlaced(order.getId(), order.getCustomerId(), order.getTotal(), Instant.now());
    }
}

// Collect events in aggregate, publish after save
@Entity
public class Order {
    @Transient
    private final List<Object> domainEvents = new ArrayList<>();

    public void place() {
        this.status = OrderStatus.PLACED;
        domainEvents.add(OrderPlaced.of(this));
    }

    public List<Object> pullDomainEvents() {
        var events = List.copyOf(domainEvents);
        domainEvents.clear();
        return events;
    }
}

// Publish inside the transaction; save() is not commit.
@Service
@RequiredArgsConstructor
public class OrderApplicationService {
    private final OrderRepository orderRepository;
    private final ApplicationEventPublisher eventPublisher;

    @Transactional
    public Order placeOrder(PlaceOrderCommand command) {
        Order order = orderRepository.findById(command.orderId()).orElseThrow();
        order.place();
        Order saved = orderRepository.save(order);
        saved.pullDomainEvents().forEach(eventPublisher::publishEvent); // commit-bound listener below
        return saved;
    }
}

// Listen to events — bind to commit, not just publish.
// @EventListener fires synchronously inside the TX; if the TX later rolls back you've
// already sent the email. AFTER_COMMIT avoids rollback delivery but is best effort.
@Component
@RequiredArgsConstructor
public class OrderPlacedHandler {
    private final EmailService emailService;

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void onOrderPlaced(OrderPlaced event) {
        emailService.sendOrderConfirmation(event.customerId(), event.orderId());
    }
}
```

> 注释译文：`// Publish inside the transaction; save() is not commit.`——在事务内发布事件，但 `save()` 并不等于提交。`// commit-bound listener below`——下面那个监听器绑到提交点。`// @EventListener fires synchronously inside the TX; if the TX later rolls back you've already sent the email. AFTER_COMMIT avoids rollback delivery but is best effort.`——裸 `@EventListener` 在事务内同步触发，事务随后回滚时邮件已经发出去了；`AFTER_COMMIT` 能避免「回滚了还投递」，但它只是尽力而为（不是必达）。

> **让 Spring Data 替你发布。** 与其手写 `pullDomainEvents()`，不如在聚合根上暴露一个 `@DomainEvents` 方法（返回收集到的事件）与一个 `@AfterDomainEventPublication` 方法（清空它们）。Spring Data 的 repository 会在每次 `save()` 时自动抽取并发布——service 里不需要任何手工接线。

两种发布机制都不保证持久投递。对于要求必达的外部副作用，把 outbox 记录与聚合一并变更落库，或使用持久化的发布登记表，并配套幂等消费方与重试/恢复机制。`@Async` 改变的是执行方式，不是持久性。提交后的数据库写入需要新开事务，因为原有资源在完成后可能仍处于绑定状态。参见[事务边界（未译，见上游）](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/transactional-patterns/SKILL.md)、[消息传递](../event-driven-messaging/SKILL.md)与 [Modulith（未译，见上游）](https://github.com/rrezartprebreza/spring-boot-skills/blob/073e445f63d1566cc93a8152b33521abeab345a5/skills/spring-boot-3/spring-modulith/SKILL.md)。

## 规格（复杂查询）

```java
public class OrderSpecifications {
    public static Specification<Order> byStatus(OrderStatus status) {
        return (root, query, cb) -> cb.equal(root.get("status"), status);
    }

    public static Specification<Order> byCustomer(UUID customerId) {
        return (root, query, cb) -> cb.equal(root.get("customerId"), customerId);
    }

    public static Specification<Order> placedAfter(Instant date) {
        return (root, query, cb) -> cb.greaterThan(root.get("placedAt"), date);
    }
}

// Compose
Specification<Order> spec = OrderSpecifications.byStatus(PLACED)
    .and(OrderSpecifications.byCustomer(customerId))
    .and(OrderSpecifications.placedAfter(lastWeek));

orderRepository.findAll(spec, pageable);
```

> 注释译文：`// Compose`——用 `and` 组合多个 Specification，把查询条件从 repository 里挪到可复用的静态方法上。

## 防腐层（ACL）

- 与外部系统或遗留代码集成时，不要让它们的模型渗进你的领域
- 建一层 ACL——把外部数据翻译成你领域的语言
- ACL 属于基础设施层，不属于领域层

```java
// GOOD — ACL translates external payment API to domain concepts
@Component
@RequiredArgsConstructor
public class PaymentGatewayAdapter implements PaymentPort {

    private final ExternalPaymentClient client;  // third-party SDK

    @Override
    public PaymentConfirmation charge(OrderId orderId, Money amount) {
        // Translate domain → external
        PaymentApiRequest apiRequest = new PaymentApiRequest(
            orderId.value().toString(),
            amount.amount(), // illustrative provider accepts BigDecimal
            amount.currency().getCurrencyCode());

        // Call external system
        PaymentApiResponse apiResponse = client.charge(apiRequest);

        // Translate external → domain
        return new PaymentConfirmation(
            PaymentId.of(apiResponse.getTransactionId()),
            apiResponse.isSuccessful() ? PaymentStatus.CONFIRMED : PaymentStatus.DECLINED);
    }
}
```

> 注释译文：`// GOOD — ACL translates external payment API to domain concepts`——防腐层把外部支付 API 翻译成领域概念。三个 `// Translate domain → external`、`// Call external system`、`// Translate external → domain` 标注了「入参翻译 → 调用 → 出参翻译」三段，领域层只看见 `PaymentPort` 与 `PaymentConfirmation`。`// third-party SDK` 说明第三方 SDK 只被适配器持有，不出现在领域层。`// illustrative provider accepts BigDecimal`——这里的服务商接受 `BigDecimal` 仅为示例。

使用服务商规定的确切金额表示。对于以最小货币单位为整数的情况，要按该币种的小数位数做精确换算；不要静默四舍五入，也不要把金额转成二进制浮点。

## 验证

测试聚合不变量、验证回滚能阻止外部通知、以及验证提交后崩溃可恢复的持久化发布。核对既有 API ID 与数据库关系是否与本次请求的变更保持兼容。

## 常见坑

- 代理倾向于造只有 getter/setter 的贫血模型——把行为放到领域对象上
- 代理倾向于用值对象替换既有 Long/UUID 对外 ID——保留公开契约；内部类型要显式映射。
- 代理倾向于把领域逻辑放进 service——service 应做编排，不做判定
- 代理倾向于从外部直接访问子实体——一律经聚合根
- 代理倾向于混淆 save 与 commit——在事务内发布，并刻意选择监听方式与是否持久投递。
- 代理倾向于按任意子实体数量拆分聚合——边界要从业务不变量推导。
- 代理倾向于让外部 API 模型进入领域——用防腐层翻译

## 官方来源

- [Spring Data aggregate event publication](https://docs.spring.io/spring-data/jpa/reference/repositories/core-domain-events.html)
- [Spring transaction-bound events](https://docs.spring.io/spring-framework/reference/data-access/transaction/event.html)
