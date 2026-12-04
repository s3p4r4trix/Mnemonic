# Mnemonic roadmap

Planned work ordered by priority. See [README.md](README.md) for shipped Phase 1 through Phase 5 features and the Phase 6 anonymized percentile client and Cloudflare Worker API (`worker/`, targeting `https://mnemonic-api.s3p4r4trix.workers.dev`).

| Horizon | Item | Phase | Gate |
| :--- | :--- | :--- | :--- |
| Later | Manual local JSON backup export and import | Phase 6 | Recurring daily submitters in D1 (`usage_summary`) |
| Later | Low-friction supporter tips (Ko-fi or GitHub Sponsors) | Phase 6 | Recurring monthly active submitters in D1 (`usage_summary`) |

## Distribution

Mnemonic ships as an offline-ready PWA on GitHub Pages, where Chrome Android and Safari iOS install it directly without app-store fees or review gates.

- **Deferred native wrappers.** Skip Google Play Trusted Web Activity packaging unless Mnemonic moves to a root domain that can host `/.well-known/assetlinks.json` (project pages under `/Mnemonic/` cannot) and justifies the USD 25 Play Console fee plus the 12-tester 14-day closed test. Skip the Apple App Store unless Mnemonic adds native-only functionality that clears Apple App Review Guideline 4.2 and justifies the annual USD 99 fee.

## Later

Measure traffic gates in Cloudflare D1 (`usage_summary` and `usage_visitors` from `worker/migrations/0002_usage_and_daily_dedup.sql`) via Cloudflare Dashboard D1 Console or Wrangler rather than adding a public analytics endpoint.

### Manual local JSON backup export and import (Phase 6)

Let players export and import local history as a portable JSON file without accounts, sync servers, or PII.

- **Backed-up keys.** Include ranked stats (`mnemonic:stats:v6`), Daily Challenge history (`mnemonic:daily:v1`), and Span Test history (`mnemonic:span-test`) with schema validation on import.
- **Explicit conflict handling.** Replace or merge imported mode records cleanly without losing bounded history or requiring cross-device login.

### Low-friction supporter tips (Phase 6)

Add an optional zero-SDK tip link such as Ko-fi or GitHub Sponsors after `usage_summary` shows steady monthly active submitters.

- **No paywalls or ads.** Keep all modes, themes, Web Audio sounds, percentiles, and offline features free and untouched, with zero ads or consent banners.
