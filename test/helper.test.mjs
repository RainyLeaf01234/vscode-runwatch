import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import helper from '../dist/helper.js';

function withTempDir(fn) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-helper-'));
  try {
    return fn(base);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}

test('resultPath: 拼出 result-<ppid>-<pid>.json', () => {
  assert.equal(
    helper.resultPath('/x/y', 1234, 999),
    path.join('/x/y', 'result-1234-999.json')
  );
});

test('ensureHelper: 部署脚本并设可执行权限', () => {
  withTempDir((base) => {
    const source = path.join(base, 'rt.src');
    fs.writeFileSync(source, '#!/usr/bin/env python3\nprint("v1")\n');
    const dir = path.join(base, 'home');
    helper.ensureHelper(source, dir);
    const target = path.join(dir, 'rt');
    assert.equal(fs.readFileSync(target, 'utf8'), '#!/usr/bin/env python3\nprint("v1")\n');
    if (process.platform !== 'win32') {
      assert.ok((fs.statSync(target).mode & 0o111) !== 0, 'rt 应可执行');
    }
  });
});

test('ensureHelper: 内容变化时覆盖更新', () => {
  withTempDir((base) => {
    const source = path.join(base, 'rt.src');
    const dir = path.join(base, 'home');
    fs.writeFileSync(source, 'v1');
    helper.ensureHelper(source, dir);
    fs.writeFileSync(source, 'v2');
    helper.ensureHelper(source, dir);
    assert.equal(fs.readFileSync(path.join(dir, 'rt'), 'utf8'), 'v2');
  });
});

test('ensureHelper: 源文件不存在时不抛错', () => {
  withTempDir((base) => {
    const dir = path.join(base, 'home');
    helper.ensureHelper(path.join(base, 'missing'), dir);
    assert.equal(fs.existsSync(path.join(dir, 'rt')), false);
  });
});

test('ensureHelper: chmod 失败时仍完成部署', () => {
  withTempDir((base) => {
    const originalChmod = fs.chmodSync;
    try {
      fs.chmodSync = () => {
        throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' });
      };
      const source = path.join(base, 'rt.src');
      fs.writeFileSync(source, '#!/usr/bin/env python3\nprint("win")\n');
      const dir = path.join(base, 'home');
      helper.ensureHelper(source, dir);
      assert.equal(
        fs.readFileSync(path.join(dir, 'rt'), 'utf8'),
        '#!/usr/bin/env python3\nprint("win")\n'
      );
    } finally {
      fs.chmodSync = originalChmod;
    }
  });
});

function writeResult(dir, name, overrides = {}) {
  let content;
  if (typeof overrides === 'string') {
    content = overrides;
  } else {
    const now = Date.now();
    content = JSON.stringify({
      ppid: 1234,
      pid: 999,
      exitCode: 0,
      cpuMs: 2.5,
      wallMs: 10,
      startTs: (now - 50) / 1000,
      ts: now / 1000,
      ...overrides,
    });
  }
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

test('consumeCpuResult: 读取并删除新命名的结果文件', () => {
  withTempDir((base) => {
    const now = Date.now();
    const file = writeResult(base, 'result-1234-999.json');
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), {
      cpuMs: 2.5,
      wallMs: 10,
    });
    assert.equal(fs.existsSync(file), false);
  });
});

test('consumeCpuResult: 兼容旧命名 result-<ppid>.json', () => {
  withTempDir((base) => {
    const now = Date.now();
    const file = writeResult(base, 'result-1234.json');
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000), {
      cpuMs: 2.5,
      wallMs: 10,
    });
    assert.equal(fs.existsSync(file), false);
  });
});

test('consumeCpuResult: 默认扫描其它 shell 的结果（POSIX 子 shell 场景）', () => {
  withTempDir((base) => {
    const now = Date.now();
    const file = writeResult(base, 'result-999-888.json', {
      ppid: 999,
      pid: 888,
      ancestors: [999, 1234, 1],
      cpuMs: 6.5,
      wallMs: 20,
    });
    // 只传四个参数：默认 scanOthers = true
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000), {
      cpuMs: 6.5,
      wallMs: 20,
    });
    assert.equal(fs.existsSync(file), false);
  });
});

test('consumeCpuResult: 多条有效结果选 ts 最晚的一条（rt a; rt b）', () => {
  withTempDir((base) => {
    const now = Date.now();
    const first = writeResult(base, 'result-1234-1001.json', {
      pid: 1001,
      startTs: (now - 400) / 1000,
      ts: (now - 300) / 1000,
      cpuMs: 1.5,
      wallMs: 11,
    });
    const second = writeResult(base, 'result-1234-1002.json', {
      pid: 1002,
      startTs: (now - 200) / 1000,
      ts: (now - 50) / 1000,
      cpuMs: 7.5,
      wallMs: 17,
    });
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), {
      cpuMs: 7.5,
      wallMs: 17,
    });
    assert.equal(fs.existsSync(second), false);
    assert.equal(fs.existsSync(first), false);
  });
});

