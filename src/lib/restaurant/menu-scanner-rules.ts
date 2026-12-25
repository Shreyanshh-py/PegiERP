import { z } from "zod";

export const ALLOWED_MENU_SCAN_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

export const MAX_MENU_SCAN_BYTES = 4 * 1024 * 1024; // 4 MB (fits safely inside Vercel 4.5 MB serverless body limit)

export const ScannedVariantSchema = z.object({
  name: z.string().trim().min(1).max(40),
  price: z.coerce.number().min(0).max(100_000),
});

export const ScannedAddonSchema = z.object({
  name: z.string().trim().min(1).max(40),
  price: z.coerce.number().min(0).max(100_000),
  is_veg: z.boolean().optional().default(true),
});

export const ScannedMenuItemSchema = z.object({
  category: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300).default(""),
  price: z.coerce.number().min(0).max(100_000),
  is_veg: z.boolean().optional(),
  gst_rate_pct: z.coerce.number().min(0).max(28).optional().default(5),
  prep_time_mins: z.coerce.number().int().min(0).max(180).optional(),
  variants: z.array(ScannedVariantSchema).max(10).optional().default([]),
  addons: z.array(ScannedAddonSchema).max(15).optional().default([]),
});

export type ScannedMenuItem = z.infer<typeof ScannedMenuItemSchema>;

export interface NormalizedScannedMenuItem {
  category: string;
  name: string;
  description: string;
  price: number;
  is_veg: boolean;
  gst_rate_pct: number;
  prep_time_mins: number;
  variants: Array<{ name: string; price: number }>;
  addons: Array<{ name: string; price: number; is_veg: boolean }>;
}

const NON_VEG_PATTERN =
  /\b(chicken|mutton|lamb|beef|pork|bacon|ham|salami|pepperoni|sausage|fish|salmon|tuna|prawn|prawns|shrimp|crab|lobster|seafood|egg|eggs|omelette|keema|gosht|murgh|murg|tandoori chicken|butter chicken|non[-\s]?veg|meat|turkey|duck)\b/i;

export function inferVegStatus(
  name: string,
  description = "",
  explicit?: boolean
): boolean {
  if (typeof explicit === "boolean") {
    // Safety net: override obvious false-veg classifications when dish clearly names meat/seafood
    if (explicit && NON_VEG_PATTERN.test(name)) return false;
    return explicit;
  }
  return !NON_VEG_PATTERN.test(`${name} ${description}`);
}

export function inferPrepTimeMins(
  category: string,
  name: string,
  explicit?: number
): number {
  if (typeof explicit === "number" && Number.isFinite(explicit) && explicit >= 1 && explicit <= 180) {
    return Math.round(explicit);
  }
  const text = `${category} ${name}`.toLowerCase();

  if (/\b(water|soda|bottle|can|pastry|cake|brownie|cookie|muffin|donut|doughnut|ice cream|scoop|gulab jamun|rasmalai|dessert|cold drink|soft drink|lassi|buttermilk|chaas)\b/.test(text)) {
    return 4;
  }
  if (/\b(espresso|americano|cappuccino|latte|mocha|macchiato|coffee|chai|tea|matcha|cold brew|iced tea|mojito|lemonade|mocktail|shake|milkshake|smoothie|juice|frappe|beverage|drink)\b/.test(text)) {
    return 6;
  }
  if (/\b(toast|garlic bread|bruschetta|salad|sandwich|wrap|roll|frankie|fries|wedges|soup|nachos|maggi|croissant|bagel|pancake|waffle)\b/.test(text)) {
    return 10;
  }
  if (/\b(biryani|pulao|handi|kadai|kadhai|curry|masala|korma|lababdar|makhani|butter chicken|dal makhani|pizza|lasagna|risotto|sizzler|platter|thali|gravy|nihari|rogan josh)\b/.test(text)) {
    return 18;
  }
  if (/\b(pasta|noodle|fried rice|burger|taco|quesadilla|momos|dimsum|tikka|kebab|kabab|paneer|manchurian|chilli|starter|appetizer|main course|combo)\b/.test(text)) {
    return 14;
  }
  return 12;
}

