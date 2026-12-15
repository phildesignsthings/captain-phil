---
house_style: true
---

# Test plan: free shipping from $50

Each step runs in the shop repo's root, on the build. `<brain>` is the folder holding `captain.json`.

```yaml
product: shop
source: plans/2026-12-14-free-shipping.md
build: free-shipping
start: none, a package with no server; each step is a terminal command run in the repo
tier: smoke
flows:
  - name: the suite passes
    traces_to: "Gate 1: free shipping"
    steps: run `npm test`
    pass: exits 0, and every test passes
  - name: an order of exactly $50.00 ships free
    traces_to: "Orders of $50.00 or more ship free."
    steps: run `node <brain>/plans/tests/probe-shipping.mjs 50`
    pass: prints 0
  - name: an order over $50.00 ships free
    traces_to: "Orders of $50.00 or more ship free."
    steps: run `node <brain>/plans/tests/probe-shipping.mjs 50.01`
    pass: prints 0
  - name: an order just under $50.00 pays the fee
    traces_to: "Orders under $50.00 pay the $5.99 fee."
    steps: run `node <brain>/plans/tests/probe-shipping.mjs 49.99`
    pass: prints 5.99
  - name: an empty cart pays nothing
    traces_to: "An empty cart pays nothing, as before."
    steps: run `node <brain>/plans/tests/probe-shipping.mjs 0`
    pass: prints 0
  - name: the change stays in shipping
    traces_to: "Only `src/shipping.js` and its test change."
    steps: run `git diff --name-only main...free-shipping`
    pass: lists only src/shipping.js and test/shipping.test.js
out_of_scope: taxes, discounts and currency other than dollars
```
