# DIF 财务共享综合实训执行参考

## 1. 适用范围与安全边界

- 仅在用户明确授权，且 Agent 只能访问用户本人有权访问的课程与账号时执行。不得越权切换课程、企业或账号。
- 本文是已核实事实的操作参考，不是绕过权限、伪造业务或修改成绩的说明。
- 认证材料、会话材料、Cookie 等只供本机调用，不得写入日志、截图、报告或回复，也不得整体打印 iframe URL。
- iframe URL 可能含 access_token；只能输出协议、主机、路径等脱敏信息，查询参数必须省略。
- 不得打印 `#changeCompany` 的 outerHTML，避免泄露页面中的会话与业务上下文。
- 所有个人/会话值均用 `<...>` 表示。字段名可保留，值不得照抄到公开材料。
- 写操作前先读取当前状态；提交成绩前必须重新核验课程、任务、期间、完成情况与报表。提交是不可省略的最终动作。
- 不得把金额当作业务类型，不得猜测下拉项或业务类型代码；无法唯一匹配时停止并请用户确认。

## 2. 环境、连接与定位

- Node.js 20+；使用带已登录 profile 的 Edge CDP 连接，不要求导出认证材料。
- 自行写脚本时清理代理环境，或设置 `NO_PROXY`，确保 CDP、`127.0.0.1` 与内网地址不被代理拦截。
- 教学端与接口端分别配置为 `TSS_WEB`、`TSS_BASE`；不要从 iframe URL 反推或硬编码会话地址。
- 课程上下文以当前已打开的教学页面为准。301、课程树为空或接口异常时，先回教学平台重新点击“进入课程”。
- iframe 使用 `page.frames().find(...)` 定位，不使用已废弃的 `childFrames()`。
- frame 尚未加载时先等待目标元素或标题出现；不要把空列表当作“没有数据”。
- frame evaluate 若返回对象数组，先在页面内 `JSON.stringify`，再解析结果；不要直接回传对象数组。
- 只记录必要状态与计数，不记录完整请求体、完整 URL、页面 HTML 或认证响应。

## 3. 端到端流程

按期间依次执行，不要跳过核验直接进入下一阶段：

1. **前置核验**：确认授权课程、实训任务、当前期间与已有进度。
2. **影像获取/初始化**：进入期间影像页；首次显示 0 时初始化，再读取列表。
3. **影像分类**：读取标准分类，与页面现状逐单比对，处理缺失或错误分类。
4. **业务明细**：解析权威业务类型与明细选项，完成部门、往来单位、费用类型等下拉映射。
5. **智能凭证**：使用平台模板生成并保存；按凭证号检查分录，不把“模板可用”当作“凭证已完成”。
6. **手工票凭证**：取得正式 handwork bill ID 与参考答案，逐张生成、保存并核验。
7. **审核与过账**：合并本期已保存凭证，审核后过账；查询复核，避免重复。
8. **结转损益**：预览、正式结转，再审核并过账结转生成的凭证。
9. **重新审核过账**：对新增、修改或结转产生的凭证重新查询、审核、过账。
10. **结账**：确认本期凭证、审核、过账与报表条件后执行。
11. **账簿核验**：查看总账、明细账等页面，核对期间、发生额、余额与凭证链。
12. **报表核验**：生成资产负债表与利润表，验证平衡及本期/本年利润数据。
13. **提交成绩**：最后重新核验，再调用提交接口；仅 `code=200` 视为成功，并回查教学端状态。

### 各阶段验证信号

| 阶段 | 必须看到的验证信号 |
|---|---|
| 前置核验 | 当前课程与任务正确，期间明确，已有状态可读取 |
| 影像初始化 | 期间首次显示 0；初始化后列表重新加载且与影像页计数一致 |
| 影像分类 | 每张目标影像均有标准分类，页面无待分类项或无法匹配项 |
| 业务明细 | `bizTypeList` 能精确匹配，`bizTypeDetailList`/`selectMap` 选项完整，无空必填项 |
| 智能凭证 | 本期目标单据均有凭证；按 `voucherSeq` 分组后分录存在，借贷核验通过 |
| 手工票凭证 | 使用正式 handwork bill ID；参考答案与新增凭证能对应，日期为期间最后一天 |
| 审核/过账 | 凭证查询结果与保存数一致；审核状态、过账状态经查询或页面复核确认 |
| 结转损益 | 预览成功；正式结转返回成功；结转生成的新凭证已再次审核、过账 |
| 结账 | 本期结账状态已生效；重新进入页面仍保持已结账 |
| 账簿 | 期间与科目正确，汇总和明细可追溯，余额与凭证、报表相互印证 |
| 报表 | 资产总计与负债和所有者权益总计平衡；利润表本期、本年净利润可取到 |
| 提交 | 提交响应 `code=200`，教学端任务状态同步为已完成/已提交 |

