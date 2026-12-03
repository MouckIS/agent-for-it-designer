# 数据访问与存储能力识别（HIS 数据访问封装）

读者与使用时机：A3 碰到 `S06`（DB Schema 与批量数据）触点、A4 设计数据访问路径、A5 复核"事务边界与租户条件是否成立"时读本文件。

**边界**：本文只判"是否走平台数据访问封装、有没有绕过"。表结构真实 DDL、索引现状、数据量请看 `etp-runtime-evidence` R1（`dbx`）；DDL/DML 规范本身属于 `etp-data-schema-design`。

---

## 1. 判断要点

| 能力 | 判定"被使用"的迹象 | 判定"绕过封装"的迹象 |
| --- | --- | --- |
| 统一事务边界 | 用平台事务管理器/模板，事务注解在服务层 | 自建数据源与事务管理器混用；事务注解在私有方法/自调用上 |
| 分页 | 走平台分页组件或统一分页参数 | 手写 `limit offset` 深分页；前端传 pageSize 无上限 |
| 批量 | 有批次大小、分批提交 | 一次性 `saveBatch(全量)`，大事务锁表 |
| 审计字段 | 创建人/时间/租户由平台自动填充 | 业务手填审计字段且可能漏填/造假 |
| 租户条件 | 由拦截器/插件统一加租户条件 | 手拼 `tenant_id = ?` 字符串；条件来自请求参数 |
| 对象存储/文件 | 走平台文件客户端（带鉴权与签名） | 自拼存储 URL、直传公网桶 |

### 1.1 强信号

1. **自调用失效**：同类内部方法调用上的事务注解不生效，是"以为有事务其实没有"的经典形态。
2. **`@Transactional` 包住了远程调用/消息发送**：长事务 + 外部副作用，回滚时外部已生效。
3. **分页无上限**：一次查询拉全表，在申报高峰期直接打爆。

## 2. 该去代码里找什么关键词

检索建议（未核实前不得当 API 事实）：

| 用途 | 关键词建议 |
| --- | --- |
| 事务 | `@Transactional`、`TransactionTemplate`、`rollbackFor`、`propagation`、`PlatformTransactionManager` |
| 平台数据访问入口 | `HisRepository`、`BaseMapper`、`JdbcTemplate`、`SqlSession`、`MyBatis` |
| 分页 | `PageHelper`、`Page<`、`PageRequest`、`limit`、`offset`、`pageSize` |
| 批量 | `saveBatch`、`batchSize`、`executeBatch`、`forEachBatch`、`chunk` |
| 审计字段 | `createBy`、`createTime`、`updateBy`、`updateTime`、`@TableField(fill`、`MetaObjectHandler` |
| 租户条件 | `tenant_id`、`tenantId`、`TenantLineHandler`、`interceptor`、`@SqlParser` |
| 对象存储 | `FileClient`、`oss`、`ObjectStorage`、`upload(`、`download(`、`presign` |
| 绕过迹象 | `new JdbcTemplate`、自建 `DataSource`、`DriverManager.getConnection`、裸 SQL 字符串拼接 |

## 3. 常见误用

| 误用 | 危险 | 识别方式 |
| --- | --- | --- |
| 事务注解自调用 | 无事务，部分成功部分失败 | 看调用是否跨代理 |
| 大事务包住批量 | 锁等待、连接池耗尽 | 看批次与事务范围 |
| 批量无分批 | 内存溢出、主从延迟 | 看批次参数 |
| 手拼租户条件或从参数取租户 | 串租户（`S01` `BLOCKER`） | 看租户取值来源 |
| 深分页 + 无索引 | 慢 SQL，影响主流程 | 看分页方式 + R1 索引现状 |
| 手填审计字段 | 审计不可信、事后无法归责 | 看填充方式 |
| 自拼文件 URL | 越权下载、链接泄露 | 看文件访问路径 |

## 4. 设计时要问的问题

1. 新增数据访问走哪个封装？是否需要自定义 SQL？为什么不能用平台封装？
2. 事务边界在哪一层？含不含远程调用/消息发送？回滚范围是什么？
3. 批量大小是多少？失败是否分批重试？幂等如何保证？
4. 租户条件由谁加？如果平台自动加，本次 SQL 是否会被重复加或绕过？
5. 分页是否有上限？深分页如何处理（游标/延迟关联）？
6. 表结构变更是否有回滚？（→ `etp-data-schema-design` + R1 现网 DDL 比对）
7. 审计字段由平台填充还是业务填充？漏填时能否发现？

## 5. 待补项清单

| # | 待补内容 | 补齐来源 | 影响 |
| --- | --- | --- | --- |
| DAO-1 | 平台数据访问封装入口的真实类/接口 | `his-starter-dao` 源码 | HIS-DAO-01 `entry_point` |
| DAO-2 | 平台事务管理器的配置与传播默认值 | 源码 + 平台文档 | 事务边界判断 |
| DAO-3 | 分页组件与上限约定 | 源码 | HIS-DAO-02 |
| DAO-4 | 批量 API 与推荐批次大小 | 源码 + 平台文档 | 批量设计判据 |
| DAO-5 | 审计字段自动填充机制（是否强制） | 源码 | 审计可信度 |
| DAO-6 | 租户条件的注入方式（插件/拦截器/注解） | 源码 | B10、S01 |
| DAO-7 | 文件/对象存储客户端与鉴权方式 | 源码 + 平台文档 | HIS-STORE-01 |
| DAO-8 | 现网表结构 DDL 与索引基线 | R1 `dbx schema describe` | S06 证据 |
| DAO-9 | `constraints[]` 原文（如禁止跨库事务） | 平台"使用规范"章 | A4 复用判定 |
| DAO-10 | 历史故障案例（死锁、锁表、串租户） | 工单复盘 | `trap` 列 |

**当前状态：10/10 待补；HIS-DAO-01/02、HIS-STORE-01 各列待补。**
