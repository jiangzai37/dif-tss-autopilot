# 实训（实验）子系统

实验都在 `http://192.168.54.89:9375/nin_jspt_kzrt/` 下，用 `trialList[].questionLink` 免登录进入。
入口不同 → 子系统不同，交互方式也不同。

| 实验类型 | 入口图标 | 子系统前缀 | 特点 |
|---|---|---|---|
| 增值税 / 企业所得税 / 印花税 / 财产行为税 | 电子税务局 | `jsbs` | 申报表 + 附表，单据可 API 回填 |
| 个人所得税 | 自然人电子税务局（扣缴端） | `jsgs` | 先人员采集+报送，再综合所得申报 |
| 发票填开 / 领用 | 开票业务 | `jskp` | 开票软件界面，逐张填开 |
| 社保费 | 电子税务局 → 其他申报 → 社会保险费信息采集 | `jsbsLogin` + 社保模块 | 增员/减员/基数申报 |

## 任务页（外层）

打开 `questionLink` 后是一个 `frameset`：左侧「课程任务」列子任务，右上「提交成绩」，中间若干入口图标。
子任务变成「已完成」= 子系统内做完了；但**平台侧的完成**仍要再点「提交成绩」。

```
提交成绩 → POST studentManageApi/submitScoreToMain（同会话 cookie）
```

## 通用单据引擎（bill_common）

所有表单（申报表、附表、背景单据、发票）都由同一套"单据引擎"渲染：

- 外层页 `xxxBillPage` → 内层 `billForm.html` iframe → 表单本体
- 表单每个单元格是 `input.input_a.aN` / `input.input_b.bN`，多行数据用 `b1..bN` 同名重复
- 只读单元格带 `readonly`，学生模式下由后端下发

### 三个关键接口

```
GET  answer?questionId=&reportId=&billIdVer=&reportType=0&role=answer   # 我的作答
GET  standard?同上                                                       # ★ 标准答案
POST updateAnswer                                                        # 保存作答
```

`standard` 返回：

```json
{ "data": {
    "standardA": { "a1": "...", "a4": "384.72", ... },     // 表头单元格
    "standardB": [ {"b1":"1","b2":"印花税","b9":"309.72"}, ... ], // 明细行
    "initA": {...}, "initB": [...], "dynamicMap": [...]
}}
```

`updateAnswer` 是表单提交，字段为：

```
fieldA=<JSON字符串>&fieldB=<JSON字符串>&initA=<JSON>&initB=<JSON>
&questionId=&billId=<billIdVer>&role=answer&uid=&courseId=&userId=
&pageNo=00000000&pageTitle=["存根联"]&fieldT=<JSON>&dynamicMap=
&score=-1&status=1&del=0&analyse=0&inputCachetCount=0&intputLineCount=0
&errorCount=0&overCount=0&rightCount=0&rightCachetCount=0&rightLineCount=0
&taxMoney=0&codeText=[]&d={}
```

`uid / courseId / userId` 从 `answer` 里带出来即可。脚本 `lib/sim.js: fillBills()` 已封装。

> 注意：申报主表如果是**从税源/附表派生**的（例如印花税主表的减免税额来自减免附表），服务端会重算，直接写主表会被覆盖。此时必须先把上游数据（税源采集 / 减免附表）做对，再申报。

## 报税（jsbs）：一个完整实验的标准流程

以「印花税申报」为例：

1. 任务页点「电子税务局」→ 使用页面已提供的演示登录信息，点 `#yhmLogin`。不要在脚本或资料中保存密码。
2. 左菜单「其他申报」（或「按期应申报」）→ 找到对应申报表 → 「填写申报表」。
   直达：`jsbsLogin/toPunctualityDeclarePage` / `jsbsLogin/toOtherDeclarePage`（独立打开可用）。
3. **若该税种需要税源**（印花税、房产税、土地使用税等）：
   - `stampDutyHtml/toStampDuty` → 「新增税源」→ 表单 `stampDutyAdd?editOrSee=2`
   - 填「应税凭证名称 / 税目 / 计税金额 / 数量」，税率由税目自动带出，应纳税额=税率×计税金额
   - 保存走 `POST stampDuty/addOrUpdateForDuty`（整表单序列化提交）
   - 回列表勾选 → 「跳转申报」
