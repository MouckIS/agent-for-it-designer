> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/rest-api-conventions/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: rest-api-conventions
description: >
  Use when generating REST controllers, DTOs, success response contracts, pagination, HTTP status
  mapping, or API versioning. For RFC 9457 exception and error response formatting, use
  problem-details-rfc9457 unless the project explicitly requires a legacy error envelope.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：代理新建端点时会顺手「统一」响应体、顺手改 ID 类型、顺手用裸 `Pageable`，把一个接口的活干成一次破坏性重构。这份技能的第一条就是「先看既有契约，再决定」。
- **原文第 13 行是全篇的总纲**：先看既有 controller、测试与 OpenAPI，再选响应契约；保留项目的 ID 类型、响应形状与版本策略；**加一条路由时不要顺带迁移无关端点**。
- **信封是可选的**：文中的 `ApiResponse` 只是「项目已经在用信封」时的一种约定；纯成功 DTO 同样合法；**204 无响应体**；成功与错误格式相互独立（既有成功信封可以和 RFC 9457 错误共存），但**错误策略只能有一套**。
- **HTTP 状态映射表**：10 行映射，是本项目 I/01、I/05 最容易机械核对的部分。
- **URL 约定**：复数名词、kebab-case、路径版本、嵌套最多两层、ID 保留既有类型（**UUID 是选项，不是授权机制**）。
- **分页必须封顶**：裸 `Pageable` 接受 `?size=100000`，一次请求就能把整张表拖进内存；Spring 默认上限 2000 仍偏高。
- **`GlobalExceptionHandler` 的关键前提**：必须 `extends ResponseEntityExceptionHandler`，否则 `Exception.class` 的兜底会把畸形 JSON、405、类型不匹配的路径变量、未知 URL 全变成 500。
- **在 AWF 里的位置**：主战场是 **`etp-api-mq-design` 的 REST 规范与 I01/I05/I11**；但**必须与本项目的「统一返回结构」对齐**——本项目不允许自造响应体，上游的信封只能当形状参考，见本目录 README「学习重点」。

# REST API 约定（REST API Conventions）

## 项目契约

在选定响应契约之前，先检查既有的 controller、测试与 OpenAPI。保留项目的 ID、响应形状与版本策略。**添加一条路由时，不要顺带迁移无关端点。** 下文这个信封是「采用它的项目」的一种可选约定；纯成功 DTO 同样合法。204 响应没有响应体。

成功格式与错误格式相互独立：既有的成功信封可以与 RFC 9457 错误共存。错误策略只能有一套；只有当项目已经要求下面这种旧式格式时，才选用本节旧式错误示例。

成功信封示例：

```json
{
  "success": true,
  "data": { },
  "error": null,
  "timestamp": "2026-04-13T10:00:00Z"
}
```

错误响应：

```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "ORDER_NOT_FOUND",
    "message": "Order with id 123 not found",
    "details": []
  },
  "timestamp": "2026-04-13T10:00:00Z"
}
```

## `ApiResponse` 包装器

```java
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ApiResponse<T>(
    boolean success,
    T data,
    ApiError error,
    Instant timestamp
) {
    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(true, data, null, Instant.now());
    }

    public static <T> ApiResponse<T> error(String code, String message) {
        return new ApiResponse<>(false, null, new ApiError(code, message, List.of()), Instant.now());
    }
}

public record ApiError(String code, String message, List<String> details) {}
```

> 注释译文：`@JsonInclude(JsonInclude.Include.NON_NULL)` 让值为 null 的字段不出现在 JSON 里，因此成功响应不会带 `"error": null`。

## HTTP 状态映射

| 场景 | 状态码 |
|----------|--------|
| GET — 找到 | 200 |
| POST — 创建了资源 | 201 |
| PUT/PATCH — 已更新 | 200 |
| DELETE — 已删除 | 204（无响应体） |
| 校验失败 | 400 |
| 未认证 | 401 |
| 已认证但禁止 | 403 |
| 未找到 | 404 |
| 冲突（重复） | 409 |
| 未处理的服务端错误 | 500 |

## URL 约定

- 资源用**复数名词**：`/orders`、`/users`、`/products`
- 多词用 **kebab-case**：`/order-items`，不是 `/orderItems`
- **版本放在路径里**：`/api/v1/orders`
- **嵌套资源最多两层**：`/orders/{id}/items` 可以，`/orders/{id}/items/{itemId}/notes` 太深——拍平成 `/order-item-notes/{id}`
- **ID**：保留既有的 ID 类型。UUID 是一个选项，不是授权机制。

```
GET    /api/v1/orders              → list (paginated)
POST   /api/v1/orders              → create
GET    /api/v1/orders/{id}         → get one
PUT    /api/v1/orders/{id}         → full update
PATCH  /api/v1/orders/{id}         → partial update
DELETE /api/v1/orders/{id}         → delete
GET    /api/v1/orders/{id}/items   → nested resource
```

