# dif-tss-autopilot

面向 DIF 财务共享综合实训教学平台的 Agent Skill 与接口资料库。它把课程查询、课件、练习、报税实验和财务共享综合实训的核验流程整理为可复用命令与操作手册。

## 能力范围

| 模块 | 自动化程度 |
|---|---|
| 课程进度、课件、练习 | CLI 可执行 |
| 报税、个税、开票、社保实验 | CLI 提供单据回填、申报和提交入口；复杂页面仍需 Agent 按资料操作 |
| 财务共享影像 | CLI 支持只读列出期间影像 |
| 财务共享凭证、审核、过账、结账 | 资料库提供已核实接口与验证顺序，由 Agent 按授权执行 |
| 财务共享账簿、报表 | CLI 支持只读核验；资料库提供生成与校验方法 |
| 成绩提交 | CLI 支持实验提交；财务共享按资料库使用课程会话提交 |

## 安装

需要 Node.js 20+、Microsoft Edge，以及能够访问本人课程的网络环境。

```bash
npm ci
npm run check
npm test
```

复制 `.env.example` 中的配置到 shell 环境，按实际部署修改地址和课程 ID。项目不会自动读取 `.env`，也不会附带任何登录态。

首次使用一份独立、已人工登录的 Edge profile：

```bash
node scripts/cli.js browser start --profile="<profile 路径>"
node scripts/cli.js doctor
node scripts/cli.js auth token --tab=0
node scripts/cli.js progress
```

## 常用命令

```bash
node scripts/cli.js courseware
node scripts/cli.js exercise questions <exerciseId>
node scripts/cli.js exercise run <exerciseId> --answers='["A","BD","T"]'
node scripts/cli.js trials --refresh
node scripts/cli.js trial open "<实验名称>"
node scripts/cli.js finance status <courseId>
node scripts/cli.js finance bills <courseId> --period=202303
```

完整参数见 `SKILL.md` 和 `references/playbook.md`。

## 安全与隐私

- 仅用于本人或明确获授权的课程。
- 不包含真实令牌、Cookie、个人姓名、用户 ID、课程对象 ID 或已完成任务数据。
- 会话文件默认写入用户目录下的 `.tss-autopilot/`，并被 Git 忽略。
- CLI 对输出统一脱敏；URL 中的 `access_token`、`token` 等参数会被替换。
- 财务共享状态命令是只读的，不会自动提交成绩。
- 上传到公开仓库前仍应人工检查配置和截图，避免泄露内部网络信息。

## 目录

```text
SKILL.md                       Agent 入口
scripts/cli.js                 统一 JSON 命令行
scripts/lib/                   平台、浏览器、实验、财务核验与脱敏
scripts/check.js               结构、语法与敏感信息检查
references/                    接口资料与操作手册
tests/                         Node 内置测试
```

## 验证

```bash
npm run check
npm test
```

检查覆盖 Skill 元数据、JavaScript 语法、JWT/私钥/真实对象 ID 等高风险内容，以及凭证脱敏、凭证分组和报表平衡逻辑。平台连通性需在用户自己的登录环境中运行 `doctor` 验证。
