# 教学平台接口（nin_course_cert）

## 地址

| 用途 | 地址 |
|---|---|
| 前端（SPA） | `http://192.168.54.89:9350/cca/tss/` |
| 接口 | `http://192.168.54.89:9375` |

## 认证

所有接口需要三个头（缺一返回 401/空）：

```
authorization: Bearer <jwt>
token: <jwt>
courseid: tss
referer: http://192.168.54.89:9350/cca/tss/
```

### 取 token 的两个办法

1. **localStorage**（推荐，无需刷新）：SPA 把登录态放在 `ccaVuex` 里，正则可捞出 JWT：
   ```js
   String(localStorage.getItem('ccaVuex') || '').match(/eyJ[A-Za-z0-9_.-]{20,}/)[0]
   ```
2. **请求头**：监听任一接口请求的 `token` 头。

JWT payload 的 `user` 字段是**字符串化的 JSON**，含 `userId / userName / userLogin / classId / classCode`。

## 课程结构

```
getTeaProjectList(type=1)  → chapters[]
  chapterId, chapterName
  nodeVoList[]             → nodes[]
    nodeId, nodeName, ifFinish
```

```
getTeaPointList?nodeId=    → points[]
  chapterId(=pointId), chapterName, ifFinish
```

```
getTeaProjectDetailList?chapterId=&nodeId=&pointId=&teaClassId=
  → {
      coursewareList[]: { coursewareId, coursewareName, fileType: pdf|mp4, ifFinish }
      exerciseList[]:   { exerciseId, exerciseName, questionType, ifFinish }
      trialList[]:      { trialId, trialName, questionType, ifFinish, questionLink }
      knowledgeList[]:  ...
    }
```

`trialList` 就是"实验/实训"，`questionLink` 是带 access_token 的 SSO 免登录地址，直接用浏览器打开即进入实验任务页。

## 课件标记完成

```
POST /nin_course_cert/commonCourse/ninKnowledgeCourseware/saveCoursewareQuestion
body: coursewareId=<id>&courseId=tss
```

返回 `code:200` 即完成，pdf 与 mp4 一视同仁。

## 练习题

取题：

```
GET /nin_course_cert/courseCert/ninKnowledgeExercise/queryExerciseQuestion?exerciseId=<id>&courseId=tss
```

- 题目在 `data.questionList`（不同版本也可能叫 `list`/`questions`）。
- 选项**可能是图片**：`optionImage` 指向图片地址，需要模型看图作答；`cli.js exercise questions` 会把文本与图片 URL 一起吐出。

提交（**只能走页面**，接口 payload 与 UI 强耦合）：

1. 打开 `#/tss/teachCourse/exerciseDetail?exerciseId=<id>&routeName=tssHome_2`
2. 点「问题N」→ 点选项（`.el-radio` / `.el-checkbox`，用 `position:{x:9,y:11}` 避开文字）→ 点「确定」
3. 监听 `saveExerciseQuestion` 的响应，`data.scoreDetailList[0].totalScore` 即本题得分

已作答的题会变成 `is-disabled`，脚本靠这个跳过，可重复运行。

## 完成状态判定

- 课件/练习：`ifFinish = 1`
- 实验：**必须**在实验任务页点「提交成绩」（内部 `POST studentManageApi/submitScoreToMain`），主平台才会把 `trialList[].ifFinish` 置 1。只在子系统里做完不点提交成绩，平台上仍是未完成。