test('consumeCpuResult: 旧命名与新命名并存时选 ts 最晚的一条', () => {
  withTempDir((base) => {
    const now = Date.now();
    const oldFile = writeResult(base, 'result-1234.json', {
      pid: 1001,
      startTs: (now - 400) / 1000,
      ts: (now - 300) / 1000,
      cpuMs: 3,
      wallMs: 13,
    });
    const newFile = writeResult(base, 'result-1234-1002.json', {
      pid: 1002,
      startTs: (now - 200) / 1000,
      ts: (now - 20) / 1000,
      cpuMs: 5,
      wallMs: 15,
    });
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, true), {
      cpuMs: 5,
      wallMs: 15,
    });
    assert.equal(fs.existsSync(oldFile), false);
    assert.equal(fs.existsSync(newFile), false);
  });
});

test('consumeCpuResult: 本 shell 前缀的过期或损坏结果也会删除', () => {
  withTempDir((base) => {
    const now = Date.now();
    const stale = writeResult(base, 'result-1234-999.json', {
      startTs: (now - 60000) / 1000,
      ts: (now - 60000) / 1000,
    });
    assert.equal(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), undefined);
    assert.equal(fs.existsSync(stale), false);
    const bad = writeResult(base, 'result-1234.json', 'not json');
    assert.equal(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), undefined);
    assert.equal(fs.existsSync(bad), false);
  });
});

test('consumeCpuResult: 后台 rt 晚写出的结果因 startTs 过早被拒并清理', () => {
  withTempDir((base) => {
    const now = Date.now();
    // ts 在当前窗口内，但 startTs 远早于命令开始
    const late = writeResult(base, 'result-1234-999.json', {
      startTs: (now - 5000) / 1000,
      ts: now / 1000,
    });
    assert.equal(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, true), undefined);
    assert.equal(fs.existsSync(late), false);
  });
});

test('consumeCpuResult: 自身前缀无效时清理，并可选中其它 shell 的包装器结果', () => {
  withTempDir((base) => {
    const now = Date.now();
    const badOwn = writeResult(base, 'result-1234-1001.json', {
      startTs: (now - 5000) / 1000,
      ts: now / 1000,
    });
    const wrapped = writeResult(base, 'result-999-888.json', {
      ppid: 999,
      pid: 888,
      ancestors: [999, 1234],
      cpuMs: 8.5,
      wallMs: 30,
    });
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, true), {
      cpuMs: 8.5,
      wallMs: 30,
    });
    assert.equal(fs.existsSync(badOwn), false);
    assert.equal(fs.existsSync(wrapped), false);
  });
});

test('consumeCpuResult: 未开启扫描时只看自身前缀，不碰其它 shell 的结果文件', () => {
  withTempDir((base) => {
    const now = Date.now();
    const other = writeResult(base, 'result-999-888.json', {
      ppid: 999,
      pid: 888,
      ancestors: [999, 1234],
    });
    assert.equal(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), undefined);
    assert.equal(fs.existsSync(other), true);

    const own = writeResult(base, 'result-1234-1001.json');
    assert.deepEqual(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, false), {
      cpuMs: 2.5,
      wallMs: 10,
    });
    assert.equal(fs.existsSync(own), false);
    assert.equal(fs.existsSync(other), true);
  });
});

test('consumeCpuResult: 扫描模式跳过并保留不相关的文件', () => {
  withTempDir((base) => {
    const now = Date.now();
    const stale = writeResult(base, 'result-999-888.json', {
      ppid: 999,
      pid: 888,
      ancestors: [999, 1234],
      startTs: (now - 60000) / 1000,
      ts: (now - 60000) / 1000,
    });
    const bad = writeResult(base, 'result-998-887.json', 'not json');
    const nonMatching = writeResult(base, 'result-997-886.json', {
      ppid: 997,
      pid: 886,
      ancestors: [997, 1],
    });
    const oddName = writeResult(base, 'result-x.json', { ppid: 996, ancestors: [996, 1234] });
    assert.equal(helper.consumeCpuResult(base, 1234, now - 1000, now + 1000, true), undefined);
    for (const file of [stale, bad, nonMatching, oddName]) {
      assert.equal(fs.existsSync(file), true, file);
    }
  });
});

test('consumeCpuResult: 目录不存在时返回 undefined', () => {
  withTempDir((base) => {
    assert.equal(
      helper.consumeCpuResult(path.join(base, 'missing'), 1234, 0, Date.now() + 1000),
      undefined
    );
  });
});

test('ensureHelper: 清理超过一小时的新旧命名结果文件', () => {
  withTempDir((base) => {
    const source = path.join(base, 'rt.src');
    fs.writeFileSync(source, '#!/usr/bin/env python3\n');
    const dir = path.join(base, 'home');
    fs.mkdirSync(dir, { recursive: true });
    const oldLegacy = writeResult(dir, 'result-111.json');
    const oldNamed = writeResult(dir, 'result-333-444.json');
    const freshLegacy = writeResult(dir, 'result-222.json');
    const freshNamed = writeResult(dir, 'result-555-666.json');
    const otherFile = path.join(dir, 'notes.txt');
    fs.writeFileSync(otherFile, 'keep');
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    fs.utimesSync(oldLegacy, oldTime, oldTime);
    fs.utimesSync(oldNamed, oldTime, oldTime);
    helper.ensureHelper(source, dir);
    assert.equal(fs.existsSync(oldLegacy), false);
    assert.equal(fs.existsSync(oldNamed), false);
    assert.equal(fs.existsSync(freshLegacy), true);
    assert.equal(fs.existsSync(freshNamed), true);
    assert.equal(fs.existsSync(otherFile), true);
  });
});