export function buildDefaultDescription(
  name: string,
  category: string,
  isVeg: boolean
): string {
  const label = isVeg ? "Freshly prepared vegetarian" : "Freshly prepared";
  const cleanCat = category.trim().toLowerCase();
  if (/coffee|espresso|latte|cappuccino|mocha|tea|chai|beverage|drink|shake|mocktail|juice/.test(cleanCat)) {
    return `House-crafted ${name.trim()} served fresh to order.`;
  }
  if (/dessert|bakery|cake|sweet|pastry/.test(cleanCat)) {
    return `Freshly crafted ${name.trim()} — rich, indulgent, and served chilled or warm.`;
  }
  return `${label} ${name.trim()} from our ${category.trim()} kitchen.`;
}

function toTitleCase(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return "Menu";
  // Preserve already mixed-case category names
  if (cleaned !== cleaned.toUpperCase() && cleaned !== cleaned.toLowerCase()) {
    return cleaned.slice(0, 60);
  }
  return cleaned
    .toLowerCase()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
    .slice(0, 60);
}

/**
 * Validates, deduplicates, cleans INR prices, infers veg/non-veg status,
 * adds crisp descriptions when missing, and assigns realistic cook times.
 */
export function normalizeScannedMenu(
  rawItems: readonly unknown[]
): {
  categories: string[];
  items: NormalizedScannedMenuItem[];
  skipped: number;
} {
  const items: NormalizedScannedMenuItem[] = [];
  const categorySet = new Set<string>();
  const seenKeys = new Set<string>();
  let skipped = 0;

  for (const raw of rawItems) {
    const parsed = ScannedMenuItemSchema.safeParse(raw);
    if (!parsed.success) {
      skipped += 1;
      continue;
    }

    const category = toTitleCase(parsed.data.category || "General");
    const name = parsed.data.name.trim().replace(/\s+/g, " ").slice(0, 100);
    const dedupeKey = `${category.toLowerCase()}::${name.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) {
      skipped += 1;
      continue;
    }
    seenKeys.add(dedupeKey);

    const isVeg = inferVegStatus(name, parsed.data.description, parsed.data.is_veg);
    const description =
      parsed.data.description.trim().length >= 6
        ? parsed.data.description.trim().slice(0, 300)
        : buildDefaultDescription(name, category, isVeg);

    const prepTimeMins = inferPrepTimeMins(
      category,
      name,
      parsed.data.prep_time_mins
    );

    const variants = (parsed.data.variants ?? [])
      .map((v) => ({
        name: v.name.trim().slice(0, 40),
        price: Math.max(0, Math.round(v.price * 100) / 100),
      }))
      .filter((v) => v.name.length > 0 && v.price >= 0);

    const addons = (parsed.data.addons ?? [])
      .map((a) => ({
        name: a.name.trim().slice(0, 40),
        price: Math.max(0, Math.round(a.price * 100) / 100),
        is_veg: a.is_veg ?? true,
      }))
      .filter((a) => a.name.length > 0 && a.price >= 0);

    const price =
      parsed.data.price > 0
        ? Math.round(parsed.data.price * 100) / 100
        : variants.length > 0
          ? variants[0].price
          : 0;

    categorySet.add(category);
    items.push({
      category,
      name,
      description,
      price,
      is_veg: isVeg,
      gst_rate_pct:
        typeof parsed.data.gst_rate_pct === "number" &&
        parsed.data.gst_rate_pct >= 0 &&
        parsed.data.gst_rate_pct <= 28
          ? parsed.data.gst_rate_pct
          : 5,
      prep_time_mins: prepTimeMins,
      variants,
      addons,
    });
  }

  return {
    categories: Array.from(categorySet),
    items,
    skipped,
  };
}
