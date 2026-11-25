'use strict';
// 实训（实验）子系统：trial 列表、单据回填标准答案、申报、提交成绩
const fs = require('fs');
const { CFG, loadCookies, ensureDataDir, saveCookies } = require('./cfg');
const { withContext } = require('./browser');
const { safeUrl } = require('./redact');

const SIM = '/nin_jspt_kzrt/';
const simBase = () => CFG.BASE + SIM;

function simHeaders() {
  const ck = loadCookies();
  if (!ck) throw new Error('缺少实训会话 Cookie：先运行 `cli.js auth cookies`');
  return {
    Cookie: ck,
    'X-Requested-With': 'XMLHttpRequest',
    Referer: simBase(),
  };
}

async function simFetch(pathOrUrl, opts = {}) {
  const url = /^https?:/.test(pathOrUrl) ? pathOrUrl : simBase() + pathOrUrl;
  const init = { method: opts.method || 'GET', headers: simHeaders() };
  if (opts.form) {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    init.body = new URLSearchParams(opts.form).toString();
  } else if (opts.raw) {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    init.body = opts.raw;
  }
  const r = await fetch(url, init);
  const t = await r.text();
  try {
    return JSON.parse(t);
  } catch {
    return { raw: t, httpStatus: r.status };
  }
}

// ---------- trial 清单 ----------
async function collectTrials() {
  const { getTree, getPoints, getDetail } = require('./platform');
  const tree = await getTree();
  if (!tree || !tree.data) throw new Error('getTeaProjectList 失败：' + JSON.stringify(tree).slice(0, 200));
  const out = [];
  for (const ch of tree.data) {
    for (const node of ch.nodeVoList || []) {
      const pts = await getPoints(node.nodeId);
      for (const p of pts.data || []) {
        const det = await getDetail(ch.chapterId, node.nodeId, p.chapterId);
        const d = (det && det.data) || {};
        for (const t of d.trialList || []) {
          out.push({
            trialId: String(t.trialId),
            name: t.trialName,
            type: t.questionType,
            done: !!t.ifFinish,
            chapter: ch.chapterName,
            node: ch.nodeName,
            point: p.chapterName,
            link: t.questionLink,
          });
        }
      }
    }
  }
  ensureDataDir();
  fs.writeFileSync(CFG.trialsFile, JSON.stringify(out, null, 1), 'utf8');
  return out;
}

function loadTrials() {
  try {
    return JSON.parse(fs.readFileSync(CFG.trialsFile, 'utf8'));
  } catch {
    return null;
  }
}

