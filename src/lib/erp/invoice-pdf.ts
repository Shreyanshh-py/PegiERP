import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

export interface ClassicInvoiceLineItem {
  sku?: string;
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ClassicInvoiceInput {
  companyName: string;
  companyIndustry?: string;
  workspaceSlug: string;
  invoiceNumber: string;
  orderNumber: string;
  status: string;
  issueDate: string;
  dueDate?: string | null;
  currency: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerCity?: string | null;
  sellerGstin?: string | null;
  buyerGstin?: string | null;
  gstRate?: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
  notes?: string | null;
  items: ClassicInvoiceLineItem[];
}

function toWinAnsiSafe(text: string): string {
  // pdf-lib StandardFonts use WinAnsi encoding; replace unsupported symbols (like ₹) safely
  return text
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatInvoiceMoney(amount: number, currency: string): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted =
    currency === "INR"
      ? num.toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : num.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });

  const prefixMap: Record<string, string> = {
    INR: "Rs.",
    USD: "$",
    EUR: "EUR",
    GBP: "GBP",
    AED: "AED",
  };

  return `${prefixMap[currency] ?? currency} ${formatted}`;
}

function twoDigitsToWords(n: number): string {
  const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const tens = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];
  if (n < 20) return ones[n] ?? "";
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${tens[t]} ${ones[o]}` : tens[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${twoDigitsToWords(h)} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(" ");
}

export function amountToWords(amount: number, currency: string): string {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const whole = Math.floor(safeAmount);
  const fraction = Math.round((safeAmount - whole) * 100);

  if (whole === 0 && fraction === 0) {
    return currency === "INR" ? "Rupees Zero Only" : `${currency} Zero Only`;
  }

  let words = "";
  if (currency === "INR") {
    const crore = Math.floor(whole / 10000000);
    const lakh = Math.floor((whole % 10000000) / 100000);
    const thousand = Math.floor((whole % 100000) / 1000);
    const rest = whole % 1000;

    const parts: string[] = [];
    if (crore > 0) parts.push(`${twoDigitsToWords(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
    if (rest > 0) parts.push(threeDigitsToWords(rest));
    words = `Rupees ${parts.join(" ") || "Zero"}`;
    if (fraction > 0) {
      words += ` and ${twoDigitsToWords(fraction)} Paise`;
    }
    return `${words} Only`;
  }

  const millions = Math.floor(whole / 1000000);
  const thousands = Math.floor((whole % 1000000) / 1000);
  const rest = whole % 1000;
  const parts: string[] = [];
  if (millions > 0) parts.push(`${threeDigitsToWords(millions)} Million`);
  if (thousands > 0) parts.push(`${threeDigitsToWords(thousands)} Thousand`);
  if (rest > 0) parts.push(threeDigitsToWords(rest));
  words = `${currency} ${parts.join(" ") || "Zero"}`;
  if (fraction > 0) {
    words += ` and ${fraction}/100`;
  }
  return `${words} Only`;
}

function drawRightAligned(
  page: ReturnType<PDFDocument["addPage"]>,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = rgb(0.12, 0.13, 0.15)
) {
  const safe = toWinAnsiSafe(text);
  const width = font.widthOfTextAtSize(safe, size);
  page.drawText(safe, {
    x: rightX - width,
    y,
    size,
    font,
    color,
  });
}

