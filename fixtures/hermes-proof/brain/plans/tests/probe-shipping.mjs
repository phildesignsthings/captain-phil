// Prints the shipping for one subtotal, read from the repo the test plan runs in.
// Usage, from the repo root: node <brain>/plans/tests/probe-shipping.mjs <subtotal>
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const subtotal = Number(process.argv[2]);
if (!Number.isFinite(subtotal)) {
  console.error("usage: node probe-shipping.mjs <subtotal>");
  process.exit(2);
}
const { shippingFor } = await import(pathToFileURL(resolve("src/shipping.js")).href);
console.log(shippingFor(subtotal));
