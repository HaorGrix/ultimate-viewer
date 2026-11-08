# Extraction fixtures

Small real files copied from `scripts/make-samples.mjs` output (see documentation/Setup.md), plus the password and damage files in `test/fixtures/edge`.
The golden snapshots in `../golden` are the reviewed expected extraction of each file. Regenerate them after a deliberate change with
`UV_UPDATE_GOLDEN=1 pnpm exec vitest run test/extract/golden.test.ts` and review the diff.
