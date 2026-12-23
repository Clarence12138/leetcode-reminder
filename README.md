# 小刷记 · 力扣复习助手

小刷记是一款面向 [力扣中文站](https://leetcode.cn/) 的 Chrome 扩展。它会在结构化判题结果明确为 Accepted 后保存一次本地记录，让你选择掌握程度，并使用 FSRS-6 安排后续复习。

> 当前版本只支持已登录用户的 `leetcode.cn/problems/*` 普通题目页。扩展不会保存提交代码、Cookie、账号凭据，也不包含遥测或远程代码。可选的「AI 答疑」默认关闭，开启后会把题面和代码交给你选择的本机 agent。

本项目完整开源，并认可 [LINUX DO](https://linux.do) 社区。

## 功能

- 识别点击“提交”、macOS `Command + Enter`、Windows/Linux `Ctrl + Enter`。
- 仅当判题接口返回 `state === "SUCCESS"` 且 `status_code === 10` 时记录。
- Accepted 后选择“未掌握 / 吃力 / 掌握 / 熟练”，分别对应 FSRS 的 Again / Hard / Good / Easy。
- 关闭评分框后保留“待评估”记录，不会擅自生成复习计划。
- Accepted 后可选择“不记录本次”，或在待评估队列中丢弃，不会生成复习计划。
- 使用 FSRS-6、0.90 目标保持率安排复习；默认每天当地时间 09:00 汇总提醒。
- 提供今日队列、题目筛选、复习历史、检测异常、数据导入导出等中文界面。
- 可在设置中「从力扣导入」已通过题目和历史 AC 记录：可统一评为某一档直接生成排期，或每题只导入最近一次 AC 后自己补评；本地已有的题目保持不变。
- 可在设置中开启「打开复习题时还原代码模板」：仅从首页或待处理队列打开今日/逾期题目时自动还原，过程中会遮住编辑器避免看到上次代码，默认关闭。
- 所有长期数据保存在本机 IndexedDB / `chrome.storage.local`。

## 本地开发

环境要求：Node.js 20.19 或更高版本、pnpm 9.15.9、Chrome。

```bash
corepack enable
pnpm install
pnpm dev
```

构建、检查和打包：

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm zip
node scripts/validate-package.mjs
```

`pnpm build` 生成 `.output/chrome-mv3/`，`pnpm zip` 在 `.output/` 下生成可提交 Chrome Web Store 的 ZIP。校验脚本会检查 Manifest V3、权限、主机范围、禁止项、ZIP 内图标，以及商店 PNG 素材尺寸。

`pnpm test:integration` 使用测试目录内启动的本地 HTTP 端点，串联提交详情路由、结构化判题、中文 GraphQL、待评估记录和 FSRS 排期。模拟端点只存在于 Vitest 测试构建，不会进入生产扩展包。

### 在 Chrome 中加载

1. 执行 `pnpm build`。
2. 打开 `chrome://extensions`，启用“开发者模式”。
3. 点击“加载已解压的扩展程序”，选择 `.output/chrome-mv3/`；如已加载，点击扩展卡片上的“重新加载”。
4. 刷新已打开的力扣题目页，确保 content script 更新为本次构建。

更完整的发布前步骤见[上架清单](docs/publishing-checklist.md)，商店文案见[商店详情](docs/store-listing.md)。

## 使用方式

1. 在力扣中文站提交题目，等待 Accepted。
2. 在页内面板选择本次掌握程度；如果暂时关闭，可稍后在扩展弹窗或完整面板补评。
3. 点击扩展图标查看今日到期、逾期和待评估数量。
4. 每日提醒或角标出现后，进入完整面板按队列复习。

评分不是“答对/答错”的重复记录，而是对本次回忆难度的反馈：

| 选择 | FSRS 评分 | 建议场景 |
| --- | --- | --- |
| 未掌握 | Again | 无法独立完成 |
| 吃力 | Hard | 最终完成，但回忆困难或依赖提示 |
| 掌握 | Good | 能独立完成，过程基本顺畅 |
| 熟练 | Easy | 思路和实现都非常熟练 |

## AI 答疑（可选，默认关闭）

在题目页直接向本机已登录的 Claude Code、Antigravity、Codex 或 pi 提问，不用来回切换窗口。提问时会自动带上题面、编辑器里的代码、最近一次提交结果和复习记录。

1. 安装桥接程序（需要 Node.js 20 以上，支持 macOS 和 Linux）：在仓库目录运行 `node bridge/install.mjs`。默认登记到 Chrome 和 Brave，其他浏览器加 `--browser edge` 或 `--browser chromium`。
2. 在扩展设置的「AI 答疑」里开启，并点「测试连接」。
3. 打开题目页，点右侧的「AI 答疑」。

- 模型和推理等级在设置里选，选项直接读自本机的命令行程序，每个模型只列它自己支持的等级。
- 「AI 答疑」按钮可以拖动，靠近上下左右任一边会吸附，放在中间则悬浮。面板拖标题栏移动，拖边或角缩放，双击标题栏恢复默认。
- 桥接程序由浏览器按需启动，不监听端口，回答结束就退出；它只启动官方命令行程序，不读取登录凭证。
- Claude Code 和 pi 以无工具模式运行；Codex 使用只读沙箱并关闭命令行工具；Antigravity 没有关闭工具的参数，只能放在沙箱和空目录里运行。
- 对话只留在页面内存里，刷新即清空；各命令行程序会按自己的规则保存会话记录。
- 升级小刷记、Node 或新装 agent 后，重新运行一次安装命令。卸载用 `node bridge/install.mjs uninstall`。

## 数据与权限

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存设置、提醒状态和本地复习数据 |
| `unlimitedStorage` | 避免本地复习数据因存储空间紧张被浏览器回收，并存放本机数据镜像 |
| `alarms` | 安排每天一次的本地提醒检查 |
| `notifications` | 展示到期题目与待评估汇总 |
| `https://leetcode.cn/*` | 在题目页读取当前题目元数据与判题结果；用户主动「从力扣导入」时读取已通过题目和 AC 记录；用户主动使用「AI 答疑」时读取题面、编辑器代码和提交详情 |
| `nativeMessaging`（可选） | 用户在设置里开启「AI 答疑」时才申请，用来启动本机的 AI 编程助手 |

扩展不申请 `tabs`、`cookies`、`downloads` 或 `webRequest`。完整说明见[隐私政策](docs/privacy.html)。
读取中文题目信息时，扩展会临时读取当前页面可见的 `csrftoken`，仅用于 GraphQL 的同源 `X-CSRFToken` 请求头；不会写入存储、备份或日志，也不会发送给开发者或第三方。

### 备份与恢复

- 导出格式为 `xiaoshuaji-backup/v1` JSON。
- “合并导入”会跳过内容一致的相同提交；发现冲突会中止整次导入。
- “覆盖恢复”会替换现有数据，必须在界面中二次确认。
- 导入前会完整校验；排期会根据评分历史重建，不信任备份中的缓存排期。
- 每次数据变更后，扩展会在 `chrome.storage.local` 中保存一份本机镜像；启动时若发现 IndexedDB 为空而镜像有数据，会自动恢复。镜像与扩展一同在卸载时删除，不能替代手动导出的 JSON 备份。

## 项目边界

首版不支持 `leetcode.com`、竞赛页、云同步、笔记、移动端或其他浏览器。力扣站内接口可能调整；本项目会明确报告检测异常，不通过页面文案猜测 Accepted。

“LeetCode”和“力扣”是其各自权利人的商标。本项目与力扣官方无隶属或背书关系。

## 致谢与许可

排期使用 MIT 许可的 [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)。交互与实现调研参考了 LeetCode EasyRepeat、LeetSRS、AlgoRecall 和 LeetRecur 的公开信息；本项目代码与视觉资产均为独立实现，不复制无许可证项目代码。

本项目使用 [MIT License](LICENSE)。
随扩展分发的第三方许可证见 `public/THIRD_PARTY_NOTICES.txt` 与 `public/licenses/`。
