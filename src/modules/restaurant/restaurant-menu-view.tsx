"use client";

import { useState } from "react";
import {
  Check,
  Clock,
  FileUp,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import { formatInrFromMinor } from "@/lib/restaurant/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

interface CategoryRow {
  id: string;
  name: string;
  description: string;
  sort_order: number;
  is_active: boolean;
}

interface ScannedDraftItem {
  selected: boolean;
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

interface ItemRow {
  id: string;
  category_id: string;
  name: string;
  description: string;
  price_minor: number;
  image_url: string | null;
  is_veg: boolean;
  is_available: boolean;
  in_stock: boolean;
  gst_rate_pct: number;
  prep_time_mins: number;
  variants: Array<{ name: string; price_minor: number }>;
  addons: Array<{ name: string; price_minor: number }>;
}

export function RestaurantMenuView({
  slug,
  canWrite,
  currency = "INR",
}: {
  slug: string;
  canWrite: boolean;
  currency?: string;
}) {
  const { data, loading, error, setError, reload } = useErpResource<{
    categories: CategoryRow[];
    items: ItemRow[];
  }>(`/api/w/${slug}/restaurant/menu`);

  const categories = data?.categories ?? [];
  const items = data?.items ?? [];

  const [catName, setCatName] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  // Scanned PDF / Image Menu Auto-Import state
  const [scanning, setScanning] = useState(false);
  const [importingScan, setImportingScan] = useState(false);
  const [scanMeta, setScanMeta] = useState<{
    fileName: string;
    provider: string;
    model: string;
    warnings: string[];
    tokenUsage?: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    };
  } | null>(null);
  const [scannedDraft, setScannedDraft] = useState<ScannedDraftItem[]>([]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  // Item creation state
  const [itemCatId, setItemCatId] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [itemImageUrl, setItemImageUrl] = useState("");
  const [itemIsVeg, setItemIsVeg] = useState(true);
  const [itemGst, setItemGst] = useState("5");
  const [itemPrepMins, setItemPrepMins] = useState("12");
  const [variantsDraft, setVariantsDraft] = useState<Array<{ name: string; price: string }>>([]);
  const [addonsDraft, setAddonsDraft] = useState<Array<{ name: string; price: string }>>([]);

  const visibleItems =
    catFilter === "all" ? items : items.filter((i) => i.category_id === catFilter);

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch(`/api/w/${slug}/restaurant/menu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create_category", name: catName.trim() }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Failed to create category.");
      return;
    }
    setCatName("");
    setNotice(`Category "${json.category?.name}" created.`);
    reload();
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/w/${slug}/restaurant/menu/upload-image`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Upload failed.");
        return;
      }
      if (json.imageUrl) {
        setItemImageUrl(json.imageUrl);
        setNotice("Dish image uploaded securely.");
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const chosenCat = itemCatId || categories[0]?.id;
    if (!chosenCat) {
      setError("Create a menu category first.");
      return;
    }

    const res = await fetch(`/api/w/${slug}/restaurant/menu`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_item",
        category_id: chosenCat,
        name: itemName.trim(),
        description: itemDesc.trim(),
        price: Number(itemPrice) || 0,
        image_url: itemImageUrl.trim() || null,
        is_veg: itemIsVeg,
        gst_rate_pct: Number(itemGst) || 5,
        prep_time_mins: Number(itemPrepMins) || 12,
        variants: variantsDraft
          .filter((v) => v.name.trim() && v.price !== "")
          .map((v) => ({ name: v.name.trim(), price: Number(v.price) || 0 })),
        addons: addonsDraft
          .filter((a) => a.name.trim() && a.price !== "")
          .map((a) => ({ name: a.name.trim(), price: Number(a.price) || 0, is_veg: true })),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Could not add dish.");
      return;
    }
    setItemName("");
    setItemDesc("");
    setItemPrice("");
    setItemImageUrl("");
    setVariantsDraft([]);
    setAddonsDraft([]);
    setNotice(`Added "${json.item?.name}" to the menu.`);
    reload();
  }

  async function toggleItemField(item: ItemRow, field: "in_stock" | "is_available") {
    const res = await fetch(`/api/w/${slug}/restaurant/menu`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_item",
        id: item.id,
        [field]: !item[field],
      }),
    });
    if (res.ok) reload();
  }

  async function deleteItem(id: string) {
    const res = await fetch(
      `/api/w/${slug}/restaurant/menu?type=item&id=${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
    if (res.ok) reload();
  }

  async function compressMenuImageIfNeeded(file: File): Promise<File> {
    if (!file.type.startsWith("image/") || file.size <= 350 * 1024) {
      return file;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      const targetW = Math.max(1, Math.round(bitmap.width * scale));
      const targetH = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.78)
      );
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), {
        type: "image/jpeg",
      });
    } catch {
      return file;
    }
  }

  async function handleScanMenuFile(e: React.ChangeEvent<HTMLInputElement>) {
    const rawFile = e.target.files?.[0];
    e.target.value = "";
    if (!rawFile) return;

    setScanning(true);
    setError(null);
    setNotice(null);
    try {
      const file = await compressMenuImageIfNeeded(rawFile);
      if (file.size > 4 * 1024 * 1024) {
        setError(
          "File is larger than 4 MB. Please upload a smaller PDF or take a clear JPG photo of each menu page."
        );
        return;
      }

      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/w/${slug}/restaurant/menu/import`, {
        method: "POST",
        body: fd,
      });

      const rawText = await res.text();
      let json: {
        ok?: boolean;
        error?: string;
        fileName?: string;
        provider?: string;
        model?: string;
        warnings?: string[];
        categories?: string[];
        items?: Array<Omit<ScannedDraftItem, "selected">>;
        tokenUsage?: { inputTokens: number; outputTokens: number; totalTokens: number };
      } = {};
      try {
        json = JSON.parse(rawText);
      } catch {
        setError(
          res.status === 413
            ? "File is too large for upload (max 4 MB)."
            : `Menu scan failed (HTTP ${res.status}). Try a clearer smaller photo or PDF.`
        );
        return;
      }

      if (!res.ok || !json.ok) {
        setError(json.error ?? "Could not scan the uploaded menu file.");
        return;
      }

      const draftItems = (json.items ?? []).map((item) => ({
        ...item,
        selected: true,
      }));
      setScannedDraft(draftItems);
      setScanMeta({
        fileName: json.fileName ?? file.name,
        provider: json.provider ?? "ai",
        model: json.model ?? "",
        warnings: Array.isArray(json.warnings) ? json.warnings : [],
        tokenUsage: json.tokenUsage,
      });
      setNotice(
        `Scanned ${draftItems.length} dish(es) across ${(json.categories ?? []).length} categories. Review descriptions & cook times below, then click Import.`
      );
    } catch {
      setError("Network error or timeout while scanning. Try a smaller/clearer PDF or JPG photo.");
    } finally {
      setScanning(false);
    }
  }

  async function handleCommitScannedMenu() {
    const selectedItems = scannedDraft
      .filter((item) => item.selected && item.name.trim() && item.category.trim())
      .map((item) => ({
        category: item.category.trim(),
        name: item.name.trim(),
        description: item.description.trim(),
        price: Number(item.price) || 0,
        is_veg: item.is_veg,
        gst_rate_pct: Number(item.gst_rate_pct) || 5,
        prep_time_mins: Math.max(1, Math.min(180, Number(item.prep_time_mins) || 12)),
        variants: item.variants,
        addons: item.addons,
      }));

    if (selectedItems.length === 0) {
      setError("Select at least one dish to import.");
      return;
    }

    setImportingScan(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/menu/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "commit",
          skipDuplicates,
          items: selectedItems,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Menu import failed.");
        return;
      }

      setScannedDraft([]);
      setScanMeta(null);
      setNotice(
        `Imported ${json.createdItems} item(s) and created ${json.createdCategories} new categor${json.createdCategories === 1 ? "y" : "ies"}${json.skippedDuplicates > 0 ? ` (${json.skippedDuplicates} duplicate(s) skipped)` : ""}.`
      );
      reload();
    } catch {
      setError("Network error while importing scanned dishes.");
    } finally {
      setImportingScan(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            Digital Catalog
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground">
            Menu Management
          </h1>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {categories.length} categories · {items.length} dishes
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-border bg-muted/60 px-4 py-2.5 text-xs text-foreground">
          {notice}
        </div>
      )}

      {canWrite && (
        <div className="space-y-6">
          {/* AI Scanned Menu PDF / Image Importer */}
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  <h2 className="text-sm font-semibold text-foreground">
                    Auto-Import Menu from Scanned PDF or Photo
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  Upload a printed menu (PDF, PNG, JPG, or WebP — max 4 MB PDF; photos are
                  auto-compressed before upload to save tokens). Missing descriptions, veg tags,
                  and cook times are filled automatically at zero extra token cost.
                </p>
              </div>
              <label
                className={cn(
                  "inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-foreground px-5 text-xs font-semibold text-background transition-opacity",
                  scanning && "pointer-events-none opacity-60"
                )}
              >
                <FileUp className="h-4 w-4" />
                {scanning ? "Scanning menu..." : "Upload Menu PDF / Image"}
                <input
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleScanMenuFile(e)}
                  className="hidden"
                />
              </label>
            </div>

            {scanning && (
              <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
                <span className="animate-pulse font-medium text-foreground">
                  Reading categories, dishes, prices, descriptions &amp; cook times...
                </span>{" "}
                Large multi-page PDFs may take 10–25 seconds.
              </div>
            )}

            {scannedDraft.length > 0 && (
              <div className="space-y-4 border-t border-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-foreground">
                      Review Extracted Menu ({scannedDraft.filter((i) => i.selected).length} /{" "}
                      {scannedDraft.length} selected)
                    </p>
                    {scanMeta && (
                      <p className="text-[11px] text-muted-foreground">
                        Source: {scanMeta.fileName}
                        {scanMeta.tokenUsage
                          ? ` · ${scanMeta.tokenUsage.totalTokens.toLocaleString()} tokens used`
                          : ""}
                        {scanMeta.warnings.length > 0
                          ? ` · ${scanMeta.warnings.join(" ")}`
                          : ""}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                      />
                      Skip existing items
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setScannedDraft([]);
                        setScanMeta(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" /> Discard
                    </button>
                    <Button
                      type="button"
                      disabled={importingScan || scannedDraft.every((i) => !i.selected)}
                      onClick={() => void handleCommitScannedMenu()}
                      className="rounded-full text-xs"
                    >
                      <Check className="mr-1.5 h-3.5 w-3.5" />
                      {importingScan
                        ? "Importing..."
                        : `Import ${scannedDraft.filter((i) => i.selected).length} Items`}
                    </Button>
                  </div>
                </div>

                <div className="max-h-96 overflow-auto rounded-xl border border-border">
                  <div className="divide-y divide-border text-xs">
                    {scannedDraft.map((row, idx) => (
                      <div
                        key={idx}
                        className={cn(
                          "grid gap-2.5 p-3 sm:grid-cols-12 sm:items-center",
                          !row.selected && "opacity-50 bg-muted/20"
                        )}
                      >
                        <div className="flex items-center gap-2 sm:col-span-3">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, selected: e.target.checked } : x
                                )
                              )
                            }
                          />
                          <Input
                            value={row.name}
                            aria-label="Dish name"
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, name: e.target.value } : x
                                )
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Input
                            value={row.category}
                            aria-label="Category"
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, category: e.target.value } : x
                                )
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <Input
                            value={row.description}
                            aria-label="Description"
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, description: e.target.value } : x
                                )
                              )
                            }
                            className="h-8 text-xs"
                          />
                        </div>
                        <div className="flex items-center gap-1.5 sm:col-span-2">
                          <Input
                            type="number"
                            min="0"
                            step="0.5"
                            value={row.price}
                            aria-label="Price"
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, price: Number(e.target.value) || 0 } : x
                                )
                              )
                            }
                            className="h-8 w-20 font-mono text-xs"
                          />
                          <Input
                            type="number"
                            min="1"
                            max="180"
                            value={row.prep_time_mins}
                            aria-label="Cook time minutes"
                            title="Prep/cook time (minutes)"
                            onChange={(e) =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx
                                    ? { ...x, prep_time_mins: Number(e.target.value) || 12 }
                                    : x
                                )
                              )
                            }
                            className="h-8 w-16 font-mono text-xs"
                          />
                          <span className="text-[10px] text-muted-foreground">m</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setScannedDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, is_veg: !x.is_veg } : x
                                )
                              )
                            }
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              row.is_veg
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
                            )}
                          >
                            {row.is_veg ? "Veg" : "Non-Veg"}
                          </button>
                          <button
                            type="button"
                            title="Remove row"
                            onClick={() =>
                              setScannedDraft((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={handleAddCategory} className="space-y-3 rounded-2xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-foreground">Add Category</h2>
            <div className="space-y-1.5">
              <Label htmlFor="menu-cat-name">Category Name</Label>
              <Input
                id="menu-cat-name"
                required
                placeholder="Starters, Beverages, Pizza..."
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" className="w-full rounded-full">
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Create Category
            </Button>
          </form>

          <form
            onSubmit={handleAddItem}
            className="space-y-4 rounded-2xl border border-border bg-card p-5 lg:col-span-2"
          >
            <h2 className="text-sm font-semibold text-foreground">Add Menu Item</h2>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="mi-cat">Category *</Label>
                <select
                  id="mi-cat"
                  value={itemCatId || categories[0]?.id || ""}
                  onChange={(e) => setItemCatId(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mi-name">Dish Name *</Label>
                <Input
                  id="mi-name"
                  required
                  placeholder="Paneer Tikka Roll"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mi-price">Price ({currency}) *</Label>
                <Input
                  id="mi-price"
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  placeholder="220"
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="mi-desc">Description</Label>
                <Input
                  id="mi-desc"
                  placeholder="Char-grilled cottage cheese with mint chutney"
                  value={itemDesc}
                  onChange={(e) => setItemDesc(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mi-gst">GST %</Label>
                <select
                  id="mi-gst"
                  value={itemGst}
                  onChange={(e) => setItemGst(e.target.value)}
                  className="flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground"
                >
                  <option value="0">0%</option>
                  <option value="5">5% (Standard)</option>
                  <option value="12">12%</option>
                  <option value="18">18%</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mi-prep">Prep Mins</Label>
                <Input
                  id="mi-prep"
                  type="number"
                  min="0"
                  max="180"
                  value={itemPrepMins}
                  onChange={(e) => setItemPrepMins(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={itemIsVeg}
                  onChange={(e) => setItemIsVeg(e.target.checked)}
                />
                Vegetarian Dish
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                <Upload className="h-3.5 w-3.5" />
                {uploading ? "Uploading..." : "Upload Photo"}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void handleImageUpload(e)} className="hidden" />
              </label>
              {itemImageUrl && (
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Photo ready
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Variants (optional)</span>
                  <button
                    type="button"
                    onClick={() => setVariantsDraft((p) => [...p, { name: "", price: "" }])}
                    className="text-[11px] font-medium underline"
                  >
                    + Add Variant
                  </button>
                </div>
                {variantsDraft.map((v, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      placeholder="Half / Full"
                      value={v.name}
                      onChange={(e) =>
                        setVariantsDraft((p) =>
                          p.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x))
                        )
                      }
                    />
                    <Input
                      type="number"
                      placeholder="₹"
                      className="w-24"
                      value={v.price}
                      onChange={(e) =>
                        setVariantsDraft((p) =>
                          p.map((x, idx) => (idx === i ? { ...x, price: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Add-ons (optional)</span>
                  <button
                    type="button"
                    onClick={() => setAddonsDraft((p) => [...p, { name: "", price: "" }])}
                    className="text-[11px] font-medium underline"
                  >
                    + Add Add-on
                  </button>
                </div>
                {addonsDraft.map((a, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      placeholder="Extra Cheese"
                      value={a.name}
                      onChange={(e) =>
                        setAddonsDraft((p) =>
                          p.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x))
                        )
                      }
                    />
                    <Input
                      type="number"
                      placeholder="₹"
                      className="w-24"
                      value={a.price}
                      onChange={(e) =>
                        setAddonsDraft((p) =>
                          p.map((x, idx) => (idx === i ? { ...x, price: e.target.value } : x))
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            </div>

            <Button type="submit" disabled={categories.length === 0} className="rounded-full">
              Add Dish to Menu
            </Button>
          </form>
        </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setCatFilter("all")}
          className={cn(
            "rounded-full px-3.5 py-1 text-xs font-medium",
            catFilter === "all"
              ? "bg-foreground text-background"
              : "border border-border bg-card text-muted-foreground"
          )}
        >
          All Dishes ({items.length})
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCatFilter(c.id)}
            className={cn(
              "rounded-full px-3.5 py-1 text-xs font-medium",
              catFilter === c.id
                ? "bg-foreground text-background"
                : "border border-border bg-card text-muted-foreground"
            )}
          >
            {c.name}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl border border-border bg-card" />
      ) : visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
          No dishes added yet. Create a category and add menu items to publish your QR menu.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleItems.map((item) => {
            const cat = categories.find((c) => c.id === item.category_id);
            return (
              <div key={item.id} className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex gap-3">
                  {item.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.image_url}
                      alt={item.name}
                      className="h-16 w-16 shrink-0 rounded-xl border border-border object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-muted font-mono text-[10px] text-muted-foreground">
                      No Img
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          "h-2.5 w-2.5 rounded-full",
                          item.is_veg ? "bg-emerald-600" : "bg-red-600"
                        )}
                      />
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {item.name}
                      </h3>
                    </div>
                    <p className="text-[11px] text-muted-foreground">{cat?.name ?? "Menu"}</p>
                    <p className="mt-1 font-mono text-sm font-bold text-foreground">
                      {formatInrFromMinor(item.price_minor, currency)}{" "}
                      <span className="text-[10px] font-normal text-muted-foreground">
                        +{item.gst_rate_pct}% GST
                      </span>
                    </p>
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                      <Clock className="h-3 w-3" /> {item.prep_time_mins} mins prep
                    </p>
                  </div>
                </div>
                {item.description && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
                )}
                {canWrite && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleItemField(item, "in_stock")}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          item.in_stock
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        )}
                      >
                        {item.in_stock ? "In Stock" : "Out of Stock"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleItemField(item, "is_available")}
                        className="rounded-full border border-border px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        {item.is_available ? "Visible" : "Hidden"}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteItem(item.id)}
                      className="p-1 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