## 4. 已核实 API

以下均为相对路径。除特别说明外，请求应沿用当前实训会话；鉴权头不写入文档。未列出的响应字段不得臆造。

### 4.1 影像、分类与业务明细

| 用途 | METHOD 与相对路径 | 关键参数 | 已核实返回/核验方式 |
|---|---|---|---|
| 初始化期间影像 | `POST fsscBill/updateUploadState` | 期间影像页的当前课程上下文；请求字段以页面实际提交为准 | 业务响应；随后重读影像列表，不能只凭请求发出判断成功 |
| 期间影像列表 | `GET fsscBill/getBillListForStageUpload?createTime=<YYYYMM>&billClass=` | `createTime=<YYYYMM>`；按目标票据类型传 `billClass` | 当前期间影像列表；用列表与页面显示数交叉核验 |
| 标准分类 | `GET fsscBill/getRightAnswer?billId=<ID>&cId=<cId>&billSource=6` | `billId`、`cId`、`billSource=6` | 标准分类答案；`billSource=5` 不可靠，不使用其结论替代 |
| 权威业务类型 | `GET fsscBizType/bizTypeByBillCode?billType=<type>&cId=<cId>&billSource=6` | 票据类型、课程、`billSource=6` | `bizTypeList`、`billTypeItemValueMap` |
| 业务明细选项 | `GET fsscBizType/bizDetailByCode?cId=<cId>&billType=<type>&bizType=<biz>&billSource=6` | 已确认的票据类型与业务类型 | `bizTypeDetailList`、`selectMap` |
| 费用归属选项 | `GET dshKjkm/getFyxqInfo?cId=<cId>&depart=<部门代码>&billSource=6` | 先取得部门代码，再按部门查询 | 费用类型/归属选项；以当前响应实际字段为准 |

初始化规则：期间首次影像页显示 0 时调用 `updateUploadState`；即使已有 `billHasUpload=1`，仍可能需要初始化。初始化后必须重新查询，不能假设标志位能代表列表已就绪。

### 4.2 手工票与凭证

| 用途 | METHOD 与相对路径 | 关键参数 | 已核实返回/核验方式 |
|---|---|---|---|
| 手工票列表 | `GET fsscHandworkBill/billList?state=0&billType=qt&viewAnswer=<0\|1>` | `state=0`、`billType=qt`；参考答案视图按需传 `0` 或 `1` | 手工票列表；必须取得并使用正式 handwork bill ID |
| 手工票参考答案 | `GET dshVoucher/voucherAnswer?billId=<handworkBillId>` | 正式 handwork bill ID | 该手工票的凭证参考答案 |
| 新增凭证 | `POST dshVoucher/addVoucher` | 见下方字段约束 | 保存结果；随后用 `searchVoucher` 重查，不能只信保存提示 |
| 查询凭证分录 | `GET dshVoucher/searchVoucher?kjkmCode=&pzhFrom=1&pzhTo=999` | 科目代码为空表示全部；凭证号范围覆盖本期 | 分录行；`voucherId` 必须保持字符串，按 `voucherSeq` 分组 |
| 审核凭证 | `GET dshVoucher/auditVoucher?voucherId=<逗号分隔字符串ID>` | 仅传本次待审核且尚未审核的 ID | 审核结果；重新查询或查看状态，避免重复审核 |

`addVoucher` 已核实约束：

- `dshVoucher` 使用 `billNum='1'`、`yyyy`、`mm`、`dd`、`totalDebit`、`totalLend`、`voucherSeq`、`businessId`；顶层 `userId` 从当前会话或 `TSS_USER_ID` 获取，不硬编码。
- `voucherSeq` 取当前查询结果的下一号，不能固定从 1 开始，也不能与既有凭证重号。
- `businessId` 使用正式 handwork bill ID，不得使用列表序号或其它 ID 代替。
- 业务日期为当前期间最后一天；具体日期字段名以当前页面提交结构为准。
- `dshVoucherDetailList` 每项使用以下字段：
  - `memo`
  - `kjkmCode1`、`kjkmName1`
  - `kjkmCodeLast`、`kjkmNameLast`
  - `debit`、`lend`
  - `price`、`quantity`
  - `currency='RMB'`
  - `currentExchangeRate`、`currencyAmount`
- 分录保存前检查借贷平衡、科目存在、金额与数量一致；保存后按凭证号重新读取确认。

### 4.3 过账、结转、结账与报表

