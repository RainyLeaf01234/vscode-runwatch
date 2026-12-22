import test from 'node:test';
import assert from 'node:assert/strict';
import timerMod from '../dist/timer.js';

const { RunTimer } = timerMod;

test('end 返回 start 到 end 的耗时', () => {
  let t = 100;
  const timer = new RunTimer(() => t);
  const exec = {};
  timer.start(exec);
  t = 142.5;
  assert.equal(timer.end(exec), 42.5);
});

test('未 start 的 execution 返回 undefined', () => {
  const timer = new RunTimer(() => 0);
  assert.equal(timer.end({}), undefined);
});

test('同一个 execution 重复 end 只返回一次', () => {
  let t = 0;
  const timer = new RunTimer(() => t);
  const exec = {};
  timer.start(exec);
  t = 10;
  assert.equal(timer.end(exec), 10);
  t = 20;
  assert.equal(timer.end(exec), undefined);
});

test('并发执行的多个 execution 互不干扰', () => {
  let t = 0;
  const timer = new RunTimer(() => t);
  const a = {};
  const b = {};
  timer.start(a);
  t = 5;
  timer.start(b);
  t = 8;
  assert.equal(timer.end(a), 8);
  t = 20;
  assert.equal(timer.end(b), 15);
});

test('默认时钟使用高精度计时器', () => {
  const timer = new RunTimer();
  const exec = {};
  timer.start(exec);
  const busyStart = performance.now();
  while (performance.now() - busyStart < 20) {
    // 忙等 20ms
  }
  const elapsed = timer.end(exec);
  assert.equal(typeof elapsed, 'number');
  assert.ok(elapsed >= 15, `elapsed too small: ${elapsed}`);
});
