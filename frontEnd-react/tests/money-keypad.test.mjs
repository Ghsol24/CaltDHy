import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_MONEY_DIGITS, applyKey, evaluate, expressionFromValue, formatExpression, hasOperator,
} from '../src/components/ui/money-keypad/moneyKeypadModel.js';
import {
  dropTransactionDraft, keepTransactionDraft, takeTransactionDraft,
} from '../src/features/transactions/transactionDraft.js';

const press = (keys, start = '') => keys.reduce((expr, key) => applyKey(expr, key), start);

test('digits and 000 build the amount, with no leading zero', () => {
  assert.equal(press(['3', '5', '000']), '35000');
  assert.equal(press(['0']), '');
  assert.equal(press(['000']), '');
  assert.equal(press(['000', '5', '0']), '50');
  // Sau toán tử, toán hạng mới cũng không bắt đầu bằng 0.
  assert.equal(press(['5', '+', '0', '000']), '5+');
});

test('each operand stops at 15 digits and 000 fills only the room left', () => {
  const fourteen = '9'.repeat(14);
  assert.equal(applyKey(fourteen, '000'), `${fourteen}0`);
  const full = '9'.repeat(MAX_MONEY_DIGITS);
  assert.equal(applyKey(full, '1'), full);
  assert.equal(applyKey(full, '000'), full);
  // Toán hạng sau có giới hạn riêng.
  assert.equal(applyKey(`${full}+`, '1'), `${full}+1`);
});

test('operators: ignored when empty, a second one replaces the first', () => {
  assert.equal(press(['+']), '');
  assert.equal(press(['-']), '');
  assert.equal(press(['3', '+']), '3+');
  assert.equal(press(['3', '+', '-']), '3-');
  assert.equal(hasOperator('3+'), true);
  assert.equal(hasOperator('35000'), false);
});

test('backspace removes the last character, operators included', () => {
  assert.equal(press(['3', '5', '+', '2', 'back']), '35+');
  assert.equal(press(['3', '5', '+', 'back']), '35');
  assert.equal(press(['back']), '');
  assert.equal(press(['3', 'clear']), '');
});

test('evaluate adds and subtracts, ignores a trailing operator, and flags bad results', () => {
  assert.deepEqual(evaluate('35000+20000'), { value: 55000, error: null });
  assert.deepEqual(evaluate('35000+'), { value: 35000, error: null });
  assert.deepEqual(evaluate('100000-30000+5000'), { value: 75000, error: null });
  assert.deepEqual(evaluate(''), { value: null, error: null });
  assert.deepEqual(evaluate('20000-20000'), { value: null, error: 'nonPositive' });
  assert.deepEqual(evaluate('5000-20000'), { value: null, error: 'nonPositive' });
  const full = '9'.repeat(MAX_MONEY_DIGITS);
  assert.deepEqual(evaluate(`${full}+1`), { value: null, error: 'tooLarge' });
  assert.equal(evaluate(full).value, Number(full));
});

test('= settles the expression, and leaves invalid ones alone', () => {
  assert.equal(press(['3', '5', '000', '+', '2', '0', '000', '=']), '55000');
  assert.equal(applyKey('35000', '='), '35000');
  assert.equal(applyKey('5000-20000', '='), '5000-20000');
});

test('form values turn into a digits-only expression', () => {
  assert.equal(expressionFromValue('35.000'), '35000');
  assert.equal(expressionFromValue('35,000'), '35000');
  assert.equal(expressionFromValue(35000), '35000');
  assert.equal(expressionFromValue('000'), '');
  assert.equal(expressionFromValue(''), '');
  assert.equal(expressionFromValue(null), '');
  assert.equal(expressionFromValue('1'.repeat(20)).length, MAX_MONEY_DIGITS);
});

test('expressions follow the language separators and use a real minus sign', () => {
  assert.equal(formatExpression('35000+20000', { locale: 'vi' }), '35.000 + 20.000');
  assert.equal(formatExpression('35000+20000', { locale: 'en' }), '35,000 + 20,000');
  assert.equal(formatExpression('100000-5000', { locale: 'vi' }), '100.000 − 5.000');
  assert.equal(formatExpression('35000+', { locale: 'vi' }), '35.000 + ');
  assert.equal(formatExpression('', { locale: 'vi' }), '');
});

test('a half-typed entry comes back once, only to the account that typed it, and never touches storage', () => {
  const writes = [];
  const spy = { getItem: () => null, setItem: (...args) => writes.push(args), removeItem: () => {} };
  const before = { local: globalThis.localStorage, session: globalThis.sessionStorage };
  globalThis.localStorage = spy;
  globalThis.sessionStorage = spy;
  try {
    const fields = { type: 'expense', amount: '50000', category: 'Coffee', desc: '' };
    keepTransactionDraft('user-a', fields);
    // Phiên vừa mất: chưa biết chủ thì không được đè lên bản đang giữ.
    keepTransactionDraft(undefined, { amount: '', desc: '' });
    assert.deepEqual(takeTransactionDraft('user-a'), fields);
    assert.equal(takeTransactionDraft('user-a'), null);

    keepTransactionDraft('user-a', fields);
    assert.equal(takeTransactionDraft('user-b'), null);
    assert.equal(takeTransactionDraft('user-a'), null, 'another account signing in discards it');

    keepTransactionDraft('user-a', fields);
    dropTransactionDraft();
    assert.equal(takeTransactionDraft('user-a'), null);

    keepTransactionDraft('user-a', fields);
    keepTransactionDraft('user-a', { type: 'expense', amount: '', desc: '  ' });
    assert.equal(takeTransactionDraft('user-a'), null, 'an emptied form leaves nothing behind');
    assert.deepEqual(writes, []);
  } finally {
    globalThis.localStorage = before.local;
    globalThis.sessionStorage = before.session;
  }
});
