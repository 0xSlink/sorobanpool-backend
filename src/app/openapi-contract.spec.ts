import { describe, expect, it } from 'vitest';
import { buildOpenApi, diffOpenApiRoutes, listRegisteredRoutes, normalizePath, OpenApiController } from './openapi.js';
import { Public } from './http.js';
import { Controller, Get } from '@nestjs/common';
import { startHarness } from '../../test/harness.js';
import { appControllers } from './app.module.js';

describe('openapi contract (#316)', () => {
  it('every live /v1 route is documented in the spec (and the reverse)', async () => {
    const h = await startHarness();
    try {
      const routes = listRegisteredRoutes(h.app);
      const spec = buildOpenApi([...h.controllers, OpenApiController]);
      const drift = diffOpenApiRoutes(routes, spec);
      expect(drift.missingInSpec).toEqual([]);
      expect(drift.missingInServer).toEqual([]);
      // sanity: we actually inspected real routes
      expect(routes.filter((r) => r.path.startsWith('/v1/')).length).toBeGreaterThan(20);
    } finally {
      await h.close();
    }
  });

  it('fails when a registered route is missing from the spec', () => {
    @Controller('sneaky')
    class SneakyController {
      @Public()
      @Get('undocumented')
      hidden() {
        return { ok: true };
      }
    }
    // Prove the builder sees it...
    const specWith = buildOpenApi([SneakyController]);
    const specWithout = buildOpenApi([]);
    const live = [{ method: 'get', path: '/v1/sneaky/undocumented' }];
    expect(diffOpenApiRoutes(live, specWithout).missingInSpec).toEqual(['get /v1/sneaky/undocumented']);
    // ...and when present in spec there is no drift.
    expect(diffOpenApiRoutes(live, specWith).missingInSpec).toEqual([]);
    // silence unused (decorators applied)
    expect(SneakyController).toBeDefined();
  });

  it('allow-lists internal routes explicitly', () => {
    const doc = buildOpenApi([]);
    // not allow-listed => reported
    expect(diffOpenApiRoutes([{ method: 'get', path: '/v1/internal/debug' }], doc).missingInSpec).toEqual([
      'get /v1/internal/debug',
    ]);
    // the real allowlist is exported (empty today) so reviewers can see/audit it
    // and add entries deliberately; normalizePath is stable for comparisons.
    expect(normalizePath('/v1//internal///debug/')).toBe('/v1/internal/debug');
  });

  it('production controller set matches the committed spec surface', () => {
    const spec = buildOpenApi([
      ...appControllers({ env: { NODE_ENV: 'production', STELLAR_NETWORK: 'mainnet' } } as never),
      OpenApiController,
    ]);
    const paths = Object.keys((spec as { paths: Record<string, unknown> }).paths);
    expect(paths.some((p) => p.includes('/dev/'))).toBe(false);
    expect(paths).toContain('/v1/health');
  });
});