4. 申报页 `jsbsWriteDeclareBill/toWriteDeclareMainFramework?stuReportId=&reportId=` →
   左侧 `a[name=billElementBtn][billid][questionid]` 就是全部单据。
5. `trial fill` 回填标准答案 → 页码刷新可见数据已就位。
6. 点「申报」→ 弹「正式申报后将不允许修改」→ 再点「申报」→ 出现「申报反馈 / 申报成功」。
7. 回任务页点「提交成绩」。

### 背景单据（业务原始数据）

```
POST jsbsWriteDeclareBill/taxBgBillList      reportId=&reportType=(&taxItemType=)
POST bgBillListInfoPreview                   bgBillId=&noDynamicYear=1
```

返回 `fieldB[]` 即表格行，`b1..bN` 为列。典型单据：合同登记统计表、企业信息说明、本期销售情况统计表、工资薪金表、税控维护费发票。
**做任何手工计算前先读这里**，金额和税率都在里面。

### 申报作废

填错了就去「申报作废」：`jsbsDeclareCancellation/toDeclareCancellationPage` → 行内 `button.cancelBtn` → 确认框「确定」→ 列表变「查无数据」，然后重做。

## 扣缴端（jsgs）

1. 入口：`jsgs/framesetMultipleIframe?enterpriseId=` → 菜单在 `jsgs/taxHome` iframe 里。
2. **人员信息采集**（`jsgs/taxHomeinfo`）：
   - 列表 `jsgsStuEmployee/getEmployeeList?type=0`（jqGrid，需 POST `page&rows`）
   - 新增 `POST jsgsStuEmployee/save`，字段：`jcIdentityType=0(居民身份证) jcIdentity=证照号 jcName jcSex(0男/1女) jcBirthday gsWorkNo jcMobilephone jcEmployType=0(雇员) jfCompactTime gsAddType=1`
   - 报送 `POST jsgsStuEmployee/report`（无参）→ 全部转「报送成功」；未报送的人无法申报
   - 计数 `jsgsStuEmployee/dataCount` → `notReportTotal=0` 表示都报送完了
3. **综合所得申报**（`jsgs/comprehensiveIncome`）：
   - 「1.收入及减除填写」→「正常工资薪金所得」的「填写」（`a.gs-write` 第一个）
   - →「2.税款计算」→「3.附表填写」→「4.申报表报送」→ 发送申报
4. 回任务页「提交成绩」。

## 开票（jskp）—— 已验证可行

**入口**：任务页点「开票业务」→ `qdkpStuHome/toStuInvoiceHomePage?fromMain=1`。
页面是 frameset：frame1=业务内容、frame2=任务列表(`toBgBill`)、frame5=申请单单据(`billForm`)。

**任务与数据**：

```
POST getCurrentDateTaskAndBg   reportType=12&status=true
  → data[]: { report_id, redInvoice(0蓝/1红), report_title, bgData[{bgBillId, questionId}] }
POST bgBillListInfoPreview     bgBillId=&noDynamicYear=1
  → fieldA: a4购方名称 a5税号 a6地址电话 a7开户行账号 a9合计
    fieldB: b1项目 b3单位 b4数量 b5单价 b6金额（b1为空的行是上一行的折扣，金额为负）
```

**开蓝字发票**：

1. 在 frame2 里点第 N 个 `li.taskItem`（选中任务）
2. frame1 跳 `qdkpStuHome/toStuBlueInvoiceCat?invoiceType=0&diff=0&specBusiness=&reduction=`
   （`invoiceType`：0=增值税专用发票，1=普通发票；`diff`：0=全额开票，1=差额开票）
3. 填 `#submitForm`：
   - 购买方：`buyerName / buyerNo / buyerAddress / buyerPhone / buyerOpenBank / buyerAccount`（销售方已预填）
   - 明细行 `#mydiv1 .dataTr`：`productName / unit / number / price / amount / taxRate(select,值"13") / taxAmount`
   - 有折扣就把折扣额并入该行 `amount`，并让 `taxAmount = amount × 13%`
4. 点 `.fpkj`（发票开具）→ 成功页 `toSuccesKp`，核对「价税合计（元）」

**坑**：

