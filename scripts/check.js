'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const ignoredDirs = new Set(['node_modules', '.git', '.tss-autopilot']);
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoredDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
}

walk(root);
const errors = [];
const skillPath = path.join(root, 'SKILL.md');
if (!fs.existsSync(skillPath)) {
  errors.push('缺少 SKILL.md');
} else {
  const skill = fs.readFileSync(skillPath, 'utf8');
  const frontmatter = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter) errors.push('SKILL.md 缺少 YAML frontmatter');
  else {
    const name = frontmatter[1].match(/^name:\s*([a-z0-9-]+)\s*$/m);
    const description = frontmatter[1].match(/^description:\s*(.+)\s*$/m);
    if (!name || name[1] !== path.basename(root)) errors.push('Skill 名称与目录名不一致');
    if (!description || description[1].length > 1024) errors.push('description 缺失或超过 1024 字符');
  }
  if (skill.split(/\r?\n/).length >= 500) errors.push('SKILL.md 正文过长');
}

const suspicious = [
  [/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, '疑似 JWT'],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, '私钥'],
  [/\b\d{18,}\b/, '疑似真实平台对象 ID'],
  [/(?:access_token|token|authorization)=[^<\s[\]"'`]+/i, '未脱敏 URL 凭证'],
];

for (const file of files) {
  if (file.endsWith('.js')) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) errors.push(path.relative(root, file) + ': ' + result.stderr.trim());
  }
  if (!/\.(?:js|json|md|example|ignore)$/.test(file) && path.basename(file) !== '.env.example') continue;
  const text = fs.readFileSync(file, 'utf8');
  if (/\bTODO:/.test(text)) errors.push(path.relative(root, file) + ': 含未完成 TODO');
  for (const [pattern, label] of suspicious) {
    if (pattern.test(text)) errors.push(path.relative(root, file) + ': ' + label);
  }
}

if (errors.length) {
  console.error(JSON.stringify({ ok: false, errors }, null, 2));
  process.exitCode = 1;
} else {
  console.log(JSON.stringify({ ok: true, files: files.length, checked: files.filter((f) => f.endsWith('.js')).length }, null, 2));
}
