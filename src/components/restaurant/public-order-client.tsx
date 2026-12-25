"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Store,
  UtensilsCrossed,
  X,
} from "lucide-react";
import {
  computeRestaurantOrderTotalsMinor,
  formatInrFromMinor,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type PublicMenuPayload,
  type RestaurantOrderStatus,
  type RestaurantPaymentStatus,
} from "@/lib/restaurant/types";
import {
  decrementMenuItemFromCart,
  getActiveOrderProgressIndex,
  getQrOrdersStorageKey,
  mergeSavedOrderRefs,
  pruneClosedOrderRefs,
  type QrSavedOrderRef,
} from "@/lib/restaurant/client-orders";
import { cn } from "@/lib/utils";

type MenuItem = PublicMenuPayload["items"][number];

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

interface PlacedOrderItem {
  itemName: string;
  isVeg: boolean;
  variantName: string | null;
  addons: Array<{ name: string; price_minor: number }>;
  quantity: number;
  lineTotalMinor: number;
  notes: string;
}

interface PlacedOrderSummary {
  orderNumber: string;
  tokenNumber: string;
  tableNumber: string;
  customerName: string;
  orderStatus: RestaurantOrderStatus;
  paymentMethod: string;
  paymentStatus: RestaurantPaymentStatus;
  subtotalMinor: number;
  serviceChargeMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  taxMinor: number;
  totalMinor: number;
  currency?: string;
  items?: PlacedOrderItem[];
  visitClosed?: boolean;
}

const PROGRESS_STEPS: Array<{ key: RestaurantOrderStatus; label: string }> = [
  { key: "new", label: "Received" },
  { key: "confirmed", label: "Confirmed" },
  { key: "preparing", label: "Cooking" },
  { key: "ready", label: "Ready" },
  { key: "served", label: "Served" },
];