// ---------- 打开实验任务页 ----------
async function openTrial(key) {
  let trials = loadTrials();
  if (!trials) trials = await collectTrials();
  const t =
    trials.find((x) => !x.done && (x.name.includes(key) || x.trialId === String(key))) ||
    trials.find((x) => x.name.includes(key) || x.trialId === String(key));
  if (!t) throw new Error('未找到实验：' + key);

  return withContext(async (ctx) => {
    const ps = ctx.pages();
    const page = await ctx.newPage();
    await page.goto(t.link, { waitUntil: 'commit', timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(6000);
    const idx = (await ctx.pages()).indexOf(page);
    const m = page.url().match(/taskId=(\d+)/);
    return {
      tab: idx,
      match: m ? 'taskId=' + m[1] : new URL(page.url()).pathname,
      trialId: t.trialId,
      name: t.name,
      title: await page.title(),
      hint: '后续命令可用 `--match=' + (m ? 'taskId=' + m[1] : '...') + '` 代替 tab 序号',
    };
  });
}

// ---------- 申报页单据 ----------
function pickPage(ctx, sel) {
  if (typeof sel === 'number' && !Number.isNaN(sel)) {
    const p = ctx.pages()[sel];
    if (!p) throw new Error('标签页不存在：' + sel + '（用 ctl 0 frames / tabs 查看）');
    return p;
  }
  const p = ctx.pages().find((x) => x.url().includes(String(sel)));
  if (!p) throw new Error('找不到 URL 含 "' + sel + '" 的标签页');
  return p;
}

function declareFrame(page) {
  return page.frames().find((f) => f.url().includes('toWriteDeclareBillPage'));
}

async function bills(tab) {
  return withContext(async (ctx) => {
    const page = pickPage(ctx, tab);
    const fr = declareFrame(page);
    if (!fr) throw new Error('当前 tab 不是申报表页面（找不到 toWriteDeclareBillPage 框架）');
    const s = await fr.evaluate(() =>
      JSON.stringify(
        [...document.querySelectorAll('a[name=billElementBtn]')].map((a) => ({
          name: a.innerText.trim(),
          billId: a.getAttribute('billid'),
          questionId: a.getAttribute('questionid'),
        }))
      )
    );
    return { url: safeUrl(page.url()), reportId: new URL(page.url()).searchParams.get('reportId'), bills: JSON.parse(s) };
  });
}

// ---------- 用标准答案回填单据 ----------
async function fillBills(tab, only) {
  return withContext(async (ctx) => {
    const page = pickPage(ctx, tab);
    const u = new URL(page.url());
    const reportId = u.searchParams.get('reportId') || '';
    const fr = declareFrame(page);
    if (!fr) throw new Error('当前 tab 不是申报表页面');
    const list = JSON.parse(
      await fr.evaluate(() =>
        JSON.stringify(
          [...document.querySelectorAll('a[name=billElementBtn]')].map((a) => ({
            billId: a.getAttribute('billid'),
            questionId: a.getAttribute('questionid'),
          }))
        )
      )
    );
    // 只保存目标平台 Cookie，全量会超过 Tomcat 请求头上限
    const allowedHosts = [new URL(CFG.BASE).hostname, new URL(CFG.WEB).hostname];
    const keep = (await ctx.cookies()).filter((c) =>
      allowedHosts.includes(String(c.domain || '').replace(/^\./, ''))
    );
    if (!keep.length) throw new Error('当前浏览器会话没有目标平台的 Cookie，请先人工登录');
    saveCookies(keep.map((c) => `${c.name}=${c.value}`).join('; '));

    const results = [];
    for (const b of list) {
      if (only && !only.includes(b.billId)) {
        continue;
      }
      const q = `questionId=${b.questionId}&reportId=${reportId}&billIdVer=${encodeURIComponent(
        b.billId
      )}&reportType=0&role=answer`;
      const ans = await simFetch('answer?' + q).catch((e) => ({ error: e.message }));
      const std = await simFetch('standard?' + q).catch((e) => ({ error: e.message }));
      if (!std || !std.data || !std.data.standardA) {
        results.push({ billId: b.billId, ok: false, reason: 'no-standard' });
        continue;
      }
      const a = ans.data || {};
      const s = std.data;
      const form = {
        createUserId: a.createUserId || '',
        fieldA: JSON.stringify(s.standardA),
        inputCachetCount: a.inputCachetCount || 0,
        questionId: b.questionId,
        role: 'answer',
        pageTitle: JSON.stringify(a.pageTitle || ['存根联']),
        analyse: a.analyse || 0,
        modifyUserId: a.modifyUserId || '',
        initB: JSON.stringify(s.initB || a.initB || []),
        del: 0,
        initA: JSON.stringify(s.initA || a.initA || {}),
        fieldB: JSON.stringify(s.standardB || []),
        score: -1,
        uid: a.uid || '',
        pageNo: a.pageNo || '00000000',
        intputLineCount: 0,
        courseId: a.courseId || '',
        errorCount: 0,
        fieldT: JSON.stringify(a.fieldT || {}),
        dynamicMap: s.dynamicMap && s.dynamicMap.length ? JSON.stringify(s.dynamicMap) : '',
        overCount: 0,
        userId: a.userId || '',
        rightCount: 0,
        taxMoney: (s.taxMoney || 0),
        rightCachetCount: 0,
        billId: b.billId,
        rightLineCount: 0,
        status: 1,
        codeText: '[]',
        d: JSON.stringify({}),
      };
      const r = await simFetch('updateAnswer', { form });
      results.push({ billId: b.billId, ok: r.code === 200 || r.code === '200', code: r.code, msg: r.msg });
    }
    return results;
  });
}

// ---------- 申报 ----------
async function declare(tab) {
  return withContext(async (ctx) => {
    const page = pickPage(ctx, tab);
    const fr = declareFrame(page);
    if (!fr) throw new Error('当前 tab 不是申报表页面');
    let clicked = false;
    for (const a of await fr.$$('a,button')) {
      const s = (await a.innerText().catch(() => '')).trim();
      if (s === '申报') {
        await a.click();
        clicked = true;
        break;
      }
    }
    if (!clicked) throw new Error('没找到「申报」按钮（可能已申报）');
    await page.waitForTimeout(3000);
    let confirmed = 0;
    for (const f of page.frames()) {
      try {
        const n = await f.evaluate(() => {
          const dlg = document.querySelector('.layui-layer');
          if (!dlg) return 0;
          const btn = [...dlg.querySelectorAll('a,button')].find((e) => e.innerText.trim() === '申报');
          if (!btn) return 0;
          btn.click();
          return 1;
        });
        confirmed += n;
      } catch {}
    }
    await page.waitForTimeout(5000);
    const text = await page.evaluate(() =>
      document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)
    );
    const feedback =
      /申报成功|申报反馈|应纳税额/.test(text)
        ? 'ok'
        : /不允许|失败|错误/.test(text)
        ? 'error'
        : 'unknown';
    return { clicked, confirmed, feedback, text };
  });
}

// ---------- 提交成绩 ----------
async function submitScore(tab) {
  return withContext(async (ctx) => {
    const page = pickPage(ctx, tab);
    await page.bringToFront();
    let ok = false;
    for (const a of await page.$$('a,button,span')) {
      const s = (await a.innerText().catch(() => '')).trim();
      if (s === '提交成绩') {
        await a.click();
        ok = true;
        break;
      }
    }
    if (!ok) throw new Error('没找到「提交成绩」按钮（确认当前 tab 是实验任务页）');
    await page.waitForTimeout(4000);
    const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300));
    return { submitted: true, done: /已完成/.test(text), text };
  });
}

module.exports = { simFetch, collectTrials, loadTrials, openTrial, bills, fillBills, declare, submitScore };
