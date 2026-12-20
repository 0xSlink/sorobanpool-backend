/**
 * Local development seed (#150): a verified supplier with live offers, an organizer, traders and pools
 * in Open, Filled, Delivered and Settled states, with commitments.
 *
 *   pnpm seed              (small profile, default)
 *   pnpm seed -- --profile medium
 *   pnpm seed -- --profile large
 *
 * Idempotent: every row has a fixed id and is upserted, so running it twice creates no duplicates. Refuses to run
 * when NODE_ENV=production or STELLAR_NETWORK=mainnet. The pools are read-model rows only; nothing is sent on-chain.
 */
import { existsSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import type { PrismaClient } from '../generated/prisma/client.js';
import { createPrisma } from '../persistence/prisma-stores.js';

export class SeedRefused extends Error {}

/** Throws unless the environment is clearly not production. */
export function assertSeedAllowed(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production') throw new SeedRefused('refusing to seed: NODE_ENV=production');
  if (env.STELLAR_NETWORK === 'mainnet') throw new SeedRefused('refusing to seed: STELLAR_NETWORK=mainnet');
}

export type SeedProfile = 'small' | 'medium' | 'large';

export const SEED_PROFILES: Record<SeedProfile, { traders: number; offers: number; poolsPerState: number; commitmentsPerPool: number }> = {
  small: { traders: 3, offers: 2, poolsPerState: 1, commitmentsPerPool: 3 },
  medium: { traders: 25, offers: 10, poolsPerState: 5, commitmentsPerPool: 10 },
  large: { traders: 100, offers: 40, poolsPerState: 20, commitmentsPerPool: 25 },
};

export function resolveSeedProfile(name: string | undefined): SeedProfile {
  const n = (name ?? 'small').toLowerCase();
  if (n === 'small' || n === 'medium' || n === 'large') return n;
  throw new SeedRefused(`unknown seed profile "${name}" (expected small, medium, or large)`);
}

/** Deterministic, valid Stellar addresses for seeded actors (never funded, never used to sign). */
const address = (n: number): string => Keypair.fromRawEd25519Seed(Buffer.alloc(32, n)).publicKey();

const SUPPLIER = { id: 'seed-supplier', phone: '+2348000000101', name: 'Ada Foods (seed)' };
const ORGANIZER = { id: 'seed-organizer', phone: '+2348000000102', name: 'Bayo Organizer (seed)' };

const POOL_STATES = ['Open', 'Filled', 'Delivered', 'Settled'] as const;

export interface SeedSummary {
  profile: SeedProfile;
  users: number;
  offers: number;
  pools: number;
  commitments: number;
}

export async function seed(prisma: PrismaClient, now = new Date(), profileName: SeedProfile = 'small'): Promise<SeedSummary> {
  const profile = SEED_PROFILES[profileName];
  const day = 24 * 60 * 60 * 1000;
  const traders = Array.from({ length: profile.traders }, (_, i) => {
    const n = i + 1;
    return { id: `seed-trader-${n}`, phone: `+23481${String(n).padStart(8, '0')}`, name: `Trader ${n} (seed)`, wallet: address(10 + n) };
  });
  const people = [
    { ...SUPPLIER, role: 'SUPPLIER', wallet: address(1) },
    { ...ORGANIZER, role: 'ORGANIZER', wallet: address(2) },
    ...traders.map((t) => ({ id: t.id, phone: t.phone, name: t.name, role: 'TRADER', wallet: t.wallet })),
  ];
  for (const p of people) {
    await prisma.user.upsert({
      where: { id: p.id },
      create: { id: p.id, phone: p.phone, displayName: p.name, walletAddress: p.wallet },
      update: {},
    });
    await prisma.userRole.upsert({
      where: { userId_role: { userId: p.id, role: p.role } },
      create: { userId: p.id, role: p.role, level: 1 },
      update: {},
    });
  }
  for (const t of traders) {
    await prisma.traderProfile.upsert({
      where: { userId: t.id },
      create: { userId: t.id, market: 'Wuse Market', state: 'FCT', lga: 'AMAC' },
      update: {},
    });
  }
  await prisma.supplierProfile.upsert({
    where: { userId: SUPPLIER.id },
    create: {
      userId: SUPPLIER.id, businessName: SUPPLIER.name, cacNumber: 'RC0000000', address: '1 Seed Road, Abuja',
      state: 'FCT', lga: 'AMAC', categories: ['grains', 'oil'], deliveryAreas: [{ state: 'FCT' }],
      bankName: 'Seed Bank', bankAccountMasked: '******0000', kybStatus: 'APPROVED',
    },
    update: {},
  });
  await prisma.fxQuote.upsert({
    where: { id: 'seed-fx' },
    create: { id: 'seed-fx', pair: 'USDC/NGN', rate: '1500', sources: [{ name: 'seed', rate: '1500' }] },
    update: {},
  });

  const offers = Array.from({ length: profile.offers }, (_, i) => {
    const n = i + 1;
    const isRice = i % 2 === 0;
    return {
      id: `seed-offer-${n}`,
      title: isRice ? `Long-grain rice ${n}, 50kg bag` : `Vegetable oil ${n}, 25L keg`,
      unitLabel: isRice ? 'bag' : 'keg',
      category: isRice ? 'grains' : 'oil',
      tiers: isRice ? [[10, '72000'], [50, '69000'], [100, '66500']] : [[20, '48000'], [80, '45500']],
    };
  });
  for (const o of offers) {
    const tiersNgn = o.tiers.map(([minUnits, priceNgn]) => ({ minUnits, priceNgn }));
    await prisma.offer.upsert({
      where: { id: o.id },
      create: {
        id: o.id, supplierId: SUPPLIER.id, title: o.title, description: `${o.title}, delivered to the hub (seed data).`,
        unitLabel: o.unitLabel, category: o.category, images: [], tiersNgn,
        tiersUsdc: tiersNgn.map((t) => ({ minUnits: t.minUnits, unitPrice: String(BigInt(String(t.priceNgn)) * 10_000_000n / 1500n) })),
        fxQuoteId: 'seed-fx', moq: Number(o.tiers[0]![0]), maxUnits: 5000, maxPerMember: 200, leadTimeHours: 72,
        deliveryAreas: [{ state: 'FCT' }], validUntil: new Date(now.getTime() + 30 * day), offerHash: '', status: 'LIVE',
      },
      update: {},
    });
  }

  let commitments = 0;
  let poolIndex = 0;
  for (const state of POOL_STATES) {
    for (let p = 0; p < profile.poolsPerState; p++) {
      const id = BigInt(9001 + poolIndex);
      poolIndex++;
      const units = 10 + (poolIndex % 5) * 5;
      const ended = state === 'Settled';
      await prisma.pool.upsert({
        where: { id },
        create: {
          id, offerId: offers[poolIndex % offers.length]!.id, organizerAddress: address(2), supplierAddress: address(1), hubAddress: 'Wuse Market, Abuja',
          hubContact: ORGANIZER.phone, hubHash: '', pickupWindow: { from: '09:00', to: '17:00' }, state,
          totalUnits: units, currentUnitPrice: '480.0000000', fillDeadline: new Date(now.getTime() + (state === 'Open' ? 3 : -3) * day),
          filledAt: state === 'Open' ? null : new Date(now.getTime() - 2 * day),
          deliveredAt: state === 'Delivered' || ended ? new Date(now.getTime() - day) : null,
          endedAt: ended ? now : null, receivedUnits: state === 'Delivered' || ended ? units : null,
          shareSlug: `seed-pool-${poolIndex}`,
        },
        update: {},
      });
      const memberCount = Math.min(profile.commitmentsPerPool, traders.length);
      for (let j = 0; j < memberCount; j++) {
        const t = traders[j]!;
        const share = Math.max(1, Math.floor(units / memberCount));
        await prisma.commitment.upsert({
          where: { poolId_memberAddress: { poolId: id, memberAddress: t.wallet } },
          create: { poolId: id, memberAddress: t.wallet, units: share, paid: String(share * 480), pickedUp: ended },
          update: {},
        });
        commitments++;
      }
    }
  }

  return { profile: profileName, users: people.length, offers: offers.length, pools: POOL_STATES.length * profile.poolsPerState, commitments };
}

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main(): Promise<void> {
  // Same `.env` loading as main.ts (shell variables win), then the guard, so NODE_ENV in `.env` is honoured too.
  if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');
  assertSeedAllowed(process.env);
  const url = process.env.DATABASE_URL;
  if (!url) throw new SeedRefused('DATABASE_URL is not set (copy .env.example to .env)');
  const profile = resolveSeedProfile(argValue(process.argv.slice(2), '--profile'));
  const started = Date.now();
  const prisma = createPrisma(url);
  try {
    const s = await seed(prisma, new Date(), profile);
    const ms = Date.now() - started;
    console.log(`seeded (${s.profile}): ${s.users} users, ${s.offers} offers, ${s.pools} pools, ${s.commitments} commitments in ${ms}ms`);
    console.log('re-running is safe: existing seed rows are left unchanged');
  } finally {
    await prisma.$disconnect();
  }
}

// Run only when executed directly (`node dist/dev/seed.js`), not when imported by the tests.
if (process.argv[1]?.endsWith('seed.js')) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
