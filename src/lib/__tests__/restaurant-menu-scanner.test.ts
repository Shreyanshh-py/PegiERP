import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import {
  ALLOWED_MENU_SCAN_MIMES,
  inferPrepTimeMins,
  inferVegStatus,
  MAX_MENU_SCAN_BYTES,
  normalizeScannedMenu,
} from "../restaurant/menu-scanner-rules.ts";

describe("Restaurant scanned PDF/image menu rules", () => {
  it("allows PDF, PNG, JPG, and WebP up to 4 MB only (fits Vercel serverless body limit)", () => {
    assert.deepEqual(ALLOWED_MENU_SCAN_MIMES, [
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
    ]);
    assert.equal(MAX_MENU_SCAN_BYTES, 4 * 1024 * 1024);
  });

  it("infers realistic cook/prep times by category and dish name", () => {
    assert.equal(inferPrepTimeMins("Beverages", "Iced Latte"), 6);
    assert.equal(inferPrepTimeMins("Desserts", "Chocolate Brownie"), 4);
    assert.equal(inferPrepTimeMins("Quick Bites", "Cheese Garlic Bread"), 10);
    assert.equal(inferPrepTimeMins("Main Course", "Hyderabadi Dum Biryani"), 18);
    assert.equal(inferPrepTimeMins("Italian", "Alfredo Penne Pasta"), 14);
    assert.equal(inferPrepTimeMins("Pizzas", "Margherita", 22), 22);
  });

  it("accurately classifies veg vs non-veg and overrides obvious meat false-positives", () => {
    assert.equal(inferVegStatus("Paneer Butter Masala"), true);
    assert.equal(inferVegStatus("Chicken Tikka Masala"), false);
    assert.equal(inferVegStatus("Mutton Rogan Josh", "", true), false);
    assert.equal(inferVegStatus("Classic Egg Benedict"), false);
    assert.equal(inferVegStatus("Cold Coffee"), true);
  });

  it("normalizes scanned menus: adds missing descriptions, prep times, variant base prices, and deduplicates", () => {
    const res = normalizeScannedMenu([
      {
        category: "HOT COFFEE",
        name: "Cappuccino",
        price: 180,
      },
      {
        category: "hot coffee",
        name: "cappuccino",
        price: 180, // duplicate
      },
      {
        category: "MAIN COURSE",
        name: "Butter Chicken",
        price: 0,
        is_veg: true, // should auto-correct to false
        variants: [
          { name: "Half", price: 240 },
          { name: "Full", price: 420 },
        ],
      },
      {
        category: "Bad",
        // missing name -> skipped
        price: 100,
      },
    ]);

    assert.equal(res.skipped, 2);
    assert.deepEqual(res.categories, ["Hot Coffee", "Main Course"]);
    assert.equal(res.items.length, 2);

    const coffee = res.items[0];
    assert.equal(coffee.name, "Cappuccino");
    assert.equal(coffee.is_veg, true);
    assert.equal(coffee.prep_time_mins, 6);
    assert.ok(coffee.description.length >= 10);

    const curry = res.items[1];
    assert.equal(curry.name, "Butter Chicken");
    assert.equal(curry.is_veg, false);
    assert.equal(curry.price, 240);
    assert.equal(curry.prep_time_mins, 18);
    assert.equal(curry.variants.length, 2);
  });

  it("import route enforces RBAC, rate limiting, and audit logging", () => {
    const routeSrc = readFileSync(
      resolve("src/app/api/w/[slug]/restaurant/menu/import/route.ts"),
      "utf8"
    );
    assert.match(routeSrc, /enforceDistributedRateLimit/);
    assert.match(routeSrc, /restaurant_menu\.items\.manage/);
    assert.match(routeSrc, /restaurant\.menu_bulk_imported/);
    assert.match(routeSrc, /ALLOWED_MENU_SCAN_MIMES/);
  });
});
