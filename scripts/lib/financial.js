'use strict';

const { withContext } = require('./browser');
const { redact } = require('./redact');

function cents(value) {
  const n = Number(String(value ?? '0').replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function money(value) {
  return (value / 100).toFixed(2);
}

function analyzeVouchers(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = String(row.voucherSeq ?? '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const vouchers = [...groups.entries()].map(([seq, lines]) => {
    const debit = lines.reduce((sum, row) => sum + cents(row.debit), 0);
    const credit = lines.reduce((sum, row) => sum + cents(row.lend), 0);
    return {
      seq: Number(seq),
      lines: lines.length,
      debit: money(debit),
      credit: money(credit),
      balanced: debit === credit,
      audited: lines.every((row) => row.statusSh === 1 || row.statusSh === '1'),
      posted: lines.every((row) => row.statusGz === 1 || row.statusGz === '1'),
    };
  });
  vouchers.sort((a, b) => a.seq - b.seq);
  return {
    total: vouchers.length,
    balanced: vouchers.filter((v) => v.balanced).length,
    audited: vouchers.filter((v) => v.audited).length,
    posted: vouchers.filter((v) => v.posted).length,
    unbalanced: vouchers.filter((v) => !v.balanced).map((v) => v.seq),
    vouchers,
  };
}

function analyzeStatements(balanceRows, profitRows) {
  const balanceLast = balanceRows.at(-1) || {};
  const asset = cents(balanceLast.endBalanceLeft);
  const liabilityAndEquity = cents(balanceLast.endBalanceRight);
  const profitRow = profitRows.find((row) => String(row.item || '').includes('净利润')) || {};
  return {
    balanceSheet: {
      rows: balanceRows.length,
      assets: money(asset),
      liabilitiesAndEquity: money(liabilityAndEquity),
      balanced: balanceRows.length > 0 && asset === liabilityAndEquity,
    },
    profitStatement: {
      rows: profitRows.length,
      currentNetProfit: profitRow.currentOccurrenceAmount || null,
      yearNetProfit: profitRow.yearTotalAmount || null,
      generated: profitRows.length > 0,
    },
  };
}

function findPage(ctx, selector) {
  const pages = ctx.pages().filter((page) => page.frames().some((frame) => frame.url().includes('courseCertApi/courseDsh')));
  if (!selector) {
    if (pages.length !== 1) throw new Error('请用课程 ID 或任务 ID 指定财务共享页面');
    return pages[0];
  }
  const matches = pages.filter((page) => {
    if (page.url().includes(String(selector))) return true;
    return page.frames().some((frame) => frame.url().includes(String(selector)));
  });
  if (!matches.length) throw new Error('找不到指定财务共享页面');
  if (matches.length > 1) throw new Error('匹配到多个页面，请使用更精确的课程 ID 或任务 ID');
  return matches[0];
}

function mainFrame(page) {
  const frame = page.frames().find((item) => item.url().includes('courseCertApi/courseDsh'));
  if (!frame) throw new Error('找不到财务共享主框架');
  return frame;
}

async function fetchJson(frame, path) {
  const absolute = path.startsWith('/') ? path : '/nin_fssc_course/' + path;
  const result = await frame.evaluate(
    `fetch(${JSON.stringify(absolute)}).then(r=>r.text()).then(t=>{try{return JSON.stringify(JSON.parse(t))}catch{return JSON.stringify({code:0,msg:'非 JSON 响应',raw:t.slice(0,200)})}})`
  );
  return JSON.parse(result);
}

function rowsFrom(response) {
  if (Array.isArray(response?.data)) return response.data;
  if (Array.isArray(response?.data?.rows)) return response.data.rows;
  if (Array.isArray(response?.data?.list)) return response.data.list;
  return [];
}

async function readVouchers(frame) {
  const response = await fetchJson(frame, 'dshVoucher/searchVoucher?kjkmCode=&pzhFrom=1&pzhTo=999');
  if (response.code !== 200 && response.code !== '200') {
    throw new Error('凭证查询失败：' + (response.msg || response.code));
  }
  return analyzeVouchers(rowsFrom(response));
}

async function readBills(frame, period) {
  const response = await fetchJson(
    frame,
    'fsscBill/getBillListForStageUpload?createTime=' + encodeURIComponent(period) + '&billClass='
  );
  if (response.code !== 200 && response.code !== '200') {
    throw new Error('影像查询失败：' + (response.msg || response.code));
  }
  const bills = rowsFrom(response).map((bill) => ({
    billId: String(bill.billId),
    name: bill.billName || bill.billTitle || null,
    type: bill.billType || null,
    classified: !!(bill.bizType || bill.billType),
  }));
  return { period, total: bills.length, bills };
}

async function readLedger(page) {
  for (const frame of page.frames()) {
    try {
      const value = await frame.evaluate(
        `(()=>{const a=document.querySelector('a[name=doPost]');return a?a.getAttribute('data-ledgerinfoid'):null})()`
      );
      if (value) return { ledgerInfoId: String(value) };
    } catch {}
  }
  return { ledgerInfoId: null };
}

async function readReportIds(page) {
  const ids = {};
  for (const target of ['assetLiabilityReport', 'profitReport']) {
    const frame = page.frames().find((item) => item.url().includes('start=' + target));
    if (!frame) continue;
    try {
      ids[target] = await frame.evaluate(
        `(()=>{const a=document.querySelector('a[name=viewReport],a[name=genReport]');return a?a.getAttribute('data-report-id'):null})()`
      );
    } catch {}
  }
  return ids;
}

async function status(selector) {
  return withContext(async (ctx) => {
    const page = findPage(ctx, selector);
    const frame = mainFrame(page);
    const [vouchers, ledger, reportIds] = await Promise.all([
      readVouchers(frame),
      readLedger(page),
      readReportIds(page),
    ]);
    let statements = null;
    if (reportIds.assetLiabilityReport && reportIds.profitReport) {
      const [balance, profit] = await Promise.all([
        fetchJson(frame, 'dshReport/assetLiabilityView?reportId=' + encodeURIComponent(reportIds.assetLiabilityReport)),
        fetchJson(frame, 'dshReport/profitView?reportId=' + encodeURIComponent(reportIds.profitReport)),
      ]);
      if (balance.code === 200 && profit.code === 200) {
        statements = analyzeStatements(rowsFrom(balance), rowsFrom(profit));
      }
    }
    return redact({ vouchers, ledger, reports: reportIds, statements });
  });
}

async function bills(selector, period) {
  if (!/^\d{6}$/.test(period || '')) throw new Error('期间格式应为 YYYYMM，例如 202303');
  return withContext(async (ctx) => redact(await readBills(mainFrame(findPage(ctx, selector)), period)));
}

module.exports = { analyzeVouchers, analyzeStatements, status, bills };
