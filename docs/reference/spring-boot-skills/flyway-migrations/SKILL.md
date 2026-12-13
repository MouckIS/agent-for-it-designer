> **原文**：`rrezartprebreza/spring-boot-skills` @ `073e445f63d1` — `skills/spring-boot-3/flyway-migrations/SKILL.md`
> **许可证**：`MIT`（合规义务见 [../../licenses.md](../../licenses.md)）
> **译稿**：本项目对原文的中文翻译。front matter、代码、命令、路径、标识符保持原文；正文为译文。
> **校对状态**：`AI 初译，待人工校对`

---
name: flyway-migrations
description: >
  Use when creating database migrations, schema changes, seed data, or any SQL that
  modifies database structure. Covers Flyway naming conventions, versioning, and safe
  migration patterns.
---

<!-- 译注：description 供 agent 路由匹配，保持英文；含义见下方「要点速览」 -->

## 要点速览

- **解决的问题**：数据库变更在存量系统里是风险最高的一类改动——锁表、破坏滚动发布中的旧实例、改已跑过的脚本导致校验和不一致。这份技能把「安全变更」拆成可执行的多步模式。
- **命名规则**：`V{version}__{description}.sql`（双下划线）／`R__` 可重复／`U{version}__` 回滚（需 Flyway Teams）。版本必须连续，**任何环境下已跑过的迁移绝不修改**。
- **三种安全模式**：加可空列／加带默认值的列／**扩展 → 迁移 → 收缩**（expand → migrate → contract）跨多次发布完成改名。
- **最危险的两个陷阱**：① `NOT NULL` 无默认值加到存量表上会失败；② 直接 `RENAME COLUMN` 会打断正在运行的旧实例。
- **`CREATE INDEX CONCURRENTLY` 的两个必要条件**（原文写得很具体，也是本技能最可复用的细节）：该语句必须**单独**占一个迁移文件；且必须设 `spring.flyway.postgresql.transactional-lock=false`，否则索引构建会等 Flyway 自己的 advisory lock 事务，永久挂住。
- **既有库的接入（baseline）过程**：备份 → 比对 schema 与迁移 → 显式选定已存在的版本 → 一次性 `flyway baseline -baselineVersion=` → `flyway info` 后只迁移之后的版本。**绝不为了消除启动报错就对一个未知的库做 baseline。** 这条对本项目的存量库极其相关。
- **在 AWF 里的位置**：主战场是 **A4 的 ART-45 `schema.sql` / `rollback.sql`**、**D07 索引合理性 / D08 脚本可执行性 / D09 迁移与回滚 / D10 数据兼容**、**S14 迁移与回滚可执行**。注意本项目产物是「可执行 SQL 文件」，而 Flyway 是「迁移脚本的版本管理」——借它的安全模式与可回滚要求，不引入 Flyway 本身。

# Flyway 迁移（Flyway Migrations）

## 文件命名约定

```
src/main/resources/db/migration/

V{version}__{description}.sql       ← versioned (run once)
R__{description}.sql                ← repeatable (run when checksum changes)
U{version}__{description}.sql       ← undo (requires Flyway Teams)

Examples:
V1__create_users_table.sql
V2__create_orders_table.sql
V2.1__add_order_status_index.sql
V3__add_customer_email_to_orders.sql
R__create_reporting_views.sql
```

> 注释译文：`versioned (run once)` 只跑一次；`repeatable (run when checksum changes)` 校验和变化时重跑；`undo (requires Flyway Teams)` 回滚脚本，需 Flyway Teams 版；`Examples:` 为示例文件名。

规则：

- 版本与描述之间是**双下划线** `__`
- 描述里的空格用**单下划线** `_`
- 版本必须连续——绝不回头补空档
- **绝不要修改任何已经在某个环境跑过的迁移**

## 迁移示例

```sql
-- V1__create_users_table.sql
CREATE TABLE users (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email       VARCHAR(255) NOT NULL UNIQUE,
    password    VARCHAR(255) NOT NULL,
    role        VARCHAR(50)  NOT NULL DEFAULT 'USER',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_email ON users(email);

-- V2__create_orders_table.sql
CREATE TABLE orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    status          VARCHAR(50) NOT NULL DEFAULT 'PENDING',
    total_amount    NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_orders_user_id  ON orders(user_id);
CREATE INDEX idx_orders_status   ON orders(status);
CREATE INDEX idx_orders_created  ON orders(created_at DESC);

-- V3__add_shipping_address_to_orders.sql
-- Adding a column — always nullable or with default (safe for existing rows)
ALTER TABLE orders
    ADD COLUMN shipping_address TEXT,
    ADD COLUMN shipped_at TIMESTAMPTZ;
```

