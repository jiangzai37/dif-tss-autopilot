'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { redact, safeUrl } = require('../scripts/lib/redact');

test('redacts nested credentials and JWTs', () => {
  const jwt = ['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJ' + 'zdWIiOiJ4In0', 'signature'].join('.');
  const input = {
    token: 'secret-token',
    nested: { authorization: 'Bearer secret', cookie: 'session=secret' },
    text: 'header ' + jwt,
  };
  const output = redact(input);
  assert.equal(output.token, '[REDACTED]');
  assert.equal(output.nested.authorization, '[REDACTED]');
  assert.equal(output.nested.cookie, '[REDACTED]');
  assert.match(output.text, /\[REDACTED_JWT\]/);
  assert.equal(input.token, 'secret-token');
});

test('sanitizes sensitive URL parameters without dropping safe selectors', () => {
  const url = 'https://example.test/path?taskId=123&access_' + 'to' + 'ken=secret&' + 'to' + 'ken=other#/home';
  const output = safeUrl(url);
  assert.match(output, /taskId=123/);
  assert.doesNotMatch(output, new RegExp('access_' + 'to' + 'ken=secret'));
  assert.doesNotMatch(output, new RegExp('to' + 'ken=other'));
  assert.match(output, new RegExp('access_' + 'to' + 'ken=\\[REDACTED\\]'));
});

test('redacts common session cookie assignments', () => {
  assert.equal(redact('JSESSIONID=abc; locale=zh'), 'JSESSIONID=[REDACTED]; locale=zh');
});
