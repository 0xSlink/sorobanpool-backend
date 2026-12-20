# Data retention and deletion schedule

How long each category of personal and operational data is kept, why, and which job deletes it. Written for the
Nigeria Data Protection Act (NDPA) 2023: personal data must be kept no longer than the purpose needs, and the purpose
and retention must be documented.

- **Retention** is the proposed period after the trigger shown. Periods are proposals for legal and ops review.
- **Legal basis** is a placeholder (`TBD`) until counsel confirms it: the candidates are contract, legal obligation,
  legitimate interest and consent.
- **Enforced by** names the job that deletes the data, or **Gap** when nothing deletes it today.

Nothing on-chain can be deleted: contracts store only hashes and amounts (no names, phones or documents), and the
indexed copies of on-chain data (`ChainEvent`, `Pool`, `Commitment`, `Bond`) are public by nature. They are listed so
every table is covered.

## Risk score components (#300)

The admin view at `GET /admin/risk/score-components` breaks the per-supplier risk score into two independently
documented components. Results are sorted by supplier address so the table order is stable.

| Component | Formula | Denominator |
|---|---|---|
| `disputeRate7d` | disputed delivered pools ÷ delivered pools | Pools in `Delivered` or `Settled` state whose `deliveredAt` falls within 7 days |
| `failureRate7d` | failed pools ÷ completed pools | Pools in `Failed`, `Expired`, `Cancelled`, or `Settled` state whose `endedAt` falls within 7 days |
| `score` | 0.5 × `disputeRate7d` + 0.5 × `failureRate7d` | Equal-weight combination; both inputs are in [0, 1] so the score is in [0, 1] |

A supplier with no activity in the 7-day window contributes all-zero components (no division by zero).

## Address reuse metric (#301)

`GET /admin/risk/address-reuse` detects repeated tight pairings of organizer and member addresses across pools,
which may indicate wash trading or coordinated group manipulation.

A pairing is flagged when **both** of these hold:
1. The organizer–member pair appears together in at least `ADDRESS_REUSE_MIN_POOLS` = 3 pools.
2. The pair's share of either the organizer's total pools or the member's total pools is at or above
   `ADDRESS_REUSE_SHARE_ALERT` = 0.60 (60%).

Results are ordered by pool count descending, then by organizer and member addresses ascending, so the most
significant pairings appear first and the order is stable for identical counts.



| Category | Tables | Personal data | Retention | Legal basis | Enforced by |
|---|---|---|---|---|---|
| OTP challenges | `OtpChallenge` | phone, hashed code | 24 h after `expiresAt` (codes expire in 5 min, `OTP_TTL_MS`) | TBD | **Gap**: expired and consumed rows are kept forever |
| Passkey challenges | `PasskeyChallenge` | user id (registration only) | Until used, at most 24 h after `expiresAt` (5 min, `CHALLENGE_TTL_MS`) | TBD | Partial: deleted on use (`passkey.controller.ts`); **Gap**: unused expired rows are kept |
| Sessions (refresh tokens) | `Session` | user id, token hash | 30 days after `expiresAt` or `revokedAt` (tokens live 30 days, `REFRESH_TTL_MS`) | TBD | **Gap**: expired and revoked rows are kept forever |
| Accounts | `User`, `UserRole`, `Passkey`, `TraderProfile` | phone, display name, wallet address, market | While the account is active; on closure, delete or anonymise after the longest dependent retention below | TBD | **Gap**: no account closure or deletion flow |
| Supplier KYB | `SupplierProfile` | business name, CAC number, address, masked bank account | Life of the supplier relationship plus a period set by legal (commonly 5 to 6 years for KYB records) | TBD (likely legal obligation) | **Gap** |
| KYC records | `VerificationRecord` | provider result (encrypted, AES-256-GCM), provider reference | Period set by legal after the check (commonly 5 years); the on-chain attestation holds only a salted hash | TBD (likely legal obligation) | **Gap** |
| Evidence | `Evidence` plus objects in the evidence bucket | delivery and dispute photos, video, documents | 1 year after the pool or dispute closes, longer when a dispute is open or under appeal | TBD | **Gap**: neither rows nor stored objects are deleted |
| Notifications | `Notification` | user id, template payload (names, amounts) | 90 days after `sentAt` (or after the last failed attempt) | TBD | **Gap** |
| Audit log | `AuditLog` | admin actor id, target user id, action data | Period set by legal and security review (commonly 1 to 7 years) | TBD (likely legitimate interest) | **Gap** (by design it must not be editable; deletion should only be age-based) |
| Idempotency keys | `IdempotencyKey` | user id, stored response | 24 h to 7 days after `createdAt` | TBD | **Gap** (an Idempotency-Key cleanup job is tracked separately) |
| Fee sponsorship counters | `SponsorUsage` | user id per day | 30 days after `day` | TBD | **Gap** |
| Naira transfers | `AnchorTransfer` | user id, amounts, anchor references | Period set by legal for payment records (commonly 5 to 6 years) | TBD (likely legal obligation) | **Gap** |
| Pending pools | `PendingPool` | organizer wallet, hub address and contact | Until the pool is indexed; delete unclaimed rows 7 days after `fillDeadline` | TBD | **Gap** |
| Offers | `Offer` | supplier id (business data, not personal) | While live, then as long as pools reference them | n/a | `expireOffers` (maintenance) marks them `EXPIRED`; nothing deletes them |
| FX quotes | `FxQuote` | none | 90 days (one row a minute) | n/a | **Gap**: grows by ~1,440 rows a day |
| Raw chain events | `ChainEvent` | wallet addresses (public on-chain) | 180 days (`CHAIN_EVENT_RETENTION_DAYS`) for final pools and contract-wide events; kept forever for non-final pools and unknown ownership | n/a | `pruneChainEvents` (maintenance), bounded batches; policy in `docs/architecture.md` (#90) |
| Indexed read model | `IndexerCursor`, `Pool`, `Commitment`, `Dispute`, `Bond` | wallet addresses (public on-chain) | Kept: current state, rebuilt from chain events | n/a | Not applicable |

Rate-limit counters (`src/app/rate-limit.ts`) live in process memory, reset every window, and are not persisted.

## Follow-ups

Every **Gap** above needs a deletion job. They fit the existing `maintenance` runner (`src/workers/runners.ts`, every
5 minutes; `src/workers/maintenance.ts`), which already owns `expireOffers`, using `deleteMany` with an age filter
and a row limit per run, so a large backlog drains gradually. Evidence deletion must also delete the stored object,
not only the row. These are listed as follow-ups in the PR that added this document.

Review this table whenever a Prisma model is added: every model in `prisma/schema.prisma` should appear above.
