'use strict';
// 教学平台（9350/9375 的 nin_course_cert 接口）客户端
const { CFG, loadToken } = require('./cfg');

function headers(extra) {
  const token = loadToken();
  if (!token) throw new Error('缺少 token：先运行 `cli.js auth token`');
  return Object.assign(
    {
      accept: 'application/json, text/plain, */*',
      authorization: 'Bearer ' + token,
      token,
      courseid: CFG.COURSE_ID,
      referer: CFG.WEB,
    },
    extra || {}
  );
}

async function api(pathOrUrl, opts = {}) {
  const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : CFG.BASE + pathOrUrl;
  const init = { method: opts.method || 'GET', headers: headers(opts.headers) };
  if (opts.form) {
    init.method = 'POST';
    init.headers['content-type'] = 'application/x-www-form-urlencoded';
    init.body = new URLSearchParams(opts.form).toString();
  }
  const res = await fetch(url, init);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text, httpStatus: res.status };
  }
}

// ---- 课程结构 ----
const getTree = () =>
  api(
    '/nin_course_cert/commonCourse/ninTeachSetting/getTeaProjectList?teaClassId=&courseId=' +
      CFG.COURSE_ID +
      '&type=1'
  );

const getPoints = (nodeId) =>
  api(
    '/nin_course_cert/commonCourse/ninTeachSetting/getTeaPointList?nodeId=' +
      nodeId +
      '&courseId=' +
      CFG.COURSE_ID
  );

const getDetail = (chapterId, nodeId, pointId) =>
  api(
    `/nin_course_cert/courseCert/ninTeachSetting/getTeaProjectDetailList?chapterId=${chapterId}&nodeId=${nodeId}&pointId=${pointId}&teaClassId=`
  );

// ---- 课件：直接标记完成（pdf/mp4 均可） ----
const markCourseware = (coursewareId) =>
  api('/nin_course_cert/commonCourse/ninKnowledgeCourseware/saveCoursewareQuestion', {
    form: { coursewareId, courseId: CFG.COURSE_ID },
  });

// ---- 练习：取题 ----
const queryExercise = (exerciseId) =>
  api(
    `/nin_course_cert/courseCert/ninKnowledgeExercise/queryExerciseQuestion?exerciseId=${exerciseId}&courseId=${CFG.COURSE_ID}`
  );

module.exports = { api, getTree, getPoints, getDetail, markCourseware, queryExercise };
