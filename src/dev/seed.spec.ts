import { SEED_PROFILES, SeedRefused, assertSeedAllowed, resolveSeedProfile, seed } from './seed.js';
import { startTestDb, type TestDb } from '../../test/pg.js';

describe('seed guard (#150)', () => {
  it('refuses to run in production or on mainnet', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'production' })).toThrow(SeedRefused);
    expect(() => assertSeedAllowed({ NODE_ENV: 'development', STELLAR_NETWORK: 'mainnet' })).toThrow(SeedRefused);
  });

  it('allows development and test', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'development', STELLAR_NETWORK: 'testnet' })).not.toThrow();
    expect(() => assertSeedAllowed({})).not.toThrow();
  });
});

describe('seed profiles (#317)', () => {
  it('resolves known profiles and rejects unknown ones', () => {
    expect(resolveSeedProfile(undefined)).toBe('small');
    expect(resolveSeedProfile('small')).toBe('small');
    expect(resolveSeedProfile('medium')).toBe('medium');
    expect(resolveSeedProfile('large')).toBe('large');
    expect(() => resolveSeedProfile('huge')).toThrow(SeedRefused);
  });

  it('defines deterministic small/medium/large volumes', () => {
    expect(SEED_PROFILES.small).toEqual({ traders: 3, offers: 2, poolsPerState: 1, commitmentsPerPool: 3 });
    expect(SEED_PROFILES.medium.traders).toBeGreaterThan(SEED_PROFILES.small.traders);
    expect(SEED_PROFILES.large.traders).toBeGreaterThan(SEED_PROFILES.medium.traders);
  });
});

describe('seed data (#150, #317)', () => {
  let db: TestDb;
  beforeAll(async () => { db = await startTestDb(); });
  afterAll(async () => { await db.close(); });

  it('creates the supplier, organizer, traders, offers and a pool in each state (small)', async () => {
    const s = await seed(db.prisma);
    expect(s).toEqual({ profile: 'small', users: 5, offers: 2, pools: 4, commitments: 12 });
    const supplier = await db.prisma.supplierProfile.findUnique({ where: { userId: 'seed-supplier' } });
    expect(supplier?.kybStatus).toBe('APPROVED');
    const states = (await db.prisma.pool.findMany({ where: { shareSlug: { startsWith: 'seed-pool-' } } })).map((p) => p.state).sort();
    expect(states).toEqual(['Delivered', 'Filled', 'Open', 'Settled']);
  });

  it('is idempotent: a second run creates no duplicates', async () => {
    const count = async () => Promise.all([
      db.prisma.user.count(), db.prisma.userRole.count(), db.prisma.offer.count(),
      db.prisma.pool.count(), db.prisma.commitment.count(), db.prisma.fxQuote.count(),
    ]);
    const before = await count();
    await seed(db.prisma);
    expect(await count()).toEqual(before);
  });

  it('medium profile produces the documented per-table counts', async () => {
    // fresh db for a clean count
    const db2 = await startTestDb();
    try {
      const s = await seed(db2.prisma, new Date(), 'medium');
      expect(s.profile).toBe('medium');
      expect(s.users).toBe(2 + SEED_PROFILES.medium.traders);
      expect(s.offers).toBe(SEED_PROFILES.medium.offers);
      expect(s.pools).toBe(4 * SEED_PROFILES.medium.poolsPerState);
      expect(s.commitments).toBe(s.pools * Math.min(SEED_PROFILES.medium.commitmentsPerPool, SEED_PROFILES.medium.traders));
      expect(await db2.prisma.user.count()).toBe(s.users);
      expect(await db2.prisma.offer.count()).toBe(s.offers);
      expect(await db2.prisma.pool.count()).toBe(s.pools);
      expect(await db2.prisma.commitment.count()).toBe(s.commitments);
    } finally {
      await db2.close();
    }
  });
});
