import test from "node:test";
import assert from "node:assert/strict";
import {
  generateWorkspaceApiKey,
  hashApiKey,
  parseBearerApiKey,
} from "../saas/api-keys.ts";
import {
  generateWebhookSecret,
  signWebhookPayload,
  validateWebhookTargetUrl,
  verifyWebhookSignature,
} from "../saas/webhooks.ts";
import {
  calculatePlanChargeMinor,
  computeUsageMetering,
  inspectBillingProviderEnv,
} from "../billing/subscriptions.ts";

test("SaaS API Keys: generates SHA-256 hashed keys and parses Bearer headers safely", () => {
  const gen = generateWorkspaceApiKey();
  assert.ok(gen.rawKey.startsWith("pgk_live_"));
  assert.equal(gen.prefix, gen.rawKey.slice(0, 15));
  assert.equal(gen.hash.length, 64);
  assert.equal(hashApiKey(gen.rawKey), gen.hash);

  assert.equal(parseBearerApiKey(`Bearer ${gen.rawKey}`), gen.rawKey);
  assert.equal(parseBearerApiKey("Bearer invalid_token"), null);
  assert.equal(parseBearerApiKey(null), null);
});

test("SaaS Webhooks: blocks SSRF private/loopback URLs and verifies HMAC-SHA256 signatures", () => {
  assert.equal(validateWebhookTargetUrl("https://hooks.partner.io/pegierp").valid, true);
  assert.equal(validateWebhookTargetUrl("http://hooks.partner.io/pegierp").valid, false);
  assert.equal(validateWebhookTargetUrl("https://localhost:3000/hook").valid, false);
  assert.equal(validateWebhookTargetUrl("https://127.0.0.1/hook").valid, false);
  assert.equal(validateWebhookTargetUrl("https://10.0.1.5/hook").valid, false);
  assert.equal(validateWebhookTargetUrl("https://192.168.1.25/hook").valid, false);
  assert.equal(validateWebhookTargetUrl("https://172.16.0.4/hook").valid, false);
  assert.equal(validateWebhookTargetUrl("https://user:pass@hooks.partner.io/hook").valid, false);

  const secret = generateWebhookSecret();
  const body = JSON.stringify({ event: "sales.order_created", total: 15000 });
  const sig = signWebhookPayload(secret, 1766000000, body);

  assert.equal(verifyWebhookSignature(secret, sig, body), true);
  assert.equal(verifyWebhookSignature(secret, sig, `${body} `), false);
  assert.equal(verifyWebhookSignature("whsec_wrong", sig, body), false);
});

test("SaaS Billing & Usage Metering: calculates annual minor-unit pricing and threshold flags", () => {
  const proMonthly = calculatePlanChargeMinor("professional", "monthly");
  assert.equal(proMonthly.amountMinor, 299900);
  assert.equal(proMonthly.amountMajor, 2999);
  assert.equal(proMonthly.requiresCustomQuote, false);

  const proAnnual = calculatePlanChargeMinor("professional", "annual");
  assert.equal(proAnnual.amountMinor, 2999000);
  assert.equal(proAnnual.amountMajor, 29990);

  const ent = calculatePlanChargeMinor("enterprise", "monthly");
  assert.equal(ent.requiresCustomQuote, true);

  const unconfigured = inspectBillingProviderEnv({});
  assert.equal(unconfigured.configured, false);
  assert.equal(unconfigured.activeProvider, "none");

  const razorpayConfigured = inspectBillingProviderEnv({
    RAZORPAY_KEY_ID: "rzp_test_123",
    RAZORPAY_KEY_SECRET: "secret_123",
  });
  assert.equal(razorpayConfigured.configured, true);
  assert.equal(razorpayConfigured.activeProvider, "razorpay");

  const meters = computeUsageMetering("starter", {
    employees: 4, // 80% of 5 -> nearLimit
    monthlyAiOps: 30, // 100% of 30 -> exceeded
    warehouses: 1, // 50% of 2
    customEntities: 0,
  });
  const emp = meters.find((m) => m.key === "employees");
  const ai = meters.find((m) => m.key === "aiOps");
  assert.equal(emp?.nearLimit, true);
  assert.equal(emp?.exceeded, false);
  assert.equal(ai?.exceeded, true);
});
