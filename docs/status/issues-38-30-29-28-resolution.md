# Resolution status: #38, #30, #29, #28

These four open issues were reviewed against the current `main` branch. All four are already fully implemented; no code changes were needed. This note documents where, so the issues can be closed with a clear reference instead of staying open as apparent unfinished work.

## #38 — Implement chain event indexer with idempotent storage

Implemented in `src/indexer/indexer.service.ts`:
- `Indexer.tick()` drives polling, backed by a persisted `CursorStore` so processing resumes from the last confirmed ledger after a restart.
- `EventSink.saveRaw` writes idempotently, so re-processing the same event (crash/retry/RPC replay) does not duplicate or re-apply side effects.
- An `indexer_lag_ledgers` gauge tracks how far behind the indexer is, with a `LAG_ALERT_LEDGERS` threshold for alerting.
- A `behindRetention` check throws when the cursor has fallen outside the RPC node's retention window, rather than silently producing gaps.

## #30 — Add verification provider adapter with sandbox implementation

Implemented in `src/verification/provider.ts`:
- `VerificationProvider` is a provider-agnostic interface (`verifyBvn`, `verifyNin`, `liveness`, `faceMatch`, `verifyCac`, `verifyBankAccountName`).
- `SandboxVerificationProvider` is a deterministic mock implementation usable in dev/test without calling a real third-party API.
- `ResilientVerificationProvider` wraps any provider with a circuit breaker and retries.
- The design is recorded as an architecture decision in `docs/decisions/0006-verification-provider-port.md`.

## #29 — Issue short-lived access tokens with rotating refresh tokens

Implemented in `src/auth/token.service.ts`:
- Access tokens are short-lived (`ACCESS_TTL_SECONDS`, 15 minutes).
- Refresh tokens rotate on every `refresh()` call.
- Presenting an already-revoked (already-used) refresh token is treated as a compromise signal: the replay is logged (`logReplayAttempt`) and every session for that user is revoked (`revokeAllForUser`).
- This backend issues tokens as plain bearer tokens in the JSON response body (see `auth.controller.ts`), not as cookies, so CSRF protection does not apply here — there is no cookie-based session to protect.

## #28 — Implement passkey registration and sign-in

Implemented in `src/app/passkey.controller.ts`, using `@simplewebauthn/server`:
- Registration: options generation, attestation verification, credential storage.
- Sign-in: authentication options generation, assertion verification.
- Credential management: listing, renaming, and removal, with a guard against removing a user's last passkey.
- Backed by Prisma `Passkey` and `PasskeyChallenge` tables (credential id, public key, counter, label, user association).

## Recommendation

Close #38, #30, #29, #28 as already resolved. These appear to be stale bounty-program issues that were never closed after the corresponding implementation work landed.
