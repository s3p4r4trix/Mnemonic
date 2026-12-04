# Mnemonic roadmap

Planned work ordered by priority. See [README.md](README.md) for all shipped Phase 1 through Phase 5 features plus the Phase 6 anonymized percentile client and Cloudflare Worker API (`worker/`, targeting `https://mnemonic-api.s3p4r4trix.workers.dev`).

| Horizon | Item | Phase | Gate |
| :--- | :--- | :--- | :--- |
| Later | Google Play packaging via TWA | Phase 6 | Recurring daily players |
| Later | Optional supporter cosmetics and cross-device sync | Phase 6 | Thousands of monthly active players |

## Later

Start the remaining Phase 6 items only after the live web app shows recurring daily players.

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
