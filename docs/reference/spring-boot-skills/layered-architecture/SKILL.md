> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/layered-architecture/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: layered-architecture
description: >
  Use when generating or modifying any Spring Boot class — controllers, services, repositories,
  DTOs, mappers, or configuration. Enforces strict layer separation and prevents business logic
  from leaking across boundaries.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：代理在生成 Spring Boot 类时，习惯把业务判断、HTTP 语义、实体对象混进 Controller 与 Service，导致分层失效。这份技能用「每层只能做什么」的白名单把职责钉死。
- **四层职责**：`@RestController` 只做 HTTP（解析、`@Valid` 校验、返回响应）；`@Service` 承载全部业务逻辑与 `@Transactional`；`@Repository` 只做数据访问；`@Configuration` 只装配基础设施。
- **硬红线三条**：Controller 里不放业务逻辑；Controller 不返回 `@Entity`；Controller 不注入 `@Repository`。
- **注入方式**：只用构造器注入（`@RequiredArgsConstructor`），禁止 `@Autowired` 字段注入。
- **DTO 与映射**：Request / Response DTO 分开，映射逻辑不进 Controller / Service，用静态工厂方法或专用 Mapper。
- **末节 `Gotchas`** 是给代理看的「常见退化清单」，六条全部是「代理倾向于……」的行为纠正。
- **在 AWF 里的位置**：主战场是 **A5 第三层「设计正确性」的分层检查**与 **AGENTS.md 第 1.4 章框架约定**；也可作为 A4 写「文件清单」时判断「这个改动该落在哪一层」的依据。

# 分层架构（Layered Architecture）

## 分层规则

```
@RestController        ← HTTP only. No business logic. No JPA entities in responses.
      ↓ DTOs
@Service               ← All business logic lives here. Orchestrates repositories.
      ↓ Domain objects / Entities
@Repository            ← Data access only. No business logic. Returns entities or projections.
      ↓ JPA / JDBC
Database
```

> 注释译文：`@RestController` ← 只做 HTTP。不放业务逻辑。响应里不放 JPA 实体。／`@Service` ← 全部业务逻辑都在这里。编排 Repository。／`@Repository` ← 只做数据访问。不放业务逻辑。返回实体或投影。

## Controller 层

- 处理 HTTP：解析请求、校验输入（`@Valid`）、返回响应
- 每个端点只调一个 service 方法——不在 Controller 里做编排
- 绝不直接返回 `@Entity` 类——一律映射成响应 DTO
- 绝不注入 `@Repository`——一律经由 `@Service`
- 异常处理走 `@ControllerAdvice`，绝不在 Controller 里 try/catch

```java
// GOOD
@PostMapping("/orders")
public ResponseEntity<OrderResponse> createOrder(@Valid @RequestBody CreateOrderRequest request) {
    Order order = orderService.createOrder(request);
    return ResponseEntity.status(HttpStatus.CREATED).body(OrderResponse.from(order));
}

// BAD — business logic in controller
@PostMapping("/orders")
public ResponseEntity<Order> createOrder(@RequestBody CreateOrderRequest request) {
    if (request.getItems().isEmpty()) throw new RuntimeException("No items");
    Order order = orderRepository.save(new Order(request)); // direct repo access
    return ResponseEntity.ok(order); // returning entity
}
```

> 注释译文：`// GOOD` 写法要点——只做 HTTP、只调一个 service 方法、返回 Response DTO、创建成功返回 201。`// BAD — business logic in controller` 一段同时犯四错：在 Controller 里校验业务规则（`items` 为空）、直接访问 `orderRepository`、把实体当响应体返回、用 `RuntimeException` 代替统一异常体系。

## Service 层

- 承载全部业务逻辑、校验规则与编排
- `@Transactional` 在这一层，不在 Controller 或 Repository
- 只用构造器注入——绝不用 `@Autowired` 字段注入
- 一个聚合根一个 service（`OrderService`，不是 `OrderAndPaymentService`）
- 返回领域对象或 DTO——绝不返回 `HttpServletRequest` / `HttpServletResponse`

```java
// GOOD
@Service
@RequiredArgsConstructor
public class OrderService {
    private final OrderRepository orderRepository;
    private final InventoryService inventoryService;

    @Transactional
    public Order createOrder(CreateOrderRequest request) {
        inventoryService.reserve(request.items()); // records use accessor names, not getX()
        Order order = Order.from(request);
        return orderRepository.save(order);
    }
}

// BAD — field injection, HTTP concern in service
@Service
public class OrderService {
    @Autowired private OrderRepository orderRepository;

    public ResponseEntity<Order> createOrder(...) { ... } // HTTP type in service
}
```

