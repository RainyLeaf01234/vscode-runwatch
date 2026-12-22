import test from 'node:test';
import assert from 'node:assert/strict';
import fmt from '../dist/format.js';

test('formatDuration: 整数毫秒原样输出', () => {
  assert.equal(fmt.formatDuration(42), '42 ms');
});

test('formatDuration: 0 毫秒输出 0 ms', () => {
  assert.equal(fmt.formatDuration(0), '0 ms');
});

test('formatDuration: 四舍五入到毫秒', () => {
  assert.equal(fmt.formatDuration(42.4), '42 ms');
  assert.equal(fmt.formatDuration(42.6), '43 ms');
});

test('formatDuration: 负值按 0 处理', () => {
  assert.equal(fmt.formatDuration(-0.3), '0 ms');
});

test('formatStatusText: 成功退出用 watch 图标', () => {
  assert.equal(fmt.formatStatusText(42, 0), '$(watch) 42 ms');
});

test('formatStatusText: 无退出码用 watch 图标', () => {
  assert.equal(fmt.formatStatusText(42, undefined), '$(watch) 42 ms');
});

test('formatStatusText: 非零退出码用 error 图标', () => {
  assert.equal(fmt.formatStatusText(42, 127), '$(error) 42 ms');
});

test('formatStatusText: 耗时同样四舍五入', () => {
  assert.equal(fmt.formatStatusText(42.6, 0), '$(watch) 43 ms');
});

test('formatTooltip: 完整信息（无 CPU 计时）', () => {
  assert.equal(
    fmt.formatTooltip({ durationMs: 42.4, wallMs: 42.4, command: 'python -u "a.py"', exitCode: 0 }),
    '运行耗时 42 ms\n命令：python -u "a.py"\n退出码：0'
  );
});

test('formatTooltip: 缺省字段省略对应行', () => {
  assert.equal(fmt.formatTooltip({ durationMs: 42, wallMs: 42 }), '运行耗时 42 ms');
  assert.equal(
    fmt.formatTooltip({ durationMs: 42, wallMs: 42, command: 'node a.js' }),
    '运行耗时 42 ms\n命令：node a.js'
  );
  assert.equal(
    fmt.formatTooltip({ durationMs: 42, wallMs: 42, exitCode: 1 }),
    '运行耗时 42 ms\n退出码：1'
  );
});

test('formatTooltip: 有 CPU 计时时同时显示 CPU 与实际耗时', () => {
  assert.equal(
    fmt.formatTooltip({ durationMs: 3.2, wallMs: 2910, cpuMs: 3.2, command: './a', exitCode: 0 }),
    '运行耗时 3 ms（CPU）\n实际耗时：2910 ms\n命令：./a\n退出码：0'
  );
});

test('formatClock: 同一天只显示时分秒', () => {
  const ts = new Date(2026, 11, 22, 15, 52, 3).getTime();
  const now = new Date(2026, 11, 22, 16, 0, 0).getTime();
  assert.equal(fmt.formatClock(ts, now), '15:52:03');
});

test('formatClock: 同一年不同天显示月日和时分秒', () => {
  const ts = new Date(2026, 11, 21, 9, 5, 0).getTime();
  const now = new Date(2026, 11, 22, 16, 0, 0).getTime();
  assert.equal(fmt.formatClock(ts, now), '12-21 09:05:00');
});

test('formatClock: 跨年显示完整日期', () => {
  const ts = new Date(2025, 11, 31, 23, 59, 59).getTime();
  const now = new Date(2026, 0, 1, 0, 0, 1).getTime();
  assert.equal(fmt.formatClock(ts, now), '2025-12-31 23:59:59');
});

test('formatHistoryMeta: CPU 计时附带实际耗时', () => {
  const ts = new Date(2026, 11, 22, 15, 52, 3).getTime();
  const now = new Date(2026, 11, 22, 16, 0, 0).getTime();
  assert.equal(
    fmt.formatHistoryMeta(
      { ts, durationMs: 3.2, wallMs: 2910.4, cpuMs: 3.2, exitCode: 0 },
      now
    ),
    '15:52:03 · CPU · 实际 2910 ms'
  );
});

test('formatHistoryMeta: 无 CPU 时间只显示实际耗时', () => {
  const ts = new Date(2026, 11, 22, 15, 52, 3).getTime();
  const now = new Date(2026, 11, 22, 16, 0, 0).getTime();
  assert.equal(
    fmt.formatHistoryMeta({ ts, durationMs: 42.4, wallMs: 42.4, exitCode: 0 }, now),
    '15:52:03 · 实际 42 ms'
  );
});

test('formatHistoryMeta: 非零退出码追加退出码', () => {
  const ts = new Date(2026, 11, 22, 15, 52, 3).getTime();
  const now = new Date(2026, 11, 22, 16, 0, 0).getTime();
  assert.equal(
    fmt.formatHistoryMeta({ ts, durationMs: 12, wallMs: 12, cpuMs: 12, exitCode: 3 }, now),
    '15:52:03 · CPU · 实际 12 ms · 退出码 3'
  );
});
