# Mnemonic roadmap

Planned work ordered by priority. See [README.md](README.md) for all shipped Phase 1 through Phase 5 features.

| Horizon | Item | Phase | Gate |
| :--- | :--- | :--- | :--- |
| Up next | Dual-feature recall | Phase 4 | Ready now |
| Later | Anonymized percentile API | Phase 6 | Recurring daily players |
| Later | Google Play packaging via TWA | Phase 6 | Recurring daily players |
| Later | Optional supporter cosmetics and cross-device sync | Phase 6 | Thousands of monthly active players |

## Up next

### Dual-feature recall (Phase 4)

Flash tiles with distinct colors or symbols in addition to position so rounds require combined feature and spatial recall.

## Later

Start Phase 6 only after the live web app shows recurring daily players.

### Anonymized percentile API (Phase 6)

Add a thin HTTP backend, such as Cloudflare Workers with D1 SQLite or a single Firebase HTTPS Cloud Function, to return global percentiles and score distributions for Daily Challenge, Span Test, and ranked modes.

- **No named leaderboards.** Skip named top-100 leaderboards because client-side cheating spoils top ranks and player names require user accounts, moderation, and GDPR deletion flows.
- **Client boundary.** Send completed run summaries through a fire-and-forget native `fetch()` service with no login, no PII, and no Firebase client SDK. This keeps the Angular bundle within the `1 MB` initial budget and degrades silently when offline.
- **Core server shape.** Aggregate runs into bucket counters keyed by `(runKind, mode, dateKeyOrAll, scoreBucket)` with a `count` value so percentile lookups stay fast without scanning raw per-user rows.
- **Server boundary checks.** Reject submissions where `score` exceeds the mathematical maximum for `level`, where `elapsedMs` is below the minimum possible playback plus tap duration, or where one IP exceeds a tight rate limit. Keep client gameplay and local stats unaffected when a submission fails or times out.

### Google Play packaging via TWA (Phase 6)

Wrap the live HTTPS PWA as an Android Trusted Web Activity using Bubblewrap and `/.well-known/assetlinks.json`.

- **Single codebase.** Keep one Angular codebase with automatic web updates and a one-time USD 25 Play Console fee.
- **Store release constraints.** Plan for the personal developer account closed-test requirement of 12 opted-in testers for 14 consecutive days before production access, and treat Google Play as an install option rather than an organic discovery channel.
- **Apple App Store deferral.** Defer the Apple App Store unless Mnemonic adds native-only functionality that clears Apple App Review Guideline 4.2 and justifies the annual USD 99 fee.

### Optional supporter cosmetics and cross-device sync (Phase 6)

Consider optional, ad-free monetization only after Mnemonic reaches thousands of monthly active players.

- **Non-gameplay scope.** Keep scores, percentiles, and every gameplay feature free and unaffected, skip rewarded video ads and ad-consent walls, and preserve account-free offline play.
- **Low-friction tips.** Start with a zero-SDK tip link such as Ko-fi or GitHub Sponsors.
- **Supporter unlock.** If demand warrants more, offer a one-time USD 3 to USD 5 supporter unlock for alternate color themes that pass the WCAG contrast gates, alternate Web Audio sound packs, or opt-in cloud sync for stats, daily streaks, and Span Test history.