> 注释译文：`// GOOD` 的 `// records use accessor names, not getX()` 意为「record 用访问器名（`items()`），不是 `getX()`」。`// BAD — field injection, HTTP concern in service` 指两处退化：字段注入、在 Service 里出现 HTTP 类型（`ResponseEntity`）。

## Repository 层

- 继承 `JpaRepository<Entity, ID>` 或 `CrudRepository`
- 自定义查询用 `@Query` 或查询派生——除非万不得已，不写裸 SQL
- 返回实体或 Spring Data Projection——绝不返回裸 `Object[]`
- 不放业务逻辑——纯数据访问

## DTO

- Request / Response DTO 分开——绝不用同一个类兼作两者
- 校验注解（`@NotNull`、`@Size` 等）只放在 Request DTO 上
- 映射用静态工厂方法 `ResponseDto.from(Entity entity)`
- 不可变 DTO 用 record（Java 16+）

```java
// GOOD
public record OrderResponse(UUID id, String status, List<LineItemResponse> items, Instant createdAt) {
    public static OrderResponse from(Order order) {
        return new OrderResponse(order.getId(), order.getStatus().name(),
            order.getItems().stream().map(LineItemResponse::from).toList(),
            order.getCreatedAt());
    }
}
```

> 注释译文：`// GOOD` 演示「响应 DTO 自带静态工厂方法完成实体到 DTO 的映射」，映射逻辑不落在 Controller。

## Mapper 模式

- 把映射逻辑挡在 Controller 与 Service 之外——用专用 Mapper 类或静态工厂方法
- Mapper 是普通类或工具类——除非需要注入依赖，否则不做 Spring bean
- Entity → Response DTO：写成响应 DTO 上的静态方法（`OrderResponse.from(order)`）
- Request DTO → Entity：写成实体上的静态工厂（`Order.from(request)`），或用 Mapper 类
- 集合映射：用 `.stream().map(OrderResponse::from).toList()`——绝不用手写循环

```java
// GOOD — dedicated mapper for complex mappings
public class OrderMapper {

    public static OrderResponse toResponse(Order order) {
        return new OrderResponse(
            order.getId(),
            order.getStatus().name(),
            order.getItems().stream().map(OrderMapper::toLineItem).toList(),
            order.getCreatedAt()
        );
    }

    public static Order toEntity(CreateOrderRequest request, User user) {
        Order order = Order.create(request.customerEmail(), user);
        request.items().forEach(item ->
            order.addItem(item.productId(), item.quantity()));
        return order;
    }

    private static LineItemResponse toLineItem(OrderItem item) {
        return new LineItemResponse(item.getProductId(), item.getQuantity(), item.getPrice());
    }
}
```

> 注释译文：`// GOOD — dedicated mapper for complex mappings` 意为「复杂映射用专用 Mapper」。注意 `toEntity` 不是逐字段 setter 拼装，而是先调用实体工厂方法再由聚合根方法添加子项，保持不变量在领域对象内。

## 配置层

- `@Configuration` 类放在 `config/` 包——绝不放在 `service/` 或 `controller/`
- 配置类绝不 import service 或 controller 类
- 用 `@ConfigurationProperties` 做类型安全配置——一组相关配置绝不用裸 `@Value`
- Bean 定义只用于基础设施关注点（`RestTemplate`、`ObjectMapper`、`SecurityFilterChain`）

## 横切关注点

- 日志：用 `@Slf4j`——绝不用 `System.out.println`
- 校验：Controller 参数上标 `@Valid`，自定义校验器实现为 `@Component`
- 异常处理：单一 `@RestControllerAdvice` 类，绝不在 Controller 里 try/catch
- 审计：`@CreatedDate` / `@LastModifiedDate` 配合 `@EnableJpaAuditing`

## 常见坑

- 代理倾向于把 `@Transactional` 打在 Controller 上——移到 service
- 代理倾向于用 `@Autowired` 字段注入——一律改构造器注入（`@RequiredArgsConstructor`）
- 代理倾向于从 Controller 返回 `List<Entity>`——一律映射成 `List<ResponseDto>`
- 代理倾向于造 `OrderAndInventoryService` 这种上帝类——按聚合根拆分
- 代理倾向于把映射逻辑塞进 Controller——抽到 mapper 类或 DTO 工厂方法
- 代理倾向于造出依赖 `@Service` bean 的 `@Configuration` 类——配置只应装配基础设施
