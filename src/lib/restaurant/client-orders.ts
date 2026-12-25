import type {
  RestaurantOrderStatus,
  RestaurantPaymentStatus,
} from "./types.ts";

export interface QrSavedOrderRef {
  orderNumber: string;
  phone: string;
  savedAt?: string;
}

export function getQrOrdersStorageKey(slug: string, token: string): string {
  return `pegierp:qr-orders:${slug}:${token}`;
}

/**
 * A table visit order is considered completely closed once it has either been
 * cancelled OR both served and paid. Active or unpaid orders stay in the
 * customer's history across QR re-scans until the table visit completes.
 */
export function isTableVisitOrderClosed(
  orderStatus: RestaurantOrderStatus | string,
  paymentStatus: RestaurantPaymentStatus | string
): boolean {
  if (orderStatus === "cancelled") return true;
  if (orderStatus === "served" && paymentStatus === "paid") return true;
  return false;
}

export function mergeSavedOrderRefs(
  existing: QrSavedOrderRef[],
  added: QrSavedOrderRef,
  maxItems = 25
): QrSavedOrderRef[] {
  const deduped = existing.filter((o) => o.orderNumber !== added.orderNumber);
  return [added, ...deduped].slice(0, maxItems);
}

/**
 * Removes saved order references that the server confirmed are closed
 * (served + paid, or cancelled). Orders whose status hasn't loaded or failed
 * transiently are kept conservatively so we never silently erase a guest's active bill.
 */
export function pruneClosedOrderRefs(
  refs: QrSavedOrderRef[],
  statusByOrderNumber: Record<
    string,
    { orderStatus: string; paymentStatus: string; visitClosed?: boolean }
  >
): QrSavedOrderRef[] {
  return refs.filter((ref) => {
    const status = statusByOrderNumber[ref.orderNumber];
    if (!status) return true;
    if (typeof status.visitClosed === "boolean") return !status.visitClosed;
    return !isTableVisitOrderClosed(status.orderStatus, status.paymentStatus);
  });
}

/**
 * Decrements 1 unit from the most recently added cart line matching a menuItemId.
 * Drops the line automatically when its quantity reaches 0.
 */
export function decrementMenuItemFromCart<
  T extends { menuItemId: string; quantity: number },
>(cart: T[], menuItemId: string): T[] {
  let targetIdx = -1;
  for (let i = cart.length - 1; i >= 0; i--) {
    if (cart[i].menuItemId === menuItemId) {
      targetIdx = i;
      break;
    }
  }
  if (targetIdx === -1) return cart;

  const target = cart[targetIdx];
  if (target.quantity <= 1) {
    return cart.filter((_, idx) => idx !== targetIdx);
  }
  return cart.map((line, idx) =>
    idx === targetIdx ? { ...line, quantity: line.quantity - 1 } : line
  );
}

export function getActiveOrderProgressIndex(status: string): number {
  switch (status) {
    case "new":
      return 0;
    case "confirmed":
      return 1;
    case "preparing":
      return 2;
    case "ready":
      return 3;
    case "served":
      return 4;
    default:
      return -1;
  }
}
