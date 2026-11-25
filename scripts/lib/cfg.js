'use strict';
// 全局配置：平台地址、CDP 端口、数据目录
const os = require('os');
const path = require('path');
const fs = require('fs');

const CFG = {
  BASE: process.env.TSS_BASE || 'http://192.168.54.89:9375',
  WEB: process.env.TSS_WEB || 'http://192.168.54.89:9350/cca/tss/',
  CDP: process.env.TSS_CDP || 'http://127.0.0.1:9333',
  EDGE:
    process.env.TSS_EDGE ||
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  DATA: process.env.TSS_DATA || path.join(os.homedir(), '.tss-autopilot'),
  COURSE_ID: process.env.TSS_COURSE_ID || 'tss',
  TEA_CLASS_ID: process.env.TSS_TEA_CLASS_ID || '',
  USER_ID: process.env.TSS_USER_ID || '',
};

CFG.tokenFile = path.join(CFG.DATA, 'token.json');
CFG.cookieFile = path.join(CFG.DATA, 'cookies.txt');
CFG.trialsFile = path.join(CFG.DATA, 'trials.json');

function ensureDataDir() {
  fs.mkdirSync(CFG.DATA, { recursive: true });
}

function loadToken() {
  if (process.env.TSS_TOKEN) return process.env.TSS_TOKEN;
  try {
    return JSON.parse(fs.readFileSync(CFG.tokenFile, 'utf8')).token;
  } catch {
    return null;
  }
}

function saveToken(token) {
  ensureDataDir();
  fs.writeFileSync(CFG.tokenFile, JSON.stringify({ token }, null, 1), { encoding: 'utf8', mode: 0o600 });
  return CFG.tokenFile;
}

function loadCookies() {
  try {
    return fs.readFileSync(CFG.cookieFile, 'utf8');
  } catch {
    return '';
  }
}

function saveCookies(cookieStr) {
  ensureDataDir();
  fs.writeFileSync(CFG.cookieFile, cookieStr, { encoding: 'utf8', mode: 0o600 });
}

module.exports = { CFG, ensureDataDir, loadToken, saveToken, loadCookies, saveCookies };
