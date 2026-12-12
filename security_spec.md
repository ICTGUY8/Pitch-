# PitchIQ Web Security Specification

## Data Invariants
1. Public website visitors are unauthenticated and have **read-only** access (`get`, `list`) strictly to `/public_fixtures`, `/public_predictions`, `/public_combinations`, and `/public_metadata`.
2. Public clients are **strictly forbidden** (`create`, `update`, `delete` denied) from writing to any Firestore collection.
3. Document IDs on public `get` paths must satisfy `^[a-zA-Z0-9_\-]+$` and max length 128 to prevent path poisoning.
4. All administrative collections (`/admin_settings`, `/admin_providers`, `/admin_quotas`) are strictly denied (`allow read, write: if false`) from any client SDK access; only server-side Admin SDK / Cloud Functions may access them.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Client `create` on `/public_predictions/pred_1` (public write injection)
2. Client `update` on `/public_predictions/pred_1` flipping `settlementStatus` to `WON`
3. Client `delete` on `/public_predictions/pred_1` (erasing losses)
4. Client `create` on `/public_combinations/combo_10` (forged slip odds)
5. Client `update` on `/public_combinations/combo_10` (altering legs)
6. Client `create` on `/public_fixtures/fx_1` (synthetic fixture injection)
7. Client `update` on `/public_metadata/summary` (altering running hit-rate)
8. Client `read` on `/admin_settings/default` (exposing admin settings/thresholds)
9. Client `list` on `/admin_providers` (exposing provider URLs/metadata)
10. Client `read` on `/admin_quotas/daily` (scraping internal quota usage)
11. Client `get` on `/public_predictions/../../admin_settings/default` (invalid ID traversal)
12. Client `write` on `/arbitrary_collection/doc1` (catch-all fallback test)
