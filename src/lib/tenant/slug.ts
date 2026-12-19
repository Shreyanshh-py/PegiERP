export function slugifyBusinessName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (cleaned.length >= 3) {
    return cleaned.slice(0, 46).replace(/-+$/g, "");
  }

  return `biz-${cleaned || "workspace"}`;
}
