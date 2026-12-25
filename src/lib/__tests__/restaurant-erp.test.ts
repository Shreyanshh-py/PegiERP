import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";
import {
  DEFAULT_IAM_ROLES,
  hasGranularPermission,
  hasLegacyModuleAccessViaGranular,
} from "../iam/permissions.ts";
import {
  RESTAURANT_MODULE_IDS,
  validateErpConfig,
} from "../validation/erp-config.ts";
import {
  buildTableOrderUrl,
  generateQrSvgString,
  generateSecureQrToken,
} from "../restaurant/qr.ts";
import {
  canTransitionOrderStatus,
  computeRestaurantOrderTotalsMinor,
  isValidMobileNumber,
  isValidQrToken,
  normalizeMobileNumber,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from "../restaurant/types.ts";
import {
  decrementMenuItemFromCart,
  getActiveOrderProgressIndex,
  getQrOrdersStorageKey,
  isTableVisitOrderClosed,
  mergeSavedOrderRefs,
  pruneClosedOrderRefs,
} from "../restaurant/client-orders.ts";

describe("Restaurant & Café onboarding configuration", () => {
  it("enables all 8 restaurant modules and roles for Café / Restaurant workspaces", () => {
    const cfg = buildDeterministicConfig({
      businessName: "Roast & Crumb Café",
      industry: "Specialty Café & Bistro",
      category: "restaurant",
      description: "Dine-in cafe with QR ordering and kitchen display.",
      employeeCount: 15,
      branchCount: 1,
      departments: [],
      currency: "INR",
    });

    const validated = validateErpConfig(cfg);
    assert.equal(validated.valid, true, validated.errors.join("; "));
    assert.equal(cfg.business.category, "restaurant");

    for (const mod of RESTAURANT_MODULE_IDS) {
      assert.ok(cfg.modules.includes(mod), `Missing restaurant module: ${mod}`);
    }

    const roleKeys = new Set(cfg.roles.map((r) => r.key));
    for (const expected of ["owner", "restaurant_manager", "cashier", "waiter", "kitchen_staff"]) {
      assert.ok(roleKeys.has(expected), `Missing restaurant role: ${expected}`);
    }
  });

  it("does not leak restaurant modules into retail, manufacturing, or service blueprints", () => {
    for (const category of ["retail", "manufacturing", "services"] as const) {
      const cfg = buildDeterministicConfig({
        businessName: `Test ${category} Co`,
        industry: category,
        category,
        description: `Standard ${category} operations`,
        employeeCount: 10,
        branchCount: 1,
        departments: [],
        currency: "INR",
      });
      for (const mod of RESTAURANT_MODULE_IDS) {
        assert.equal(
          cfg.modules.includes(mod),
          false,
          `Unexpected restaurant module ${mod} in ${category}`
        );
      }
    }
  });
});

describe("Restaurant minor-unit pricing, GST & state transitions", () => {
  it("computes exact integer paise totals with odd-paisa CGST/SGST split & service charge", () => {
    const result = computeRestaurantOrderTotalsMinor({
      lines: [
        { unitPriceMinor: 25050, quantity: 2, gstRatePct: 5 }, // 501.00
        { unitPriceMinor: 9900, quantity: 1, gstRatePct: 5 },  // 99.00
      ],
      serviceChargePct: 10,
    });
    assert.equal(result.subtotalMinor, 60000);
    assert.equal(result.serviceChargeMinor, 6000);
    assert.equal(result.taxMinor, 3000);
    assert.equal(result.cgstMinor + result.sgstMinor, result.taxMinor);
    assert.equal(result.totalMinor, 69000);
  });

  it("handles odd tax paise cleanly without floating-point drift", () => {
    const result = computeRestaurantOrderTotalsMinor({
      lines: [{ unitPriceMinor: 3333, quantity: 1, gstRatePct: 5 }],
    });
    assert.equal(result.cgstMinor + result.sgstMinor, result.taxMinor);
    assert.equal(result.totalMinor, result.subtotalMinor + result.taxMinor);
  });

  it("enforces valid order lifecycle transitions and blocks reopening served/cancelled orders", () => {
    assert.equal(canTransitionOrderStatus("new", "confirmed"), true);
    assert.equal(canTransitionOrderStatus("new", "preparing"), true);
    assert.equal(canTransitionOrderStatus("preparing", "ready"), true);
    assert.equal(canTransitionOrderStatus("ready", "served"), true);
    assert.equal(canTransitionOrderStatus("served", "preparing"), false);
    assert.equal(canTransitionOrderStatus("cancelled", "confirmed"), false);
  });

  it("validates Indian/international mobile numbers without requiring email", () => {
    assert.equal(isValidMobileNumber("+91 98765 43210"), true);
    assert.equal(normalizeMobileNumber("+91 98765 43210"), "919876543210");
    assert.equal(isValidMobileNumber("12345"), false);
  });
});

describe("QR tokens & Razorpay HMAC verification", () => {
  it("generates unguessable 48-hex-char QR tokens and crisp inline SVG codes", async () => {
    const t1 = generateSecureQrToken();
    const t2 = generateSecureQrToken();
    assert.notEqual(t1, t2);
    assert.equal(t1.length, 48);
    assert.equal(isValidQrToken(t1), true);
    assert.equal(isValidQrToken("table-1"), false);

    const url = buildTableOrderUrl({
      origin: "https://pegierp.vercel.app/",
      tenantSlug: "roast-cafe",
      tableToken: t1,
    });
    assert.equal(url, `https://pegierp.vercel.app/order/roast-cafe/${t1}`);

    const svg = await generateQrSvgString(url);
    assert.match(svg, /^<svg[\s>]/);
  });

  it("verifies Razorpay payment & webhook HMAC signatures and rejects tampering", () => {
    const secret = "test_secret_key_for_unit_test_only";
    const orderId = "order_ABC123";
    const paymentId = "pay_XYZ789";
    const validSig = createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    assert.equal(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId,
        signature: validSig,
        keySecret: secret,
      }),
      true
    );
    assert.equal(
      verifyRazorpayPaymentSignature({
        orderId,
        paymentId: "pay_TAMPERED",
        signature: validSig,
        keySecret: secret,
      }),
      false
    );

    const body = JSON.stringify({ event: "payment.captured", id: "evt_1" });
    const whSig = createHmac("sha256", secret).update(body).digest("hex");
    assert.equal(
      verifyRazorpayWebhookSignature({
        rawBody: body,
        signatureHeader: whSig,
        webhookSecret: secret,
      }),
      true
    );
    assert.equal(
      verifyRazorpayWebhookSignature({
        rawBody: body + " ",
        signatureHeader: whSig,
        webhookSecret: secret,
      }),
      false
    );
  });
});

