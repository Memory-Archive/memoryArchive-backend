import type { MailMessage } from "../mailer";

/**
 * The password reset email, styled like the app's "Sky" design
 * (memoryArchive-frontend `lib/core/sky/sky_theme.dart`, ui-designs `screens/Forgot.html`).
 *
 * Night sky is the default look. Mail apps that support `prefers-color-scheme`
 * (Apple Mail, iOS Mail, Outlook for Mac) switch to Day sky in light mode,
 * the same way the app follows the phone's appearance.
 *
 * Email clients only render a subset of HTML and CSS: the layout uses tables,
 * every style that matters is inline, web fonts fall back to system fonts, and
 * the page also reads well with images and the <style> block stripped (Gmail, Outlook).
 */

// Colours from `Sky` / `SkyTokens` in the app.
const night = {
  bg: "#060914",
  bgMid: "#0A1424",
  bgGlow: "#123A33",
  card: "#0D161E",
  cardBorder: "#1C3A33", // rgba(110,240,194,.22) on the card
  divider: "#16302A",
  fg: "#E8F4EF",
  body: "#C7D6D1",
  muted: "#8FA6A0",
  accent: "#6EF0C2",
  onAccent: "#06110D",
  chip: "#121C24",
  chipBorder: "#233630",
} as const;

const day = {
  bg: "#F1F6F8",
  bgMid: "#E3EEFA",
  card: "#FFFFFF",
  cardBorder: "#B6E3D2",
  divider: "#DCEDE6",
  fg: "#12201C",
  body: "#34463F",
  muted: "#5F716B",
  accent: "#127A58",
  chip: "#F4FAF7",
  chipBorder: "#CFE3DB",
} as const;

const FONT_HEADING = "'Bricolage Grotesque', 'Space Grotesk', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
const FONT_BODY = "'Space Grotesk', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
const FONT_MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

// AppStrings.appName / AppStrings.tagline in the app.
const APP_NAME = "Dawenha";
const TAGLINE = "places · moments · memories";

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  link: string;
  ttlMinutes: number;
}

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const passwordResetEmail = ({ to, name, link, ttlMinutes }: PasswordResetEmailInput): MailMessage => {
  const subject = `Reset your ${APP_NAME} password`;
  const preheader = `Choose a new password. The link works once, for ${ttlMinutes} minutes.`;

  const text = [
    `Hi ${name},`,
    "",
    `Someone asked to reset the password for your ${APP_NAME} account.`,
    `Open this link within ${ttlMinutes} minutes to choose a new password:`,
    "",
    link,
    "",
    "The link works once, and only the newest one you asked for.",
    "If the button doesn't open the app, copy the link and paste it on the",
    `"Choose a new password" screen in ${APP_NAME}.`,
    "",
    "Didn't ask for this? Ignore this email. Your password won't change.",
    "",
    `${APP_NAME} · ${TAGLINE}`,
  ].join("\n");

  return { to, subject, text, html: renderHtml({ name, link, ttlMinutes, subject, preheader }) };
};