- 「增行」是异步插入 DOM，点完必须等 300~800ms 再取 `#mydiv1 .dataTr`，否则第二行填到模板行里、提交时丢失；
- 页面自己算税不可靠（程序化赋值不触发它的计算），直接写 `taxAmount` 更稳；
- 开具后任务状态 `li.taskItem[status]` 变 1，但**必须在任务页点「提交成绩」**才算平台完成。

**红字发票（已验证跑通）**：三段式，缺一不可。

1. **录入确认单**：先在 frame2 点该红字任务的 `li.taskItem`（**必须选中任务**，否则查询返回空），
   再跳 `qdkpStuHome/hzfp-qrxxlr`。页面会自动带出该任务的蓝票（一张，不是列表）。
   - 选择票据：`a.a_hzfp-tostep2`
   - 开红原因：`select.reason`，值 `0开票有误 1销货退回 2服务中止 3销售折让`（与单据的
     `redInvoiceReason` 对应，一般是 1）
   - 提交：`.submit2` → 成功页给出「红字发票信息确认单编号」B00000000x
2. **确认信息处理**：`qdkpStuHome/hzfp-qrxxcl`，表格里该行 开具状态=未开具，点「去开票」
3. **开具**：`qdkpStuHome/redInvoiceOpen`，金额/税额已是负数，点「开具发票」→
   `redInvoiceOpenFinish`，任务 `status` 变 1

**红字接口（可选，需先选中任务）**：

```
POST qdkpStuRedInvoice/getRedInvoiceInfoList     (无参数，返回当前会话那一张蓝票)
  → { blueInvoiceNo, sellerName/No, buyerName/No, taxAmount, tax, amount,
      invoiceTimeBegin, invoiceInfoId, questionId, sureQuestionId, sureBillId }
POST qdkpStuRedInvoice/insertRedSureInvoice      ← 生成确认单（参数见 hzfp-qrxxlr.js）
```

坑：该接口必须 **POST**（GET 会 400 系统异常）；`setSessionInfo` 只是记录，真正决定"是哪张蓝票"
的是任务列表里选中的那一项。

## 社保费（已验证跑通）

**入口**：任务页「电子税务局」→ 登录（`#yhmLogin` 跳过滑块）→ 电子税务局 → 其他申报 →
`jsbsLogin/toOtherDeclarePage`，两行：`社会保险费信息采集 / 社会保险费申报`。

### A. 减员（本任务的背景单据是「人员离职信息」）

1. 「进入采集」→ `jsbsLogin/toCollectMainFramework?taxItemType=1`，
   左菜单是 `a[flagId=minusEmployeeDeclareChoose]`（点它只会 show 一个隐藏 div，**不会自己加载表单**）
2. 表单在 `#payInfoIframe`，直接设 `src`：
   `localTax/declareMinusOneEmployee` → 两次「同意」→ 减员登记页
3. 填 姓名/身份证 → 点 `#addSearchBtn`：先 `POST localTax/validCanMinus`，
   返回 `msg` 就是 `stu_employee_id`，然后弹层加载 `localTax/toMinusOneEmployee?stu_employee_id=`
4. 弹层里选减退原因（必须等于该员工的 `sbMinusReason`，用 `localTax/selectOneEmployeeByPrimaryKey` 查）
   → 保存 `POST localTax/saveMinusEmployeeByPrimaryKey  stu_employee_id=<id>`
5. 列表回填：**GET** `localTax/selectSavedMinusEmployeeByMap`（POST 会 400）→ 有记录后
   `POST localTax/submitMinusEmployeeByMap  stu_employee_id=<id>`

### B. 申报

「社会保险费申报 → 填写申报表」→ `jsbsWriteDeclareBill/toWriteDeclareMainFramework`，
与报税同一套框架，`standard` 接口能直接拿标准答案，`trial fill` 回填即可。

**关键顺序**：回填后必须在页面上点「保存」(`#btnSaved`)，把单据链接的 `saved` 属性刷成 `1`；
否则点「申报」(`#declareBtn`) 会被 `saved=0` 拦截，只弹一个自动消失的 toast。

确认框用 `layer.confirm`，按钮是 `.layui-layer-btn0`（文字「申报」）；
成功后弹出「申报反馈」表（应纳税额、申报类型=网上申报）。
