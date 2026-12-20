import { readFileSync } from 'node:fs';

export type SecretSource = NodeJS.ProcessEnv;

/**
 * Resolves a `*_REF` value to a secret. Supported refs:
 * - `env:NAME`  - read process.env[NAME] (or the provided source)
 * - `file:/path` - read the secret from a file (trimmed). Use a mounted secret file in production.
 * - `literal:`  - dev/test only; refused in production.
 *
 * Values are never included in thrown messages.
 */
export function resolveSecret(ref: string, nodeEnv: string, source: SecretSource = process.env): string {
  if (ref.startsWith('env:')) {
    const name = ref.slice(4);
    const v = source[name];
    if (!v) throw new Error(`secret ${ref} is not set`);
    return v;
  }
  if (ref.startsWith('file:')) {
    const file = ref.slice(5);
    try {
      const v = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
      if (!v) throw new Error('empty');
      return v;
    } catch (err) {
      // Never echo file contents; keep the message actionable but secret-free.
      const detail = err instanceof Error && err.message === 'empty' ? 'file is empty' : 'file is not readable';
      throw new Error(`secret ${ref} could not be read (${detail})`);
    }
  }
  if (ref.startsWith('literal:')) {
    if (nodeEnv === 'production') throw new Error('literal secrets are not allowed in production');
    return ref.slice(8);
  }
  throw new Error(`no secret-manager adapter is configured for reference "${ref}"; use env:NAME or file:/path`);
}

export class SecretCache {
  private readonly cache = new Map<string, string>();

  constructor(private readonly nodeEnv: string, private readonly source: SecretSource = process.env) {}

  get(ref: string): string {
    const cached = this.cache.get(ref);
    if (cached !== undefined) return cached;
    const v = resolveSecret(ref, this.nodeEnv, this.source);
    this.cache.set(ref, v);
    return v;
  }

  /** Drop cached values so the next get() re-reads from env/file. */
  reload(): void {
    this.cache.clear();
  }

  /**
   * Re-read secrets on SIGHUP (conventional config reload). Returns a disposer.
   * Call reload() directly in environments without POSIX signals (e.g. tests, some containers).
   */
  installSignalReload(on: Pick<typeof process, 'on' | 'off'> = process): () => void {
    const handler = () => {
      this.reload();
    };
    on.on('SIGHUP', handler);
    return () => on.off('SIGHUP', handler);
  }
}
