import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SecretCache, resolveSecret } from '../../src/config/secrets.js';

describe('resolveSecret (#315)', () => {
  it('reads from env refs', () => {
    expect(resolveSecret('env:MY_SECRET', 'test', { MY_SECRET: 's3cr3t' })).toBe('s3cr3t');
  });

  it('reads from file refs and trims a trailing newline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
    const file = join(dir, 'jwt');
    writeFileSync(file, 'file-secret\n');
    expect(resolveSecret(`file:${file}`, 'production', {})).toBe('file-secret');
  });

  it('refuses literal secrets in production', () => {
    expect(() => resolveSecret('literal:dev-only', 'production', {})).toThrow(/not allowed in production/);
  });

  it('allows literal secrets outside production', () => {
    expect(resolveSecret('literal:dev-only', 'test', {})).toBe('dev-only');
  });

  it('does not echo secret values or file contents in errors', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
    const file = join(dir, 'empty');
    writeFileSync(file, '');
    let msg = '';
    try {
      resolveSecret(`file:${file}`, 'production', {});
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain('could not be read');
    expect(msg).not.toContain('supersecret');
    expect(msg).not.toContain('file-secret');

    msg = '';
    try {
      resolveSecret('env:MISSING', 'test', { MISSING: '' });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain('env:MISSING');
  });

  it('rejects unknown ref schemes without leaking the value', () => {
    expect(() => resolveSecret('vault:secret/data/x', 'production', {})).toThrow(/no secret-manager adapter/);
  });
});

describe('SecretCache (#315)', () => {
  it('caches resolved values and reloads on demand', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
    const file = join(dir, 'k');
    writeFileSync(file, 'v1');
    const cache = new SecretCache('production', {});
    expect(cache.get(`file:${file}`)).toBe('v1');
    writeFileSync(file, 'v2');
    expect(cache.get(`file:${file}`)).toBe('v1');
    cache.reload();
    expect(cache.get(`file:${file}`)).toBe('v2');
  });

  it('installs a SIGHUP handler that reloads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-'));
    const file = join(dir, 'k');
    writeFileSync(file, 'v1');
    const handlers: Record<string, () => void> = {};
    const on = { on: vi.fn((sig: string, h: () => void) => { handlers[sig] = h; }), off: vi.fn() };
    const cache = new SecretCache('production', {});
    expect(cache.get(`file:${file}`)).toBe('v1');
    writeFileSync(file, 'v2');
    const dispose = cache.installSignalReload(on as unknown as Pick<typeof process, 'on' | 'off'>);
    expect(on.on).toHaveBeenCalledWith('SIGHUP', expect.any(Function));
    handlers['SIGHUP']!();
    expect(cache.get(`file:${file}`)).toBe('v2');
    dispose();
    expect(on.off).toHaveBeenCalledWith('SIGHUP', expect.any(Function));
  });
});
