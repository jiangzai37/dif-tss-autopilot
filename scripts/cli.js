#!/usr/bin/env node
'use strict';
// 统一命令行入口。所有命令输出 JSON，便于其它模型解析。
// 关键：本机代理会让 127.0.0.1 / 内网地址走代理导致 502，必须在加载 playwright 前清掉。
for (const k of ['HTTP_PROXY','HTTPS_PROXY','http_proxy','https_proxy','ALL_PROXY','all_proxy']) delete process.env[k];
process.env.NO_PROXY = '127.0.0.1,localhost,192.168.54.89';
process.env.no_proxy = process.env.NO_PROXY;
const fs = require('fs');
const { CFG, loadToken, saveToken } = require('./lib/cfg');
const browser = require('./lib/browser');
const platform = require('./lib/platform');
const sim = require('./lib/sim');
const exercise = require('./lib/exercise');
const financial = require('./lib/financial');
const { redact, redactString, safeUrl } = require('./lib/redact');

function out(obj) {
  process.stdout.write(JSON.stringify(redact(obj), null, 1) + '\n');
}

function arg(name, def) {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : def;
}
function flag(name) {
  return process.argv.includes('--' + name);
}
function pos(n) {
  return process.argv.slice(2).filter((a) => !a.startsWith('--'))[n];
}

