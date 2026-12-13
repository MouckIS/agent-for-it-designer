# 许可证与合规义务

> 本目录包含**对上游开源材料的中文翻译**。翻译属于「演绎作品」（derivative work），必须遵守原许可证。本文件把每条许可证的实际义务落到本目录的具体做法上，新增译稿前必须先在本表登记。

## 1. 上游清单与许可证

| 目录 | 上游仓库 | 核验 commit | 许可证 | 商用 | 改译 | 传染范围 |
| --- | --- | --- | --- | --- | --- | --- |
| [`superpowers/`](superpowers/) | `obra/superpowers` | `522986dabe61` | MIT | 允许 | 允许 | 无（保留声明即可） |
| [`everything-claude-code/`](everything-claude-code/) | `affaan-m/ECC`（原名 `everything-claude-code`） | `4adeee6732a1` | MIT | 允许 | 允许 | 无（保留声明即可） |
| [`matt-pocock-skills/`](matt-pocock-skills/) | `mattpocock/skills` | `7dd7987c1ed6` | MIT | 允许 | 允许 | 无（保留声明即可） |
| [`trail-of-bits/`](trail-of-bits/) | `trailofbits/skills` | `c8b882174a4a` | **CC BY-SA 4.0** | 允许 | 允许，但**必须同样以 BY-SA 4.0 发布** | **有**：该目录下的译稿及其演绎作品必须沿用 BY-SA 4.0 |
| [`spring-boot-skills/`](spring-boot-skills/) | `rrezartprebreza/spring-boot-skills` | `073e445f63d1` | MIT | 允许 | 允许 | 无（保留声明即可） |

上游为 MIT 的四份，版权行分别为：

- `Copyright (c) 2025 Jesse Vincent`（obra/superpowers）
- `Copyright (c) 2026 Affaan Mustafa`（affaan-m/ECC）
- `Copyright (c) 2026 Matt Pocock`（mattpocock/skills）
- `Copyright (c) 2026 Rrezart Prebreza`（rrezartprebreza/spring-boot-skills）

Trail of Bits 未在 `LICENSE` 文件里给出，但在仓库 README 的「License」节声明为 CC BY-SA 4.0，作者为 Trail of Bits。

## 2. 每份译稿必须携带的内容

每份译稿文件头部固定写三行（模板见 [`translation-spec.md`](translation-spec.md) §1）：原文仓库与 commit、原路径、许可证标识。这三行就是 MIT 要求的「版权声明与许可声明随副本保留」，也是 CC BY-SA 要求的「署名」。

MIT 原文的完整许可文本随副本保留在 [`licenses/MIT.txt`](licenses/MIT.txt)，CC BY-SA 法律文本见 [`licenses/CC-BY-SA-4.0.txt`](licenses/CC-BY-SA-4.0.txt)。

## 3. 本仓库自身许可证的冲突处理

本仓库根 `LICENSE` 为 **Apache-2.0**。它与上游许可证的关系：

| 情况 | 结论 |
| --- | --- |
| MIT 材料译入本仓库 | 兼容。译文可按 Apache-2.0 分发，**但必须保留上游版权与许可声明**（已在每份译稿头部与 §1 表格落实） |
| CC BY-SA 4.0 材料译入本仓库 | **不兼容单向覆盖**。`trail-of-bits/` 目录是「本仓库内的独立 BY-SA 4.0 集合」，该目录内容整体按 CC BY-SA 4.0 发布，不再受根 Apache-2.0 约束 |

因此 **`docs/reference/trail-of-bits/` 下必须有自己的一份 `LICENSE` 声明 BY-SA 4.0**，见 [`trail-of-bits/LICENSE`](trail-of-bits/LICENSE)。引用该目录内容的其它文档必须注明来源与许可证，不能把其文字搬进 Apache-2.0 的正文里。

## 4. 哪些内容不构成演绎

- **目录结构、文件名、链接**：不受版权保护
- **本项目自己写的研究笔记**（各仓库 `README.md`、译稿里的「要点速览」「术语补充」段落）：是独立创作，不受上游许可证约束，但其中**引用的上游原句**仍受约束，引用时给出处
- **翻译后的术语表**：术语本身不受保护，术语表的编排若完全照抄上游表格结构，视为演绎，需署名

据此：本目录每份 `<仓库>/README.md` 都是本项目原创（含少量引文），可以整目录按 Apache-2.0 理解；`trail-of-bits/README.md` 里若引用了上游成段文字，则该段仍按 BY-SA 处理，**为省事起见整个 `trail-of-bits/` 目录一律按 BY-SA 4.0 处理**。

## 5. 更新上游时的动作

1. 记录新 commit 与 `git diff <旧> <新> -- <本目录已译文件>` 的变更
2. 若上游改了已译文件：重译受影响小节，更新译稿头部 commit 与「校对状态」
3. 若上游新增了与本项目五条需求相关的技能/代理：评估后加入 `README.md` 的「关键资产清单」
4. 上游若变更许可证：立即停止增量翻译并交人工判断已发布译稿的处置

## 6. 红线

- **不得**把 `trail-of-bits/` 的译文复制到本仓库其它 Apache-2.0 目录（会破坏 BY-SA 的传染边界）
- **不得**删除译稿头部的来源三行
- **不得**把上游材料用于本仓库之外的商业分发而未随附许可文本
- **不得**翻译上游的 `LICENSE` 文件本身并替换原文