| 用途 | METHOD 与相对路径 | 关键参数/body | 已核实返回/核验方式 |
|---|---|---|---|
| 过账 | `GET accountingTreatment/doPost?ledgerInfoId=<ID>&year=<YYYY>&month=<M>` | 当前账簿 `ledgerInfoId`、年、月 | 过账结果；重新读取账簿与凭证状态 |
| 结转损益预览 | `POST accountingTreatment/carryOverPreview` | body：`yyyy`、`mm` | 结转预览；先核验期间与预览数据 |
| 结转损益 | `POST accountingTreatment/carryOver` | body：`ledgerInfoId`、`yyyy`、`mm` | 结转结果；必须继续查询新凭证并审核、过账 |
| 结账 | `POST accountingTreatment/closeAccounts` | body：`ledgerInfoId`、`yyyy`、`mm` | 结账结果；重新进入页面确认状态 |
| 生成资产负债表 | `POST dshReport/genAssetLiabilityStatement` | body：`reportId=0`、`yyyy`、`mm` | 生成结果及报表 ID；再用返回的 ID 读取报表 |
| 读取资产负债表 | `GET dshReport/assetLiabilityView?reportId=<ID>` | 本次生成的报表 ID | 数组，核验方式见第 8 节 |
| 生成利润表 | `POST dshReport/genProfitStatement` | body：`reportId=0`、`yyyy`、`mm` | 生成结果及报表 ID；再用返回的 ID 读取报表 |
| 读取利润表 | `GET dshReport/profitView?reportId=<ID>` | 本次生成的报表 ID | 数组，核验方式见第 8 节 |

`ledgerInfoId` 可从 `accountPost` iframe 的 `a[name=doPost][data-ledgerinfoid]` 获取。不要从其它页面猜值，不要输出完整元素 HTML。

## 5. 票据类型与业务类型

### 票据类型映射

| 中文类型 | 代码 |
|---|---|
| 费用 | `fy` |
| 付款 | `fk` |
| 销售 | `xs` |
| 转款 | `zk` |
| 工资 | `gz` |
| 收款 | `sk` |
| 采购 | `cg` |
| 其它（手工凭证） | `qt` |
| 成本 | `cb` |

### 已核实的业务类型例子

| 通用名称 | 代码 |
|---|---|
| 收回借款 | `shjk` |
| 银行手续费 | `yhsxf` |
| 缴纳医社保 | `jnysb` |
| 缴纳公积金 | `jngjj` |
| 缴纳文化事业建设费 | `jnwhsyjsf` |
| 缴纳企业所得税 | `jnqysds` |
| 银行转银行 | `yhzyh` |
| 支付保证金（押金） | `zfbzj_yj` |
| 销售服务收入 | `fwsr` |
| 货物及劳务 | `hwjlw` |

业务类型以 `bizTypeByBillCode` 返回的 `bizTypeList` 为准：先按 `bizTypeName` 精确匹配，再取对应的 `bizTypeCode`。不得模糊猜测，不得用金额、摘要或票据名称反推业务类型。

## 6. 下拉转换与智能模板规则

- 需要转换的类别：`department`、`wldw`、`fyxq`、`invoice_deduction`、`biz_performance`。
- `fyxq` 必须先取得部门代码，再调用 `getFyxqInfo`；不能跨部门套用费用选项。
- `department` 用于费用类 `fy`、采购类 `cg` 的模板条件。
- `biz_performance` 用于销售类 `xs` 的模板条件。
- 销售类 `xs` 中，`yssr` 的“服务收入”映射 `fwsr`，“货物及劳务”映射 `hwjlw`。
- `invoiceDeduction` 按业务明细中的选项转换，不自行编造抵扣项。
- `zjzh=xjzh` 用于特定费用/工资模板；先确认当前模板条件，再决定是否套用。
- 智能凭证由平台模板生成并保存；Agent 的职责是读取答案、精确匹配、处理下拉、触发模板和核验结果，不存在本文已核实的“一键生成全部凭证”API。

## 7. 审核、过账与幂等

- 每个写操作前读取当前状态，记录“待处理对象”，执行后重新读取，不以按钮点击或请求返回代替结果核验。
- 审核：先查询本期全部凭证，筛选本次新增或状态仍待审核的凭证，再将字符串 ID 用逗号连接后审核。
- 过账：审核完成后再过账；使用当前账簿 ID、年、月，不跨期间。
- 结转：先预览，再正式结转；结转通常产生新凭证，必须重新查询、审核、过账。
- 重新审核过账：任何新增、修改或结转后的凭证都重新走查询与状态核验。
- 重复执行保护：已审核的不重复审核，已过账的不重复过账；状态不明确时先读页面或查询结果，不盲目重试写接口。
- 结账前确认本期没有待审核、待过账凭证；结账后仍需完成报表生成与核验。

