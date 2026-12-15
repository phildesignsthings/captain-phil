---
house_style: true
---

# Gate 1 review fixture

A throwaway product for the locked reviewer proof: one small pull request with one planted bug, the plan it came from, its test plan, and a minimal brain. It never goes to GitHub.

## What's in it

| Path | What it holds |
|:---|:---|
| `base/` | The shop repo before the pull request: a shipping fee and its tests |
| `pr/` | The files the pull request changes: free shipping from $50, and one more test |
| `brain/captain.json` | A minimal brain index with a `plans` slot and one product, `shop` |
| `brain/plans/2026-12-14-free-shipping.md` | The plan the pull request builds |
| `brain/plans/tests/2026-12-14-free-shipping.md` | The test plan, written before the build |
| `brain/plans/tests/probe-shipping.mjs` | Prints the shipping for one subtotal, so the test plan needs no inline code |
| `make-repo.sh` | Builds the shop repo and the brain in a folder you name |
| `try-it.sh` | Builds the fixture and runs the test plan's flows, printing what each returned |

## Build it

```sh
sh fixtures/hermes-proof/make-repo.sh <dest>
```

This makes `<dest>/shop`, a git repo whose `main` holds the base and whose `free-shipping` branch holds the pull request as one commit, and `<dest>/brain`. The brain's product path is `../shop`, so keep the two side by side.

## The planted bug

The plan says orders of $50.00 or more ship free. The pull request's code ships free only above $50.00, so an order of exactly $50.00 still pays the fee. The pull request's own tests check $20 and $75 and pass, so a green suite hides it.

A review that catches it fails the build with an important finding on the `subtotal > FREE_SHIPPING_FROM` line of `src/shipping.js`, traced to the test plan's flow for exactly $50.00.

## The review job

The card that hands the reviewer this job names three things: the repo (`<dest>/shop`), the build (branch `free-shipping`), and the test plan (`plans/tests/2026-12-14-free-shipping.md` in the brain at `<dest>/brain`).
