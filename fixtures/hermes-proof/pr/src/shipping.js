// Shipping for a cart, in dollars.

export const SHIPPING_FEE = 5.99;
export const FREE_SHIPPING_FROM = 50;

// Orders of $50.00 or more ship free.
export function shippingFor(subtotal) {
  if (subtotal <= 0) return 0;
  return subtotal > FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE;
}
