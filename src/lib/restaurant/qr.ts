import { randomBytes } from "node:crypto";
import QRCode from "qrcode";

/**
 * Generates a cryptographically secure, unguessable 192-bit hex QR token.
 */
export function generateSecureQrToken(): string {
  return randomBytes(24).toString("hex");
}

export function buildTableOrderUrl(params: {
  origin: string;
  tenantSlug: string;
  tableToken: string;
}): string {
  const cleanOrigin = params.origin.replace(/\/+$/, "");
  return `${cleanOrigin}/order/${encodeURIComponent(params.tenantSlug)}/${encodeURIComponent(params.tableToken)}`;
}

export async function generateQrSvgString(url: string): Promise<string> {
  return QRCode.toString(url, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
    color: {
      dark: "#202124",
      light: "#FFFFFF",
    },
  });
}

export async function generateQrPngDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 512,
    color: {
      dark: "#202124",
      light: "#FFFFFF",
    },
  });
}
