import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, parseMatrix, renderMarkdown, renderPrompt, runMatrix, scorePrompt } from '../src/evalmatrix.ts';

const MATRIX = `[matrix]
title = Webhook payload matrix
max_chars = 120

[fixtures]
paid = {"id":"evt_1","type":"invoice.paid","amount":4200}
failed = {"id":"evt_2","type":"invoice.failed","amount":0}

[variants]
baseline = Summarize this webhook payload: [[fixture]]
json_mode = Return compact JSON for: [[payload]]

[checks]
required = id,type,amount
`;

test('parseMatrix reads sections and checks', () => {
  const config = parseMatrix(MATRIX);
  assert.equal(config.title, 'Webhook payload matrix');
  assert.equal(config.maxChars, 120);
  assert.equal(config.fixtures.length, 2);
  assert.deepEqual(config.fixtures[0].required, ['id', 'type', 'amount']);
});

test('renderPrompt replaces fixture and payload aliases', () => {
  assert.equal(renderPrompt('A [[fixture]] B [[ payload ]]', 'x'), 'A x B x');
});

test('scorePrompt rewards token coverage', () => {
  const good = scorePrompt('id type amount', ['id', 'type', 'amount'], 100);
  assert.equal(good.score, 100);
  const partial = scorePrompt('id only', ['id', 'type', 'amount'], 100);
  assert.ok(partial.score > 0 && partial.score < 100);
});

test('scorePrompt applies length penalty', () => {
  const long = scorePrompt('id type amount ' + 'x'.repeat(200), ['id', 'type', 'amount'], 50);
  assert.equal(long.score, 50);
});

test('scorePrompt handles empty required list', () => {
  const scored = scorePrompt('anything', [], 20);
  assert.equal(scored.score, 100);
});

test('runMatrix sorts variants then fixtures', () => {
  const config = parseMatrix(MATRIX);
  const rows = runMatrix(config);
  assert.deepEqual(rows.map((row) => `${row.variant}/${row.fixture}`), ['baseline/failed', 'baseline/paid', 'json_mode/failed', 'json_mode/paid']);
  assert.ok(rows.every((row) => row.requiredHits === 3));
});

test('renderMarkdown includes score table', () => {
  const config = parseMatrix(MATRIX);
  const rows = runMatrix(config);
  const markdown = renderMarkdown({ title: config.title, rows, generatedAt: '2025-01-01T00:00:00.000Z' });
  assert.match(markdown, /^# Webhook payload matrix/m);
  assert.match(markdown, /\| Fixture \| Variant \| Chars \| Required \| Score \|/);
  assert.match(markdown, /\| paid \| baseline \|/);
});

test('main writes report and returns zero', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evalmatrix-'));
  try {
    const input = join(dir, 'matrix.ini');
    const output = join(dir, 'report.md');
    await writeFile(input, MATRIX, 'utf8');
    const code = await main([input, '--out', output]);
    assert.equal(code, 0);
    const report = await readFile(output, 'utf8');
    assert.match(report, /# Webhook payload matrix/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