> 注释译文：该清单给出标准七条路由——列表（分页）、创建、按 ID 取单个、全量更新、部分更新、删除、嵌套子资源。

## 分页

```json
{
  "success": true,
  "data": {
    "content": [...],
    "page": 0,
    "size": 20,
    "totalElements": 150,
    "totalPages": 8,
    "last": false
  }
}
```

查询参数：`?page=0&size=20&sort=createdAt,desc`

在 controller 里使用 Spring Data 的 `Pageable`：

```java
@GetMapping
public ApiResponse<PageResponse<OrderResponse>> list(Pageable pageable) {
    return ApiResponse.ok(PageResponse.from(orderService.findAll(pageable).map(OrderResponse::from)));
}
```

**给页大小封顶。** 裸 `Pageable` 会接受任何客户端给的 `?size=100000`——一次请求就能把整张表拖进内存。Spring 的默认上限是 2000，对多数 API 仍然太高：

```yaml
spring:
  data:
    web:
      pageable:
        default-page-size: 20
        max-page-size: 100   # requests above this are silently clamped
```

> 注释译文：`# requests above this are silently clamped`——超过该上限的请求会被静默钳制到上限值。

已编译的 `PageResponse` 固定了 JSON 分页契约。仅把实体映射成 DTO 并不能稳定 Spring Data `PageImpl` 的序列化行为。当形状合适时，Spring Data 的 `org.springframework.data.web.PagedModel` 是另一个选项。要把排序字段对照允许清单做校验，并给非唯一排序加上 ID 作为决胜键（tie-breaker）。

## 旧式信封的异常处理器

```java
// Extends ResponseEntityExceptionHandler: without it the Exception.class catch-all turns
// malformed JSON, 405, bad path variables and unknown URLs into 500. Full version, verified
// against Boot 3 and 4: templates/GlobalExceptionHandler.java
@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {

    @ExceptionHandler(EntityNotFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleNotFound(EntityNotFoundException ex) {
        return ResponseEntity.status(404).body(ApiResponse.error("NOT_FOUND", ex.getMessage()));
    }

    @ExceptionHandler(AccessDeniedException.class) // @PreAuthorize denials surface here, not in the filter
    public ResponseEntity<ApiResponse<Void>> handleAccessDenied(AccessDeniedException ex) {
        return ResponseEntity.status(403).body(ApiResponse.error("FORBIDDEN", "Access denied"));
    }

    @Override // an @ExceptionHandler for this type would clash with the superclass at startup
    protected ResponseEntity<Object> handleMethodArgumentNotValid(
            MethodArgumentNotValidException ex, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        List<String> details = ex.getBindingResult().getFieldErrors().stream()
            .map(e -> e.getField() + ": " + e.getDefaultMessage()).toList();
        return ResponseEntity.status(400).body(ApiResponse.validationError(details));
    }

    @Override // keep the framework's status + headers, return the envelope
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception ex, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        return ResponseEntity.status(status).headers(headers)
            .body(ApiResponse.error("HTTP_" + status.value(), "Request could not be processed"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handleGeneric(Exception ex) {
        return ResponseEntity.status(500).body(ApiResponse.error("INTERNAL_ERROR", "An unexpected error occurred"));
    }
}
```

> 注释译文：`// Extends ResponseEntityExceptionHandler: without it the Exception.class catch-all turns malformed JSON, 405, bad path variables and unknown URLs into 500. Full version, verified against Boot 3 and 4: templates/GlobalExceptionHandler.java`——必须继承 `ResponseEntityExceptionHandler`，否则 `Exception.class` 兜底会把畸形 JSON、405、错误的路径变量与未知 URL 全变成 500；完整版见 `templates/GlobalExceptionHandler.java`。`// @PreAuthorize denials surface here, not in the filter`——`@PreAuthorize` 拒绝会落到这里，而不是在过滤器里。`// an @ExceptionHandler for this type would clash with the superclass at startup`——为该方法覆盖的参数类型另写 `@ExceptionHandler` 会在启动时与父类冲突。`// keep the framework's status + headers, return the envelope`——保留框架给的 status 与 headers，只替换响应体为信封。

## 常见坑

- 代理在 advice 里写 `Exception.class` 兜底，却没有继承 `ResponseEntityExceptionHandler`——畸形 JSON、405、类型不匹配的路径变量与未知 URL 全都变成 500
- 代理强加一个新信封——保留既有的成功契约。
- 代理自造一套竞争性的错误处理器——用项目既定的错误契约。
- 代理把异常处理器写进 controller——一律用 `@RestControllerAdvice`
- 代理在加端点时顺手改 ID 类型——保留既有的 ID 方案。
- 代理接受无上限的 `Pageable`——设置 `spring.data.web.pageable.max-page-size`，否则一次请求就能把整张表拖出来
- 代理直接序列化 `PageImpl`——先映射实体到 DTO，再包进 `PageResponse`。
