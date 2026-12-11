# evalmatrix-cli

Offline prompt matrix runner for webhook payload fixtures. It renders each variant template over every fixture, applies length and required-token checks, and writes a Markdown score table.

## Quick start

```sh
npm run eval -- matrix.ini --out report.md
```

Sample output:

```text
matrix: Webhook payload matrix
fixtures: 2
variants: 2
report: report.md
```

## Matrix file

```ini
[matrix]
title = Webhook payload matrix
max_chars = 500

[fixtures]
invoice_paid = {"id":"evt_1","type":"invoice.paid","amount":4200}
invoice_failed = {"id":"evt_2","type":"invoice.failed","amount":0}

[variants]
baseline = Summarize this webhook payload: [[fixture]]
json_mode = Return compact JSON for: [[fixture]]

[checks]
required = id,type,amount
```

## Scoring

- `required` lists tokens that must appear in the rendered prompt.
- `max_chars` applies a 0.5 score multiplier when a prompt is too long.
- Scores combine token coverage at 70 percent and payload inclusion at 30 percent.
- Results are sorted by variant then fixture.

## Report format

The report contains a generated timestamp and a Markdown table with fixture, variant, character count, required-token hits, and score. Missing tokens are visible as lower hit counts.

## Project layout

- `src/evalmatrix.ts` contains the parser, scorer, report renderer, and CLI.
- `tests/evalmatrix.test.ts` covers parsing, scoring, sorting, and the end-to-end command.
- `matrix.ini` is supplied by the caller; no fixture files are bundled.

## Development

```sh
npm test
npm run check
```

The project uses the Node 22 built-in test runner and erasable TypeScript. No runtime dependencies are required.

## Limitations

This runner evaluates prompt construction, not model output quality. Use it as a fast local check before sending variants to a live model. Licensed under MIT.
