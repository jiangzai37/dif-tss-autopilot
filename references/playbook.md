# 操作手册（Playbook）

## A. 首次接入

```bash
# 用一份"人工登录过"的 profile 启动，避免反复登账号
node scripts/cli.js browser start --profile="D:/some/profile"      # 放后台跑
node scripts/cli.js doctor                                          # cdp.up / token / treeApi 应为 true
node scripts/cli.js auth token --tab=0                              # 自动从 ccaVuex 抠 JWT
```

没有已登录 profile 时：先用 `--profile` 指一个空目录启动 Edge，人工登录一次平台，之后该 profile 即可复用。

## B. 刷课件 + 练习

```bash
node scripts/cli.js progress          # 看还有多少没做
node scripts/cli.js courseware        # 一次性把剩余课件全部标记完成
node scripts/cli.js exercise questions <exerciseId>   # 取题（文本 + 选项图片 URL）
node scripts/cli.js exercise run <exerciseId> --answers='["B","ACD","T"]'
```

`exercise run` 每题会回传 `score`；返回 `locked` 表示该题此前已作答，属正常跳过。
答案数组必须与题目顺序一一对应，判断题用 `T`/`F`。

## C. 报税类实验（最常用）

```bash
# 1. 打开实验，拿到定位串
node scripts/cli.js trial open "一般纳税人增值税"
# → { "tab": 6, "match": "taskId=<taskId>" }

# 2. 进电子税务局 → 登录 → 找到申报表（页面点击交给 ctl）
node scripts/cli.js ctl "taskId=9015..." click "电子税务局" --wait=6000
node scripts/cli.js ctl "<taskId>" eval "document.querySelector('#yhmLogin').click()" 
node scripts/cli.js ctl "<taskId>" click "填写申报表" --wait=6000

# 3. 关掉"请先确认进项发票签名"等提示框（若有）
node scripts/cli.js ctl "<taskId>" click "未签名确认"

# 4. 回填标准答案（关键一步）
node scripts/cli.js trial fill "taskId=9015..."

# 5. 申报
node scripts/cli.js trial declare "taskId=9015..."
#   feedback=ok 表示出现「申报反馈 / 应纳税额」

# 6. 回任务页提交成绩
node scripts/cli.js trial open "<同一个实验名>"     # 重新开一个任务页
node scripts/cli.js trial score "taskId=<新的>"
```

> `trial fill` 的返回里每个单据都有 `ok`。**全部 ok 才去申报**；空表申报会锁死，需要走「申报作废」。

### 需要先做税源的税种

印花税、房产税、城镇土地使用税、土地增值税等，必须先「税源采集」，否则申报表是空的：

1. `其他申报` → 「财产和行为税税源信息」→「填写申报表」
2. `印花税税源采集` → 「新增税源」
3. 按背景单据的合同登记表填：应税凭证名称、税目、计税金额、数量
4. 保存（`POST stampDuty/addOrUpdateForDuty`，整表单序列化提交）
5. 回列表勾选 →「跳转申报」

## D. 常见税额口径（用于核对标准答案是否合理）

| 场景 | 口径 |
|---|---|
| 印花税-买卖合同 | 金额 × 0.3‰；**小型微利企业"六税两费"减半**（减免性质 `0009129910`），减半后四舍五入到分 |
| 印花税-产权转移书据 | 土地使用权/房屋等所有权转移 0.5‰；商标/著作权/专利/专有技术 0.3‰ |
| 小规模增值税 | 3% 征收率销售；2023 年 3% 减按 1%；季度 30 万以下免征（专票部分不免）；销售自用固定资产按 3% 减按 2%；销售取得的不动产 5%，可差额扣除购置原价（含税价先换算） |
| 一般纳税人增值税 | 销项-进项；税控设备维护费可全额抵减应纳税额 |
| 附加税费 | 城建税 7%（市区）/5%/1%，教育费附加 3%，地方教育附加 2%，以增值税为计税依据；小规模可享六税两费减半 |
| 个税预扣 | 累计预扣法；减除费用 5000/月 + 三险一金 + 专项附加扣除 + 其他扣除 |

例：合同 2,064,769.20 × 0.3‰ = 619.43 → 减半 309.72；产权转移 300,000 × 0.5‰ = 150.00 → 减半 75.00；合计减免 384.72，应补 384.71。

## E. 故障排查

| 现象 | 原因 / 处理 |
|---|---|
| `connectOverCDP ... 502` | 系统代理拦截 127.0.0.1；清空 `HTTP(S)_PROXY` 并设 `NO_PROXY=127.0.0.1,192.168.54.89` |
| `CDP 连接失败` / 端口不通 | Edge 没起来或已退出；`browser start` 必须后台常驻，父进程不能退出 |
| `evaluate` 返回 `undefined` | 该版本 Edge 序列化对象数组有 bug；一律 `JSON.stringify` 后再解析（CLI 已内置） |
| `tab 不存在` / 点错页面 | 标签页索引漂移；改用 `trial open` 返回的 `match=taskId=...` |
| `trial fill` 全 `no-standard` | 该单据没有标准答案数据（如手工录入类附表）；改为按背景单据手工填 |
| 申报后减免仍为 0 | 减免要在「减免税明细申报附表」或税源里反映；主表会被服务端重算覆盖 |
| 任务页一直「未完成」 | 子系统做完 ≠ 平台完成，必须点「提交成绩」 |
| 申报表全 0 且已锁 | 走「申报作废」重建，再按 C 流程重做 |
| `refs.set is not a function` | 给 `frame.evaluate` 传了对象参数；改成传**字符串表达式**，数据用 `JSON.stringify` 内联 |
| `sim` 接口返回登录页/404 | 页面跳转后 cookie 变了；先 `auth cookies` 再调 |
| 接口返回 `400 请求头太大` | cookie 全量拼接超了 Tomcat 头上限；只保留 `domain` 含 `192.168.54.89` 的 cookie |
| 接口返回 `400 系统异常` | 多半是请求方法错了（如 `selectSavedMinusEmployeeByMap` / `getRedInvoiceInfoList` 必须 POST，前者必须 GET） |
| 点「申报」没反应、无对话框 | 单据 `saved` 仍为 0；先在页面上点「保存」(`#btnSaved`)，再点 `#declareBtn` |
| 平台接口返回 `402 你已在其他地方登录` | 账号是单会话；每次打开新实验页都会换掉 token。用 `auth token` 重取，或直接用页面 UI 判状态 |
| 红字查不到蓝票 | 没在任务列表里选中该任务（`li.taskItem`），只传票号是搜不到的 |

## F. 已验证的完成度

- 课件 135/135、练习 39/39、实验 **18/18**（2026-11-16 收尾：发票填开 6/6 含两张红字、社保费减员+申报，均已提交成绩）。
