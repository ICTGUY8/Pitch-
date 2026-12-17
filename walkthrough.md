# Security Summary

**Reviewed Files**: 22 (`server.ts`, `src/services/apiClient.ts`, `src/screens/HiddenAdminScreen.tsx`, public React screens/components, engines, and environment configuration)
**Issues Resolved**: 6
**Dependency Audit**: `npm audit --omit=dev` verified **0 vulnerabilities**.

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Plaintext Credential Storage | `server.ts` | 168 | Admin-saved provider API keys were written to disk in plaintext inside `data/pitchiq-server-secrets.json`, and existing vault files retained default `0644` file permissions. | High | Fixed | Implemented an **AES-256-GCM Bearer Credential Vault** (`encryptVaultSecret` / `decryptVaultSecret` with provider-bound AAD, per-record IV + auth tag, and `VAULT_MASTER_KEY` support), replaced exposed key references with opaque `vault_bearer_*` handles, and enforced `0700`/`0600` POSIX permissions via `chmodSync`. |
| Server-Side Request Forgery (SSRF) | `server.ts` | 467 | Custom AI endpoints allowed saving and probing remote non-HTTPS targets, raw loopback/private/link-local IPs, decimal/hex IP encodings, or following unvalidated HTTP redirects. | High | Fixed | Added `assertSafePublicDestination` enforcing TLS (`https://` for remote providers), rejecting embedded URL credentials, blocking private/loopback/CGNAT/link-local IPv4 & IPv6 ranges (including IPv4-mapped IPv6 and integer/octal/hex hosts), verifying resolved DNS A/AAAA records before outbound requests, and setting `redirect: 'error'` on provider fetches. |
| Passcode & Brute-Force Protection | `server.ts` | 732 | Owner access depended strictly on environment config with no hashed in-panel passcode management or login attempt throttling. | High | Fixed | Added salted `crypto.scryptSync` (`hashPasscodeScrypt`) storage for owner-customized `/ops-gate` passcodes, timing-safe comparison (`crypto.timingSafeEqual`), `ADMIN_PASSCODE` environment recovery override, dual `HttpOnly` cookie + `Authorization: Bearer` HMAC-SHA256 session tokens (preventing preview-iframe lockouts), and per-IP brute-force throttling (`429` after 12 failed attempts in 15 minutes). |
| Cross-Origin Mutation & Login Guard | `server.ts` | 3248 | Admin state-changing endpoints and owner login did not consistently verify same-origin headers against cross-site forged POST requests. | Medium | Fixed | Enforced `isTrustedOriginOrClient` on `POST /api/admin/login` and all mutating `requireAdmin` routes, rejecting mismatched `Origin` headers without a trusted Bearer token or `X-Requested-With: PitchIQ-Admin` header with HTTP `403`. |
| Secret Leakage in Provider Diagnostics | `server.ts` | 294 | Upstream connection tests, model discovery errors, and inference failures could echo query-string API tokens (`?apiKey=`) or `Bearer` headers into stored `lastError` logs. | Medium | Fixed | Routed upstream errors and connection diagnostics through `redactSensitiveText`, stripping query parameters, auth headers, vault secrets, and environment secrets before saving or returning error text. |
| Match Settlement Input Bounds | `server.ts` | 4055 | Manual match settlement inputs lacked strict integer range validation on scores and status enum checks. | Low | Fixed | Validated `predictionId` type, constrained `homeGoals` and `awayGoals` to integers within `0–30`, and whitelisted `matchStatus` values (`FINISHED`, `POSTPONED`, `CANCELLED`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Browser Isolation & Headers | `server.ts` | Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, restrictive `Permissions-Policy`, and `Content-Security-Policy` (`object-src 'none'`, `base-uri 'self'`) while preserving AI Studio preview iframe compatibility (`frame-ancestors 'self' https://aistudio.google.com https://*.google.com`). |
| Team Crest URL Hygiene | `server.ts`, `src/components/TeamCrestBadge.tsx` | Server validates and caches API-Football / football-data crest URLs over public `https://` only (`safeCrestHttpsUrl`), and UI renders standard `<img>` tags with an automatic SVG crest shield fallback on load error. |
| Public Feed Sanitization | `server.ts`, `src/screens/*` | Public `/api/public/dashboard` never queries or returns `secrets`, admin provider configs, API keys, or internal failure notices, and strips operator-facing copy via `sanitizePublicCopy`. |
| Public Route Rate Limiting | `server.ts` | Enforces per-IP sliding-window throttling (`120 req/min`) on `/api/public/dashboard` and bounded server payloads (`1mb` JSON body limit). |

---

## PoC Verification

### 1. Encrypted Bearer Credential Vault & Zero-Leakage Guarantee
#### Summary
| Field | Value |
|---|---|
| Issue Type | Credential Storage & Secret Exposure |
| Impact | High |
| Affected File | `server.ts:168-293` |
| Test Scenario | Save a test API token (`sk_live_test_token_...`) via `POST /api/admin/providers/api_football/key`, inspect API response JSON, and inspect on-disk `data/pitchiq-server-secrets.json` |

#### How It Was Fixed
Admin-saved API tokens are encrypted at rest with AES-256-GCM using a 32-byte key (`VAULT_MASTER_KEY` or server-generated `vaultMasterKeyHex`) and provider-specific Associated Authenticated Data (`pitchiq:<providerId>`). Only masked hints and opaque `vault_bearer_<digest>` handles are sent back to `/ops-gate`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Test token submitted via authenticated `POST /api/admin/providers/api_football/key` | Request authenticated via `Bearer` session token |
| 2 | `encryptVaultSecret` (`server.ts:168`) encrypts token with fresh 12-byte IV & GCM auth tag and `saveSecrets` sets `0600` file permissions | Encrypted ciphertext written; live dir `700` & file `600` verified |
| 3 | Response JSON and `data/pitchiq-server-secrets.json` scanned for plaintext secret | `200 OK`, `PLAIN_LEAKED: false`, `BEARER_REF: true` (`vault_bearer_*`), `AES_GCM_AT_REST: true` |

#### Conclusion
**Fix Verified** - Neither the admin dashboard JSON nor on-disk storage contains plaintext API keys, and file access is restricted to `0600`.

---

### 2. SSRF Endpoint Blocking on Provider Registration & Discovery
#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery (SSRF) |
| Impact | High |
| Affected File | `server.ts:467-478`, `server.ts:3789` |
| Test Scenario | Submit 6 restricted endpoints via `POST /api/admin/providers`: cloud metadata (`http://169.254.169.254/latest/meta-data/`), IPv4 loopback (`https://127.0.0.1/v1`), integer IP (`https://2130706433/v1`), IPv4-mapped IPv6 (`https://[::ffff:127.0.0.1]/v1`), cleartext HTTP (`http://api.openai.com/v1`), and embedded credentials (`https://user:pass@api.openai.com/v1`) |

#### How It Was Fixed
`assertSafePublicDestination` validates protocol, strips embedded credentials, rejects non-canonical numeric/hex/octal hostnames, checks private/loopback/metadata IPv4/IPv6 blocks, and validates DNS resolution before any outbound request.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Each malicious URL arrives at `POST /api/admin/providers` | Enters provider URL guard |
| 2 | `assertSafePublicDestination` (`server.ts:467`) rejects non-HTTPS, userinfo, and private/numeric/mapped hosts | Validation error returned before `fetch` |
| 3 | Final HTTP status array across all 6 probes | `[400, 400, 400, 400, 400, 400]` (**Blocked Safely**) |

#### Conclusion
**Fix Verified** - All tested metadata, loopback, encoded IP, unencrypted HTTP, and credential-stuffed SSRF payloads are rejected with `400 Bad Request` prior to any network call.

---

### 3. Owner Passcode (`scrypt`), Session Auth, CSRF & Brute-Force Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Authentication Bypass, CSRF & Brute-Force |
| Impact | High |
| Affected File | `server.ts:732-797`, `server.ts:3248-3415` |
| Test Scenario | Unauthenticated read, forged header bypass (`x-admin-passcode`), cross-origin `POST /api/admin/login` (`origin: https://evil.example`), custom passcode update, invalid current-code change, recovery login, and 13 rapid invalid login attempts |

#### How It Was Fixed
Custom passcodes are hashed with random 16-byte salts via `crypto.scryptSync`. Mutating admin and login endpoints verify origin trust (`isTrustedOriginOrClient`), enforce strict HMAC-signed `HttpOnly` cookie / `Authorization: Bearer` tokens, and rate-limit repeated failed attempts.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET /api/admin/state` & legacy `x-admin-passcode` header probe | Rejected `401 Unauthorized` |
| 2 | Cross-origin `POST /api/admin/login` & `POST /api/admin/settings` with `origin: https://evil.example` | Rejected `403 Forbidden` by `isTrustedOriginOrClient` |
| 3 | Valid owner login -> `200 OK` (`HttpOnly` cookie + Bearer token); passcode change with bad current (`403`) vs valid current (`200`); login with new passcode (`200`) and `ADMIN_PASSCODE` recovery (`200`) | All assertions passed (`200` / `403` as expected) |
| 4 | 13 consecutive invalid login attempts from the same IP | Attempts 1–12 return `401`; attempt 13 throttled with `429 Too Many Requests` |

#### Conclusion
**Fix Verified** - Legacy header bypasses and cross-origin login/mutation attempts are blocked, `scrypt`-hashed passcodes and `ADMIN_PASSCODE` recovery work reliably, and automated brute-force guessing is throttled at `429`.

---

### 4. Odds Calibration (`1.44–2.20`) & Input Validation Verification
#### Summary
| Field | Value |
|---|---|
| Issue Type | Numeric Bounds & Filtering Integrity |
| Impact | Low |
| Affected File | `server.ts:4055`, `src/engine/poissonEngine.ts:181-225` |
| Test Scenario | Submit out-of-range settlement score (`homeGoals: 99, awayGoals: -1`) to `POST /api/admin/manual-settle`, and run Dixon-Coles candidate builder against heavy `1.25/1.35` favorite odds vs `1.82/1.76` value odds |

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/admin/manual-settle` receives `homeGoals: 99, awayGoals: -1` | Rejected `400 Bad Request` |
| 2 | `buildCandidatePredictions` evaluates `1.25` / `1.35` prices vs `1.82` / `1.76` prices | Sub-`1.44` favorites completely excluded (`LOW_EXCLUDED: true`); `1.82` and `1.76` picks (`1.70–2.00` value debate range) shortlisted with verified HTTPS crests (`VALUE_DEBATE_BAND_OK: true`) |
| 3 | Live `/api/public/dashboard` payload checked for banned strings (`Free Public Match Feed`, `UTC+3`, `free tier`, `rejected by their APIs`) | `200 OK`, `feedNotice: null`, `0` banned strings, `0` out-of-band pending odds |

#### Conclusion
**Fix Verified** - Score settlement inputs are strictly bounded, sub-`1.44` odds are blocked, and public endpoints return clean calibrated data only.
