import { detectAddressReuse, pairConcentration, riskOverview, riskRates, riskScoreComponents, type AddressReuseFact, type DisputeFact, type PoolFact } from './metrics.js';

const now = new Date('2026-10-10T12:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
let n = 0;
// Distinct parties by default: one organizer and supplier repeated would itself (rightly) trip the collusion check.
const pool = (over: Partial<PoolFact>): PoolFact => ({ id: String(++n), state: 'Settled', supplier: `S${n}`, organizer: `O${n}`, escrow: 0n, gross: 100n, indexedAt: ago(5), endedAt: ago(1), ...over });

describe('riskOverview', () => {
  it('sums GMV from delivered value and escrow still held, and counts pools by state', () => {
    const r = riskOverview([pool({ gross: 100n }), pool({ gross: 50n }), pool({ state: 'Open', gross: 0n, escrow: 70n, endedAt: null })], [], now);
    expect(r.gmv).toBe(150n);
    expect(r.escrowHeld).toBe(70n);
    expect(r.poolsByState).toEqual({ Settled: 2, Open: 1 });
    expect(r.flags).toEqual([]);
  });

  it('flags a failure rate above 5% over the last 7 days only', () => {
    const pools = [...Array.from({ length: 9 }, () => pool({})), pool({ state: 'Failed', gross: 0n }), pool({ state: 'Expired', gross: 0n, endedAt: ago(30) })];
    const r = riskOverview(pools, [], now);
    expect(r.failureRate7d).toBeCloseTo(0.1); // 1 of 10 recent; the 30-day-old expiry is outside the window
    expect(r.flags.map((f) => f.kind)).toContain('FAILURE_RATE');
    expect(riskOverview(Array.from({ length: 30 }, () => pool({})).concat([pool({ state: 'Failed' })]), [], now).flags).toEqual([]); // 1/31 = 3.2%
  });

  it('flags a dispute rate above 8% and ranks suppliers by dispute rate', () => {
    const pools = [...Array.from({ length: 5 }, () => pool({ supplier: 'GOOD' })), ...Array.from({ length: 5 }, () => pool({ supplier: 'BAD' }))];
    const d = (supplier: string): DisputeFact => ({ poolId: '1', supplier, openedAt: ago(2) });
    const r = riskOverview(pools, [d('BAD'), d('BAD'), d('GOOD')], now);
    expect(r.dispute7d.rate).toBeCloseTo(0.3);
    expect(r.flags.map((f) => f.kind)).toContain('DISPUTE_RATE');
    expect(r.bySupplier[0]).toMatchObject({ supplier: 'BAD', pools: 5, disputes: 2 });
    expect(r.bySupplier[0]!.disputeRate).toBeCloseTo(0.4);
  });

  it('spots an organizer who sends most pools to one supplier (collusion signal) but not a healthy spread', () => {
    const colluding = [...Array.from({ length: 4 }, () => pool({ organizer: 'OC', supplier: 'SX' })), pool({ organizer: 'OC', supplier: 'SY' })];
    const r = riskOverview(colluding, [], now);
    expect(r.pairs[0]).toMatchObject({ organizer: 'OC', supplier: 'SX', pools: 4 });
    expect(r.flags.find((f) => f.kind === 'PAIR_CONCENTRATION')?.subject).toBe('OC|SX');

    const healthy = ['A', 'B', 'C', 'D'].flatMap((s) => [pool({ organizer: 'OH', supplier: s }), pool({ organizer: 'OH', supplier: s })]);
    expect(riskOverview(healthy, [], now).flags).toEqual([]);
    // two pools to one supplier is too little evidence to flag
    expect(riskOverview([pool({ organizer: 'OZ', supplier: 'S' }), pool({ organizer: 'OZ', supplier: 'S' })], [], now).flags).toEqual([]);
  });

  it('handles an empty system without dividing by zero', () => {
    const r = riskOverview([], [], now);
    expect(r).toMatchObject({ gmv: 0n, escrowHeld: 0n, failureRate7d: 0, flags: [] });
  });

  it('reports failure and dispute rates by slice for matching 7- and 30-day windows', () => {
    const recent = pool({ id: 'recent', state: 'Settled', category: 'rice', nigerianState: 'Kano', endedAt: ago(3), deliveredAt: ago(3) });
    const recentFailure = pool({ id: 'recent-failure', state: 'Failed', category: 'rice', nigerianState: 'Kano', endedAt: ago(5) });
    const older = pool({ id: 'older', state: 'Settled', category: 'rice', nigerianState: 'Kano', endedAt: ago(14), deliveredAt: ago(14) });
    const disputes: DisputeFact[] = [
      { poolId: 'recent', supplier: recent.supplier, openedAt: ago(2) },
      { poolId: 'older', supplier: older.supplier, openedAt: ago(12) },
    ];
    const rates = riskRates([recent, recentFailure, older], disputes, now, 'state').values[0]!;
    expect(rates).toMatchObject({
      value: 'Kano',
      failedPools7d: 1, completedPools7d: 2, failureRate7d: 0.5,
      disputedPools7d: 1, deliveredPools7d: 1, disputeRate7d: 1,
      failedPools30d: 1, completedPools30d: 3, failureRate30d: 1 / 3,
      disputedPools30d: 2, deliveredPools30d: 2, disputeRate30d: 1,
    });
  });

  it('returns only pairs above the configured concentration threshold with their volume', () => {
    const concentrated = [
      pool({ organizer: 'O', supplier: 'S', volume: 10n }),
      pool({ organizer: 'O', supplier: 'S', volume: 20n }),
      pool({ organizer: 'O', supplier: 'S', volume: 30n }),
      pool({ organizer: 'O', supplier: 'OTHER', volume: 40n }),
    ];
    expect(pairConcentration(concentrated, 0.75)).toMatchObject([
      { organizer: 'O', supplier: 'S', pools: 3, shareOfOrganizer: 0.75, volume: 60n },
    ]);
    expect(() => pairConcentration(concentrated, 1.1)).toThrow(/threshold/);
  });

  it('uses zero rates when a slice has no completed or delivered pools', () => {
    const rates = riskRates([pool({ category: 'produce', state: 'Open', endedAt: null })], [], now, 'category').values[0]!;
    expect(rates).toMatchObject({
      value: 'produce',
      failureRate7d: 0, disputeRate7d: 0, failureRate30d: 0, disputeRate30d: 0,
    });
  });
});

describe('riskScoreComponents (#300)', () => {
  it('returns dispute rate, failure rate and composite score per supplier', () => {
    const p1 = pool({ supplier: 'SA', state: 'Settled', endedAt: ago(1), deliveredAt: ago(1) });
    const p2 = pool({ supplier: 'SA', state: 'Failed', endedAt: ago(2), deliveredAt: null });
    const p3 = pool({ supplier: 'SB', state: 'Settled', endedAt: ago(1), deliveredAt: ago(1) });
    const dispute: DisputeFact = { poolId: p1.id, supplier: 'SA', openedAt: ago(1) };
    const result = riskScoreComponents([p1, p2, p3], [dispute], now);
    // sorted by supplier ascending: SA before SB
    expect(result[0]!.supplier).toBe('SA');
    expect(result[0]!.disputeRate7d).toBeCloseTo(1); // 1 dispute / 1 delivered
    expect(result[0]!.failureRate7d).toBeCloseTo(0.5); // 1 failed / 2 completed
    expect(result[0]!.score).toBeCloseTo(0.75); // 0.5*1 + 0.5*0.5
    expect(result[1]!.supplier).toBe('SB');
    expect(result[1]!.score).toBe(0); // no failures or disputes
  });

  it('returns zero score for a supplier with no completed or delivered pools', () => {
    const p = pool({ supplier: 'SC', state: 'Open', endedAt: null });
    const result = riskScoreComponents([p], [], now);
    expect(result[0]!).toMatchObject({ supplier: 'SC', disputeRate7d: 0, failureRate7d: 0, score: 0 });
  });

  it('ignores activity older than 7 days', () => {
    const old = pool({ supplier: 'SD', state: 'Failed', endedAt: ago(10) });
    const result = riskScoreComponents([old], [], now);
    expect(result[0]!.failureRate7d).toBe(0);
    expect(result[0]!.score).toBe(0);
  });
});

describe('detectAddressReuse (#301)', () => {
  const fact = (poolId: string, org: string, member: string): AddressReuseFact => ({ poolId, organizerAddress: org, memberAddress: member });

  it('flags a pair that appears repeatedly above the threshold', () => {
    const facts = [
      fact('p1', 'ORG-A', 'MEM-X'),
      fact('p2', 'ORG-A', 'MEM-X'),
      fact('p3', 'ORG-A', 'MEM-X'),
      fact('p4', 'ORG-A', 'MEM-Y'),
    ];
    const result = detectAddressReuse(facts, 0.6);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ organizerAddress: 'ORG-A', memberAddress: 'MEM-X', pools: 3 });
    expect(result[0]!.shareOfOrganizer).toBeCloseTo(0.75);
    expect(result[0]!.shareOfMember).toBeCloseTo(1);
  });

  it('does not flag pairs below the minimum pool count', () => {
    const facts = [fact('p1', 'ORG-B', 'MEM-Z'), fact('p2', 'ORG-B', 'MEM-Z')];
    expect(detectAddressReuse(facts, 0.6, 3)).toEqual([]);
  });

  it('sorts results by pool count descending then addresses ascending', () => {
    const facts = [
      fact('p1', 'ORG-C', 'MEM-1'), fact('p2', 'ORG-C', 'MEM-1'), fact('p3', 'ORG-C', 'MEM-1'),
      fact('p4', 'ORG-C', 'MEM-2'), fact('p5', 'ORG-C', 'MEM-2'), fact('p6', 'ORG-C', 'MEM-2'), fact('p7', 'ORG-C', 'MEM-2'),
    ];
    const result = detectAddressReuse(facts, 0.3, 2);
    expect(result[0]!.memberAddress).toBe('MEM-2'); // 4 pools > 3 pools
    expect(result[1]!.memberAddress).toBe('MEM-1');
  });

  it('throws for an out-of-range threshold', () => {
    expect(() => detectAddressReuse([], 1.5)).toThrow(/threshold/);
  });

  it('returns empty for no input', () => {
    expect(detectAddressReuse([])).toEqual([]);
  });
});

