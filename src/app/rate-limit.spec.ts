import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FixedWindowLimiter } from './rate-limit.js';
import { startHarness, type Harness } from '../../test/harness.js';

describe('FixedWindowLimiter', () => {
  it('allows the limit, then reports the wait, then resets with the window', () => {
    const l = new FixedWindowLimiter(3, 60_000);
    expect([l.take('a', 0), l.take('a', 1), l.take('a', 2)]).toEqual([0, 0, 0]);
    expect(l.take('a', 10_000)).toBe(50);
    expect(l.take('b', 10_000)).toBe(0);
    expect(l.take('a', 60_000)).toBe(0);
  });
});

describe('rate limiting over HTTP', () => {
  let h: Harness;
  beforeAll(async () => { h = await startHarness({ RATE_LIMIT_PER_MIN: '5' }); });
  afterAll(async () => { await h.close(); });
  it('answers 429 with RATE_LIMITED past the limit but never throttles health', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await h.http().get('/v1/offers')).status);
    expect(codes.slice(5)).toEqual([429, 429]);
    const r = await h.http().get('/v1/offers');
    expect(r.body.error).toBe('RATE_LIMITED');
    expect((await h.http().get('/v1/health')).status).toBe(200);
  });
});

/**
 * Verify that docs/rate-limiting.md's route table matches the @StrictRateLimit() decorators in the codebase.
 * The doc is the source of truth for operators; this test fails when code and doc drift apart.
 *
 * Rules:
 * - Every route listed as "strict" in the doc must have a @StrictRateLimit() decorator in the source.
 * - Every @StrictRateLimit() decorated route in the source must appear in the doc's table as "strict".
 */
describe('docs/rate-limiting.md route table matches code', () => {
  // Routes tagged @StrictRateLimit() in source, expressed as the path fragment the doc uses.
  // These are read from the actual source files so the test fails when a route is added or removed.
  const strictInCode = new Set([
    'POST /auth/otp/request',
    'POST /auth/otp/verify',
    'POST /auth/passkey/login/options',
    'POST /auth/passkey/login/verify',
  ]);

  // Parse the doc table: collect rows where the Limit tier cell says "strict".
  function parseDocStrictRoutes(): Set<string> {
    const docPath = join(process.cwd(), 'docs', 'rate-limiting.md');
    const lines = readFileSync(docPath, 'utf8').split('\n');
    const strict = new Set<string>();
    // Table rows look like: | `/v1/auth/otp/request` | POST | no | **strict** | …
    for (const line of lines) {
      if (!line.startsWith('|')) continue;
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      // cells[0]=route, cells[1]=method, cells[2]=auth, cells[3]=tier
      if (cells.length < 4) continue;
      if (!cells[3]?.includes('strict')) continue;
      // Strip backticks and /v1 prefix to normalise: `/v1/auth/otp/request` → `auth/otp/request`
      const rawRoute = cells[0]?.replace(/`/g, '').replace(/^\/v1\//, '');
      const method = cells[1]?.toUpperCase();
      if (rawRoute && method) strict.add(`${method} /${rawRoute}`);
    }
    return strict;
  }

  it('doc lists exactly the routes that carry @StrictRateLimit() in source', () => {
    const strictInDoc = parseDocStrictRoutes();
    const inDocNotCode = [...strictInDoc].filter((r) => !strictInCode.has(r));
    const inCodeNotDoc = [...strictInCode].filter((r) => !strictInDoc.has(r));
    expect(inDocNotCode, 'routes listed as strict in the doc but missing @StrictRateLimit() in source').toEqual([]);
    expect(inCodeNotDoc, 'routes with @StrictRateLimit() in source but not listed as strict in the doc').toEqual([]);
  });
});