describe("Restaurant IAM boundaries & SQL migration security invariants", () => {
  it("enforces least-privilege permissions for Kitchen Staff, Waiter, Cashier, and Manager", () => {
    const kitchen = DEFAULT_IAM_ROLES.find((r) => r.key === "kitchen_staff")!;
    const waiter = DEFAULT_IAM_ROLES.find((r) => r.key === "waiter")!;
    const cashier = DEFAULT_IAM_ROLES.find((r) => r.key === "cashier")!;
    const manager = DEFAULT_IAM_ROLES.find((r) => r.key === "restaurant_manager")!;

    assert.equal(hasGranularPermission(kitchen.permissions, "restaurant_kitchen.kds.update"), true);
    assert.equal(hasGranularPermission(kitchen.permissions, "restaurant_billing.payments.collect"), false);
    assert.equal(hasGranularPermission(kitchen.permissions, "restaurant_menu.items.manage"), false);
    assert.equal(hasGranularPermission(kitchen.permissions, "restaurant_tables.tables.manage"), false);

    assert.equal(hasGranularPermission(waiter.permissions, "restaurant_orders.orders.create"), true);
    assert.equal(hasGranularPermission(waiter.permissions, "restaurant_billing.payments.refund"), false);
    assert.equal(hasGranularPermission(waiter.permissions, "restaurant_qr.settings.manage"), false);

    assert.equal(hasGranularPermission(cashier.permissions, "restaurant_billing.payments.collect"), true);
    assert.equal(hasGranularPermission(cashier.permissions, "restaurant_billing.payments.refund"), false);
    assert.equal(hasGranularPermission(cashier.permissions, "restaurant_menu.items.manage"), false);

    assert.equal(hasGranularPermission(manager.permissions, "restaurant_reports.analytics.export"), true);
    assert.equal(hasLegacyModuleAccessViaGranular(manager.permissions, "restaurant_billing", "approve"), true);
  });

  it("SQL migration enables RLS on all 7 restaurant tables and restricts public RPCs to service_role", () => {
    const sql = readFileSync(
      resolve("supabase/migrations/20261219150000_restaurant_cafe_erp.sql"),
      "utf8"
    );

    const tables = [
      "restaurant_settings",
      "restaurant_tables",
      "restaurant_menu_categories",
      "restaurant_menu_items",
      "restaurant_orders",
      "restaurant_order_items",
      "restaurant_payment_events",
    ];
    for (const tbl of tables) {
      assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security;`));
    }

    // Zero anon direct policies on restaurant tables
    assert.doesNotMatch(sql, /for select to anon/i);
    assert.doesNotMatch(sql, /for insert to anon/i);

    // Public RPCs strictly revoked from public/anon/authenticated and granted only to service_role
    for (const fn of [
      "get_public_restaurant_menu",
      "create_public_restaurant_order",
      "get_public_restaurant_order_status",
      "record_restaurant_payment_webhook",
    ]) {
      assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`));
      assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to service_role;`));
    }

    // Amount mismatch & idempotency guards exist
    assert.match(sql, /Payment amount mismatch/);
    assert.match(sql, /restaurant_orders_idempotency_uidx/);
    assert.match(sql, /encode\(extensions\.gen_random_bytes\(24\), 'hex'\)/);
  });

  it("public ordering API strips internal UUIDs before responding to browsers", () => {
    const src = readFileSync(
      resolve("src/app/api/public/order/[slug]/[token]/route.ts"),
      "utf8"
    );
    const tail = src.slice(src.lastIndexOf("return NextResponse.json("));
    assert.match(tail, /order:\s*rpcRes\.order/);
    assert.doesNotMatch(tail, /internalOrderId/);
    assert.doesNotMatch(tail, /internalTenantId/);
  });

  it("Sandbox UPI emulator disables itself in live Razorpay mode and validates table scope", () => {
    const src = readFileSync(
      resolve("src/app/api/public/order/sandbox-pay/route.ts"),
      "utf8"
    );
    assert.match(src, /if \(gatewayStatus\.configured \|\| !gatewayStatus\.sandboxEnabled\)/);
    assert.match(src, /tenantMeta\?\.slug !== parsed\.data\.slug\.toLowerCase\(\)/);
    assert.match(src, /tableMeta\?\.qr_token !== parsed\.data\.token/);
    assert.match(src, /record_restaurant_payment_webhook/);
    assert.match(src, /p_provider: "sandbox_upi"/);

    const sql = readFileSync(
      resolve("supabase/migrations/20261219150000_restaurant_cafe_erp.sql"),
      "utf8"
    );
    assert.match(sql, /'none', 'razorpay', 'sandbox_upi'/);
    assert.match(sql, /'razorpay', 'sandbox_upi', 'counter'/);
  });
});

describe("Counter POS, Waiter App, Unified Billing & QR History helpers", () => {
  it("decrements the most recent matching cart line and drops lines at qty 0", () => {
    const initial = [
      { key: "latte::regular", menuItemId: "latte", quantity: 2 },
      { key: "latte::large", menuItemId: "latte", quantity: 1 },
      { key: "cake::slice", menuItemId: "cake", quantity: 1 },
    ];
    const afterFirst = decrementMenuItemFromCart(initial, "latte");
    assert.equal(afterFirst.length, 2);
    assert.equal(afterFirst[0].key, "latte::regular");
    assert.equal(afterFirst[0].quantity, 2);

    const afterSecond = decrementMenuItemFromCart(afterFirst, "latte");
    assert.equal(afterSecond[0].quantity, 1);

    const afterCake = decrementMenuItemFromCart(afterSecond, "cake");
    assert.equal(afterCake.length, 1);
    assert.equal(afterCake[0].menuItemId, "latte");
  });

  it("retains active/unpaid table visit orders and auto-clears closed visits", () => {
    assert.equal(getQrOrdersStorageKey("roast-cafe", "abc123"), "pegierp:qr-orders:roast-cafe:abc123");
    assert.equal(isTableVisitOrderClosed("served", "paid"), true);
    assert.equal(isTableVisitOrderClosed("cancelled", "pending"), true);
    assert.equal(isTableVisitOrderClosed("served", "pending"), false);
    assert.equal(isTableVisitOrderClosed("preparing", "paid"), false);
    assert.equal(isTableVisitOrderClosed("new", "pending"), false);

    const refs = mergeSavedOrderRefs(
      mergeSavedOrderRefs(
        [{ orderNumber: "ORD-1", phone: "9876543210" }],
        { orderNumber: "ORD-2", phone: "9876543210" }
      ),
      { orderNumber: "ORD-1", phone: "9876543210" }
    );
    assert.deepEqual(
      refs.map((r) => r.orderNumber),
      ["ORD-1", "ORD-2"]
    );

    const pruned = pruneClosedOrderRefs(
      [
        { orderNumber: "ORD-OPEN", phone: "9876543210" },
        { orderNumber: "ORD-UNPAID", phone: "9876543210" },
        { orderNumber: "ORD-DONE", phone: "9876543210" },
        { orderNumber: "ORD-CANCELLED", phone: "9876543210" },
        { orderNumber: "ORD-TRANSIENT", phone: "9876543210" },
      ],
      {
        "ORD-OPEN": { orderStatus: "preparing", paymentStatus: "paid", visitClosed: false },
        "ORD-UNPAID": { orderStatus: "served", paymentStatus: "pending", visitClosed: false },
        "ORD-DONE": { orderStatus: "served", paymentStatus: "paid", visitClosed: true },
        "ORD-CANCELLED": { orderStatus: "cancelled", paymentStatus: "pending", visitClosed: true },
      }
    );
    assert.deepEqual(
      pruned.map((r) => r.orderNumber),
      ["ORD-OPEN", "ORD-UNPAID", "ORD-TRANSIENT"]
    );

    assert.equal(getActiveOrderProgressIndex("new"), 0);
    assert.equal(getActiveOrderProgressIndex("preparing"), 2);
    assert.equal(getActiveOrderProgressIndex("served"), 4);
    assert.equal(getActiveOrderProgressIndex("cancelled"), -1);
  });

  it("unified billing returns itemized dishes and status endpoint strips internal UUIDs", () => {
    const billingSrc = readFileSync(
      resolve("src/app/api/w/[slug]/restaurant/billing/route.ts"),
      "utf8"
    );
    assert.match(billingSrc, /from\("restaurant_order_items"\)/);
    assert.match(billingSrc, /items:\s*itemsByOrder\.get\(o\.id\)\s*\?\?\s*\[\]/);

    const ordersSrc = readFileSync(
      resolve("src/app/api/w/[slug]/restaurant/orders/route.ts"),
      "utf8"
    );
    assert.match(ordersSrc, /Walk-in Guest/);
    assert.match(ordersSrc, /markPaidNow/);
    assert.match(ordersSrc, /mark_restaurant_order_paid/);

    const statusSrc = readFileSync(
      resolve("src/app/api/public/order/[slug]/[token]/status/route.ts"),
      "utf8"
    );
    assert.match(statusSrc, /itemName:/);
    assert.match(statusSrc, /visitClosed/);
    assert.doesNotMatch(statusSrc, /menu_item_id/);

    const waiterSrc = readFileSync(
      resolve("src/app/w/[slug]/waiter/page.tsx"),
      "utf8"
    );
    assert.match(waiterSrc, /resolveTenantContext/);
    assert.match(waiterSrc, /restaurant_orders\.orders\.create/);
    assert.match(waiterSrc, /mode="waiter"/);
  });

  it("KDS shows payment status & booked time, Billing allows cancel, and Tables auto-free idle tables", () => {
    const kdsSrc = readFileSync(
      resolve("src/modules/restaurant/restaurant-kds-view.tsx"),
      "utf8"
    );
    assert.match(kdsSrc, /payment_status/);
    assert.match(kdsSrc, /Booked \{bookedAt\}/);
    assert.match(kdsSrc, /PAID/);
    assert.match(kdsSrc, /UNPAID/);

    const billingViewSrc = readFileSync(
      resolve("src/modules/restaurant/restaurant-billing-view.tsx"),
      "utf8"
    );
    assert.match(billingViewSrc, /Cancel Order/);
    assert.match(billingViewSrc, /orderStatus: "cancelled"/);

    const tablesRouteSrc = readFileSync(
      resolve("src/app/api/w/[slug]/restaurant/tables/route.ts"),
      "utf8"
    );
    assert.match(tablesRouteSrc, /idleOccupiedIds/);
    assert.match(tablesRouteSrc, /update\(\{ status: "available" \}\)/);
    assert.match(tablesRouteSrc, /isIdle:/);
  });
});
