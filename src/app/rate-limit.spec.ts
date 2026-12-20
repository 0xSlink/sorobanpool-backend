import { FixedWindowLimiter } from './rate-limit.js';
import { startHarness, type Harness } from '../../test/harness.js';
import { NotificationProducer } from '../notifications/dispatcher.js';
import type { DecodedEvent } from '../indexer/decode.js';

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

describe('per-user notification rate: fan-out counts do not exceed one notification per user per event', () => {
  let h: Harness;
  const day = new Date('2026-10-05T10:00:00Z');

  beforeAll(async () => { h = await startHarness(); });
  afterAll(async () => { await h.close(); });

  it('fan-out count per pool event equals the number of committed members, never more', async () => {
    const db = h.s.prisma;
    const mk = (phone: string, wallet: string) => db.user.create({ data: { phone, walletAddress: wallet, language: 'EN' } });
    const [u1, u2, u3] = await Promise.all([
      mk('+2348099000001', 'GRATEWALLET1'),
      mk('+2348099000002', 'GRATEWALLET2'),
      mk('+2348099000003', 'GRATEWALLET3'),
    ]);
    const offer = await db.offer.create({ data: {
      supplierId: u1.id, title: 'Rate-Test Rice', description: 'd', unitLabel: 'bag', category: 'rice', images: [], tiersNgn: [], tiersUsdc: [], fxQuoteId: 'q',
      moq: 1, maxUnits: 50, maxPerMember: 20, leadTimeHours: 24, deliveryAreas: [], validUntil: day, offerHash: 'h-rate', status: 'LIVE' } });
    await db.pool.create({ data: { id: 901n, offerId: offer.id, organizerAddress: 'o', supplierAddress: 's', hubAddress: 'Hub B', hubContact: 'c', hubHash: 'hh901',
      pickupWindow: {}, state: 'Open', fillDeadline: day, shareSlug: 'slug901' } });
    for (const [w, units] of [['GRATEWALLET1', 2], ['GRATEWALLET2', 3], ['GRATEWALLET3', 1]] as [string, number][]) {
      await db.commitment.create({ data: { poolId: 901n, memberAddress: w, units, paid: String(units) } });
    }

    const producer = new NotificationProducer(db, async () => 1500, () => day);
    const ev: DecodedEvent = { id: 'rate-ev', ledger: 1, closedAt: day, contractId: 'C', contract: 'group_buy', event: 'expired', key: 901n, data: null };

    const sent = await producer.onEvent(ev);
    const counts = producer.getFanOutCounts();
    const memberCount = [u1, u2, u3].length;

    // Each member receives exactly one notification — the fan-out count must equal the member count.
    expect(sent).toBe(memberCount);
    expect(counts.get(901n)!['pool_expired']).toBe(memberCount);

    // Verify no member received more than one notification for this event.
    const userIds = [u1.id, u2.id, u3.id];
    const notifications = await db.notification.findMany({ where: { userId: { in: userIds }, template: 'pool_expired' } });
    const notifsByUser = new Map<string, number>();
    for (const n of notifications) notifsByUser.set(n.userId, (notifsByUser.get(n.userId) ?? 0) + 1);
    for (const uid of userIds) expect(notifsByUser.get(uid) ?? 0).toBeLessThanOrEqual(1);
  });
});
