import test from 'node:test';
import assert from 'node:assert/strict';
import cpu from '../dist/cpu.js';

function makeRaw(overrides = {}) {
  return JSON.stringify({
    ppid: 4321,
    pid: 999,
    exitCode: 0,
    cpuMs: 2.5,
    wallMs: 2910.0,
    ts: 1700000000.0,
    ...overrides,
  });
}

test('readCpuResult: 新鲜且 pid 匹配时返回 CPU 结果', () => {
  const t = 1700000000 * 1000;
  assert.deepEqual(cpu.readCpuResult(makeRaw(), 4321, t - 50, t + 60), {
    cpuMs: 2.5,
    wallMs: 2910,
  });
});

test('readCpuResult: 过期结果丢弃', () => {
  const t = 1700000000 * 1000;
  assert.equal(cpu.readCpuResult(makeRaw(), 4321, t + 5000, t + 6000), undefined);
});

test('readCpuResult: ppid 不匹配丢弃', () => {
  const t = 1700000000 * 1000;
  assert.equal(cpu.readCpuResult(makeRaw(), 4322, t - 50, t + 50), undefined);
});

test('readCpuResult: 坏 JSON 或字段非法丢弃', () => {
  const t = 1700000000 * 1000;
  assert.equal(cpu.readCpuResult('not json', 4321, t - 50, t + 50), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ cpuMs: 'x' }), 4321, t - 50, t + 50), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ cpuMs: -1 }), 4321, t - 50, t + 50), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ ts: undefined }), 4321, t - 50, t + 50), undefined);
  assert.equal(cpu.readCpuResult(makeRaw({ wallMs: 'x' }), 4321, t - 50, t + 50), undefined);
});
