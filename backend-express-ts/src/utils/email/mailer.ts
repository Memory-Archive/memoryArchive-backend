import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** True when SMTP credentials are set; otherwise emails are printed to the console (development only). */
export const isMailConfigured = (): boolean => Boolean(env.SMTP_USER && env.SMTP_PASS);

let transporter: Transporter | null = null;

// Created on first use so the server starts (and tests run) without SMTP settings.
const getTransporter = (): Transporter => {
  transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    // 465 = TLS from the start; 587 = STARTTLS upgrade.
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });
  return transporter;
};

/**
 * Sends one email. Without SMTP credentials (development), it logs the message instead,
 * so password reset can be tried locally by copying the link from the server console.
 */
export const sendMail = async (message: MailMessage): Promise<void> => {
  if (!isMailConfigured()) {
    console.log(`[mail:dev] To: ${message.to}\n[mail:dev] Subject: ${message.subject}\n${message.text}`);
    return;
  }
  const info = await getTransporter().sendMail({ from: env.MAIL_FROM, ...message });
  console.log(
    `[mail] Sent "${message.subject}" (id ${info.messageId}, accepted ${info.accepted?.length ?? 0}, rejected ${info.rejected?.length ?? 0})`,
  );
};
