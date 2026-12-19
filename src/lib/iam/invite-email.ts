import "server-only";

import nodemailer from "nodemailer";
import { hasSmtpConfig } from "@/lib/env";

export async function sendEmployeeInvitationEmail(params: {
  toEmail: string;
  companyName: string;
  roleName: string;
  inviterName: string;
  inviteUrl: string;
  expiresAtIso: string;
}): Promise<{ sent: boolean; reason?: string }> {
  if (!hasSmtpConfig()) {
    return {
      sent: false,
      reason: "SMTP is not configured; share the invite link directly from the Invitations tab.",
    };
  }

  try {
    const port = Number(process.env.SMTP_PORT ?? 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    const expiresStr = new Date(params.expiresAtIso).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM || `"PEGIERP" <${process.env.SMTP_USER}>`,
      to: params.toEmail,
      subject: `You're invited to join ${params.companyName} on PEGIERP`,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; color: #202124; border: 1px solid #dadce0; border-radius: 12px;">
          <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; color: #5f6368; margin: 0 0 8px;">PEGIERP Workspace Invitation</p>
          <h2 style="margin: 0 0 12px; font-size: 22px;">Join ${params.companyName}</h2>
          <p style="font-size: 14px; line-height: 1.6; color: #3c4043;">
            ${params.inviterName} invited you to join <strong>${params.companyName}</strong> with the role <strong>${params.roleName}</strong>.
          </p>
          <p style="margin: 24px 0;">
            <a href="${params.inviteUrl}" style="background: #202124; color: #ffffff; text-decoration: none; padding: 12px 22px; border-radius: 8px; font-size: 14px; font-weight: 600; display: inline-block;">
              Accept Invitation
            </a>
          </p>
          <p style="font-size: 12px; color: #5f6368; line-height: 1.5;">
            This single-use link expires on <strong>${expiresStr}</strong> and is locked strictly to <strong>${params.toEmail}</strong>.
          </p>
        </div>
      `,
    });

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message.slice(0, 160) : "SMTP delivery failed.",
    };
  }
}
