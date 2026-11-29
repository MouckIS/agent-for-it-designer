# 从“查引用”到“建图谱”：Java 开发者的代码库分析 MCP 选型与落地指南

作为一个日常泡在 IntelliJ IDEA 里的 Java 开发者，我们让 AI Agent 分析代码库的起点往往很朴素：**搞清楚一段代码到底被谁用了，或者改一个方法会影响哪些地方**。grep 能应付简单场景，但遇到多态、接口实现、跨模块调用时，它给出的结果要么是噪音，要么是漏网之鱼。MCP 生态里出现了不少号称能解决这个问题的工具，但它们的定位和能力边界差异很大。这篇文章从实际需求出发，梳理市场方案，给出选型结论，并附上 Claude Code、Codex 和 DeepSeek Harness 三种客户端下的配置方法，最后讨论一个常被忽略的问题：配了 MCP，还需要 Skill 或 Prompt 吗？


### 一、需求起点：Java 开发者到底需要什么样的“代码知识”

在 IDEA 里，我们习惯了 `Ctrl+Click` 跳转、`Alt+F7` 查找引用、`Ctrl+H` 看类型层级。这些操作的共同前提是 **IDE 的索引引擎理解了 Java 的语义**。当 AI Agent 要代替我们做类似分析时，它面临两个选择：

**选项 A：让它读文件、搜索文本**。代价是 token 消耗巨大，且无法可靠处理多态。grep 会匹配到注释和字符串里的同名符号，也会漏掉通过接口或父类发起的调用。

**选项 B：给它一个结构化的代码知识接口**。把“谁调用了谁”“谁实现了谁”“谁依赖谁”变成可查询的数据，让 Agent 像查数据库一样获取关系，而不是像人一样逐文件阅读。

MCP 工具正是在选项 B 上做文章。但不同工具的实现深度不同，有的停留在语法解析，有的做了轻量类型推断，有的直接借用 IDE 的完整索引。**对于 Java 项目，精度差异直接决定了分析结论是否可信**。


### 二、市场方案分析：三条路线的能力边界

当前与代码库分析相关的 MCP 方案，大致可以分为三类。

**路线一：IDE 原生或桥接（精度最高，依赖 IDE 在场）**

IntelliJ IDEA 从 2025.2 起内置了 MCP Server，能让外部 Agent 调用 IDE 的构建、检查、符号导航能力。但内置的搜索工具偏基础，真正做引用分析时，社区插件 **IDE Index MCP Server** 更直接：它提供 `ide_find_references` 工具，基于 IDEA 自身的索引引擎查找引用，范围可以限定在项目源码或包含依赖库。它的本质是把 IDE 已经算好的语义关系暴露给 Agent，所以精度与你在 IDE 里手动操作一致。

代价也很明确：**你必须开着 IDEA，且项目已经完成索引**。如果你的 Agent 在后台、CI 环境或没有 IDE 的机器上运行，这条路走不通。

**路线二：离线代码图谱 MCP（零 IDE 依赖，精度次之）**

`codebase-memory-mcp` 是这一类的代表。它用 tree-sitter 解析代码，构建本地图数据库，对 Java 支持 `implements` 和 `override` 关系边，也做了混合 LSP 的类型推断来细化调用边。它的优势是纯本地、单二进制、索引速度快，适合让 Agent 在没有 IDE 的环境里快速获得项目结构全貌。

但它的局限同样需要正视：**调用边是基于静态名称匹配的**，动态分发、反射、回调不会出现在图里。对于重度使用 Spring 代理、接口多实现、反射的 Java 项目，图谱给出的“调用链”可能是残缺的。此外，它是快照式索引，代码变更后需要重新索引才能反映最新状态。

一项针对代码记忆 MCP 的实测对比也印证了这一点：`codebase-memory-mcp` 在默认配置（仅索引少量文件）下准确率只有 **17.3%**，只有在把依赖包也纳入索引后才提升到 **84.7%**。这意味着**配置方式对结果的影响，可能比工具选择本身更大**。

**路线三：grep（快速探索，但不做引用结论）**

grep 的价值在于零成本、即时可用。找配置键、错误信息、唯一字符串时它是最快的。但把它当作引用分析工具，在 Java 项目里是危险的。它分不清一个方法名出现在注释里还是调用点，也处理不了 `OrderService` 的 `process()` 是通过 `BaseService` 接口被调用的这种情况。**grep 可以用来“找线索”，但不能用来“下结论”**。


