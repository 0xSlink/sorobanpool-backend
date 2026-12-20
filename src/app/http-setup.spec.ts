import { startHarness, type Harness } from '../../test/harness.js';
import { API_VERSION, apiVersionHeader, setDeprecationHeaders } from './http-setup.js';
import type { Request, Response } from 'express';

describe('apiVersionHeader', () => {
  it('sets X-API-Version to the current API_VERSION constant', () => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; } } as unknown as Response;
    const next = vi.fn();
    apiVersionHeader({} as Request, res, next);
    expect(headers['X-API-Version']).toBe(API_VERSION);
    expect(next).toHaveBeenCalled();
  });
});

describe('setDeprecationHeaders', () => {
  it('sets Deprecation and Sunset headers when both are provided', () => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; } } as unknown as Response;
    setDeprecationHeaders(res, {
      deprecationDate: 'Sat, 01 Jan 2026 00:00:00 GMT',
      sunsetDate: 'Wed, 01 Jul 2026 00:00:00 GMT',
    });
    expect(headers['Deprecation']).toBe('Sat, 01 Jan 2026 00:00:00 GMT');
    expect(headers['Sunset']).toBe('Wed, 01 Jul 2026 00:00:00 GMT');
  });

  it('omits Sunset when not provided', () => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => { headers[k] = v; } } as unknown as Response;
    setDeprecationHeaders(res, { deprecationDate: 'Sat, 01 Jan 2026 00:00:00 GMT' });
    expect(headers['Deprecation']).toBe('Sat, 01 Jan 2026 00:00:00 GMT');
    expect(headers['Sunset']).toBeUndefined();
  });
});

describe('X-API-Version over HTTP', () => {
  let h: Harness;
  beforeAll(async () => { h = await startHarness(); });
  afterAll(async () => { await h.close(); });

  it('includes X-API-Version on every response', async () => {
    const r = await h.http().get('/v1/health');
    expect(r.headers['x-api-version']).toBe(API_VERSION);
  });

  it('includes X-API-Version on 404 responses', async () => {
    const r = await h.http().get('/v1/no-such-route');
    expect(r.headers['x-api-version']).toBe(API_VERSION);
  });
});