> 注释译文：`-- V1__create_users_table.sql`、`-- V2__create_orders_table.sql`、`-- V3__add_shipping_address_to_orders.sql` 是三个迁移文件的分隔注释。`-- Adding a column — always nullable or with default (safe for existing rows)`——加列时一律可空或带默认值，这样对存量行才安全。

## 安全迁移模式

```sql
-- Safe: add nullable column
ALTER TABLE orders ADD COLUMN notes TEXT;

-- Safe: add column with default
ALTER TABLE orders ADD COLUMN priority INT NOT NULL DEFAULT 0;

-- Safe: rename via expand → migrate → contract, spread across deploys
-- Step 1 (V5): add new column (nullable — old instances keep inserting without it)
ALTER TABLE orders ADD COLUMN customer_email VARCHAR(255);
-- Step 2 (V5): backfill
UPDATE orders SET customer_email = (SELECT email FROM users WHERE users.id = orders.user_id);
-- Step 3 (V7, only after EVERY writer populates customer_email): add the check as NOT VALID —
-- instant, no table scan, but new rows are already enforced
ALTER TABLE orders ADD CONSTRAINT orders_customer_email_nn CHECK (customer_email IS NOT NULL) NOT VALID;
-- Step 4 (V8 — a SEPARATE migration, so the V7 lock is already released): validate without
-- blocking writes, then SET NOT NULL reuses the validated check and skips the scan (PG 12+)
ALTER TABLE orders VALIDATE CONSTRAINT orders_customer_email_nn;
ALTER TABLE orders ALTER COLUMN customer_email SET NOT NULL;
-- Step 5 (V9, after no deployed code reads user_id): drop old column
ALTER TABLE orders DROP COLUMN user_id;

-- Safe: add index CONCURRENTLY (no table lock in Postgres) — TWO rules, both required:
-- 1. Put it ALONE in its own migration file. Flyway detects CONCURRENTLY as
--    non-transactional; mixed with any other statement the migration is rejected:
--    "Detected both transactional and non-transactional statements".
-- 2. Set spring.flyway.postgresql.transactional-lock=false. Flyway's default
--    advisory lock holds an open transaction on a second connection, and
--    CONCURRENTLY waits for every open transaction — including Flyway's own.
--    The migration hangs forever. Session-level locks still block concurrent migrators.
-- V6__index_orders_email.sql (after V5 adds the column)
CREATE INDEX CONCURRENTLY idx_orders_email ON orders(customer_email);

-- Dangerous: rename column directly (breaks running app)
ALTER TABLE orders RENAME COLUMN user_id TO customer_id;

-- Dangerous: NOT NULL without default on large table (locks table)
ALTER TABLE orders ADD COLUMN priority INT NOT NULL; -- will fail on existing rows
```

> 注释译文：`-- Safe: add nullable column` 安全：加可空列；`-- Safe: add column with default` 安全：加带默认值的列。`-- Safe: rename via expand → migrate → contract, spread across deploys` 安全：改名走「扩展 → 迁移 → 收缩」，分散在多次发布里完成。五步分别是：`-- Step 1 (V5): add new column (nullable — old instances keep inserting without it)` 加新列（可空，旧实例不带它也能继续插入）；`-- Step 2 (V5): backfill` 回填；`-- Step 3 (V7, only after EVERY writer populates customer_email): add the check as NOT VALID — instant, no table scan, but new rows are already enforced` 等**每一个**写入方都填充该列后才加 `NOT VALID` 的检查约束（瞬时完成、不扫表，但新行已受约束）；`-- Step 4 (V8 — a SEPARATE migration, so the V7 lock is already released): validate without blocking writes, then SET NOT NULL reuses the validated check and skips the scan (PG 12+)` 用**单独**的 V8 做校验（此时 V7 的锁已释放），不阻塞写入；随后 `SET NOT NULL` 复用已校验的约束、跳过扫表（PG 12+）；`-- Step 5 (V9, after no deployed code reads user_id): drop old column` 已部署代码都不再读旧列后才删列。
>
> `-- Safe: add index CONCURRENTLY (no table lock in Postgres) — TWO rules, both required` 安全：用 `CONCURRENTLY` 建索引（Postgres 下不锁表），但**两条规则都必守**：`-- 1. Put it ALONE in its own migration file...` 该语句必须单独在一个迁移文件里——Flyway 会把 `CONCURRENTLY` 判定为非事务性语句，与其它语句混放即被拒绝（报错原文 `Detected both transactional and non-transactional statements`）；`-- 2. Set spring.flyway.postgresql.transactional-lock=false...` 必须设该参数，因为 Flyway 默认的 advisory lock 会在第二个连接上握着一个未结束的事务，而 `CONCURRENTLY` 要等所有打开的事务——包括 Flyway 自己的——所以迁移会永久挂住；会话级锁仍然会挡住并发迁移者。`-- V6__index_orders_email.sql (after V5 adds the column)` 说明该索引放在 V5 加列之后的 V6 里。
>
> `-- Dangerous: rename column directly (breaks running app)` 危险：直接改列名，会打断运行中的应用；`-- Dangerous: NOT NULL without default on large table (locks table)` 危险：大表上加无默认值的 `NOT NULL`，会锁表；`-- will fail on existing rows` 且对存量行直接失败。