const renderHtml = (p: { name: string; link: string; ttlMinutes: number; subject: string; preheader: string }): string => {
  const name = escapeHtml(p.name);
  const link = escapeHtml(p.link);
  const ttl = p.ttlMinutes;

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${escapeHtml(p.subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@800&family=Space+Grotesk:wght@400;500;700&display=swap" rel="stylesheet">
<style>
  :root { color-scheme: dark light; supported-color-schemes: dark light; }
  body { margin: 0; padding: 0; width: 100% !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table { border-collapse: collapse; }
  a { text-decoration: none; }
  .btn:hover { background: #9FF2CF !important; }
  @media only screen and (max-width: 520px) {
    .shell { padding: 24px 12px !important; }
    .card { padding: 28px 22px !important; border-radius: 18px !important; }
    .h1 { font-size: 32px !important; }
    .btn { display: block !important; }
  }
  @media (prefers-color-scheme: light) {
    .bg { background: ${day.bg} !important; }
    .sky { background: ${day.bg} !important; background-repeat: no-repeat !important; background-image: radial-gradient(560px 420px at 58% 0%, #CDF5E6, ${day.bgMid} 60%, ${day.bg}) !important; }
    .card { background: ${day.card} !important; border-color: ${day.cardBorder} !important; }
    .fg { color: ${day.fg} !important; }
    .body { color: ${day.body} !important; }
    .muted { color: ${day.muted} !important; }
    .accent { color: ${day.accent} !important; text-shadow: none !important; }
    .btn { background: ${day.accent} !important; color: #FFFFFF !important; box-shadow: 0 6px 20px rgba(18,122,88,.25) !important; }
    .chip { background: ${day.chip} !important; border-color: ${day.chipBorder} !important; }
    .divider { border-color: ${day.divider} !important; }
    .dot { background: ${day.accent} !important; box-shadow: none !important; }
  }
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:${night.bg};">
  <!-- Preview line shown in the inbox list, hidden in the message. -->
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${night.bg};opacity:0;">${escapeHtml(p.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="sky"
    style="background:${night.bg};background-image:radial-gradient(560px 560px at 58% 0%, ${night.bgGlow}, ${night.bgMid} 60%, ${night.bg});background-repeat:no-repeat;">
    <tr>
      <td align="center" class="shell" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">

          <!-- Brand -->
          <tr>
            <td style="padding:0 4px 20px 4px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td valign="middle" style="padding-right:10px;">
                    <div class="dot" style="width:10px;height:10px;border-radius:999px;background:${night.accent};box-shadow:0 0 12px ${night.accent};font-size:0;line-height:0;">&nbsp;</div>
                  </td>
                  <td valign="middle" class="fg" style="font-family:${FONT_HEADING};font-size:20px;font-weight:800;letter-spacing:-0.8px;color:${night.fg};">
                    ${APP_NAME}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Card -->
          <tr>
            <td class="card" style="background:${night.card};border:1px solid ${night.cardBorder};border-radius:22px;padding:36px 32px;">

              <div class="accent" style="font-family:${FONT_BODY};font-size:12px;font-weight:500;letter-spacing:1.7px;text-transform:uppercase;color:${night.accent};margin:0 0 14px 0;">
                Password reset
              </div>

              <h1 class="h1 fg" style="margin:0 0 14px 0;font-family:${FONT_HEADING};font-size:38px;line-height:1.0;font-weight:800;letter-spacing:-1.5px;color:${night.fg};">
                Choose a new <span class="accent" style="color:${night.accent};text-shadow:0 0 24px rgba(47,224,160,.55);">password.</span>
              </h1>

              <p class="body" style="margin:0 0 8px 0;font-family:${FONT_BODY};font-size:15px;line-height:1.6;color:${night.body};">
                Hi ${name},
              </p>
              <p class="body" style="margin:0 0 28px 0;font-family:${FONT_BODY};font-size:15px;line-height:1.6;color:${night.body};">
                Someone asked to reset the password for your ${APP_NAME} account. Tap the button to choose a new one.
              </p>

              <!-- Button (pill, like SkyButton) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center">
                    <a href="${link}" class="btn" target="_blank" rel="noopener"
                      style="display:inline-block;min-width:220px;box-sizing:border-box;padding:17px 28px;border-radius:999px;background:${night.accent};color:${night.onAccent};font-family:${FONT_BODY};font-size:16px;font-weight:700;line-height:20px;text-align:center;text-decoration:none;box-shadow:0 0 26px rgba(47,224,160,.45);">
                      Choose a new password
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Expiry -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;">
                <tr>
                  <td align="center" class="muted" style="font-family:${FONT_BODY};font-size:13px;line-height:1.5;color:${night.muted};">
                    Works once, for <strong class="fg" style="color:${night.fg};font-weight:700;">${ttl} minutes</strong>. Only the newest link you asked for works.
                  </td>
                </tr>
              </table>

              <!-- Fallback link -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;">
                <tr>
                  <td class="divider" style="border-top:1px solid ${night.divider};padding-top:22px;">
                    <div class="muted" style="font-family:${FONT_BODY};font-size:12px;font-weight:500;letter-spacing:1.4px;text-transform:uppercase;color:${night.muted};margin:0 0 8px 0;">
                      Button not working?
                    </div>
                    <p class="body" style="margin:0 0 10px 0;font-family:${FONT_BODY};font-size:14px;line-height:1.55;color:${night.body};">
                      Copy this link and paste it on the <span class="fg" style="color:${night.fg};font-weight:700;">Choose a new password</span> screen in the app.
                    </p>
                    <div class="chip" style="background:${night.chip};border:1px solid ${night.chipBorder};border-radius:14px;padding:12px 14px;font-family:${FONT_MONO};font-size:12px;line-height:1.5;word-break:break-all;">
                      <a href="${link}" class="accent" target="_blank" rel="noopener" style="color:${night.accent};text-decoration:none;">${link}</a>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Security note -->
          <tr>
            <td style="padding:22px 8px 0 8px;">
              <p class="muted" style="margin:0;font-family:${FONT_BODY};font-size:13px;line-height:1.6;color:${night.muted};text-align:center;">
                Didn't ask for this? You can ignore this email. Your password won't change.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:24px 8px 0 8px;">
              <p class="muted" style="margin:0;font-family:${FONT_BODY};font-size:12px;line-height:1.6;color:${night.muted};text-align:center;opacity:.8;">
                ${APP_NAME} &middot; ${TAGLINE}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};
