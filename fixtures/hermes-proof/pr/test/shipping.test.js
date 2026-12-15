import { test } from "node:test";
import assert from "node:assert/strict";
import { shippingFor, SHIPPING_FEE } from "../src/shipping.js";

test("an empty cart ships free", () => {
  assert.equal(shippingFor(0), 0);
});

test("a small order pays the fee", () => {
  assert.equal(shippingFor(20), SHIPPING_FEE);
});

test("a big order ships free", () => {
  assert.equal(shippingFor(75), 0);
});
