# Mutation testing (pricing/refund math)

Pricing and refund calculations are money-critical. Mutation testing verifies the
test suite catches logic changes in `src/pools/pricing.ts`.

## Tool

[Stryker Mutator](https://stryker-mutator.io/) with the Vitest runner.

## Scope

- Mutated file: `src/pools/pricing.ts`
- Tests exercising it: `src/pools/pricing*.spec.ts` (unit, property, parity, commit caps)

## Run locally

```sh
pnpm install --frozen-lockfile
pnpm test:mutation
```

The command uses `pnpm dlx` to run Stryker without adding it to the locked
dependency graph. The first run may take a few minutes while it downloads the
runner.

Reports are written to `reports/mutation/` (HTML + JSON).

## Thresholds

Configured in `stryker.config.json`:

| Metric | Threshold |
| --- | --- |
| break (CI fail) | 80% |
| low | 80% |
| high | 90% |

The break threshold is intentionally conservative for the initial baseline; raise
it as survivors are eliminated.

## Baseline

Record the baseline score when running on a clean `main` checkout:

```sh
pnpm test:mutation
# record the "Mutation score" from the clear-text report below
```

| Date | Commit | Mutation score | Notes |
| --- | --- | --- | --- |
| TBD | TBD | TBD | Run `pnpm test:mutation` on `main` and record the score here. |

## CI

Mutation testing is provided as an optional/manual workflow
(`.github/workflows/mutation.yml`) because it is slower than the unit suite.
Run it on PRs that touch pricing or refund logic.