const cmds = {
  async doctor() {
    const st = await browser.status();
    let tokenOk = false,
      treeOk = false,
      err = null;
    try {
      const t = await platform.getTree();
      treeOk = !!(t && t.data);
    } catch (e) {
      err = e.message;
    }
    tokenOk = !!loadToken();
    out({
      node: process.version,
      cdp: st,
      token: tokenOk,
      tokenFile: CFG.tokenFile,
      dataDir: CFG.DATA,
      platform: { base: CFG.BASE, web: CFG.WEB },
      treeApi: treeOk,
      error: err,
      ok: st.up && tokenOk && treeOk,
    });
  },

  async browser() {
    const action = pos(1);
    if (action === 'start') {
      const r = await browser.launch([], arg('profile'));
      out(r);
      if (!flag('exit')) {
        // 保持父进程存活，避免子进程被回收；建议用后台方式执行本命令
        process.env.KEEPALIVE = '1';
        setInterval(() => {}, 1 << 30);
      }
      return;
    }
    else if (action === 'stop') out({ stopped: browser.stop() });
    else if (action === 'status') out(await browser.status());
    else out({ hint: 'browser start|stop|status' });
  },

  async auth() {
    const what = pos(1) || 'token';
    if (what === 'set') {
      if (!process.env.TSS_TOKEN) throw new Error('请通过环境变量 TSS_TOKEN 提供令牌，不要放在命令行参数中');
      saveToken(process.env.TSS_TOKEN);
      return out({ saved: CFG.tokenFile });
    }
    if (what === 'cookies') return out(await browser.dumpCookies());
    // 抓取请求头里的 token
    const tab = Number(arg('tab', '0'));
    return browser.withContext(async (ctx) => {
      const page = ctx.pages()[tab];
      if (!page) throw new Error('tab 不存在：' + tab + '（先 browser status 看标签页）');
      // 1) 优先从 localStorage 的 Vuex 缓存里取（无需刷新，最快最稳）
      let token = await browser
        .evalIn(page, "(()=>{try{const s=String(localStorage.getItem('ccaVuex')||'');const m=s.match(/eyJ[A-Za-z0-9_.-]{20,}/);return m?m[0]:null}catch(e){return null}})()")
        .catch(() => null);
      // 2) 兜底：抓请求头
      if (!token) {
        const onReq = (req) => {
          const t = req.headers()['token'];
          if (t && !token) token = t;
        };
        page.on('request', onReq);
        await page.waitForTimeout(3000);
        if (!token) {
          await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
          await page.waitForTimeout(8000);
        }
        page.off('request', onReq);
      }
      if (!token) throw new Error('没抓到 token，确认该标签页已登录教学平台');
      saveToken(token);
      out({ saved: CFG.tokenFile });
    });
  },

  async progress() {
    const tree = await platform.getTree();
    const summary = { courseware: [0, 0], exercise: [0, 0], trial: [0, 0] };
    const rows = [];
    for (const ch of tree.data || []) {
      for (const node of ch.nodeVoList || []) {
        const pts = await platform.getPoints(node.nodeId);
        const nodeRow = { chapter: ch.chapterName, node: node.nodeName, points: [] };
        for (const p of pts.data || []) {
          const det = await platform.getDetail(ch.chapterId, node.nodeId, p.chapterId);
          const d = (det && det.data) || {};
          const cw = (d.coursewareList || []).map((c) => ({ id: c.coursewareId, name: c.coursewareName, done: !!c.ifFinish }));
          const ex = (d.exerciseList || []).map((e) => ({ id: e.exerciseId, name: e.exerciseName, done: !!e.ifFinish }));
          const tr = (d.trialList || []).map((t) => ({ id: String(t.trialId), name: t.trialName, done: !!t.ifFinish }));
          cw.forEach((x) => { summary.courseware[1]++; if (x.done) summary.courseware[0]++; });
          ex.forEach((x) => { summary.exercise[1]++; if (x.done) summary.exercise[0]++; });
          tr.forEach((x) => { summary.trial[1]++; if (x.done) summary.trial[0]++; });
          nodeRow.points.push({ point: p.chapterName, done: !!p.ifFinish, courseware: cw, exercises: ex, trials: tr });
        }
        rows.push(nodeRow);
      }
    }
    out({
      summary: {
        courseware: summary.courseware.join('/'),
        exercises: summary.exercise.join('/'),
        trials: summary.trial.join('/'),
      },
      rows,
    });
  },

  async courseware() {
    const tree = await platform.getTree();
    const todo = [];
    for (const ch of tree.data || []) {
      for (const node of ch.nodeVoList || []) {
        const pts = await platform.getPoints(node.nodeId);
        for (const p of pts.data || []) {
          const det = await platform.getDetail(ch.chapterId, node.nodeId, p.chapterId);
          for (const c of ((det && det.data) || {}).coursewareList || []) {
            if (!c.ifFinish) todo.push({ id: c.coursewareId, name: c.coursewareName });
          }
        }
      }
    }
    const only = arg('id');
    const list = only ? todo.filter((x) => x.id === only) : todo;
    const done = [];
    for (const c of list) {
      const r = await platform.markCourseware(c.id);
      done.push({ id: c.id, name: c.name, code: r.code });
    }
    out({ pending: todo.length, processed: done.length, done });
  },

  async exercise() {
    const action = pos(1);
    const id = pos(2);
    if (action === 'questions') return out(await exercise.questions(id));
    if (action === 'run') {
      const answers = JSON.parse(arg('answers', '[]'));
      return out(await exercise.run(id, answers, { startFrom: Number(arg('from', '0')) }));
    }
    out({ hint: 'exercise questions <exerciseId> | exercise run <exerciseId> --answers=\'["A","BD"]\'' });
  },

  async trials() {
    const refresh = flag('refresh');
    const list = refresh ? await sim.collectTrials() : sim.loadTrials() || (await sim.collectTrials());
    out({
      total: list.length,
      done: list.filter((x) => x.done).length,
      pending: list.filter((x) => !x.done).map((x) => ({ trialId: x.trialId, name: x.name, node: x.node, point: x.point })),
    });
  },

  async trial() {
    const action = pos(1);
    if (action === 'open') return out(await sim.openTrial(pos(2)));
    const raw = pos(2);
    const tab = /^\d+$/.test(raw || '') ? Number(raw) : raw;
    if (action === 'bills') return out(await sim.bills(tab));
    if (action === 'fill') {
      const bill = arg('bill');
      return out(await sim.fillBills(tab, bill ? [bill] : null));
    }
    if (action === 'declare') return out(await sim.declare(tab));
    if (action === 'score') return out(await sim.submitScore(tab));
    out({ hint: 'trial open <名称> | trial bills <tab> | trial fill <tab> | trial declare <tab> | trial score <tab>' });
  },

  async finance() {
    const action = pos(1);
    const selector = pos(2);
    if (action === 'status') return out(await financial.status(selector));
    if (action === 'bills') return out(await financial.bills(selector, arg('period')));
    out({ hint: 'finance status <courseId|taskId> | finance bills <courseId|taskId> --period=YYYYMM' });
  },

  async ctl() {
    const sel = pos(1);
    const tab = sel;
    const action = pos(2);
    return browser.withContext(async (ctx) => {
      if (sel === 'list') {
        return out({
          pages: ctx.pages().map((p, i) => ({ i, url: safeUrl(p.url()).slice(0, 120), match: (p.url().match(/taskId=\d+/) || [''])[0] })),
        });
      }
      const page = /^\d+$/.test(sel || '')
        ? ctx.pages()[Number(sel)]
        : ctx.pages().find((p) => p.url().includes(sel));
      if (!page) throw new Error('找不到标签页：' + sel + '（ctl list 查看）');
      if (action === 'list') {
        return out({
          pages: ctx.pages().map((p, i) => ({ i, url: safeUrl(p.url()), match: (p.url().match(/taskId=\d+/) || [''])[0] })),
        });
      }
      if (action === 'text') {
        const t = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
        return out({ tab, url: safeUrl(page.url()), text: t.slice(0, Number(arg('len', '2000'))) });
      }
      if (action === 'shot') {
        await page.bringToFront();
        await page.screenshot({ path: arg('file', 'shot.png'), timeout: 60000 });
        return out({ tab, file: arg('file', 'shot.png'), url: safeUrl(page.url()) });
      }
      if (action === 'eval') {
        const code = pos(3);
        const frameIdx = arg('frame');
        const root = frameIdx !== undefined ? page.frames()[Number(frameIdx)] : page;
        const v = await browser.evalInFrame(root, code);
        return out({ tab, result: v });
      }
      if (action === 'click') {
        const txt = pos(3);
        let n = 0;
        for (const f of page.frames()) {
          try {
            n += await f.evaluate((t) => {
              const els = [...document.querySelectorAll('a,button,span,li,div')].filter(
                (e) => e.innerText.trim() === t && e.offsetParent !== null
              );
              els.forEach((e) => e.click());
              return els.length;
            }, txt);
          } catch {}
        }
        await page.waitForTimeout(Number(arg('wait', '2500')));
        return out({ tab, clicked: n, url: safeUrl(page.url()) });
      }
      if (action === 'frames') {
        return out({ tab, frames: page.frames().map((f, i) => ({ i, url: safeUrl(f.url()) })) });
      }
      out({ hint: 'ctl <tab> text|shot|eval|click|frames' });
    });
  },

  async sim() {
    const action = pos(1);
    const path = pos(2);
    if (action === 'get') return out(await sim.simFetch(path));
    if (action === 'post') return out(await sim.simFetch(path, { raw: pos(3) || '' }));
    out({ hint: 'sim get <path> | sim post <path> "a=1&b=2"' });
  },
};

(async () => {
  const cmd = pos(0);
  const fn = cmds[cmd];
  if (!fn) {
    out({ commands: Object.keys(cmds), usage: 'node cli.js <command> [args]' });
    return;
  }
  try {
    await fn();
  } catch (e) {
    out({ error: redactString(e.message), command: cmd });
    process.exitCode = 1;
  }
  // browser start 需要父进程常驻以保住子进程，此时不要退出
  if (process.env.KEEPALIVE === '1') {
    setInterval(() => {}, 1 << 30);
    return;
  }
  // playwright 连接会挂住事件循环，显式退出
  setTimeout(() => process.exit(process.exitCode || 0), 50);
})();
