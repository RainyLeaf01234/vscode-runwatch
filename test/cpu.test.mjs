import test from 'node:test';
import assert from 'node:assert/strict';
import cpu from '../dist/cpu.js';

const T = 1700000000;
const T_MS = T * 1000;

function makeRaw(overrides = {}) {
  return JSON.stringify({
    ppid: 4321,
    pid: 999,
    exitCode: 0,
    cpuMs: 2.5,
    wallMs: 2910.0,
    startTs: T + 0.1,
    ts: T + 0.5,
    ...overrides,
  });
}

const START_MS = T_MS + 100;
const END_MS = T_MS + 500;

test('cpu: 导出时间窗常量', () => {
  assert.equal(cpu.START_SLACK_MS, 100);
  assert.equal(cpu.TIME_SLACK_MS, 500);
});

test('readCpuResult: 新鲜且 pid 匹配时返回 CPU 结果', () => {
  assert.deepEqual(cpu.readCpuResult(makeRaw(), 4321, START_MS, END_MS), {
    cpuMs: 2.5,
    wallMs: 2910,
  });
});

test('readCpuResult: 过期结果丢弃', () => {
  assert.equal(cpu.readCpuResult(makeRaw(), 4321, T_MS + 5000, T_MS + 6000), undefined);
});

test('readCpuResult: ppid 不匹配丢弃', () => {
  assert.equal(cpu.readCpuResult(makeRaw(), 4322, START_MS, END_MS), undefined);
});

test('readCpuResult: ppid 不匹配但 ancestors 含 shell pid 时接受（包装器场景）', () => {
  assert.deepEqual(
    cpu.readCpuResult(makeRaw({ ppid: 500, ancestors: [500, 4321, 1] }), 4321, START_MS, END_MS),
    { cpuMs: 2.5, wallMs: 2910 }
  );
});

test('readCpuResult: ancestors 不含 shell pid 或格式不对时丢弃', () => {
  assert.equal(
    cpu.readCpuResult(makeRaw({ ppid: 500, ancestors: [500, 4322] }), 4321, START_MS, END_MS),
    undefined
  );
  assert.equal(
    cpu.readCpuResult(makeRaw({ ppid: 500, ancestors: '4321' }), 4321, START_MS, END_MS),
    undefined
  );
  assert.equal(
    cpu.readCpuResult(makeRaw({ ppid: 500, ancestors: { 4321: true } }), 4321, START_MS, END_MS),
    undefined
  );
  assert.equal(cpu.readCpuResult(makeRaw({ ppid: 500 }), 4321, START_MS, END_MS), undefined);
});

test('readCpuResult: 缺 startTs 一律拒绝', () => {
  assert.equal(cpu.readCpuResult(makeRaw({ startTs: undefined }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ startTs: null }), 4321, START_MS, END_MS), undefined);
  assert.equal(
    cpu.readCpuResult(makeRaw({ startTs: String(T) }), 4321, START_MS, END_MS),
    undefined
  );
});

test('readCpuResult: startTs/ts 非有限或负值拒绝', () => {
  const infStart = makeRaw().replace(`"startTs":${T + 0.1}`, '"startTs":1e999');
  const infTs = makeRaw().replace(`"ts":${T + 0.5}`, '"ts":1e999');
  assert.notEqual(infStart, makeRaw());
  assert.notEqual(infTs, makeRaw());
  assert.equal(cpu.readCpuResult(infStart, 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(infTs, 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ startTs: -1 }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ ts: -1 }), 4321, START_MS, END_MS), undefined);
});

test('readCpuResult: startTs 早于窗口拒绝（后台 rt 晚写出的结果）', () => {
  // 命令 2 在 T+1.0s ~ T+1.3s 运行；后台 rt 在 T 启动、T+1.2s 才写结果
  const lateBackground = makeRaw({ startTs: T, ts: T + 1.2 });
  assert.equal(
    cpu.readCpuResult(lateBackground, 4321, T_MS + 1000, T_MS + 1300),
    undefined
  );
  // 时间窗本身对 ts 是宽松的，只有 startTs 窗口会拒绝它
  assert.ok(T + 1.2 <= (T_MS + 1300 + 500) / 1000);
  assert.ok(T < (T_MS + 1000 - 100) / 1000);
});

test('readCpuResult: startTs 晚于窗口拒绝', () => {
  // 只有 startTs 超出 endMs + START_SLACK_MS，ts 仍在窗口内
  const raw = makeRaw({ startTs: T + 3.0, ts: T + 3.1 });
  assert.equal(cpu.readCpuResult(raw, 4321, T_MS, T_MS + 2700), undefined);
});

test('readCpuResult: ts 晚于窗口拒绝', () => {
  const raw = makeRaw({ startTs: T + 0.4, ts: T + 2.0 });
  assert.equal(cpu.readCpuResult(raw, 4321, T_MS, T_MS + 500), undefined);
});

test('readCpuResult: ts 早于窗口拒绝', () => {
  const raw = makeRaw({ startTs: T + 1.0, ts: T });
  assert.equal(cpu.readCpuResult(raw, 4321, T_MS + 600, T_MS + 2000), undefined);
});

test('readCpuResult: 时间窗边界', () => {
  // startTsMs == startMs - START_SLACK_MS 且 tsMs == endMs + TIME_SLACK_MS 时接受
  assert.deepEqual(
    cpu.readCpuResult(makeRaw({ startTs: T, ts: T + 1.0 }), 4321, START_MS, END_MS),
    { cpuMs: 2.5, wallMs: 2910 }
  );
  assert.equal(
    cpu.readCpuResult(makeRaw({ startTs: T - 0.001, ts: T + 1.0 }), 4321, START_MS, END_MS),
    undefined
  );
  assert.equal(
    cpu.readCpuResult(makeRaw({ startTs: T, ts: T + 1.001 }), 4321, START_MS, END_MS),
    undefined
  );
  // startTsMs == endMs + START_SLACK_MS 接受
  assert.deepEqual(
    cpu.readCpuResult(
      makeRaw({ startTs: T + 0.6, ts: T + 0.6 }),
      4321,
      START_MS,
      END_MS
    ),
    { cpuMs: 2.5, wallMs: 2910 }
  );
});

test('readCpuResult: 坏 JSON 或字段非法丢弃', () => {
  assert.equal(cpu.readCpuResult('not json', 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ cpuMs: 'x' }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ cpuMs: -1 }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ ts: undefined }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ wallMs: 'x' }), 4321, START_MS, END_MS), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ wallMs: -1 }), 4321, START_MS, END_MS), undefined);
});
