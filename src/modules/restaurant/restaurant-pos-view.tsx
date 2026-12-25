"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle2,
  FileText,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useErpResource } from "@/lib/erp/use-erp-resource";
import {
  computeRestaurantOrderTotalsMinor,
  formatInrFromMinor,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type MenuAddonOption,
  type MenuVariantOption,
  type RestaurantOrderStatus,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import { decrementMenuItemFromCart } from "@/lib/restaurant/client-orders";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface MenuCategory {
  id: string;
  name: string;
  sort_order: number;
}

interface MenuItemRow {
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
  variants: MenuVariantOption[];
  addons: MenuAddonOption[];
}

interface TableSummary {
  id: string;
  table_number: string;
  table_name: string;
  section: string;
  status: string;
  activeOrders: number;
  unpaidAmountMinor: number;
}

interface ActiveOrderSummary {
  id: string;
  order_number: string;
  token_number: string;
  table_id: string | null;
  table_number: string;
  customer_name: string;
  customer_phone: string;
  order_status: RestaurantOrderStatus;
  payment_status: RestaurantPaymentStatus;
  total_minor: number;
  items: Array<{
    id: string;
    item_name: string;
    quantity: number;
    variant_name: string | null;
  }>;
}

interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  isVeg: boolean;
  variantName: string;
  addonNames: string[];
  unitPriceMinor: number;
  gstRatePct: number;
  quantity: number;
  notes: string;
}

function VegDot({ isVeg }: { isVeg: boolean }) {
  return (
    <span
      title={isVeg ? "Vegetarian" : "Non-Vegetarian"}
      className={cn(
        "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border",
        isVeg ? "border-emerald-700" : "border-red-700"
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          isVeg ? "bg-emerald-700" : "bg-red-700"
        )}
      />
    </span>
  );
}

