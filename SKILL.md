---
name: dif-tss-autopilot
description: 在用户明确授权且使用本人账号时，自动化 DIF 财务共享综合实训教学平台的课程任务，包括课件完成状态、技能练习、报税/个税/开票实验，以及财务共享综合实训的影像、凭证、账簿、报表和成绩提交核验。适用于查询进度、定位 iframe、调用平台接口、排查登录态/代理/相对路径问题，或把操作经验沉淀为可复用流程。
---

# DIF 财务共享综合实训自动化

## 边界

- 只操作用户明确授权、且属于用户本人或由其负责的课程与账号。
- 先读取状态，再执行写操作；提交成绩前确认单据、凭证和报表已就绪。
- 禁止在回复、日志或提交内容中输出 JWT、Cookie、`access_token`、Authorization 或个人身份信息。
- `questionLink`、`subSystemUrl` 和 iframe URL 可能含 `access_token`。只输出脱敏 URL；不要打印 `#changeCompany` 的 `outerHTML`。
- 平台写操作不是幂等保证。遇到超时先观察实际状态，再决定是否重试。

## 环境

- Node.js 20+，可访问用户自己的 DIF 教学平台。
- Microsoft Edge 与一份已人工登录的独立 profile。
- 通过 `TSS_BASE`、`TSS_WEB`、`TSS_CDP`、`TSS_EDGE`、`TSS_COURSE_ID` 配置环境；参考 `.env.example`。
- Node 直连前清除代理或设置 `NO_PROXY=127.0.0.1,localhost,<平台主机>`。

## 起步

```bash
npm ci
node scripts/cli.js check
node scripts/cli.js browser start --profile="<已登录 profile 路径>"
node scripts/cli.js doctor
node scripts/cli.js auth token --tab=0
node scripts/cli.js progress
```

`browser start` 需由常驻父进程启动。登录态和 Cookie 保存在 `TSS_DATA`，该目录必须在 `.gitignore` 中排除。

## 命令

| 命令 | 用途 |
|---|---|
| `browser start\|status\|stop` | 管理调试 Edge |
| `auth token [--tab=N]` / `auth cookies` | 从当前已登录页面提取并保存会话 |
| `progress` | 统计课件、练习、实验 |
| `courseware [--id=ID]` | 标记指定或全部未完成课件 |
| `exercise questions <ID>` | 读取题目与选项 |
| `exercise run <ID> --answers='["A","BD"]'` | 按题序作答并读取得分 |
| `trials [--refresh]` | 列出实验及完成状态 |
| `trial open\|bills\|fill\|declare\|score` | 打开实验、回填、申报、提交成绩 |
| `finance status <courseId\|taskId>` | 只读核验凭证、过账、报表 |
| `finance bills <courseId\|taskId> --period=YYYYMM` | 只读列出期间影像 |
| `ctl <tab\|match> list\|text\|shot\|frames` | 脱敏的浏览器探查 |

所有命令输出 JSON，并由统一脱敏层处理。不要用 `auth set <token>` 把令牌放进命令行；需要时通过 `TSS_TOKEN` 环境变量提供。

## 工作流

1. 用 `doctor` 验证 CDP、令牌和课程树，再运行 `progress`。
2. 课件可批量标记；练习必须按题序作答，判断题使用 `T`/`F`。
3. 报税实验先读取背景单据，再回填并确认每个单据 `ok`，然后申报、提交成绩。
4. 财务共享综合实训按 `references/financial-shared.md` 执行。CLI 的 `finance status` 只做核验，不会自动生成凭证或提交成绩。
5. 最终以教学平台状态和提交接口 `code:200` 为准，不以子系统页面文字作为唯一完成依据。

## 关键约束

- `evaluate` 返回对象数组时先在页面内 `JSON.stringify`；需要参数时把数据序列化为字符串表达式。
- 用 `page.frames().find(...)` 定位 iframe，不依赖 `childFrames()`。
- 同一课程直接访问深层 URL 可能返回 301；应回到教学平台点击“进入课程”恢复会话上下文。
- 平台接口使用相对路径时可能拼出重复路由。财务共享提交使用 `/nin_fssc_course/courseCertApi/submitTask`。
- 标签页序号会漂移，优先使用课程 ID、任务 ID 或 `taskId=<ID>` 定位。

## 资料库

- `references/platform-api.md`：教学平台接口、认证与课程结构。
- `references/sim-subsystems.md`：报税、个税、开票、社保子系统。
- `references/playbook.md`：端到端操作与故障排查。
- `references/financial-shared.md`：财务共享影像、凭证、审核过账、结账、报表和提交。
