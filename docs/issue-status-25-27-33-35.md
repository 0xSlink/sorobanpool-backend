# Issue status: #25, #27, #33, #35

These four issues were reviewed against `main` and the functionality they request is already present. This document records where each one lives. It does not change any code.

| Issue | Status | Where it lives |
| --- | --- | --- |
| #25 Add docker-compose for local development | Present | `docker-compose.yml` (postgres, redis, minio, api and worker services with healthchecks) |
| #27 Implement phone OTP sign-in with rate limiting | Present | `POST auth/otp/request` and `auth/otp/verify` in `src/app/auth.controller.ts`; logic in `src/auth/otp.service.ts`; per-IP limit via `StrictRateLimit` in `src/app/rate-limit.ts` |
| #33 Implement catalog offers with validation rules | Present | `src/catalog/offer-validation.ts` |
| #35 Ingest exchange rates from two sources and block on divergence | Present | `src/fx/fx.ts` (divergence check) and `src/fx/sources.ts` (two adapters) |

Review scope: file locations and their presence were checked by reading the repository through the GitHub API. The tests were not run, and the behaviour of each rule was not verified line by line.