function VegMark({ isVeg }: { isVeg: boolean }) {
  return (
    <span
      title={isVeg ? "Vegetarian" : "Non-Vegetarian"}
      className={cn(
        "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border",
        isVeg ? "border-emerald-700" : "border-red-700"
      )}
    >
      <span
        className={cn(
          "h-2 w-2 rounded-full",
          isVeg ? "bg-emerald-700" : "bg-red-700"
        )}
      />
    </span>
  );
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false);
    if ("Razorpay" in window) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function PublicOrderClient({
  slug,
  token,
}: {
  slug: string;
  token: string;
}) {
  const [menuData, setMenuData] = useState<PublicMenuPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [vegOnly, setVegOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [selectedVariant, setSelectedVariant] = useState<string>("");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [itemNotes, setItemNotes] = useState("");

  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [specialInstructions, setSpecialInstructions] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"upi_online" | "pay_at_counter">("pay_at_counter");
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : `ord-${Date.now()}`
  );

  const [confirmedOrder, setConfirmedOrder] = useState<PlacedOrderSummary | null>(null);
  const [confirmedPhone, setConfirmedPhone] = useState("");
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const [savedOrderRefs, setSavedOrderRefs] = useState<QrSavedOrderRef[]>([]);
  const [trackedOrders, setTrackedOrders] = useState<PlacedOrderSummary[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  const [sandboxSheet, setSandboxSheet] = useState<{
    order: PlacedOrderSummary;
    gatewayOrderId: string;
    phone: string;
  } | null>(null);
  const [sandboxApp, setSandboxApp] = useState<"gpay" | "phonepe" | "paytm" | "bhim">("gpay");
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);

  const storageKey = useMemo(() => getQrOrdersStorageKey(slug, token), [slug, token]);

  const readSavedRefsFromStorage = useCallback((): QrSavedOrderRef[] => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (r): r is QrSavedOrderRef =>
          Boolean(r) &&
          typeof r.orderNumber === "string" &&
          typeof r.phone === "string"
      );
    } catch {
      return [];
    }
  }, [storageKey]);

  const writeSavedRefsToStorage = useCallback(
    (refs: QrSavedOrderRef[]) => {
      if (typeof window === "undefined") return;
      try {
        if (refs.length === 0) {
          window.localStorage.removeItem(storageKey);
        } else {
          window.localStorage.setItem(storageKey, JSON.stringify(refs));
        }
      } catch {
        // Ignore storage quota / private mode failures
      }
    },
    [storageKey]
  );

  const syncSavedOrders = useCallback(
    async (refsInput?: QrSavedOrderRef[]) => {
      const refs = refsInput ?? readSavedRefsFromStorage();
      if (refs.length === 0) {
        setSavedOrderRefs([]);
        setTrackedOrders([]);
        return;
      }

      setRefreshingHistory(true);
      try {
        const results = await Promise.all(
          refs.map(async (ref) => {
            try {
              const res = await fetch(
                `/api/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(token)}/status?order=${encodeURIComponent(ref.orderNumber)}&phone=${encodeURIComponent(ref.phone)}`,
                { cache: "no-store" }
              );
              if (!res.ok) return null;
              const json = await res.json();
              if (!json.ok || !json.order) return null;
              return json.order as PlacedOrderSummary;
            } catch {
              return null;
            }
          })
        );

        const statusMap: Record<string, PlacedOrderSummary> = {};
        for (const ord of results) {
          if (ord) statusMap[ord.orderNumber] = ord;
        }

        // Prune orders confirmed closed (served + paid, or cancelled) so a fresh guest
        // scanning the table QR after completion starts with a clean slate.
        const keptRefs = pruneClosedOrderRefs(refs, statusMap);
        writeSavedRefsToStorage(keptRefs);
        setSavedOrderRefs(keptRefs);

        const keptOrders = keptRefs
          .map((r) => statusMap[r.orderNumber])
          .filter((o): o is PlacedOrderSummary => Boolean(o));
        setTrackedOrders(keptOrders);
      } finally {
        setRefreshingHistory(false);
      }
    },
    [readSavedRefsFromStorage, slug, token, writeSavedRefsToStorage]
  );

  const persistPlacedOrder = useCallback(
    (orderSummary: PlacedOrderSummary, phone: string) => {
      const existing = readSavedRefsFromStorage();
      const nextRefs = mergeSavedOrderRefs(existing, {
        orderNumber: orderSummary.orderNumber,
        phone,
        savedAt: new Date().toISOString(),
      });
      writeSavedRefsToStorage(nextRefs);
      setSavedOrderRefs(nextRefs);
      setTrackedOrders((prev) => [
        orderSummary,
        ...prev.filter((o) => o.orderNumber !== orderSummary.orderNumber),
      ]);
      // Immediately fetch verified line items + live status from server
      void syncSavedOrders(nextRefs);
    },
    [readSavedRefsFromStorage, syncSavedOrders, writeSavedRefsToStorage]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void syncSavedOrders();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [syncSavedOrders]);

  // Auto-refresh live status every 10s while customer views history or confirmation
  useEffect(() => {
    if (!historyOpen && !confirmedOrder) return;
    if (savedOrderRefs.length === 0 && !confirmedOrder) return;
    const timer = window.setInterval(() => {
      if (historyOpen && savedOrderRefs.length > 0) {
        void syncSavedOrders(savedOrderRefs);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [historyOpen, confirmedOrder, savedOrderRefs, syncSavedOrders]);

  useEffect(() => {
    let active = true;
    fetch(`/api/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (!active) return;
        if (!res.ok || !json.ok) {
          setLoadError(json.error ?? "This table ordering link is unavailable.");
          setLoading(false);
          return;
        }
        const payload = json as PublicMenuPayload;
        setMenuData(payload);
        const upiReady = Boolean(payload.upiGatewayConfigured || payload.upiSandboxEnabled);
        if (!payload.restaurant.payAtCounterEnabled && payload.restaurant.upiOnlineEnabled && upiReady) {
          setPaymentMethod("upi_online");
        } else {
          setPaymentMethod("pay_at_counter");
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoadError("Could not connect to restaurant menu. Please retry.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, token]);

  const currency = menuData?.restaurant.currency ?? "INR";
  const brandColor = menuData?.restaurant.primaryColor || "#202124";

  const filteredItems = useMemo(() => {
    if (!menuData) return [];
    const q = searchQuery.trim().toLowerCase();
    return menuData.items.filter((item) => {
      if (selectedCategory !== "all" && item.categoryId !== selectedCategory) return false;
      if (vegOnly && !item.isVeg) return false;
      if (q && !`${item.name} ${item.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuData, selectedCategory, vegOnly, searchQuery]);

  const cartTotals = useMemo(() => {
    return computeRestaurantOrderTotalsMinor({
      lines: cart.map((c) => ({
        unitPriceMinor: c.unitPriceMinor,
        quantity: c.quantity,
        gstRatePct: c.gstRatePct,
      })),
      serviceChargePct: menuData?.restaurant.serviceChargePct ?? 0,
    });
  }, [cart, menuData?.restaurant.serviceChargePct]);

  const cartCount = useMemo(
    () => cart.reduce((acc, line) => acc + line.quantity, 0),
    [cart]
  );

  function openItemSelector(item: MenuItem) {
    if (!item.inStock) return;
    if (item.variants.length === 0 && item.addons.length === 0) {
      addCartLine(item, "", [], "");
      return;
    }
    setCustomizingItem(item);
    setSelectedVariant(item.variants[0]?.name ?? "");
    setSelectedAddons([]);
    setItemNotes("");
  }

  function addCartLine(
    item: MenuItem,
    variantName: string,
    addonNames: string[],
    notes: string
  ) {
    const variantObj = item.variants.find((v) => v.name === variantName);
    const basePrice = variantObj ? Number(variantObj.price_minor) : Number(item.priceMinor);
    const addonTotal = item.addons
      .filter((a) => addonNames.includes(a.name))
      .reduce((sum, a) => sum + Number(a.price_minor), 0);
    const unitPriceMinor = basePrice + addonTotal;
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
          isVeg: item.isVeg,
          variantName,
          addonNames: sortedAddons,
          unitPriceMinor,
          gstRatePct: item.gstRatePct,
          quantity: 1,
          notes: notes.trim(),
        },
      ];
    });
  }

  function updateQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  const refreshOrderStatus = useCallback(async () => {
    if (!confirmedOrder || !confirmedPhone) return;
    setRefreshingStatus(true);
    try {
      const res = await fetch(
        `/api/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(token)}/status?order=${encodeURIComponent(confirmedOrder.orderNumber)}&phone=${encodeURIComponent(confirmedPhone)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (res.ok && json.ok && json.order) {
        setConfirmedOrder(json.order as PlacedOrderSummary);
      }
    } finally {
      setRefreshingStatus(false);
    }
  }, [confirmedOrder, confirmedPhone, slug, token]);

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    setCheckoutError(null);

    const digits = customerPhone.replace(/\D/g, "");
    if (customerName.trim().length < 2) {
      setCheckoutError("Please enter your name.");
      return;
    }
    if (digits.length < 10) {
      setCheckoutError("Please enter a valid 10-digit mobile number.");
      return;
    }

    setPlacingOrder(true);
    try {
      const res = await fetch(
        `/api/public/order/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerName: customerName.trim(),
            customerPhone: digits,
            paymentMethod,
            specialInstructions: specialInstructions.trim(),
            idempotencyKey,
            items: cart.map((c) => ({
              menuItemId: c.menuItemId,
              quantity: c.quantity,
              variantName: c.variantName,
              addonNames: c.addonNames,
              notes: c.notes,
            })),
          }),
        }
      );

      const json = await res.json();
      if (!res.ok || !json.ok) {
        setCheckoutError(json.error ?? "Could not place your order. Please try again.");
        setPlacingOrder(false);
        return;
      }

      const orderSummary = json.order as PlacedOrderSummary;

      if (paymentMethod === "upi_online" && json.gatewayCheckout) {
        if (json.gatewayCheckout.provider === "sandbox_upi") {
          persistPlacedOrder(orderSummary, digits);
          setSandboxError(null);
          setSandboxSheet({
            order: orderSummary,
            gatewayOrderId: json.gatewayCheckout.gatewayOrderId,
            phone: digits,
          });
          setCart([]);
          setCartOpen(false);
          setSpecialInstructions("");
          setIdempotencyKey(crypto.randomUUID());
          setPlacingOrder(false);
          return;
        }

        const loaded = await loadRazorpayScript();
        if (!loaded) {
          setCheckoutError("Payment checkout could not load. Please retry or choose Pay at Counter.");
          setPlacingOrder(false);
          return;
        }
        const RazorpayCtor = (
          window as unknown as {
            Razorpay: new (opts: Record<string, unknown>) => { open: () => void };
          }
        ).Razorpay;

        const rzp = new RazorpayCtor({
          key: json.gatewayCheckout.keyId,
          amount: json.gatewayCheckout.amountMinor,
          currency: json.gatewayCheckout.currency,
          name: menuData?.restaurant.name ?? "Restaurant",
          description: `Table ${orderSummary.tableNumber} · Token ${orderSummary.tokenNumber}`,
          order_id: json.gatewayCheckout.gatewayOrderId,
          prefill: {
            name: customerName.trim(),
            contact: digits,
          },
          theme: { color: brandColor },
          handler: async (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            const verifyRes = await fetch("/api/public/order/verify-razorpay", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(response),
            });
            const verifyJson = await verifyRes.json();
            const updatedOrder: PlacedOrderSummary = {
              ...orderSummary,
              paymentStatus: verifyRes.ok && verifyJson.paymentStatus === "paid" ? "paid" : "pending",
            };
            persistPlacedOrder(updatedOrder, digits);
            setConfirmedPhone(digits);
            setConfirmedOrder(updatedOrder);
            setCart([]);
            setCartOpen(false);
            setIdempotencyKey(crypto.randomUUID());
          },
        });
        rzp.open();
        setPlacingOrder(false);
        return;
      }

      persistPlacedOrder(orderSummary, digits);
      setConfirmedPhone(digits);
      setConfirmedOrder(orderSummary);
      setCart([]);
      setCartOpen(false);
      setSpecialInstructions("");
      setIdempotencyKey(crypto.randomUUID());
    } catch {
      setCheckoutError("Network error. Please check your connection and retry.");
    } finally {
      setPlacingOrder(false);
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-24 animate-pulse rounded-2xl bg-neutral-200" />
          <div className="h-12 animate-pulse rounded-full bg-neutral-200" />
          <div className="h-32 animate-pulse rounded-2xl bg-neutral-200" />
        </div>
      </div>
    );
  }

  if (loadError || !menuData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F9FA] p-6 text-neutral-900">
        <div className="w-full max-w-sm rounded-3xl border border-neutral-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-neutral-100">
            <UtensilsCrossed className="h-6 w-6 text-neutral-700" />
          </div>
          <h1 className="mt-4 text-lg font-semibold">Menu Unavailable</h1>
          <p className="mt-2 text-sm text-neutral-600">{loadError}</p>
        </div>
      </div>
    );
  }

  if (confirmedOrder) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] text-neutral-900">
        <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
          <div className="overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-sm">
            <div className="px-6 py-7 text-center text-white" style={{ backgroundColor: brandColor }}>
              <CheckCircle2 className="mx-auto h-11 w-11 opacity-95" />
              <p className="mt-3 text-xs font-medium uppercase tracking-[0.14em] opacity-80">
                Order Placed Successfully
              </p>
              <h1 className="mt-1 text-3xl font-bold tracking-tight font-mono">
                Token {confirmedOrder.tokenNumber}
              </h1>
              <p className="mt-1 text-xs opacity-85">
                {menuData.restaurant.name} · Table {confirmedOrder.tableNumber}
              </p>
            </div>

            <div className="space-y-4 p-6 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-neutral-50 p-4 text-xs">
                <div>
                  <p className="text-neutral-500">Order Status</p>
                  <p className="mt-0.5 font-semibold text-neutral-900">
                    {ORDER_STATUS_LABELS[confirmedOrder.orderStatus] ?? confirmedOrder.orderStatus}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Payment</p>
                  <p className="mt-0.5 font-semibold text-neutral-900">
                    {PAYMENT_STATUS_LABELS[confirmedOrder.paymentStatus] ?? confirmedOrder.paymentStatus}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Order No.</p>
                  <p className="mt-0.5 font-mono text-[11px] font-medium text-neutral-800">
                    {confirmedOrder.orderNumber}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-500">Total Amount</p>
                  <p className="mt-0.5 font-mono font-bold text-neutral-900">
                    {formatInrFromMinor(confirmedOrder.totalMinor, currency)}
                  </p>
                </div>
              </div>

              {confirmedOrder.paymentStatus === "pending" && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                  Please show <strong>Token {confirmedOrder.tokenNumber}</strong> at the counter when paying{" "}
                  <strong>{formatInrFromMinor(confirmedOrder.totalMinor, currency)}</strong>.
                </div>
              )}

              <div className="flex flex-col gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={refreshingStatus}
                  onClick={() => void refreshOrderStatus()}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-neutral-300 bg-white text-sm font-medium text-neutral-900 hover:bg-neutral-50"
                >
                  <RefreshCw className={cn("h-4 w-4", refreshingStatus && "animate-spin")} />
                  {refreshingStatus ? "Checking status..." : "Refresh Order Status"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmedOrder(null);
                    setHistoryOpen(true);
                    void syncSavedOrders();
                  }}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-neutral-300 bg-neutral-50 text-sm font-medium text-neutral-900 hover:bg-neutral-100"
                >
                  <ReceiptText className="h-4 w-4" />
                  Track All My Orders ({Math.max(1, savedOrderRefs.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmedOrder(null)}
                  className="h-11 w-full rounded-full text-sm font-semibold text-white"
                  style={{ backgroundColor: brandColor }}
                >
                  Order More Items
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] pb-28 text-neutral-900">
      {/* Restaurant-branded Mobile Header */}
      <header className="sticky top-0 z-20 border-b border-neutral-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            {menuData.restaurant.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={menuData.restaurant.logoUrl}
                alt={menuData.restaurant.name}
                className="h-10 w-10 shrink-0 rounded-xl border border-neutral-200 object-cover"
              />
            ) : (
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                style={{ backgroundColor: brandColor }}
              >
                {menuData.restaurant.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight text-neutral-900">
                {menuData.restaurant.name}
              </h1>
              <p className="truncate text-xs text-neutral-500">
                {menuData.restaurant.tagline}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {savedOrderRefs.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistoryOpen(true);
                  void syncSavedOrders();
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-neutral-900 shadow-xs hover:bg-neutral-50"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
                My Orders ({savedOrderRefs.length})
              </button>
            )}
            <span
              className="shrink-0 rounded-full px-3 py-1 font-mono text-[11px] font-semibold text-white"
              style={{ backgroundColor: brandColor }}
            >
              {menuData.table.tableNumber}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 pt-4">
        <div className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-white px-4 py-2.5 text-xs text-neutral-600">
          <span>
            Ordering for <strong className="text-neutral-900">Table {menuData.table.tableNumber}</strong>
            {menuData.table.section ? ` · ${menuData.table.section}` : ""}
          </span>
          <span className="font-mono text-[11px] text-neutral-500">
            No login needed
          </span>
        </div>

        {trackedOrders.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setHistoryOpen(true);
              void syncSavedOrders();
            }}
            className="flex w-full items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-left text-xs text-emerald-950 transition-colors hover:bg-emerald-100/70"
          >
            <div>
              <p className="font-bold">
                {trackedOrders.length === 1
                  ? `Active Order · Token ${trackedOrders[0].tokenNumber}`
                  : `${trackedOrders.length} Orders in This Visit`}
              </p>
              <p className="mt-0.5 text-[11px] text-emerald-800">
                Status: {ORDER_STATUS_LABELS[trackedOrders[0].orderStatus] ?? trackedOrders[0].orderStatus} ·{" "}
                Payment: {PAYMENT_STATUS_LABELS[trackedOrders[0].paymentStatus] ?? trackedOrders[0].paymentStatus}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-700 px-3 py-1 text-[11px] font-semibold text-white">
              Track →
            </span>
          </button>
        )}

        {/* Search + Veg Filter */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes, coffee, desserts..."
              className="h-10 w-full rounded-full border border-neutral-200 bg-white pl-10 pr-4 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setVegOnly((v) => !v)}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors",
              vegOnly
                ? "border-emerald-700 bg-emerald-50 text-emerald-800"
                : "border-neutral-200 bg-white text-neutral-700"
            )}
          >
            <VegMark isVeg />
            Veg
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory("all")}
            className={cn(
              "shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
              selectedCategory === "all"
                ? "bg-neutral-900 text-white"
                : "border border-neutral-200 bg-white text-neutral-700"
            )}
          >
            All ({menuData.items.length})
          </button>
          {menuData.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={cn(
                "shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors",
                selectedCategory === cat.id
                  ? "bg-neutral-900 text-white"
                  : "border border-neutral-200 bg-white text-neutral-700"
              )}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Menu Cards */}
        {filteredItems.length === 0 ? (
          <div className="rounded-3xl border border-neutral-200 bg-white p-10 text-center text-sm text-neutral-500">
            No matching dishes found right now.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const qtyInCart = cart
                .filter((c) => c.menuItemId === item.id)
                .reduce((sum, c) => sum + c.quantity, 0);

              return (
                <article
                  key={item.id}
                  className={cn(
                    "flex gap-3.5 rounded-2xl border border-neutral-200 bg-white p-3.5 transition-colors",
                    !item.inStock && "opacity-65"
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <VegMark isVeg={item.isVeg} />
                      <h2 className="truncate text-sm font-semibold text-neutral-900">
                        {item.name}
                      </h2>
                    </div>
                    {item.description && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-neutral-500">
                        {item.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <span className="font-mono text-sm font-bold text-neutral-900">
                        {formatInrFromMinor(item.priceMinor, currency)}
                      </span>
                      {item.prepTimeMins > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-neutral-500">
                          <Clock className="h-3 w-3" /> {item.prepTimeMins}m
                        </span>
                      )}
                      {(item.variants.length > 0 || item.addons.length > 0) && (
                        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                          Customizable
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex w-28 shrink-0 flex-col items-center justify-between gap-2">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-20 w-28 rounded-xl border border-neutral-100 object-cover"
                      />
                    ) : (
                      <div className="flex h-20 w-28 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
                        <UtensilsCrossed className="h-6 w-6" />
                      </div>
                    )}
                    {!item.inStock ? (
                      <span className="w-full rounded-full bg-neutral-200 py-1.5 text-center text-[11px] font-semibold text-neutral-600">
                        Out of stock
                      </span>
                    ) : qtyInCart > 0 ? (
                      <div
                        className="flex h-8 w-full items-center justify-between rounded-full px-1.5 text-white"
                        style={{ backgroundColor: brandColor }}
                      >
                        <button
                          type="button"
                          aria-label={`Remove one ${item.name}`}
                          onClick={() =>
                            setCart((prev) => decrementMenuItemFromCart(prev, item.id))
                          }
                          className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/20"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="font-mono text-xs font-bold">{qtyInCart}</span>
                        <button
                          type="button"
                          aria-label={`Add one more ${item.name}`}
                          onClick={() => openItemSelector(item)}
                          className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openItemSelector(item)}
                        className="h-8 w-full rounded-full border text-xs font-bold transition-colors"
                        style={{
                          borderColor: brandColor,
                          color: brandColor,
                          backgroundColor: "#FFFFFF",
                        }}
                      >
                        ADD +
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Sticky Bottom Cart Bar */}
      {cartCount > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-md px-4">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex h-14 w-full items-center justify-between rounded-2xl px-5 text-white shadow-lg"
            style={{ backgroundColor: brandColor }}
          >
            <span className="flex items-center gap-2.5 text-sm font-semibold">
              <ShoppingBag className="h-4 w-4" />
              {cartCount} {cartCount === 1 ? "item" : "items"}
            </span>
            <span className="font-mono text-sm font-bold">
              {formatInrFromMinor(cartTotals.totalMinor, currency)} · View Cart →
            </span>
          </button>
        </div>
      )}

      {/* Variant & Add-on Sheet */}
      {customizingItem && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3 border-b border-neutral-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <VegMark isVeg={customizingItem.isVeg} />
                  <h3 className="text-base font-bold">{customizingItem.name}</h3>
                </div>
                <p className="mt-1 text-xs text-neutral-500">
                  {customizingItem.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="rounded-full p-1.5 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5">
              {customizingItem.variants.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Choose Size / Variant
                  </p>
                  {customizingItem.variants.map((v) => (
                    <label
                      key={v.name}
                      className="flex cursor-pointer items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 text-sm"
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="variant"
                          checked={selectedVariant === v.name}
                          onChange={() => setSelectedVariant(v.name)}
                        />
                        {v.name}
                      </span>
                      <span className="font-mono text-xs font-semibold">
                        {formatInrFromMinor(v.price_minor, currency)}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {customizingItem.addons.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    Optional Add-ons
                  </p>
                  {customizingItem.addons.map((a) => {
                    const checked = selectedAddons.includes(a.name);
                    return (
                      <label
                        key={a.name}
                        className="flex cursor-pointer items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 text-sm"
                      >
                        <span className="flex items-center gap-2.5">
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
                        <span className="font-mono text-xs text-neutral-700">
                          +{formatInrFromMinor(a.price_minor, currency)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  Special Instructions (optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  placeholder="Less spicy, no onions, extra crispy..."
                  className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-neutral-400 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  addCartLine(customizingItem, selectedVariant, selectedAddons, itemNotes);
                  setCustomizingItem(null);
                }}
                className="h-12 w-full rounded-full text-sm font-semibold text-white"
                style={{ backgroundColor: brandColor }}
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart & Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <form
            onSubmit={handlePlaceOrder}
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 sm:rounded-3xl"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div>
                <h3 className="text-base font-bold">Your Order</h3>
                <p className="text-xs text-neutral-500">
                  Table {menuData.table.tableNumber} · {menuData.restaurant.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-full p-1.5 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cart.length === 0 ? (
              <p className="py-10 text-center text-sm text-neutral-500">
                Your cart is empty.
              </p>
            ) : (
              <div className="mt-4 space-y-5">
                <div className="divide-y divide-neutral-100">
                  {cart.map((line) => (
                    <div key={line.key} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <VegMark isVeg={line.isVeg} />
                          <p className="truncate text-sm font-semibold">{line.name}</p>
                        </div>
                        {(line.variantName || line.addonNames.length > 0 || line.notes) && (
                          <p className="mt-0.5 text-[11px] text-neutral-500">
                            {[line.variantName, ...line.addonNames, line.notes]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        <p className="mt-0.5 font-mono text-xs text-neutral-700">
                          {formatInrFromMinor(line.unitPriceMinor * line.quantity, currency)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 rounded-full border border-neutral-200 px-2 py-1">
                        <button type="button" onClick={() => updateQty(line.key, -1)}>
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-5 text-center font-mono text-xs font-bold">
                          {line.quantity}
                        </span>
                        <button type="button" onClick={() => updateQty(line.key, 1)}>
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Bill Breakdown */}
                <div className="space-y-1.5 rounded-2xl bg-neutral-50 p-4 text-xs">
                  <div className="flex justify-between">
                    <span className="text-neutral-600">Item Subtotal</span>
                    <span className="font-mono">{formatInrFromMinor(cartTotals.subtotalMinor, currency)}</span>
                  </div>
                  {cartTotals.serviceChargeMinor > 0 && (
                    <div className="flex justify-between">
                      <span className="text-neutral-600">Service Charge</span>
                      <span className="font-mono">{formatInrFromMinor(cartTotals.serviceChargeMinor, currency)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-neutral-600">CGST + SGST</span>
                    <span className="font-mono">{formatInrFromMinor(cartTotals.taxMinor, currency)}</span>
                  </div>
                  <div className="flex justify-between border-t border-neutral-200 pt-2 text-sm font-bold">
                    <span>Total Payable</span>
                    <span className="font-mono">{formatInrFromMinor(cartTotals.totalMinor, currency)}</span>
                  </div>
                </div>

                {/* Mandatory Name & Mobile Only — NO email requested */}
                <div className="space-y-3">
                  <div>
                    <label htmlFor="guest-name" className="mb-1 block text-xs font-semibold">
                      Your Name *
                    </label>
                    <input
                      id="guest-name"
                      required
                      minLength={2}
                      maxLength={100}
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Enter your name"
                      className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-neutral-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="guest-phone" className="mb-1 block text-xs font-semibold">
                      Mobile Number *
                    </label>
                    <input
                      id="guest-phone"
                      type="tel"
                      inputMode="numeric"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-neutral-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="guest-notes" className="mb-1 block text-xs font-semibold">
                      Order Note (optional)
                    </label>
                    <input
                      id="guest-notes"
                      maxLength={300}
                      value={specialInstructions}
                      onChange={(e) => setSpecialInstructions(e.target.value)}
                      placeholder="Serve starters first, extra napkins..."
                      className="h-10 w-full rounded-xl border border-neutral-200 px-3 text-sm focus:border-neutral-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Payment Method */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Payment Method</p>
                  {menuData.restaurant.payAtCounterEnabled && (
                    <label
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 text-sm",
                        paymentMethod === "pay_at_counter"
                          ? "border-neutral-900 bg-neutral-50"
                          : "border-neutral-200"
                      )}
                    >
                      <input
                        type="radio"
                        name="pay"
                        checked={paymentMethod === "pay_at_counter"}
                        onChange={() => setPaymentMethod("pay_at_counter")}
                      />
                      <Store className="h-4 w-4 shrink-0 text-neutral-700" />
                      <div>
                        <p className="font-semibold leading-tight">Pay at Counter</p>
                        <p className="text-[11px] text-neutral-500">
                          Get an instant token & pay via cash/card/UPI at billing
                        </p>
                      </div>
                    </label>
                  )}

                  {menuData.restaurant.upiOnlineEnabled && (
                    (() => {
                      const upiAvailable = Boolean(
                        menuData.upiGatewayConfigured || menuData.upiSandboxEnabled
                      );
                      return (
                        <label
                          className={cn(
                            "flex items-center gap-3 rounded-2xl border p-3.5 text-sm",
                            upiAvailable ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                            paymentMethod === "upi_online"
                              ? "border-neutral-900 bg-neutral-50"
                              : "border-neutral-200"
                          )}
                        >
                          <input
                            type="radio"
                            name="pay"
                            disabled={!upiAvailable}
                            checked={paymentMethod === "upi_online"}
                            onChange={() => setPaymentMethod("upi_online")}
                          />
                          <Smartphone className="h-4 w-4 shrink-0 text-neutral-700" />
                          <div>
                            <p className="font-semibold leading-tight">
                              UPI Online (GPay / PhonePe / Paytm)
                              {!menuData.upiGatewayConfigured && menuData.upiSandboxEnabled && (
                                <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-800">
                                  Sandbox
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-neutral-500">
                              {menuData.upiGatewayConfigured
                                ? "Instant server-verified UPI checkout"
                                : menuData.upiSandboxEnabled
                                  ? "Simulated UPI checkout for testing — no real money charged"
                                  : "Online UPI gateway not configured — use Pay at Counter"}
                            </p>
                          </div>
                        </label>
                      );
                    })()
                  )}
                </div>

                {checkoutError && (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={placingOrder}
                  className="h-12 w-full rounded-full text-sm font-bold text-white disabled:opacity-60"
                  style={{ backgroundColor: brandColor }}
                >
                  {placingOrder
                    ? "Placing Order..."
                    : `Place Order · ${formatInrFromMinor(cartTotals.totalMinor, currency)}`}
                </button>
              </div>
            )}
          </form>
        </div>
      )}
      {/* Sandbox UPI Checkout Emulator Modal */}
      {sandboxSheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-5 text-neutral-900 shadow-2xl sm:rounded-3xl">
            <div className="flex items-start justify-between border-b border-neutral-100 pb-3">
              <div>
                <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                  Sandbox Mode · Simulated UPI
                </span>
                <h3 className="mt-1.5 text-base font-bold">
                  {menuData.restaurant.name}
                </h3>
                <p className="text-xs text-neutral-500">
                  Table {sandboxSheet.order.tableNumber} · Token {sandboxSheet.order.tokenNumber}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase text-neutral-500">Amount</p>
                <p className="font-mono text-lg font-bold">
                  {formatInrFromMinor(sandboxSheet.order.totalMinor, currency)}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
                No real money is charged. Live Razorpay is not connected yet, so use this
                emulator to test every payment outcome end to end.
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-neutral-600">Select UPI App</p>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: "gpay", label: "GPay" },
                      { id: "phonepe", label: "PhonePe" },
                      { id: "paytm", label: "Paytm" },
                      { id: "bhim", label: "BHIM" },
                    ] as const
                  ).map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSandboxApp(app.id)}
                      className={cn(
                        "rounded-xl border py-2 text-xs font-semibold transition-colors",
                        sandboxApp === app.id
                          ? "border-neutral-900 bg-neutral-900 text-white"
                          : "border-neutral-200 bg-white text-neutral-700"
                      )}
                    >
                      {app.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="rounded-xl bg-neutral-100 px-3 py-2 font-mono text-[10px] text-neutral-600">
                Ref: {sandboxSheet.gatewayOrderId}
              </p>

              {sandboxError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {sandboxError}
                </p>
              )}

              <div className="space-y-2">
                {(["paid", "pending", "failed"] as const).map((outcome) => (
                  <button
                    key={outcome}
                    type="button"
                    disabled={sandboxBusy}
                    onClick={async () => {
                      setSandboxBusy(true);
                      setSandboxError(null);
                      try {
                        const res = await fetch("/api/public/order/sandbox-pay", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            slug,
                            token,
                            gatewayOrderId: sandboxSheet.gatewayOrderId,
                            outcome,
                            appName: sandboxApp,
                          }),
                        });
                        const json = await res.json();
                        if (!res.ok || !json.ok) {
                          setSandboxError(json.error ?? "Simulation failed.");
                          return;
                        }
                        const updatedOrder: PlacedOrderSummary = {
                          ...sandboxSheet.order,
                          paymentStatus: outcome,
                        };
                        persistPlacedOrder(updatedOrder, sandboxSheet.phone);
                        setConfirmedPhone(sandboxSheet.phone);
                        setConfirmedOrder(updatedOrder);
                        setSandboxSheet(null);
                      } catch {
                        setSandboxError("Network error during sandbox simulation.");
                      } finally {
                        setSandboxBusy(false);
                      }
                    }}
                    className={cn(
                      "h-11 w-full rounded-full text-xs font-bold transition-colors disabled:opacity-60",
                      outcome === "paid" && "bg-emerald-700 text-white hover:bg-emerald-800",
                      outcome === "pending" && "border border-amber-400 bg-amber-50 text-amber-900",
                      outcome === "failed" && "border border-red-300 bg-red-50 text-red-700"
                    )}
                  >
                    {sandboxBusy
                      ? "Processing..."
                      : outcome === "paid"
                        ? `Simulate Success (${sandboxApp.toUpperCase()})`
                        : outcome === "pending"
                          ? "Simulate Pending / Timeout"
                          : "Simulate Failed Payment"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Live Order History & Tracker Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 text-neutral-900 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div>
                <h3 className="text-base font-bold">My Table Orders</h3>
                <p className="text-xs text-neutral-500">
                  Table {menuData.table.tableNumber} · Auto-updates every 10s
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={refreshingHistory}
                  onClick={() => void syncSavedOrders()}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-neutral-200 px-2.5 text-[11px] font-medium hover:bg-neutral-50"
                >
                  <RefreshCw className={cn("h-3 w-3", refreshingHistory && "animate-spin")} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="rounded-full p-1.5 hover:bg-neutral-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {trackedOrders.length === 0 ? (
              <div className="py-10 text-center text-sm text-neutral-500">
                <p>No active orders for this table visit.</p>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="mt-4 rounded-full px-5 py-2 text-xs font-semibold text-white"
                  style={{ backgroundColor: brandColor }}
                >
                  Browse Menu
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {trackedOrders.map((ord) => {
                  const stepIdx = getActiveOrderProgressIndex(ord.orderStatus);
                  const isCancelled = ord.orderStatus === "cancelled";
                  return (
                    <div
                      key={ord.orderNumber}
                      className="rounded-2xl border border-neutral-200 bg-neutral-50/70 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-mono text-lg font-bold leading-none text-neutral-900">
                            Token {ord.tokenNumber}
                          </p>
                          <p className="mt-1 font-mono text-[10px] text-neutral-500">
                            {ord.orderNumber}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                              ord.paymentStatus === "paid"
                                ? "bg-emerald-100 text-emerald-800"
                                : ord.paymentStatus === "failed"
                                  ? "bg-red-100 text-red-700"
                                  : "bg-amber-100 text-amber-900"
                            )}
                          >
                            {ord.paymentStatus === "paid"
                              ? "Paid"
                              : PAYMENT_STATUS_LABELS[ord.paymentStatus] ?? ord.paymentStatus}
                          </span>
                          <span className="font-mono text-sm font-bold text-neutral-900">
                            {formatInrFromMinor(ord.totalMinor, currency)}
                          </span>
                        </div>
                      </div>

                      {!isCancelled ? (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-5 gap-1">
                            {PROGRESS_STEPS.map((st, idx) => (
                              <div key={st.key} className="space-y-1 text-center">
                                <div
                                  className={cn(
                                    "h-1.5 rounded-full transition-colors",
                                    idx <= stepIdx ? "bg-emerald-600" : "bg-neutral-200"
                                  )}
                                />
                                <p
                                  className={cn(
                                    "text-[9px] font-medium",
                                    idx <= stepIdx ? "text-emerald-800" : "text-neutral-400"
                                  )}
                                >
                                  {st.label}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700">
                          Order Cancelled
                        </p>
                      )}

                      {ord.items && ord.items.length > 0 && (
                        <div className="border-t border-neutral-200 pt-2 text-xs space-y-1">
                          {ord.items.map((item, i) => (
                            <div
                              key={`${ord.orderNumber}-${i}`}
                              className="flex justify-between gap-2 text-neutral-700"
                            >
                              <span>
                                <strong className="font-mono">{item.quantity}×</strong>{" "}
                                {item.itemName}
                                {item.variantName ? ` (${item.variantName})` : ""}
                                {item.addons?.length > 0
                                  ? ` + ${item.addons.map((a) => a.name).join(", ")}`
                                  : ""}
                              </span>
                              <span className="shrink-0 font-mono text-neutral-600">
                                {formatInrFromMinor(item.lineTotalMinor, currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {ord.paymentStatus === "pending" && !isCancelled && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                          Show <strong>Token {ord.tokenNumber}</strong> at the counter to pay{" "}
                          <strong>{formatInrFromMinor(ord.totalMinor, currency)}</strong>.
                        </p>
                      )}
                    </div>
                  );
                })}

                <p className="text-center text-[10px] text-neutral-400">
                  Order history stays visible during your visit and automatically clears once your table is served &amp; paid.
                </p>

                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="h-11 w-full rounded-full text-sm font-semibold text-white"
                  style={{ backgroundColor: brandColor }}
                >
                  Order More Items
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