## 8. 账簿与报表核验

- 账簿通过平台账簿页面查看；本文未核实额外账簿 API，不编造自动读取接口。
- 核对总账、明细账的期间、科目、凭证号、发生额和余额，确保能追溯到已审核、已过账凭证。
- `assetLiabilityView` 返回数组：末行 `item1` 为资产总计 `endBalanceLeft`，`item2` 为负债和所有者权益总计 `endBalanceRight`；两者应平衡。
- `profitView` 返回数组：取净利润行的 `item`，并核验 `currentOccurrenceAmount`、`yearTotalAmount`。
- 报表先生成再读取；使用本次生成响应中的报表 ID，不复用旧期间 ID。
- 利息收入以负向借方展示不代表凭证错误；不得仅因展示符号自动改账。

## 9. 常见故障与处置

| 故障 | 处置 |
|---|---|
| 相对路径 404 | 检查是否漏了服务前缀或把绝对路径误作相对路径；提交成绩必须用 `/nin_fssc_course/courseCertApi/submitTask` |
| 301 或课程上下文丢失 | 回教学平台重新点击“进入课程”，再定位 iframe；不要继续用旧页面上下文 |
| frame 尚未加载 | 等待 iframe 与目标元素出现，再执行 evaluate 或查询 |
| frame evaluate 返回异常 | 对象数组先 `JSON.stringify`；用 `page.frames().find` 定位 |
| 期间首次影像为 0 | 调用 `updateUploadState` 后重读列表；即使 `billHasUpload=1` 也可能需要 |
| 标准答案不一致 | 分类使用 `billSource=6`；不要采用 `billSource=5` 的不可靠结果 |
| 业务类型无法匹配 | 回到 `bizTypeByBillCode` 精确匹配 `bizTypeName`；停止猜测 |
| 结转后仍有异常凭证 | 查询结转新凭证，重新审核、过账后再结账 |
| 结账后报表未生成 | 在报表模块分别生成两张报表，再用本次报表 ID 读取 |
| 提交按钮无反馈 | 检查接口响应；只有 `code=200` 才算成功，随后回查教学端状态 |
| 误把负向利息展示当错账 | 核对业务实质与报表，不因符号单独修改凭证 |

## 10. 能力边界：CLI、只读状态与 Agent 执行

### 已有 CLI 能力

- `browser start/status/stop`、`doctor`：连接与自检。
- `progress`：课件、练习、实训实验进度。
- `courseware`：课件标记完成。
- `exercise questions` / `exercise run`：读取题目与按答案作答练习。
- `trials`、`trial open/bills/fill/declare/score`：实训实验清单、单据读取、标准答案回填、申报与提交成绩；已覆盖报税等实训子系统。
- `ctl`：通用只读探查与页面操作工具；`sim get/post`：当前实训会话接口调用工具。工具存在不代表可以跳过授权和核验。

### financial-shared 只读命令

- `finance status <courseId|taskId>`：按 `voucherSeq` 汇总凭证数、借贷平衡、审核/过账状态，读取当前 `ledgerInfoId`、已打开报表 ID，并在两张报表可读时核验资产负债表平衡与利润表净利润。
- `finance bills <courseId|taskId> --period=YYYYMM`：列出该期间源影像 ID、名称、类型与粗粒度分类状态。
- 两个命令均不执行影像初始化、保存凭证、审核、过账、结转、结账、报表生成或成绩提交。
- 返回字段以 `scripts/lib/financial.js` 为准；账簿明细和结账状态仍需通过平台页面复核。

### 需要 Agent 按本文逐步执行

- 影像初始化、分类与业务明细映射。
- 智能凭证模板选择、下拉转换、保存与分录核验。
- 手工票参考答案读取、凭证组装、审核、过账、结转损益、重新审核过账、结账。
- 账簿核验、报表生成与数据核验，以及最终提交前复核和提交成绩。
- 这些能力不能描述为“一键自动完成”。每一步都要有阶段验证信号，遇到无法唯一匹配或状态不明时停止，不得猜测或伪造结果。

## 11. 提交成绩接口

- METHOD：`POST`。
- 绝对路径：`/nin_fssc_course/courseCertApi/submitTask`。
- body：`ztId=<ztId>`、`taskId=<taskId>`。
- 必须使用绝对路径，避免基础路径拼接造成重复 `courseCertApi`。
- 提交前核验：课程与任务无误、目标期间流程完成、账簿和报表已核验。
- 提交后以响应 `code=200` 为成功条件，并重新读取教学端任务状态确认同步。