### 三、具体选型方案
JetBrains MCP 提供三大类的Tools：代码分析类、数据库类、调试类。
其中只有调试类的tools IDEA 官方提供来Skills支持，在没有Skills的情况下，只能通过Prompt来引导。效果不佳。

完整的选型方案如下：
1. 使用代码分析类工具使用独立的MCP Server `IDEA-index-mcp` + 官方skills。
2. 调试类工具使用JetBrains官方的MCP Server + 官方ij-debuggrt skills。
3. 数据库类工具使用 DBX 提供的MCP Server + 官方skills。


### 四、三种客户端下的 MCP 安装方法

以下以配置 **IDEA MCP Server**（stdio 方式）为例，给出各客户端的配置路径。具体命令和参数因工具版本而异，安装前请查阅对应工具的当前文档。

#### Claude Code

Claude Code 支持通过 CLI 命令或直接编辑 `.mcp.json` 来添加 MCP 服务器。stdio 类型的配置需要指定 `command` 和 `args`。

```bash
# 查看已配置的服务器
claude mcp list
```

也可以直接在项目根目录创建 `.mcp.json`：

```json
{
  "mcpServers": {
    "intellij-idea": {
      "type": "http",
      "url": "http://127.0.0.1:64342/stream"
    }
  }
}
```

IDE Index MCP Server 的配置类似，但需要先确保 IDEA 插件已安装并运行，通常它的 MCP 端点会以本地 stdio 或 SSE 形式暴露，具体端口和命令以插件界面显示为准。

#### Codex

Codex CLI 的 MCP 配置写在 `~/.config/codex/config.toml`（或项目级配置）中。格式为 `[mcp_servers.<名称>]`：

```toml
[mcp_servers.intellij-idea]
url = "http://127.0.0.1:64342/stream"

```

如果你使用第三方 MCP 服务器并需要传递环境变量，可以在配置中增加 `env` 字段，或者通过命令行参数传入。Codex 同样支持通过 `codex mcp add` 命令快速添加服务器。

#### DeepSeek Harness

DSH 的情况比较特殊。IDEA 官方没有为 DSH 提供自动配置，且 DSH 的配置体系与 CC/Codex 不同。根据社区插件的文档，DSH 连接 IDEA MCP 需要借助桥接插件，配置不直接写在 cordis.patch.yml 里，而是通过插件的设置界面或专用配置文件完成。

目前有两个可用的 DSH 插件，推荐使用 dsh-mcp-jetbrains（功能更完整，支持多 IDE 连接和健康探测）。

手动配置步骤：

1. 安装插件：dsh plugin --profile web add dsh-mcp-jetbrains
2. 重启 DSH 后，进入 设置 → JetBrains IDE 连接
3. 新建连接，填写：
    - MCP 地址：http://127.0.0.1:64342/stream（从 IDEA 复制，替换端口）
    - 项目路径：可选，填你的 Java 项目路径
    - 服务名：自定义，如 intellij
这个插件的配置存储在 $DSH_HOME/storages/dsh-mcp-jetbrains.connections.json 中，而不是 profile 的 cordis.patch.yml。

### 五、配了 MCP，还需要 Skill 或修改 Prompt 吗？

**MCP 和 Skill 解决的是不同层面的问题。** 官方文档对此的表述很清晰：MCP 服务器提供实时数据和执行能力，Skill 定义的是**如何在工作流中使用这些工具**——什么时候调用、按什么顺序调用、如何处理不完整的结果、最终输出应该包含什么。没有 MCP，模型“知道该怎么做”但“拿不到数据”；没有 Skill，模型“能拿到数据”但“每次干法不一样”。

**对于 Java 引用分析这个具体场景，一定要做一件事——修改 Prompt**

最划算的调整是在系统提示或任务指令里加一句约束：

> 分析 Java 代码引用时，**优先使用 IDE 的 `ide_find_references` 工具**。如果 IDE 工具不可用或返回不完整，再使用 codebase-memory 的图查询。**不要用 grep 做引用结论**。范围包括项目源码和 Maven 依赖。

这一句话的作用是**防止 Agent 退回到文本搜索的舒适区**。MCP 工具在那里，但 Agent 不一定知道什么时候该用它、什么时候不该用。Prompt 层面的引导成本最低、见效最快。

**Skill 更适合在以下情况出现时再考虑**：你发现 Agent 虽然用了正确的工具，但输出格式不符合团队规范（比如影响面分析总是漏掉测试文件），或者你有一套固定的分析流程（先查调用链→再查测试覆盖→最后出风险评估报告）希望被固化。这时候把流程写成 `SKILL.md`，让它在相关任务触发时自动加载，比反复在对话里纠正要省心得多。