// Shipping for a cart, in dollars.

export const SHIPPING_FEE = 5.99;

export function shippingFor(subtotal) {
  if (subtotal <= 0) return 0;
  return SHIPPING_FEE;
}