export function RestaurantPosView({
  slug,
  mode = "counter",
  canCreate,
  canCollect,
  canCreateInvoice,
  canMarkServed,
  currency = "INR",
  onOrderCreated,
}: {
  slug: string;
  mode?: "counter" | "waiter";
  canCreate: boolean;
  canCollect: boolean;
  canCreateInvoice: boolean;
  canMarkServed?: boolean;
  currency?: string;
  onOrderCreated?: () => void;
}) {
  const menuRes = useErpResource<{
    categories: MenuCategory[];
    items: MenuItemRow[];
  }>(`/api/w/${slug}/restaurant/menu`);

  const tablesRes = useErpResource<{
    tables: TableSummary[];
  }>(`/api/w/${slug}/restaurant/tables`);

  const ordersRes = useErpResource<{
    orders: ActiveOrderSummary[];
  }>(`/api/w/${slug}/restaurant/orders`);

  const [selectedTableId, setSelectedTableId] = useState<string>(""); // "" = Walk-in Counter
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [vegOnly, setVegOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activePanel, setActivePanel] = useState<"menu" | "active">("menu");
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customizingItem, setCustomizingItem] = useState<MenuItemRow | null>(null);
  const [selectedVariant, setSelectedVariant] = useState("");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [itemNotes, setItemNotes] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [discountInput, setDiscountInput] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    "pay_at_counter" | "cash" | "upi_counter" | "card"
  >(mode === "counter" ? "cash" : "pay_at_counter");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<{
    orderId: string;
    tokenNumber: string;
    tableNumber: string;
    totalMinor: number;
    paidImmediately: boolean;
    invoicePdfUrl: string | null;
    invoiceNumber: string | null;
  } | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);

  const categories = menuRes.data?.categories ?? [];
  const allItems = useMemo(
    () => (menuRes.data?.items ?? []).filter((item) => item.is_available),
    [menuRes.data?.items]
  );
  const tables = tablesRes.data?.tables ?? [];
  const activeOrders = useMemo(
    () =>
      (ordersRes.data?.orders ?? []).filter(
        (o) =>
          o.order_status !== "cancelled" &&
          !(o.order_status === "served" && o.payment_status === "paid")
      ),
    [ordersRes.data?.orders]
  );

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null;

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (selectedCategory !== "all" && item.category_id !== selectedCategory)
        return false;
      if (vegOnly && !item.is_veg) return false;
      if (
        q &&
        !`${item.name} ${item.description ?? ""}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allItems, selectedCategory, vegOnly, searchQuery]);

  const discountMinor = useMemo(() => {
    const parsed = Number.parseFloat(discountInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [discountInput]);

  const cartTotals = useMemo(
    () =>
      computeRestaurantOrderTotalsMinor({
        lines: cart.map((l) => ({
          unitPriceMinor: l.unitPriceMinor,
          quantity: l.quantity,
          gstRatePct: l.gstRatePct,
        })),
        discountMinor: mode === "counter" ? discountMinor : 0,
      }),
    [cart, discountMinor, mode]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart]
  );

  const tableActiveOrders = useMemo(() => {
    if (!selectedTableId) return activeOrders;
    return activeOrders.filter((o) => o.table_id === selectedTableId);
  }, [activeOrders, selectedTableId]);

  function handleSelectTable(tableId: string) {
    setSelectedTableId(tableId);
    setError(null);
    if (tableId) {
      const existing = activeOrders.find((o) => o.table_id === tableId);
      if (existing) {
        setCustomerName(existing.customer_name);
        setCustomerPhone(
          existing.customer_phone === "0000000000" ? "" : existing.customer_phone
        );
      } else {
        setCustomerName("");
        setCustomerPhone("");
      }
    }
  }

  function addCartLine(
    item: MenuItemRow,
    variantName: string,
    addonNames: string[],
    notes: string
  ) {
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const addons = Array.isArray(item.addons) ? item.addons : [];
    const variantObj = variants.find((v) => v.name === variantName);
    const basePrice = variantObj
      ? Number(variantObj.price_minor)
      : Number(item.price_minor);
    const addonTotal = addons
      .filter((a) => addonNames.includes(a.name))
      .reduce((sum, a) => sum + Number(a.price_minor), 0);
    const sortedAddons = [...addonNames].sort();
    const key = `${item.id}::${variantName}::${sortedAddons.join("|")}::${notes.trim()}`;

    setCart((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: Math.min(50, l.quantity + 1) } : l
        );
      }
      return [
        ...prev,
        {
          key,
          menuItemId: item.id,
          name: item.name,
          isVeg: Boolean(item.is_veg),
          variantName,
          addonNames: sortedAddons,
          unitPriceMinor: basePrice + addonTotal,
          gstRatePct: Number(item.gst_rate_pct ?? 5),
          quantity: 1,
          notes: notes.trim(),
        },
      ];
    });
  }

  function handleQuickAdd(item: MenuItemRow) {
    if (!item.in_stock) return;
    const variants = Array.isArray(item.variants) ? item.variants : [];
    const addons = Array.isArray(item.addons) ? item.addons : [];
    if (variants.length === 0 && addons.length === 0) {
      addCartLine(item, "", [], "");
      return;
    }
    setCustomizingItem(item);
    setSelectedVariant(variants[0]?.name ?? "");
    setSelectedAddons([]);
    setItemNotes("");
  }

  function handleQuickRemove(menuItemId: string) {
    setCart((prev) => decrementMenuItemFromCart(prev, menuItemId));
  }

  function updateLineQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  async function submitOrder(markPaidNow: boolean) {
    if (!canCreate) {
      setError("You do not have permission to create restaurant orders.");
      return;
    }
    if (cart.length === 0) {
      setError("Add at least one menu item before placing the order.");
      return;
    }
    if (mode === "waiter" && !selectedTableId) {
      setError("Please select a table first.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setLastCreated(null);
    try {
      const effectiveMethod =
        markPaidNow && paymentMethod === "pay_at_counter" ? "cash" : paymentMethod;

      const res = await fetch(`/api/w/${slug}/restaurant/orders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tableId: selectedTableId || null,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          paymentMethod: effectiveMethod,
          markPaidNow: markPaidNow && canCollect,
          discountAmount: mode === "counter" ? discountMinor / 100 : 0,
          specialInstructions: specialInstructions.trim(),
          items: cart.map((l) => ({
            menuItemId: l.menuItemId,
            quantity: l.quantity,
            variantName: l.variantName,
            addonNames: l.addonNames,
            notes: l.notes,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Failed to create order.");
        return;
      }

      setLastCreated({
        orderId: json.order.id,
        tokenNumber: json.order.token_number,
        tableNumber: json.order.table_number,
        totalMinor: Number(json.order.total_minor ?? cartTotals.totalMinor),
        paidImmediately: Boolean(json.paidImmediately),
        invoicePdfUrl: null,
        invoiceNumber: null,
      });
      setCart([]);
      setSpecialInstructions("");
      setDiscountInput("");
      if (!selectedTableId) {
        setCustomerName("");
        setCustomerPhone("");
      }
      setMobileCartOpen(false);
      ordersRes.reload();
      tablesRes.reload();
      onOrderCreated?.();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateGstBill() {
    if (!lastCreated || !canCreateInvoice) return;
    setGeneratingPdf(true);
    setError(null);
    try {
      const res = await fetch(`/api/w/${slug}/restaurant/billing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate_invoice",
          orderId: lastCreated.orderId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Could not generate GST bill.");
        return;
      }
      setLastCreated((prev) =>
        prev
          ? {
              ...prev,
              invoicePdfUrl: json.invoicePdfUrl,
              invoiceNumber: json.invoiceNumber,
            }
          : prev
      );
    } finally {
      setGeneratingPdf(false);
    }
  }

  async function handleMarkServed(orderId: string) {
    setError(null);
    const res = await fetch(`/api/w/${slug}/restaurant/orders`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: orderId, orderStatus: "served" }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error ?? "Could not mark order served.");
      return;
    }
    ordersRes.reload();
    tablesRes.reload();
  }

  const cartPanel = (
    <div className="flex h-full flex-col space-y-4">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div>
          <h2 className="text-sm font-bold text-foreground">
            {selectedTable ? `Table ${selectedTable.table_number}` : "Walk-in Counter"}
          </h2>
          <p className="text-[11px] text-muted-foreground">
            {cartCount} {cartCount === 1 ? "item" : "items"} in current ticket
          </p>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={() => setCart([])}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-destructive"
          >
            <Trash2 className="h-3 w-3" /> Clear
          </button>
        )}
      </div>

      {cart.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
          Tap dishes from your café menu to build a bill or kitchen order.
        </div>
      ) : (
        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {cart.map((line) => (
            <div
              key={line.key}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <VegDot isVeg={line.isVeg} />
                  <p className="truncate font-semibold text-foreground">{line.name}</p>
                </div>
                {(line.variantName || line.addonNames.length > 0 || line.notes) && (
                  <p className="truncate text-[10px] text-muted-foreground">
                    {[line.variantName, ...line.addonNames, line.notes]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
                <p className="font-mono text-[11px] text-muted-foreground">
                  {formatInrFromMinor(line.unitPriceMinor * line.quantity, currency)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-1.5 py-0.5">
                <button
                  type="button"
                  aria-label={`Remove one ${line.name}`}
                  onClick={() => updateLineQty(line.key, -1)}
                  className="p-0.5 text-foreground hover:text-destructive"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="w-4 text-center font-mono text-[11px] font-bold">
                  {line.quantity}
                </span>
                <button
                  type="button"
                  aria-label={`Add one ${line.name}`}
                  onClick={() => updateLineQty(line.key, 1)}
                  className="p-0.5 text-foreground hover:text-emerald-600"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Input
          placeholder={selectedTable ? "Guest name" : "Walk-in Guest (optional)"}
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          className="h-9 text-xs"
        />
        <Input
          placeholder="Mobile (optional)"
          inputMode="numeric"
          value={customerPhone}
          onChange={(e) => setCustomerPhone(e.target.value)}
          className="h-9 text-xs"
        />
      </div>

      {mode === "counter" && (
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="number"
            min="0"
            step="1"
            placeholder="Discount (₹)"
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            className="h-9 text-xs"
          />
          <select
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(
                e.target.value as "pay_at_counter" | "cash" | "upi_counter" | "card"
              )
            }
            className="h-9 rounded-lg border border-border bg-card px-2.5 text-xs text-foreground"
          >
            <option value="cash">Cash</option>
            <option value="upi_counter">UPI (Counter)</option>
            <option value="card">Card</option>
            <option value="pay_at_counter">Pay Later</option>
          </select>
        </div>
      )}

      <Input
        placeholder="Kitchen note (less spicy, parcel...)"
        maxLength={300}
        value={specialInstructions}
        onChange={(e) => setSpecialInstructions(e.target.value)}
        className="h-9 text-xs"
      />

      <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-xs">
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span className="font-mono">
            {formatInrFromMinor(cartTotals.subtotalMinor, currency)}
          </span>
        </div>
        {cartTotals.discountMinor > 0 && (
          <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
            <span>Discount</span>
            <span className="font-mono">
              -{formatInrFromMinor(cartTotals.discountMinor, currency)}
            </span>
          </div>
        )}
        <div className="flex justify-between text-muted-foreground">
          <span>CGST + SGST</span>
          <span className="font-mono">
            {formatInrFromMinor(cartTotals.taxMinor, currency)}
          </span>
        </div>
        <div className="flex justify-between border-t border-border pt-1.5 text-sm font-bold text-foreground">
          <span>Total</span>
          <span className="font-mono">
            {formatInrFromMinor(cartTotals.totalMinor, currency)}
          </span>
        </div>
      </div>

      <div className="space-y-2">
        {mode === "counter" && canCollect && paymentMethod !== "pay_at_counter" ? (
          <>
            <Button
              type="button"
              disabled={submitting || cart.length === 0 || !canCreate}
              onClick={() => void submitOrder(true)}
              className="w-full rounded-full"
            >
              {submitting
                ? "Saving..."
                : `Bill & Mark Paid · ${formatInrFromMinor(cartTotals.totalMinor, currency)}`}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submitting || cart.length === 0 || !canCreate}
              onClick={() => void submitOrder(false)}
              className="w-full rounded-full text-xs"
            >
              Send to Kitchen (Pay Later)
            </Button>
          </>
        ) : (
          <Button
            type="button"
            disabled={submitting || cart.length === 0 || !canCreate}
            onClick={() => void submitOrder(false)}
            className="w-full rounded-full"
          >
            {submitting
              ? "Sending to Kitchen..."
              : `Send Order to Kitchen · ${formatInrFromMinor(cartTotals.totalMinor, currency)}`}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {lastCreated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3.5 text-xs">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <div>
              <p className="font-bold text-foreground">
                Token {lastCreated.tokenNumber} sent to Kitchen ·{" "}
                {lastCreated.tableNumber === "COUNTER"
                  ? "Walk-in Counter"
                  : `Table ${lastCreated.tableNumber}`}
              </p>
              <p className="text-muted-foreground">
                {formatInrFromMinor(lastCreated.totalMinor, currency)} ·{" "}
                {lastCreated.paidImmediately ? "Paid & Settled" : "Payment Pending"}
                {lastCreated.invoiceNumber
                  ? ` · Invoice ${lastCreated.invoiceNumber}`
                  : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {lastCreated.invoicePdfUrl ? (
              <a
                href={lastCreated.invoicePdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[11px] font-medium text-background"
              >
                <FileText className="h-3.5 w-3.5" /> Print GST PDF
              </a>
            ) : (
              canCreateInvoice && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={generatingPdf}
                  className="h-8 rounded-full text-[11px]"
                  onClick={() => void handleGenerateGstBill()}
                >
                  {generatingPdf ? "Generating..." : "Generate GST PDF"}
                </Button>
              )
            )}
            <button
              type="button"
              onClick={() => setLastCreated(null)}
              className="rounded-full p-1 hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Table / Counter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5">
        <div className="flex flex-1 items-center gap-2 overflow-x-auto pb-1">
          {mode === "counter" && (
            <button
              type="button"
              onClick={() => handleSelectTable("")}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                selectedTableId === ""
                  ? "bg-foreground text-background"
                  : "border border-border bg-background text-foreground"
              )}
            >
              Walk-in Counter
            </button>
          )}
          {tables.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTable(t.id)}
              className={cn(
                "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                selectedTableId === t.id
                  ? "bg-foreground text-background"
                  : t.activeOrders > 0
                    ? "border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                    : "border border-border bg-background text-foreground"
              )}
            >
              T-{t.table_number}
              {t.activeOrders > 0 ? ` (${t.activeOrders})` : ""}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActivePanel("menu")}
            className={cn(
              "rounded-full px-3 py-1 text-[11px] font-medium",
              activePanel === "menu"
                ? "bg-foreground text-background"
                : "border border-border text-muted-foreground"
            )}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => setActivePanel("active")}
            className={cn(
              "rounded-full px-3 py-1 text-[11px] font-medium",
              activePanel === "active"
                ? "bg-foreground text-background"
                : "border border-border text-muted-foreground"
            )}
          >
            Active ({tableActiveOrders.length})
          </button>
          <Button
            variant="ghost"
            size="sm"
            className="h-8 w-8 rounded-full p-0"
            onClick={() => {
              menuRes.reload();
              tablesRes.reload();
              ordersRes.reload();
            }}
            aria-label="Refresh menu and tables"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        {/* Left: Menu Grid or Active Orders */}
        <div className="space-y-4 min-w-0">
          {activePanel === "active" ? (
            <div className="space-y-3">
              {tableActiveOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-xs text-muted-foreground">
                  No active orders for this selection.
                </div>
              ) : (
                tableActiveOrders.map((o) => (
                  <div
                    key={o.id}
                    className="rounded-2xl border border-border bg-card p-4 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-foreground">
                          {o.token_number}
                        </span>
                        <span className="rounded bg-muted px-2 py-0.5 font-mono text-[10px]">
                          {o.table_number === "COUNTER"
                            ? "Counter"
                            : `Table ${o.table_number}`}
                        </span>
                        <span className="rounded-full border border-border px-2 py-0.5 text-[10px]">
                          {ORDER_STATUS_LABELS[o.order_status]}
                        </span>
                        <span className="rounded-full border border-border px-2 py-0.5 text-[10px]">
                          {PAYMENT_STATUS_LABELS[o.payment_status]}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-foreground">
                        {formatInrFromMinor(o.total_minor, currency)}
                      </span>
                    </div>
                    <p className="text-muted-foreground">
                      {(o.items ?? [])
                        .map(
                          (i) =>
                            `${i.quantity}× ${i.item_name}${i.variant_name ? ` (${i.variant_name})` : ""}`
                        )
                        .join(", ")}
                    </p>
                    {(canMarkServed ?? canCreate) && o.order_status === "ready" && (
                      <Button
                        size="sm"
                        className="h-7 rounded-full text-[11px]"
                        onClick={() => void handleMarkServed(o.id)}
                      >
                        Mark Served
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes..."
                    className="h-10 rounded-full pl-9 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setVegOnly((v) => !v)}
                  className={cn(
                    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium",
                    vegOnly
                      ? "border-emerald-600 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-border bg-card text-foreground"
                  )}
                >
                  <VegDot isVeg /> Veg
                </button>
              </div>

              <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("all")}
                  className={cn(
                    "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium",
                    selectedCategory === "all"
                      ? "bg-foreground text-background"
                      : "border border-border bg-card text-muted-foreground"
                  )}
                >
                  All ({allItems.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      "shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium",
                      selectedCategory === cat.id
                        ? "bg-foreground text-background"
                        : "border border-border bg-card text-muted-foreground"
                    )}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {menuRes.loading && allItems.length === 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-24 animate-pulse rounded-2xl border border-border bg-card"
                    />
                  ))}
                </div>
              ) : filteredItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-xs text-muted-foreground">
                  <UtensilsCrossed className="mx-auto mb-2 h-6 w-6 opacity-50" />
                  No dishes found. Add items in Menu Management first.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {filteredItems.map((item) => {
                    const qtyInCart = cart
                      .filter((c) => c.menuItemId === item.id)
                      .reduce((sum, c) => sum + c.quantity, 0);
                    const hasCustom =
                      (Array.isArray(item.variants) && item.variants.length > 0) ||
                      (Array.isArray(item.addons) && item.addons.length > 0);

                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-3.5",
                          !item.in_stock && "opacity-60"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <VegDot isVeg={Boolean(item.is_veg)} />
                              <p className="truncate text-sm font-semibold text-foreground">
                                {item.name}
                              </p>
                            </div>
                            {hasCustom && (
                              <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                Customizable
                              </span>
                            )}
                          </div>
                          <span className="shrink-0 font-mono text-sm font-bold text-foreground">
                            {formatInrFromMinor(item.price_minor, currency)}
                          </span>
                        </div>

                        <div className="flex items-center justify-end">
                          {!item.in_stock ? (
                            <span className="rounded-full bg-muted px-3 py-1 text-[11px] text-muted-foreground">
                              Out of stock
                            </span>
                          ) : qtyInCart > 0 ? (
                            <div className="inline-flex h-8 items-center gap-2 rounded-full bg-foreground px-1.5 text-background">
                              <button
                                type="button"
                                aria-label={`Decrease ${item.name}`}
                                onClick={() => handleQuickRemove(item.id)}
                                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/20"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-[16px] text-center font-mono text-xs font-bold">
                                {qtyInCart}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase ${item.name}`}
                                onClick={() => handleQuickAdd(item)}
                                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-background/20"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 rounded-full px-4 text-xs font-semibold"
                              onClick={() => handleQuickAdd(item)}
                            >
                              Add +
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Desktop Right Cart */}
        <div className="hidden rounded-2xl border border-border bg-card p-4 lg:sticky lg:top-20 lg:block lg:self-start">
          {cartPanel}
        </div>
      </div>

      {/* Mobile Floating Cart Trigger */}
      {cartCount > 0 && !mobileCartOpen && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-md px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex h-13 w-full items-center justify-between rounded-2xl bg-foreground px-5 text-background shadow-lg"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag className="h-4 w-4" />
              {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
            <span className="font-mono text-sm font-bold">
              {formatInrFromMinor(cartTotals.totalMinor, currency)} · Review →
            </span>
          </button>
        </div>
      )}

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 lg:hidden">
          <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-3xl border-t border-border bg-card p-5">
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                className="rounded-full p-1 hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {cartPanel}
          </div>
        </div>
      )}

      {/* Variant & Add-on Modal */}
      {customizingItem && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4">
          <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-card p-5 sm:rounded-3xl">
            <div className="flex items-start justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <VegDot isVeg={Boolean(customizingItem.is_veg)} />
                <h3 className="text-base font-bold text-foreground">
                  {customizingItem.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="rounded-full p-1 hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {Array.isArray(customizingItem.variants) &&
                customizingItem.variants.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Size / Variant
                    </p>
                    {customizingItem.variants.map((v) => (
                      <label
                        key={v.name}
                        className="flex cursor-pointer items-center justify-between rounded-xl border border-border px-3 py-2 text-xs"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="pos-variant"
                            checked={selectedVariant === v.name}
                            onChange={() => setSelectedVariant(v.name)}
                          />
                          {v.name}
                        </span>
                        <span className="font-mono font-semibold">
                          {formatInrFromMinor(v.price_minor, currency)}
                        </span>
                      </label>
                    ))}
                  </div>
                )}

              {Array.isArray(customizingItem.addons) &&
                customizingItem.addons.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Add-ons
                    </p>
                    {customizingItem.addons.map((a) => {
                      const checked = selectedAddons.includes(a.name);
                      return (
                        <label
                          key={a.name}
                          className="flex cursor-pointer items-center justify-between rounded-xl border border-border px-3 py-2 text-xs"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedAddons((prev) =>
                                  checked
                                    ? prev.filter((x) => x !== a.name)
                                    : [...prev, a.name]
                                )
                              }
                            />
                            {a.name}
                          </span>
                          <span className="font-mono">
                            +{formatInrFromMinor(a.price_minor, currency)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}

              <Input
                placeholder="Special note (no onions, extra spicy...)"
                maxLength={200}
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                className="text-xs"
              />

              <Button
                type="button"
                className="w-full rounded-full"
                onClick={() => {
                  addCartLine(
                    customizingItem,
                    selectedVariant,
                    selectedAddons,
                    itemNotes
                  );
                  setCustomizingItem(null);
                }}
              >
                Add to Ticket
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
