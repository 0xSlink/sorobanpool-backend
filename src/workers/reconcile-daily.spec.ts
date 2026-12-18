import { reconcilePools } from './maintenance.js';

describe('reconcilePools (daily escrow reconciliation, #40)', () => {
  const pool = { id: 7n, state: 'Open', totalUnits: 10, escrowBalance: '167.0549050' };
  const chainPool = (escrow: string) => ({ state: ['Open'], total_units: 10, escrow_balance: escrow });

  it('reports nothing when the read model matches the chain', async () => {
    const prisma = { pool: { findMany: async () => [pool] } } as never;
    const chain = { view: async () => chainPool('1670549050') } as never;
    expect(await reconcilePools(prisma, chain, () => [])).toEqual([]);
  });

  it('reports the pool id and both escrow values for an inconsistent record', async () => {
    const prisma = { pool: { findMany: async () => [pool] } } as never;
    const chain = { view: async () => chainPool('1670549000') } as never;
    expect(await reconcilePools(prisma, chain, () => [])).toEqual([
      { poolId: 7n, field: 'escrowBalance', db: '1670549050', chain: '1670549000' },
    ]);
  });

  it('checks final pools only when asked to (daily run)', async () => {
    const seen: unknown[] = [];
    const prisma = { pool: { findMany: async (args: unknown) => { seen.push(args); return []; } } } as never;
    const chain = { view: async () => chainPool('0') } as never;
    await reconcilePools(prisma, chain, () => []);
    await reconcilePools(prisma, chain, () => [], 1_000_000, true);
    expect(seen[0]).toMatchObject({ where: { state: { notIn: ['Settled', 'Expired', 'Failed', 'Cancelled'] } } });
    expect(seen[1]).toMatchObject({ where: {}, take: 1_000_000 });
  });
});