## `application.yml`

```yaml
spring:
  flyway:
    enabled: true
    locations: classpath:db/migration
    baseline-on-migrate: false  # reject non-empty schemas without migration history
    validate-on-migrate: true
    out-of-order: false         # enforce sequential execution
    postgresql:
      transactional-lock: false # required for CREATE INDEX CONCURRENTLY (see above)
```

> 注释译文：`# reject non-empty schemas without migration history`——拒绝没有迁移历史却非空的 schema；`# enforce sequential execution`——强制顺序执行；`# required for CREATE INDEX CONCURRENTLY (see above)`——`CREATE INDEX CONCURRENTLY` 必需（见上文）。

## 接入既有数据库

在常规应用配置里保持自动 baseline 关闭。对于已经有表、但没有 Flyway 历史的数据库：

1. 备份数据库，并核对目标 URL、数据库、schema 与凭据。
2. 把它的 schema 与迁移脚本做比对，显式选定「当前已存在」的那个版本。
3. 用该目标跑一次性的 `flyway baseline -baselineVersion=<verified-version>`。
4. 查看 `flyway info`，然后只迁移之后的版本。绝不为了让启动报错消失，就对一个未知的或迁移到一半的 schema 做 baseline。

这与「给新环境用的基线迁移脚本」不是一回事。自动 baseline 会移除 Flyway 的「库是否选错」安全检查：[官方 baseline-on-migrate 文档](https://documentation.red-gate.com/flyway/reference/configuration/flyway-namespace/flyway-baseline-on-migrate-setting)。

## 种子数据（仅 test/dev）

```java
// Use Spring profiles, not Flyway, for seed data
@Component
@Profile("dev")
@RequiredArgsConstructor
public class DevDataSeeder implements ApplicationRunner {
    private final UserRepository userRepository;

    @Override
    public void run(ApplicationArguments args) {
        if (userRepository.count() == 0) {
            userRepository.save(User.createAdmin("admin@dev.local", "password123"));
        }
    }
}
```

> 注释译文：`// Use Spring profiles, not Flyway, for seed data`——种子数据用 Spring profile 管，不要放进 Flyway 迁移。

## 团队协作：并发迁移

- 多个开发者同时创建迁移会造成版本冲突
- 解决办法：用共享的登记处（Slack 频道、wiki 页），或改用基于时间戳的版本号（`V20260414_1__`）
- 如果两个迁移指向同一个版本，其中一个开发者必须抬高自己的版本号
- 提交前跑 `flyway info`，检查版本空档或重复
- 在 CI/CD 里：把 `flyway validate` 作为部署前置步骤，尽早发现冲突
- 生产环境**绝不**设 `out-of-order: true`——它会掩盖迁移顺序的缺陷

## 常见坑

- 代理只加 `flyway-core`——从 Flyway 10（Boot 3.3+）起，数据库支持移到了 `flyway-database-<db>` 模块（如 `flyway-database-postgresql`）；没有它在启动时会失败并报 "Unsupported Database"
- 代理把文件名写成 `V1_create_users.sql`（单下划线）——必须是双 `__`
- 代理修改既有迁移文件——绝不要编辑已经跑过的迁移
- 代理加不带默认值的 `NOT NULL` 列——要么可空，要么给默认值
- 代理直接改列名——用跨多次发布的 add/backfill/drop 多步实现
- 代理把种子数据写进 Flyway 迁移——改用 `@Profile("dev")` 的 seeder
- 代理把 `CREATE INDEX CONCURRENTLY` 与其它语句混在一个迁移里——Flyway 会拒绝（"both transactional and non-transactional statements"）；给它单独一个文件
- 代理发布 `CONCURRENTLY` 迁移却没设 `spring.flyway.postgresql.transactional-lock=false`——索引构建会等 Flyway 自己的 advisory-lock 事务，导致发布挂住
- 代理漏建索引——外键列与出现在 WHERE/ORDER BY 里的列一律建索引
- 代理把 `DROP TABLE` / `DROP COLUMN` 作为迁移的第一步——一律先加新列、部署代码、再在之后的迁移里删旧列
