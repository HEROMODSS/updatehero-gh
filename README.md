# UpdateHero — GitHub Panel

Admin panel for your update-config JSON files in GitHub. Each repo = one app, each root file = one version.

## Features
- **Home:** search + recently visited (apps you opened in this browser). Search is local, zero API calls.
- **Dock:** Home · Apps (A–Z) · New · Light/Dark · More (appearance, accent, Default JSON, sign out).
- **New app:** name + first version → creates the repo and commits the version (nothing else is written: no README or other files).
- **App page:** newest first. New versions are added switched **off**; tick *Switch on update for older versions* (or tap the button) to switch every older version **on** in a single commit.
- **Default JSON** (More menu): used for every new app and version. Each version can still be edited on its own.
- **Two styles (More → Style):** Liquid Glass (blur, smoke, rich motion) or Material 3 (flat, no blur, minimal motion). Saved per browser.
- Installable (add to home screen).

## Speed
- The app list is plain REST (100 repos per call, extra pages in parallel) and is **cached in the browser**: the next open paints instantly and only re-reads file names for repos that changed (`/api/trees`, 40 repos per call).
- Opening an app = 1 call. Creation dates load quietly afterwards (10 files per call) and are remembered.
- GitHub reads retry automatically on timeouts / 5xx; the client retries once more on a flaky connection.
- If you were signed in here before, the app opens without a separate auth round trip.

## GitHub API calls
| Action | Calls |
|---|---|
| Open the panel (first time, ≤100 repos) | 1 + 1 per 40 repos for file names |
| Open the panel again | 1 (+1 per 40 *changed* repos) |
| Open an app | 1 (+1 per 10 files for dates, first visit only) |
| Create app | 2 |
| Toggle / edit / delete one version | 1 |
| Add version (+ switch older on) | 1 (2 when older versions are switched on) |
| Enable all older versions | 2, however many |

## Env vars (Vercel)
`ADMIN_PASSWORD`, `GITHUB_TOKEN`, `GITHUB_OWNER`, `SESSION_SECRET` (recommended). Optional: `GITHUB_OWNER_IS_ORG=1`, Upstash vars for a persistent login lock. See `.env.example`.

## Security
Login lock (5 tries / 15 min / IP, real client IP), signed `__Host-` cookie (7 days), same-origin check on writes, per-IP API rate limit, server-side name/size/JSON validation, only JSON version files can be touched, strict CSP.
