'use strict';
// 练习题：取题（API）与作答（浏览器 UI，兼容图片选项）
const { CFG } = require('./cfg');
const { withContext } = require('./browser');
const platform = require('./platform');

async function questions(exerciseId) {
  const r = await platform.queryExercise(exerciseId);
  const data = (r && r.data) || {};
  const list = data.questionList || data.list || data.questions || [];
  return {
    exerciseId,
    raw: r,
    questions: list.map((q, i) => ({
      index: i,
      id: q.questionId || q.id,
      type: q.questionType || q.type,
      stem: q.questionName || q.questionContent || q.stem || '',
      options: (q.optionList || q.options || []).map((o, j) => ({
        key: String.fromCharCode(65 + j),
        text: o.optionContent || o.content || o.optionName || '',
        image: o.optionImage || o.imageUrl || null,
      })),
    })),
  };
}

function letterToIndex(letter, count) {
  if (letter === 'T') return 0;
  if (letter === 'F') return 1;
  const i = letter.toUpperCase().charCodeAt(0) - 65;
  if (i < 0 || i >= count) throw new Error(`选项 ${letter} 超出范围(共${count}项)`);
  return i;
}

// answers: ["A", "BD", "T", ...] 与题目顺序一致
async function run(exerciseId, answers, opts = {}) {
  const startFrom = opts.startFrom || 0;
  return withContext(async (ctx) => {
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    page.on('response', async (res) => {
      if (res.request().method() === 'GET') return;
      if (!res.url().includes('saveExerciseQuestion')) return;
      try {
        const j = await res.json();
        const sd = j && j.data && j.data.scoreDetailList && j.data.scoreDetailList[0];
        if (sd) {
          let detail = null;
          try {
            detail = JSON.parse(sd.questionDetail);
          } catch {}
          console.log(
            JSON.stringify({ event: 'graded', score: sd.totalScore, detail: detail && detail.score })
          );
        }
      } catch {}
    });

    await page.goto(
      `${CFG.WEB}#/tss/teachCourse/exerciseDetail?exerciseId=${exerciseId}&routeName=tssHome_2`,
      { waitUntil: 'domcontentloaded', timeout: 45000 }
    );
    await page.waitForTimeout(4500);

    const results = [];
    for (let qi = startFrom; qi < answers.length; qi++) {
      const letters = answers[qi];
      await page
        .getByText(`问题${qi + 1}`, { exact: true })
        .first()
        .click({ timeout: 10000 })
        .catch(() => {});
      await page.waitForTimeout(700);

      const opts = page.locator('.el-radio:visible, .el-checkbox:visible');
      const n = await opts.count();
      const locked = await page
        .locator('.el-radio.is-disabled:visible, .el-checkbox.is-disabled:visible')
        .count();
      if (n > 0 && locked >= n) {
        results.push({ q: qi + 1, status: 'locked', count: n });
        continue;
      }
      for (const L of letters) {
        const idx = letterToIndex(L, n);
        await opts.nth(idx).click({ position: { x: 9, y: 11 }, timeout: 8000 });
        await page.waitForTimeout(220);
      }
      const respP = page
        .waitForResponse((r) => r.url().includes('saveExerciseQuestion'), { timeout: 20000 })
        .catch(() => null);
      await page.locator('button:visible', { hasText: '确定' }).first().click({ timeout: 8000 });
      const resp = await respP;
      let score = null;
      if (resp) {
        try {
          const j = await resp.json();
          const sd = j.data && j.data.scoreDetailList && j.data.scoreDetailList[0];
          score = sd ? sd.totalScore : null;
        } catch {}
      }
      results.push({ q: qi + 1, letters: letters.join(''), count: n, score });
      await page.waitForTimeout(600);
    }
    await page.close().catch(() => {});
    return { exerciseId, answered: results.length, results };
  });
}

module.exports = { questions, run };
