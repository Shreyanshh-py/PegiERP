import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildDeterministicConfig } from "../ai/blueprint-rules.ts";
import { hasModulePermission } from "../tenant/permissions.ts";
import { extractTenantSubdomain } from "../tenant/subdomain.ts";
import {
  checkRateLimit,
  clearRateLimitBuckets,
  getClientIpFromHeaders,
} from "../security/rate-limit.ts";
import { formatStructuredLog } from "../observability/logger.ts";
import {
  checkAiQuota,
  checkSeatQuota,
  getPlanQuota,
  isTrialExpired,
} from "../billing/plan-limits.ts";
import { getSafeRedirectPath } from "../auth/redirect.ts";

describe("Phase 7 Cross-Tenant & Subdomain Isolation", () => {
  it("extracts valid tenant subdomains and rejects reserved or spoofed hosts", () => {
    assert.equal(
      extractTenantSubdomain("urban-threads.pegierp.com", "pegierp.com"),
      "urban-threads"
    );
    assert.equal(
      extractTenantSubdomain("urban-threads.pegierp.com:3000", "pegierp.com"),
      "urban-threads"
    );
    assert.equal(extractTenantSubdomain("pegierp.com", "pegierp.com"), null);
    assert.equal(extractTenantSubdomain("www.pegierp.com", "pegierp.com"), null);
    assert.equal(extractTenantSubdomain("api.pegierp.com", "pegierp.com"), null);
    assert.equal(extractTenantSubdomain("app.pegierp.com", "pegierp.com"), null);
    assert.equal(
      extractTenantSubdomain("a.b.pegierp.com", "pegierp.com"),
      null
    );
    assert.equal(extractTenantSubdomain("localhost:3000", "pegierp.com"), null);
    assert.equal(
      extractTenantSubdomain("pegierp-preview.vercel.app", "pegierp.com"),
      null
    );
  });

  it("enforces strict RBAC boundaries across tenant roles", () => {
    const cfg = buildDeterministicConfig({
      businessName: "Kiran Living",
      industry: "Retail",
      category: "retail",
      description: "Furniture retail showroom with warehouse stock.",
      employeeCount: 15,
      branchCount: 2,
      departments: ["Sales", "Warehouse"],
      currency: "INR",
    });

    assert.equal(hasModulePermission(cfg, "owner", "sales", "approve"), true);
    assert.equal(
      hasModulePermission(cfg, "owner", "employees", "write"),
      true
    );
    assert.equal(
      hasModulePermission(cfg, "staff", "employees", "write"),
      false
    );
    assert.equal(hasModulePermission(cfg, "staff", "reports", "export"), false);
    assert.equal(hasModulePermission(cfg, "staff", "sales", "approve"), false);
    assert.equal(hasModulePermission(cfg, "staff", "sales", "write"), true);
  });

  it("blocks unsafe open-redirect targets", () => {
    assert.equal(getSafeRedirectPath("https://evil.example", "/dashboard"), "/dashboard");
    assert.equal(getSafeRedirectPath("//evil.example", "/dashboard"), "/dashboard");
    assert.equal(getSafeRedirectPath("/w/urban-threads", "/dashboard"), "/w/urban-threads");
  });
});

describe("Phase 7 Rate Limiting & Observability Security", () => {
  it("enforces sliding-window request caps and recovers after window expiry", () => {
    clearRateLimitBuckets();
    const cfg = { bucket: "test-ai", limit: 2, windowMs: 10_000 };

    const r1 = checkRateLimit("1.2.3.4", cfg, 1000);
    const r2 = checkRateLimit("1.2.3.4", cfg, 2000);
    const r3 = checkRateLimit("1.2.3.4", cfg, 3000);

    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);
    assert.equal(r3.allowed, false);
    assert.ok(r3.retryAfterSeconds >= 1);

    // After window elapses past first request timestamp (1000 + 10000)
    const r4 = checkRateLimit("1.2.3.4", cfg, 11_500);
    assert.equal(r4.allowed, true);
  });

  it("extracts client IP safely from proxy headers", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" });
    assert.equal(getClientIpFromHeaders(h), "203.0.113.5");
    assert.equal(getClientIpFromHeaders(new Headers()), "anonymous");
  });

  it("redacts secrets and credentials in structured logs", () => {
    const line = formatStructuredLog({
      level: "error",
      event: "smtp.dispatch_failed",
      route: "/api/w/test/sales",
      error: new Error("Connection refused"),
      metadata: {
        smtpPass: "super-secret-key",
        apiKey: "gsk_123456",
        authorization: "Bearer xyz",
        safeField: "visible-value",
      },
    });

    assert.equal(line.includes("super-secret-key"), false);
    assert.equal(line.includes("gsk_123456"), false);
    assert.equal(line.includes("Bearer xyz"), false);
    assert.match(line, /"smtpPass":"\[REDACTED\]"/);
    assert.match(line, /"apiKey":"\[REDACTED\]"/);
    assert.match(line, /"safeField":"visible-value"/);
  });
});

describe("Phase 7 Subscription Plan Quotas & Trial Enforcement", () => {
  it("enforces employee seat quotas and monthly AI quotas per tier", () => {
    assert.equal(getPlanQuota("trial").maxEmployees, 5);
    assert.equal(getPlanQuota("professional").maxEmployees, 25);
    assert.equal(getPlanQuota("business").maxEmployees, 100);

    const trialFull = checkSeatQuota("trial", 5);
    assert.equal(trialFull.allowed, false);

    const proRoom = checkSeatQuota("professional", 12);
    assert.equal(proRoom.allowed, true);

    const aiExhausted = checkAiQuota("starter", 30);
    assert.equal(aiExhausted.allowed, false);

    const expired = isTrialExpired(
      "trial",
      "2026-12-01T00:00:00Z",
      new Date("2026-12-17T00:00:00Z").getTime()
    );
    assert.equal(expired, true);

    const paidPlan = isTrialExpired(
      "professional",
      "2026-12-01T00:00:00Z",
      new Date("2026-12-17T00:00:00Z").getTime()
    );
    assert.equal(paidPlan, false);
  });
});
