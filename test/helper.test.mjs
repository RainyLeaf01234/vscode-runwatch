import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import helper from '../dist/helper.js';

test('resultPath: 按 shell pid 拼结果文件名', () => {
  assert.equal(helper.resultPath('/x/y', 1234), '/x/y/result-1234.json');
});

test('ensureHelper: 部署脚本并设可执行权限', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-helper-'));
  try {
    const source = path.join(base, 'rt.src');
    fs.writeFileSync(source, '#!/usr/bin/env python3\nprint("v1")\n');
    const dir = path.join(base, 'home');
    helper.ensureHelper(source, dir);
    const target = path.join(dir, 'rt');
    assert.equal(fs.readFileSync(target, 'utf8'), '#!/usr/bin/env python3\nprint("v1")\n');
    assert.ok((fs.statSync(target).mode & 0o111) !== 0, 'rt 应可执行');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('ensureHelper: 内容变化时覆盖更新', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-helper-'));
  try {
    const source = path.join(base, 'rt.src');
    const dir = path.join(base, 'home');
    fs.writeFileSync(source, 'v1');
    helper.ensureHelper(source, dir);
    fs.writeFileSync(source, 'v2');
    helper.ensureHelper(source, dir);
    assert.equal(fs.readFileSync(path.join(dir, 'rt'), 'utf8'), 'v2');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('ensureHelper: 源文件不存在时不抛错', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-helper-'));
  try {
    const dir = path.join(base, 'home');
    helper.ensureHelper(path.join(base, 'missing'), dir);
    assert.equal(fs.existsSync(path.join(dir, 'rt')), false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