describe('riskOverview includes address reuse (#301)', () => {
  it('populates addressReusePairings and emits ADDRESS_REUSE flags when above threshold', () => {
    const colludingPools = [
      pool({ organizer: 'ORG-X', supplier: 'SUP-X' }),
      pool({ organizer: 'ORG-X', supplier: 'SUP-X' }),
      pool({ organizer: 'ORG-X', supplier: 'SUP-X' }),
      pool({ organizer: 'ORG-X', supplier: 'SUP-Y' }),
    ];
    const r = riskOverview(colludingPools, [], now);
    expect(r.addressReusePairings).toHaveLength(1);
    expect(r.addressReusePairings[0]).toMatchObject({ organizerAddress: 'ORG-X', memberAddress: 'SUP-X', pools: 3 });
    expect(r.flags.some((f) => f.kind === 'ADDRESS_REUSE')).toBe(true);
  });

  it('has empty addressReusePairings for a healthy spread', () => {
    const healthy = ['A', 'B', 'C', 'D'].map((s) => pool({ organizer: 'ORG-H', supplier: s }));
    const r = riskOverview(healthy, [], now);
    expect(r.addressReusePairings).toEqual([]);
    expect(r.flags.some((f) => f.kind === 'ADDRESS_REUSE')).toBe(false);
  });
});
