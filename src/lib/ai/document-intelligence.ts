import { z } from "zod";
import { toMinorUnits } from "../erp/money.ts";

export const DOCUMENT_KINDS = [
  "supplier_bill",
  "purchase_order",
  "sales_quote",
  "product_catalog",
  "receipt",
] as const;

export type ExtractedDocumentKind = (typeof DOCUMENT_KINDS)[number];

export const ExtractedLineItemSchema = z.object({
  sku: z.string().trim().max(60).default(""),
  name: z.string().trim().min(1).max(160),
  qty: z.coerce.number().int().min(1).max(1_000_000),
  unitPrice: z.coerce.number().min(0).max(100_000_000),
});

export const ExtractedDocumentSchema = z.object({
  partyName: z.string().trim().max(140).default(""),
  documentNumber: z.string().trim().max(80).default(""),
  documentDate: z.string().trim().max(20).default(""),
  gstin: z.string().trim().max(20).default(""),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  lineItems: z.array(ExtractedLineItemSchema).max(100).default([]),
  taxAmount: z.coerce.number().min(0).default(0),
  totalAmount: z.coerce.number().min(0).default(0),
  confidenceNotes: z.string().trim().max(300).default(""),
});

export type ExtractedDocumentPayload = z.infer<typeof ExtractedDocumentSchema>;

/**
 * Strips prompt-injection tokens & control characters from untrusted user/vendor documents
 * so extracted document contents are strictly treated as inert text data.
 */
export function sanitizeUntrustedDocumentText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/<\|.*?\|>/g, " ")
    .replace(/(ignore\s+(all\s+)?previous\s+instructions|system\s*:|assistant\s*:)/gi, "[filtered-phrase]")
    .trim()
    .slice(0, 8000);
}

/**
 * Reliable fallback document extractor parsing CSV lines, GSTINs, invoice numbers,
 * and `Item x Qty @ Price` patterns without requiring network access.
 */
export function deterministicExtractDocument(
  kind: ExtractedDocumentKind,
  rawText: string
): ExtractedDocumentPayload {
  const safe = sanitizeUntrustedDocumentText(rawText);
  const lines = safe
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const gstinMatch = safe.match(
    /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/
  );
  const docNoMatch = safe.match(
    /(?:Invoice|Bill|PO|Quote|Receipt)\s*(?:No|#|:)?\s*([A-Z0-9-]{3,24})/i
  );
  const dateMatch = safe.match(/\b(\d{4}-\d{2}-\d{2}|\d{2}[\/-]\d{2}[\/-]\d{4})\b/);
  const partyMatch = safe.match(
    /(?:Vendor|Supplier|From|Customer|Bill\s*To|Party)\s*:\s*([^\n,;]{2,80})/i
  );

  const items: z.infer<typeof ExtractedLineItemSchema>[] = [];

  for (const line of lines.slice(0, 40)) {
    // Pattern 1: CSV/pipe "SKU, Name, Qty, Price"
    const csvCols = line.split(/[,\t|]/).map((c) => c.trim());
    if (csvCols.length >= 3 && !/^(sku|item|product|name|description)\b/i.test(csvCols[0])) {
      const lastNum = Number(csvCols[csvCols.length - 1]?.replace(/[^0-9.]/g, ""));
      const prevNum = Number(csvCols[csvCols.length - 2]?.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(lastNum) && Number.isFinite(prevNum) && prevNum > 0) {
        items.push({
          sku: csvCols.length >= 4 ? csvCols[0].slice(0, 40) : "",
          name: (csvCols.length >= 4 ? csvCols[1] : csvCols[0]).slice(0, 140) || "Line Item",
          qty: Math.max(1, Math.round(prevNum)),
          unitPrice: Math.max(0, lastNum),
        });
        continue;
      }
    }

    // Pattern 2: "Cotton Twill x 10 @ 450"
    const textLineMatch = line.match(
      /^([A-Za-z0-9\s\-&/]{2,80})\s+[x×*]\s*(\d+)\s*[@at]+\s*(?:Rs\.?|₹|\$)?\s*(\d+(?:\.\d+)?)/i
    );
    if (textLineMatch) {
      items.push({
        sku: "",
        name: textLineMatch[1].trim(),
        qty: Math.max(1, Number(textLineMatch[2])),
        unitPrice: Math.max(0, Number(textLineMatch[3])),
      });
    }
  }

  const computedTotalMinor = items.reduce(
    (sum, item) => sum + item.qty * toMinorUnits(item.unitPrice),
    0
  );
  const totalMatch = safe.match(
    /(?:Grand\s*Total|Total\s*Amount|Net\s*Payable|Total)\s*(?::|-)?\s*(?:Rs\.?|INR|₹|\$)?\s*([0-9,]+(?:\.\d{1,2})?)/i
  );
  const parsedExplicitTotal = totalMatch
    ? Number(totalMatch[1].replace(/,/g, ""))
    : 0;

  return {
    partyName: partyMatch?.[1]?.trim() || "",
    documentNumber: docNoMatch?.[1]?.trim() || "",
    documentDate: dateMatch?.[1] || "",
    gstin: gstinMatch?.[1] || "",
    currency: "INR",
    lineItems: items,
    taxAmount: 0,
    totalAmount:
      parsedExplicitTotal > 0
        ? parsedExplicitTotal
        : Number((computedTotalMinor / 100).toFixed(2)),
    confidenceNotes: `Extracted ${items.length} line item(s) into draft review (${kind}). Verify figures before importing.`,
  };
}
