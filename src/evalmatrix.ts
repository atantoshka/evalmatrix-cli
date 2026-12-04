import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export type Variant = { name: string; template: string };
export type Fixture = { name: string; payload: string; required: string[] };
export type MatrixConfig = { title: string; maxChars: number; fixtures: Fixture[]; variants: Variant[] };
export type Row = { fixture: string; variant: string; chars: number; requiredHits: number; requiredTotal: number; score: number; prompt: string };
export type Report = { title: string; rows: Row[]; generatedAt: string };

type Sections = Map<string, Map<string, string>>;

function parseIni(text: string): Sections {
  const sections: Sections = new Map();
  let current = 'root';
  sections.set(current, new Map());
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      current = line.slice(1, -1).trim().toLowerCase();
      if (!sections.has(current)) sections.set(current, new Map());
      continue;
    }
    const eq = line.indexOf('=');
    if (eq < 1) throw new Error(`invalid matrix line: ${line}`);
    const key = line.slice(0, eq).trim().toLowerCase();
    const value = line.slice(eq + 1).trim();
    const bucket = sections.get(current);
    if (!bucket) throw new Error(`missing section: ${current}`);
    bucket.set(key, value);
  }
  return sections;
}

function section(sections: Sections, name: string): Map<string, string> {
  return sections.get(name) ?? new Map<string, string>();
}

function splitList(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(',').map((item) => item.trim()).filter((item) => item.length > 0);
}

export function parseMatrix(text: string): MatrixConfig {
  const sections = parseIni(text);
  const matrix = section(sections, 'matrix');
  const fixturesRaw = section(sections, 'fixtures');
  const variantsRaw = section(sections, 'variants');
  const checks = section(sections, 'checks');
  const required = splitList(checks.get('required'));
  const fixtures = [...fixturesRaw.entries()].map(([name, payload]) => ({ name, payload, required }));
  const variants = [...variantsRaw.entries()].map(([name, template]) => ({ name, template }));
  if (fixtures.length === 0) throw new Error('matrix requires at least one fixture');
  if (variants.length === 0) throw new Error('matrix requires at least one variant');
  const maxChars = Number.parseInt(matrix.get('max_chars') ?? '1000', 10);
  if (!Number.isFinite(maxChars) || maxChars < 1) throw new Error('max_chars must be a positive integer');
  return {
    title: matrix.get('title') ?? 'Eval matrix',
    maxChars,
    fixtures,
    variants,
  };
}

export function renderPrompt(template: string, payload: string): string {
  return template.replace(/\[\[\s*(?:fixture|payload)\s*\]\]/g, payload);
}

export function scorePrompt(prompt: string, required: string[], maxChars: number): { chars: number; requiredHits: number; requiredTotal: number; score: number } {
  const chars = prompt.length;
  const requiredTotal = required.length;
  const requiredHits = required.filter((token) => prompt.includes(token)).length;
  const tokenScore = requiredTotal === 0 ? 1 : requiredHits / requiredTotal;
  const payloadScore = requiredTotal === 0 ? 1 : requiredHits === requiredTotal ? 1 : requiredHits > 0 ? 0.5 : 0;
  const lengthFactor = chars <= maxChars ? 1 : 0.5;
  const score = Math.round((tokenScore * 0.7 + payloadScore * 0.3) * lengthFactor * 100);
  return { chars, requiredHits, requiredTotal, score };
}

export function runMatrix(config: MatrixConfig): Row[] {
  const rows: Row[] = [];
  for (const variant of config.variants) {
    for (const fixture of config.fixtures) {
      const prompt = renderPrompt(variant.template, fixture.payload);
      const scored = scorePrompt(prompt, fixture.required, config.maxChars);
      rows.push({ fixture: fixture.name, variant: variant.name, prompt, ...scored });
    }
  }
  return rows.sort((a, b) => a.variant.localeCompare(b.variant) || a.fixture.localeCompare(b.fixture));
}

export function renderMarkdown(report: Report): string {
  const lines = [
    `# ${report.title}`,
    '',
    `Generated: ${report.generatedAt}`,
    '',
    '| Fixture | Variant | Chars | Required | Score |',
    '| --- | --- | ---: | ---: | ---: |',
  ];
  for (const row of report.rows) {
    lines.push(`| ${row.fixture} | ${row.variant} | ${row.chars} | ${row.requiredHits}/${row.requiredTotal} | ${row.score} |`);
  }
  lines.push('', '## Prompt previews', '');
  for (const row of report.rows) {
    lines.push(`### ${row.variant} / ${row.fixture}`, '', '```text', row.prompt, '```', '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function usage(): string {
  return 'Usage: evalmatrix matrix.ini --out report.md';
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: 'string', short: 'o', default: 'report.md' },
        help: { type: 'boolean', short: 'h' },
      },
    });
    if (parsed.values.help) {
      console.log(usage());
      return 0;
    }
    const input = parsed.positionals[0];
    if (!input) throw new Error('matrix file is required');
    const text = await readFile(resolve(input), 'utf8');
    const config = parseMatrix(text);
    const rows = runMatrix(config);
    const report: Report = { title: config.title, rows, generatedAt: new Date().toISOString() };
    const outPath = resolve(String(parsed.values.out));
    await writeFile(outPath, renderMarkdown(report), 'utf8');
    console.log(`matrix: ${config.title}`);
    console.log(`fixtures: ${config.fixtures.length}`);
    console.log(`variants: ${config.variants.length}`);
    console.log(`report: ${outPath}`);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`evalmatrix: ${message}`);
    console.error(usage());
    return 1;
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  const code = await main();
  process.exitCode = code;
}