function truncateToWidth(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string {
  const safe = toWinAnsiSafe(text);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let clipped = safe;
  while (clipped.length > 3 && font.widthOfTextAtSize(`${clipped}...`, size) > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}...`;
}

export async function buildClassicInvoicePdf(
  input: ClassicInvoiceInput
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // Classic A4
  const { width, height } = page.getSize();

  const serifBold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const serifRegular = await doc.embedFont(StandardFonts.TimesRoman);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const sansRegular = await doc.embedFont(StandardFonts.Helvetica);
  const mono = await doc.embedFont(StandardFonts.Courier);

  const ink = rgb(0.11, 0.12, 0.14);
  const muted = rgb(0.38, 0.41, 0.46);
  const rule = rgb(0.82, 0.84, 0.87);
  const subtleFill = rgb(0.97, 0.975, 0.985);

  const margin = 44;
  const contentRight = width - margin;
  const contentWidth = contentRight - margin;

  // Classic outer border frame
  page.drawRectangle({
    x: margin - 10,
    y: margin - 10,
    width: contentWidth + 20,
    height: height - (margin - 10) * 2,
    borderColor: rule,
    borderWidth: 0.75,
  });

  // Top Header — Seller Company Name (already collected in tenant profile)
  let y = height - 62;
  const companyTitle = truncateToWidth(input.companyName, serifBold, 22, 340);
  page.drawText(companyTitle, {
    x: margin,
    y,
    size: 22,
    font: serifBold,
    color: ink,
  });

  const subtitleParts = [
    input.companyIndustry || "Business Operations",
    `${input.workspaceSlug}.pegierp.com`,
  ];
  if (input.sellerGstin) {
    subtitleParts.push(`GSTIN: ${input.sellerGstin}`);
  }
  page.drawText(
    truncateToWidth(subtitleParts.join("  |  "), sansRegular, 8.5, 350),
    {
      x: margin,
      y: y - 16,
      size: 8.5,
      font: sansRegular,
      color: muted,
    }
  );

  // Classic Invoice Title Badge on right
  const docLabel = input.gstRate && input.gstRate > 0 ? "TAX INVOICE" : "INVOICE";
  drawRightAligned(page, docLabel, contentRight, y + 2, serifBold, 18, ink);
  drawRightAligned(
    page,
    `No: ${input.invoiceNumber}`,
    contentRight,
    y - 15,
    mono,
    9.5,
    ink
  );

  // Bold double rule under header
  y -= 32;
  page.drawLine({
    start: { x: margin, y },
    end: { x: contentRight, y },
    thickness: 1.5,
    color: ink,
  });
  page.drawLine({
    start: { x: margin, y: y - 3 },
    end: { x: contentRight, y: y - 3 },
    thickness: 0.5,
    color: ink,
  });

  // Billing & Invoice Metadata Box
  y -= 24;
  const metaLeftX = margin + 305;

  page.drawText("BILL TO", {
    x: margin,
    y,
    size: 8,
    font: sansBold,
    color: muted,
  });
  page.drawText("INVOICE DETAILS", {
    x: metaLeftX,
    y,
    size: 8,
    font: sansBold,
    color: muted,
  });

  y -= 15;
  page.drawText(truncateToWidth(input.customerName, sansBold, 11.5, 280), {
    x: margin,
    y,
    size: 11.5,
    font: sansBold,
    color: ink,
  });

  const billDetails: string[] = [];
  if (input.customerEmail) billDetails.push(`Email: ${input.customerEmail}`);
  if (input.customerPhone) billDetails.push(`Phone / WhatsApp: ${input.customerPhone}`);
  if (input.customerCity) billDetails.push(`Location: ${input.customerCity}`);
  if (input.buyerGstin) billDetails.push(`Buyer GSTIN: ${input.buyerGstin}`);
  if (billDetails.length === 0) billDetails.push("Direct / Walk-in Billing");

  billDetails.slice(0, 4).forEach((line, idx) => {
    page.drawText(truncateToWidth(line, sansRegular, 9, 280), {
      x: margin,
      y: y - 14 * (idx + 1),
      size: 9,
      font: sansRegular,
      color: muted,
    });
  });

  const metaPairs: [string, string][] = [
    ["Order Reference", input.orderNumber],
    ["Issue Date", input.issueDate],
    ["Due Date", input.dueDate || "Upon Receipt"],
    ["Status", input.status.toUpperCase()],
  ];

  metaPairs.forEach(([label, value], idx) => {
    const rowY = y - 14 * idx;
    page.drawText(label, {
      x: metaLeftX,
      y: rowY,
      size: 8.5,
      font: sansRegular,
      color: muted,
    });
    drawRightAligned(page, value, contentRight, rowY, mono, 8.5, ink);
  });

  // Table Header Bar
  y -= 78;
  const headerH = 24;
  page.drawRectangle({
    x: margin,
    y: y - headerH + 6,
    width: contentWidth,
    height: headerH,
    color: ink,
  });

  const colIdx = margin + 8;
  const colSku = margin + 32;
  const colItem = margin + 108;
  const colQtyRight = margin + 345;
  const colRateRight = margin + 425;
  const colAmountRight = contentRight - 8;

  const white = rgb(1, 1, 1);
  page.drawText("#", { x: colIdx, y: y - 10, size: 8.5, font: sansBold, color: white });
  page.drawText("SKU", { x: colSku, y: y - 10, size: 8.5, font: sansBold, color: white });
  page.drawText("DESCRIPTION", {
    x: colItem,
    y: y - 10,
    size: 8.5,
    font: sansBold,
    color: white,
  });
  drawRightAligned(page, "QTY", colQtyRight, y - 10, sansBold, 8.5, white);
  drawRightAligned(page, "RATE", colRateRight, y - 10, sansBold, 8.5, white);
  drawRightAligned(page, "AMOUNT", colAmountRight, y - 10, sansBold, 8.5, white);

  // Table Rows (up to 16 crisp rows on single A4 page)
  y -= 28;
  const maxRows = Math.min(input.items.length, 16);
  const rowH = 22;

  for (let i = 0; i < maxRows; i++) {
    const item = input.items[i];
    if (i % 2 === 1) {
      page.drawRectangle({
        x: margin,
        y: y - 6,
        width: contentWidth,
        height: rowH,
        color: subtleFill,
      });
    }

    page.drawText(String(i + 1), {
      x: colIdx,
      y,
      size: 9,
      font: mono,
      color: muted,
    });
    page.drawText(truncateToWidth(item.sku || "-", mono, 8.5, 70), {
      x: colSku,
      y,
      size: 8.5,
      font: mono,
      color: ink,
    });
    page.drawText(truncateToWidth(item.name, sansRegular, 9, 195), {
      x: colItem,
      y,
      size: 9,
      font: sansRegular,
      color: ink,
    });
    drawRightAligned(page, String(item.qty), colQtyRight, y, mono, 9, ink);
    drawRightAligned(
      page,
      formatInvoiceMoney(item.unitPrice, input.currency),
      colRateRight,
      y,
      mono,
      8.5,
      ink
    );
    drawRightAligned(
      page,
      formatInvoiceMoney(item.lineTotal, input.currency),
      colAmountRight,
      y,
      mono,
      8.5,
      ink
    );

    page.drawLine({
      start: { x: margin, y: y - 6 },
      end: { x: contentRight, y: y - 6 },
      thickness: 0.5,
      color: rule,
    });

    y -= rowH;
  }

  if (input.items.length > maxRows) {
    page.drawText(
      `+ ${input.items.length - maxRows} additional line item(s) included in order total`,
      {
        x: margin + 8,
        y,
        size: 8,
        font: sansRegular,
        color: muted,
      }
    );
    y -= 18;
  }

  // Summary Totals & Amount in Words
  y -= 14;
  const summaryLabelX = margin + 320;

  page.drawText("AMOUNT IN WORDS", {
    x: margin,
    y,
    size: 8,
    font: sansBold,
    color: muted,
  });
  page.drawText(
    truncateToWidth(amountToWords(input.totalAmount, input.currency), serifRegular, 9.5, 290),
    {
      x: margin,
      y: y - 14,
      size: 9.5,
      font: serifRegular,
      color: ink,
    }
  );

  let sumY = y;
  page.drawText("Subtotal", {
    x: summaryLabelX,
    y: sumY,
    size: 9,
    font: sansRegular,
    color: muted,
  });
  drawRightAligned(
    page,
    formatInvoiceMoney(input.subtotal, input.currency),
    colAmountRight,
    sumY,
    mono,
    9,
    ink
  );

  if (input.discountAmount > 0) {
    sumY -= 16;
    page.drawText("Discount", {
      x: summaryLabelX,
      y: sumY,
      size: 9,
      font: sansRegular,
      color: muted,
    });
    drawRightAligned(
      page,
      `- ${formatInvoiceMoney(input.discountAmount, input.currency)}`,
      colAmountRight,
      sumY,
      mono,
      9,
      ink
    );
  }

  if (input.taxAmount > 0 && input.gstRate && input.gstRate > 0) {
    sumY -= 16;
    page.drawText(`GST (${input.gstRate}%)`, {
      x: summaryLabelX,
      y: sumY,
      size: 9,
      font: sansRegular,
      color: muted,
    });
    drawRightAligned(
      page,
      formatInvoiceMoney(input.taxAmount, input.currency),
      colAmountRight,
      sumY,
      mono,
      9,
      ink
    );
  }

  sumY -= 12;
  page.drawLine({
    start: { x: summaryLabelX, y: sumY },
    end: { x: contentRight, y: sumY },
    thickness: 1,
    color: ink,
  });

  sumY -= 16;
  page.drawText("GRAND TOTAL", {
    x: summaryLabelX,
    y: sumY,
    size: 10,
    font: sansBold,
    color: ink,
  });
  drawRightAligned(
    page,
    formatInvoiceMoney(input.totalAmount, input.currency),
    colAmountRight,
    sumY,
    mono,
    11,
    ink
  );

  page.drawLine({
    start: { x: summaryLabelX, y: sumY - 6 },
    end: { x: contentRight, y: sumY - 6 },
    thickness: 1.5,
    color: ink,
  });

  // Notes & Signatory Footer
  const footerY = margin + 56;
  page.drawLine({
    start: { x: margin, y: footerY + 28 },
    end: { x: contentRight, y: footerY + 28 },
    thickness: 0.75,
    color: rule,
  });

  if (input.notes) {
    page.drawText("Terms / Notes:", {
      x: margin,
      y: footerY + 12,
      size: 8,
      font: sansBold,
      color: muted,
    });
    page.drawText(truncateToWidth(input.notes, sansRegular, 8.5, 310), {
      x: margin,
      y: footerY,
      size: 8.5,
      font: sansRegular,
      color: muted,
    });
  } else {
    page.drawText("Thank you for your business.", {
      x: margin,
      y: footerY + 6,
      size: 8.5,
      font: serifRegular,
      color: muted,
    });
  }

  drawRightAligned(
    page,
    `For ${truncateToWidth(input.companyName, sansBold, 8.5, 200)}`,
    contentRight,
    footerY + 12,
    sansBold,
    8.5,
    ink
  );
  drawRightAligned(
    page,
    "Authorized Signatory",
    contentRight,
    footerY - 8,
    serifRegular,
    8.5,
    muted
  );

  return doc.save();
}

export function orderRecordToInvoiceInput(params: {
  companyName: string;
  companyIndustry?: string;
  workspaceSlug: string;
  currency: string;
  order: {
    order_number: string;
    invoice_number?: string | null;
    status: string;
    customer_name: string;
    subtotal: number;
    discount_amount: number;
    total_amount: number;
    due_date?: string | null;
    notes?: string | null;
    created_at?: string;
    items?: unknown;
    custom_fields?: Record<string, unknown> | null;
  };
  customer?: {
    email?: string | null;
    phone?: string | null;
    city?: string | null;
    custom_fields?: Record<string, unknown> | null;
  } | null;
  sellerGstin?: string | null;
}): ClassicInvoiceInput {
  const cf = (params.order.custom_fields ?? {}) as Record<string, unknown>;
  const custCf = (params.customer?.custom_fields ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(params.order.items) ? params.order.items : [];

  const items: ClassicInvoiceLineItem[] = rawItems.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const qty = Number(item.qty ?? 1);
    const unitPrice = Number(item.unit_price ?? item.unitPrice ?? 0);
    const lineTotal = Number(
      item.line_total ?? item.lineTotal ?? qty * unitPrice
    );
    return {
      sku: typeof item.sku === "string" ? item.sku : "",
      name: typeof item.name === "string" ? item.name : "Line Item",
      qty,
      unitPrice,
      lineTotal,
    };
  });

  const gstRate = Number(cf._gst_rate ?? 0) || 0;
  const taxAmount = Number(cf._tax_amount ?? 0) || 0;
  const customerEmail =
    (typeof cf._billing_email === "string" && cf._billing_email) ||
    params.customer?.email ||
    null;
  const customerPhone =
    (typeof cf._billing_phone === "string" && cf._billing_phone) ||
    params.customer?.phone ||
    null;

  return {
    companyName: params.companyName,
    companyIndustry: params.companyIndustry,
    workspaceSlug: params.workspaceSlug,
    invoiceNumber: params.order.invoice_number || params.order.order_number,
    orderNumber: params.order.order_number,
    status: params.order.status,
    issueDate: params.order.created_at
      ? params.order.created_at.slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    dueDate: params.order.due_date ?? null,
    currency: params.currency,
    customerName: params.order.customer_name,
    customerEmail,
    customerPhone,
    customerCity: params.customer?.city ?? null,
    sellerGstin: params.sellerGstin ?? null,
    buyerGstin:
      typeof custCf.gstin === "string"
        ? custCf.gstin
        : typeof cf.buyer_gstin === "string"
          ? cf.buyer_gstin
          : null,
    gstRate,
    subtotal: Number(params.order.subtotal ?? 0),
    discountAmount: Number(params.order.discount_amount ?? 0),
    taxAmount,
    totalAmount: Number(params.order.total_amount ?? 0),
    notes: params.order.notes ?? null,
    items,
  };
}
