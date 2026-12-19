import "server-only";

import nodemailer from "nodemailer";
import { hasSmtpConfig, hasWhatsAppCloudConfig } from "@/lib/env";
import { formatInvoiceMoney } from "@/lib/erp/invoice-pdf";

export interface DeliveryChannelResult {
  status: "sent" | "skipped_unconfigured" | "skipped_no_recipient" | "failed";
  detail: string;
}

export interface InvoiceDeliveryReport {
  email: DeliveryChannelResult;
  whatsapp: DeliveryChannelResult;
  whatsappShareUrl: string | null;
}

export function normalizeIndianPhoneDigits(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function buildWhatsAppInvoiceShareUrl(params: {
  phone?: string | null;
  companyName: string;
  customerName: string;
  invoiceNumber: string;
  totalFormatted: string;
  invoiceUrl: string;
}): string {
  const digits = normalizeIndianPhoneDigits(params.phone);
  const message = [
    `Namaste ${params.customerName},`,
    `Thank you for your business with ${params.companyName}.`,
    `Invoice No: ${params.invoiceNumber}`,
    `Total Amount: ${params.totalFormatted}`,
    `Download your PDF invoice: ${params.invoiceUrl}`,
  ].join("\n");

  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export async function deliverInvoiceToCustomer(params: {
  companyName: string;
  slug: string;
  currency: string;
  invoiceNumber: string;
  orderNumber: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  totalAmount: number;
  dueDate?: string | null;
  pdfBytes: Uint8Array;
  invoiceUrl: string;
}): Promise<InvoiceDeliveryReport> {
  const totalFormatted = formatInvoiceMoney(params.totalAmount, params.currency);
  const whatsappShareUrl = buildWhatsAppInvoiceShareUrl({
    phone: params.customerPhone,
    companyName: params.companyName,
    customerName: params.customerName,
    invoiceNumber: params.invoiceNumber,
    totalFormatted,
    invoiceUrl: params.invoiceUrl,
  });

  // 1. Email with PDF Invoice attached
  let emailResult: DeliveryChannelResult;
  if (!params.customerEmail?.trim()) {
    emailResult = {
      status: "skipped_no_recipient",
      detail: "Customer email was not provided on this order.",
    };
  } else if (!hasSmtpConfig()) {
    emailResult = {
      status: "skipped_unconfigured",
      detail: "Add SMTP_HOST, SMTP_USER, and SMTP_PASS in .env.local to email PDFs automatically.",
    };
  } else {
    try {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      });

      const fromAddress =
        process.env.SMTP_FROM?.trim() ||
        `"${params.companyName}" <${process.env.SMTP_USER}>`;

      await transporter.sendMail({
        from: fromAddress,
        to: params.customerEmail.trim(),
        subject: `Invoice ${params.invoiceNumber} from ${params.companyName}`,
        text: [
          `Hello ${params.customerName},`,
          "",
          `Please find attached invoice ${params.invoiceNumber} (Order ${params.orderNumber}) from ${params.companyName}.`,
          `Total Amount: ${totalFormatted}`,
          params.dueDate ? `Due Date: ${params.dueDate}` : "",
          "",
          `Thank you for your business.`,
          `${params.companyName}`,
        ]
          .filter(Boolean)
          .join("\n"),
        html: `
          <div style="font-family: Georgia, serif; color: #202124; max-width: 560px; margin: 0 auto; border: 1px solid #dadce0; padding: 24px;">
            <h2 style="margin: 0 0 8px 0; font-size: 20px;">${escapeHtml(params.companyName)}</h2>
            <p style="margin: 0 0 18px 0; font-family: monospace; font-size: 12px; color: #5f6368;">
              Invoice ${escapeHtml(params.invoiceNumber)} · Order ${escapeHtml(params.orderNumber)}
            </p>
            <p style="font-family: sans-serif; font-size: 14px; line-height: 1.5;">
              Dear ${escapeHtml(params.customerName)},<br /><br />
              Please find your classic PDF invoice attached to this email.
            </p>
            <div style="margin: 18px 0; padding: 14px; background: #f8f9fa; border: 1px solid #dadce0; font-family: monospace; font-size: 13px;">
              Total Payable: <strong>${escapeHtml(totalFormatted)}</strong>${
                params.dueDate ? `<br />Due Date: ${escapeHtml(params.dueDate)}` : ""
              }
            </div>
            <p style="font-family: sans-serif; font-size: 12px; color: #5f6368; margin-top: 20px;">
              Issued via ${escapeHtml(params.companyName)} (${escapeHtml(params.slug)}.pegierp.com)
            </p>
          </div>
        `,
        attachments: [
          {
            filename: `${params.invoiceNumber}.pdf`,
            content: Buffer.from(params.pdfBytes),
            contentType: "application/pdf",
          },
        ],
      });

      emailResult = {
        status: "sent",
        detail: `Emailed PDF invoice to ${params.customerEmail.trim()}.`,
      };
    } catch (err) {
      emailResult = {
        status: "failed",
        detail: err instanceof Error ? err.message : "SMTP email dispatch failed.",
      };
    }
  }

  // 2. WhatsApp Cloud API (automated if configured, else 1-click wa.me link returned)
  let whatsappResult: DeliveryChannelResult;
  const normalizedPhone = normalizeIndianPhoneDigits(params.customerPhone);
  if (!normalizedPhone) {
    whatsappResult = {
      status: "skipped_no_recipient",
      detail: "No buyer WhatsApp number on file; share link ready.",
    };
  } else if (!hasWhatsAppCloudConfig()) {
    whatsappResult = {
      status: "skipped_unconfigured",
      detail: "WhatsApp Cloud API not configured; use the 1-click Send on WhatsApp button.",
    };
  } else {
    try {
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!;
      const accessToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN!;
      const waRes = await fetch(
        `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: normalizedPhone,
            type: "text",
            text: {
              preview_url: true,
              body: `Namaste ${params.customerName}, your invoice ${params.invoiceNumber} from ${params.companyName} for ${totalFormatted} is ready: ${params.invoiceUrl}`,
            },
          }),
        }
      );

      if (!waRes.ok) {
        const errText = await waRes.text();
        whatsappResult = {
          status: "failed",
          detail: `WhatsApp API (${waRes.status}): ${errText.slice(0, 120)}`,
        };
      } else {
        whatsappResult = {
          status: "sent",
          detail: `Sent WhatsApp invoice message to +${normalizedPhone}.`,
        };
      }
    } catch (err) {
      whatsappResult = {
        status: "failed",
        detail: err instanceof Error ? err.message : "WhatsApp dispatch failed.",
      };
    }
  }

  return {
    email: emailResult,
    whatsapp: whatsappResult,
    whatsappShareUrl,
  };
}
