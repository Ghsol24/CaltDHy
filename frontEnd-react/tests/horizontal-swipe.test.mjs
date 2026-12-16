import test from 'node:test';
import assert from 'node:assert/strict';
import { swipeAxis, swipeOffset, swipeOutcome } from '../src/hooks/useHorizontalSwipe.js';

const both = { canPrev: true, canNext: true };

test('a drag is sideways only when it clearly is; otherwise the page keeps scrolling', () => {
  assert.equal(swipeAxis(6, 4), null);
  assert.equal(swipeAxis(-14, 5), 'x');
  assert.equal(swipeAxis(9, 30), 'y');
  assert.equal(swipeAxis(12, 12), 'y', 'a perfect diagonal belongs to the page');
});

test('letting go moves one step after a long drag or a quick flick, and stays put otherwise', () => {
  assert.equal(swipeOutcome({ dx: -60, ms: 900, ...both }), 1);
  assert.equal(swipeOutcome({ dx: 60, ms: 900, ...both }), -1);
  assert.equal(swipeOutcome({ dx: -24, ms: 40, ...both }), 1, 'flick');
  assert.equal(swipeOutcome({ dx: -24, ms: 400, ...both }), 0, 'slow and short');
  assert.equal(swipeOutcome({ dx: 12, ms: 5, ...both }), 0, 'a fast twitch is not a flick');
});

test('the first and last week hold: the chart gives a little and goes nowhere', () => {
  assert.equal(swipeOutcome({ dx: 200, ms: 100, canPrev: false, canNext: true }), 0);
  assert.equal(swipeOutcome({ dx: -200, ms: 100, canPrev: true, canNext: false }), 0);
  assert.equal(swipeOffset(-80, both), -80);
  assert.equal(swipeOffset(80, { canPrev: false, canNext: true }), 20);
  assert.equal(swipeOffset(-400, { canPrev: true, canNext: false }), -32);
});
