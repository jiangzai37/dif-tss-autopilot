'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeVouchers, analyzeStatements } = require('../scripts/lib/financial');

test('groups voucher lines and preserves string identifiers', () => {
  const result = analyzeVouchers([
    { voucherSeq: 1, voucherId: '001', debit: '100.00', lend: '0', statusSh: 1, statusGz: '1' },
    { voucherSeq: 1, voucherId: '001', debit: '0', lend: '100.00', statusSh: 1, statusGz: '1' },
    { voucherSeq: 2, voucherId: '002', debit: '10.00', lend: '9.99', statusSh: 0, statusGz: 0 },
  ]);
  assert.equal(result.total, 2);
  assert.equal(result.balanced, 1);
  assert.equal(result.audited, 1);
  assert.equal(result.posted, 1);
  assert.deepEqual(result.unbalanced, [2]);
});

test('verifies balance sheet equality and extracts net profit', () => {
  const result = analyzeStatements(
    [{ endBalanceLeft: '957355.40', endBalanceRight: '957355.40' }],
    [{ item: '四、净利润', currentOccurrenceAmount: '54253.55', yearTotalAmount: '72721.55' }]
  );
  assert.equal(result.balanceSheet.balanced, true);
  assert.equal(result.profitStatement.currentNetProfit, '54253.55');
  assert.equal(result.profitStatement.yearNetProfit, '72721.55');
});

test('does not treat an empty balance sheet as balanced', () => {
  const result = analyzeStatements([], []);
  assert.equal(result.balanceSheet.balanced, false);
  assert.equal(result.profitStatement.generated, false);
});
