# megLURE

One button: **Scan**. It returns links to public GitHub repos that look like lures (fake Nitro generators, keygens, token/wallet stealers, cheat "executors", package typosquats) so they can be reviewed and reported. **Export TXT** saves `links.txt` with the links only, one per line.

Live: https://wickscope.github.io/megalodon-lure-mobile/

Nothing is downloaded or run. Only GitHub search metadata is read.

## How it finds repos (stars are not used as a positive signal)

1. **Date slicing.** GitHub search caps each query at 1,000 hits, so every lure family is searched over the last 30 days of `created:` dates, and any slice that returns a full page is bisected.
2. **Owner hop.** Lure farms publish many repos from one account, so the owners of the best hits get one `user:` search to pull in siblings.
3. **Weak-signal scoring** (`src/lib/score.ts`): lure phrase and name precision, tiny repo size (payload lives in releases), pushed-once-then-abandoned, keyword-stuffed topics with no license, issues switched off, throwaway-style owner names, and campaign overlap (several lures per account, same repo name or copy-pasted description under different accounts). Stars only count as an anomaly (stars with no forks or issues, or a spike on a brand-new repo). Organic forks plus issues plus a license push a repo down.
4. **No duplicates.** Results are keyed by GitHub's repo id and canonical lowercase URL, forks are dropped, renames are followed, and every link ever returned is remembered in the browser (`localStorage` key `megLURE:library:v2`) so later scans only add new ones. Updating the app drops the previous key once so a device starts fresh.

## Rate limits and secrets

The scan calls GitHub's public search API from the browser with **no token**, so no secret exists anywhere in the app or repo. Unauthenticated search is about 10 requests a minute; the scan reads GitHub's rate-limit headers and waits, and returns a partial result with a note if the limit is hit. If a higher limit is ever needed, put a token in a server-side proxy, never in this client.

## Develop

```
npm ci
npm run build:pages   # static build into dist-pages/
npm test
```

GitHub Actions (`.github/workflows/pages.yml`) builds and deploys `dist-pages/` to GitHub Pages on every push to `main`.
