'use strict';
// 浏览器控制：基于 CDP 连接本地 Edge（已登录的教学平台）
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');
const { CFG, ensureDataDir, saveCookies } = require('./cfg');

const PROFILE = process.env.TSS_PROFILE || path.join(CFG.DATA, 'profile');

async function connect(retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      const browser = await chromium.connectOverCDP(CFG.CDP, { timeout: 15000 });
      return browser;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw new Error(
    'CDP 连接失败（' +
      CFG.CDP +
      '）。先运行 `cli.js browser start`。原始错误：' +
      lastErr.message
  );
}

async function withContext(fn, retries = 3) {
  const browser = await connect(retries);
  const ctx = browser.contexts()[0];
  return fn(ctx, browser);
}

function launch(extraArgs = [], profileDir) {
  ensureDataDir();
  const prof = profileDir || PROFILE;
  const args = [
    '--remote-debugging-port=' + new URL(CFG.CDP).port,
    '--remote-debugging-address=127.0.0.1',
    '--user-data-dir=' + prof,
    '--no-first-run',
    '--no-default-browser-check',
    '--start-maximized',
    CFG.WEB,
  ].concat(extraArgs);
  const child = spawn(CFG.EDGE, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  // 注意：调用方必须保持本进程存活（后台运行），否则子进程会被一起回收
  return { pid: child.pid, profile: prof, url: CFG.CDP };
}

function stop() {
  const script = `$p='${PROFILE}'; Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*$p*" } | ForEach-Object { taskkill /F /T /PID $_.ProcessId 2>&1 | Out-Null }`;
  try {
    execSync(`powershell -NoProfile -Command "${script}"`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function status() {
  try {
    const r = await fetch(CFG.CDP + '/json/version');
    const j = await r.json();
    return { up: true, browser: j.Browser, profile: PROFILE };
  } catch (e) {
    return { up: false, error: e.message, profile: PROFILE };
  }
}

async function dumpCookies() {
  return withContext(async (ctx) => {
    const cs = await ctx.cookies();
    const allowedHosts = [new URL(CFG.BASE).hostname, new URL(CFG.WEB).hostname];
    const keep = cs.filter((c) => allowedHosts.includes(String(c.domain || '').replace(/^\./, '')));
    if (!keep.length) throw new Error('当前浏览器会话没有目标平台的 Cookie，请先人工登录');
    saveCookies(keep.map((c) => `${c.name}=${c.value}`).join('; '));
    return { count: keep.length, file: CFG.cookieFile };
  });
}

// 统一以 JSON 字符串返回，规避 CDP 序列化 bug：
// 关键点——不要给 evaluate 传对象参数，直接传字符串表达式。
async function evalAny(root, fnBody) {
  const expr = '(function(){"use strict";return (' + fnBody + ');})()';
  const s = await root.evaluate(expr);
  if (typeof s !== 'string') return s === undefined ? null : s;
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

const evalIn = (page, body) => evalAny(page, body);
const evalInFrame = (frame, body) => evalAny(frame, body);

module.exports = {
  PROFILE,
  connect,
  withContext,
  launch,
  stop,
  status,
  dumpCookies,
  evalIn,
  evalInFrame,
};
