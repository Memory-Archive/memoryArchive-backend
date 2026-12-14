import type { MailMessage } from "../mailer";

/**
 * The password reset email, drawn as the app's night sky.
 *
 * Design sources:
 * - ui-designs `screens/Forgot.html`: the sky (radial #123A33 → #0A1424 → #060914, star field,
 *   glow sprite), the envelope constellation the comet flies into, "Lost your way?" heading,
 *   the muted copy, the glowing mint pill button and the "Comet delivered ✦" glass card.
 * - ui-designs `screens/Sky.html`: the constellation lines and glowing nodes.
 * - memoryArchive-frontend `lib/core/sky/sky_theme.dart`: colours and fonts.
 *
 * Mail apps strip web fonts, so the sky is rendered art (Cloudinary, folder `dawenha/email`):
 * the header (with the heading in the real Bricolage font), a tall star background behind
 * the copy, and the glowing button. The art is drawn from the design by a canvas script
 * that reuses the screens' drawing code.
 *
 * Gmail's dark mode (the iOS app most of all) flips the lightness of background *colours*,
 * so navy turns pale blue, but it leaves background *images* alone. So every coloured
 * background is pinned with a one-colour `linear-gradient` image as well as `bgcolor`
 * (see `solid()`), and the star background sits on a cell with no colour of its own: if
 * a client drops the star image, the pinned navy behind it shows, never a flipped colour.
 * Gmail iOS also flips text colours; `keep()` flips them back so text stays light. That only
 * restores near-white and grey text (a coloured one comes back in the opposite hue), so
 * live text is light or grey, and the mint lives in the images.
 */

const ART = {
  header: "https://res.cloudinary.com/dzggzbbnv/image/upload/v1797245748/dawenha/email/reset-header.jpg",
  sky: "https://res.cloudinary.com/dzggzbbnv/image/upload/v1797245785/dawenha/email/reset-sky.jpg",
  button: "https://res.cloudinary.com/dzggzbbnv/image/upload/v1797245632/dawenha/email/reset-button.png",
} as const;

// `Sky` (night) in the app.
const c = {
  bg: "#060914",
  bgMid: "#0A1424",
  card: "#0C1520", // .glass: rgba(13,22,30,.8) over the sky
  cardBorder: "#1D3D37", // rgba(110,240,194,.22) over the card
  divider: "#16302A",
  fg: "#E8F4EF",
  muted: "#8FA6A0",
  accent: "#6EF0C2",
  soft: "#9FF2CF",
  onAccent: "#06110D",
} as const;

const FONT_HEADING = "'Bricolage Grotesque', 'Space Grotesk', system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const FONT_BODY = "'Space Grotesk', system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

const APP_NAME = "Dawenha";

export interface PasswordResetEmailInput {
  to: string;
  name: string;
  link: string;
  ttlMinutes: number;
}

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export const passwordResetEmail = ({ to, name, link, ttlMinutes }: PasswordResetEmailInput): MailMessage => {
  const subject = `Reset your ${APP_NAME} password ✦`;
  const preheader = `Your comet has landed. Choose a new password within ${ttlMinutes} minutes.`;

  const text = [
    "dawenha.",
    "",
    "Your comet has landed.",
    "",
    `Hi ${name},`,
    "",
    `Someone asked to reset the password for your ${APP_NAME} account, so we sent a comet to your inbox.`,
    "Open this link to choose a new password:",
    "",
    link,
    "",
    `The link works for ${ttlMinutes} minutes, and only once. If you asked more than once, only the newest link works.`,
    "",
    "Didn't ask for this? Ignore this email. Your password won't change.",
    "",
    "Every memory becomes a star. Every place, a constellation.",
    "دوّنها · DAWENHA",
  ].join("\n");

  return { to, subject, text, html: renderHtml({ name, link, ttlMinutes, subject, preheader }) };
};

/**
 * Keeps light text light in Gmail for iOS, which inverts text colours in dark mode.
 * Elsewhere the two black blend layers change nothing.
 */
/** A dark background Gmail can't recolour: `bgcolor` plus the same colour as a gradient image. */
const solid = (colour: string): string => `background-color:${colour};background-image:linear-gradient(${colour},${colour});`;

const keep = (html: string): string => `<span class="gm-s"><span class="gm-d">${html}</span></span>`;

const renderHtml = (p: { name: string; link: string; ttlMinutes: number; subject: string; preheader: string }): string => {
  const name = escapeHtml(p.name);
  const link = escapeHtml(p.link);
  const ttl = p.ttlMinutes;

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(p.subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&display=swap" rel="stylesheet">
<style>
  :root { color-scheme: dark; supported-color-schemes: dark; }
  body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: ${c.bg} !important; background-image: linear-gradient(${c.bg},${c.bg}) !important; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
  table, td { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
  img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }
  a { text-decoration: none; }
  @media only screen and (max-width: 620px) {
    .wrap { padding: 0 !important; }
    .sky { padding: 4px 22px 40px 22px !important; }
    .card { padding: 18px !important; }
  }
  /* Gmail for iOS dark mode: blend the text back to its real colour (see keep()). */
  u + .body .gm-s { background: #000000; mix-blend-mode: screen; }
  u + .body .gm-d { background: #000000; mix-blend-mode: difference; }
</style>
</head>
<body class="body" bgcolor="${c.bg}" style="margin:0;padding:0;${solid(c.bg)}">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${c.bg};opacity:0;">${escapeHtml(p.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.bg}" style="width:100%;${solid(c.bg)}">
    <tr>
      <td align="center" class="wrap" bgcolor="${c.bg}" style="padding:24px 0 24px 0;${solid(c.bg)}">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.bg}" style="width:100%;max-width:600px;${solid(c.bg)}">

          <!-- Header art: the Forgot screen's sky, envelope constellation, comet, heading -->
          <tr>
            <td bgcolor="${c.bg}" style="${solid(c.bg)}font-size:0;line-height:0;">
              <img src="${ART.header}" width="600" alt="dawenha. Your comet has landed." style="display:block;width:100%;max-width:600px;height:auto;border:0;${solid(c.bg)}color:${c.accent};font-family:${FONT_HEADING};font-size:28px;font-weight:800;line-height:1.2;">
            </td>
          </tr>

          <!-- The sky continues behind the copy -->
          <tr>
            <td class="sky" background="${ART.sky}" valign="top"
              style="background-image:url(${ART.sky});background-repeat:no-repeat;background-position:center top;background-size:100% auto;padding:6px 40px 44px 40px;">
              <!--[if gte mso 9]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false" style="width:600px;"><v:fill type="frame" src="${ART.sky}" color="${c.bg}" /><v:textbox inset="40px,6px,40px,44px"><![endif]-->

              <p style="margin:0 0 10px 0;font-family:${FONT_BODY};font-size:17px;line-height:1.5;font-weight:700;color:${c.fg};">${keep(`<span style="color:${c.fg};">Hi ${name},</span>`)}</p>
              <p style="margin:0 0 26px 0;font-family:${FONT_BODY};font-size:16px;line-height:1.55;color:${c.muted};">${keep(`<span style="color:${c.muted};">Someone asked to reset the password for your ${APP_NAME} account, so we sent a comet to your inbox. Tap the button to choose a new one.</span>`)}</p>

              <!-- Pill button (.btn: mint, glow) -->
              <div style="margin:0 0 22px 0;text-align:center;">
                    <a href="${link}" target="_blank" rel="noopener" style="display:inline-block;text-decoration:none;">
                      <img src="${ART.button}" width="320" height="104" alt="Choose a new password &rarr;" style="display:block;width:320px;max-width:100%;height:auto;border:0;color:${c.accent};font-family:${FONT_BODY};font-size:17px;font-weight:700;line-height:104px;text-align:center;">
                    </a>
              </div>

              <!-- Glass card (the "Comet delivered ✦" card) -->
              <!-- The 1px edge is a pinned fill, not a border: Gmail would recolour a border. -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.cardBorder}" style="width:100%;${solid(c.cardBorder)}border-radius:22px;border-collapse:separate;">
                <tr>
                  <td bgcolor="${c.cardBorder}" style="${solid(c.cardBorder)}border-radius:22px;padding:1px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${c.card}" style="width:100%;${solid(c.card)}border-radius:21px;border-collapse:separate;">
                <tr>
                  <td class="card" bgcolor="${c.card}" style="${solid(c.card)}border-radius:21px;padding:20px 22px;">
                    <p style="margin:0;font-family:${FONT_BODY};font-size:16px;line-height:1.4;font-weight:700;color:${c.fg};">${keep(`<span style="color:${c.fg};">The link works for ${ttl} minutes </span><span style="color:${c.fg};">&#10022;</span>`)}</p>
                    <p style="margin:6px 0 16px 0;font-family:${FONT_BODY};font-size:14px;line-height:1.5;color:${c.muted};">${keep(`<span style="color:${c.muted};">It works once. If you asked more than once, only the newest link works.</span>`)}</p>
                    <div style="${solid(c.divider)}font-size:0;line-height:0;height:1px;">&nbsp;</div>
                    <p style="margin:14px 0 6px 0;font-family:${FONT_BODY};font-size:12px;line-height:1.2;font-weight:500;letter-spacing:1.4px;text-transform:uppercase;color:${c.muted};">${keep(`<span style="color:${c.muted};">Button not working? Open this link</span>`)}</p>
                    <p style="margin:0;font-family:${FONT_BODY};font-size:13px;line-height:1.5;font-weight:700;word-break:break-all;"><a href="${link}" target="_blank" rel="noopener" style="color:${c.fg};text-decoration:none;">${keep(`<span style="color:${c.fg};">${link}</span>`)}</a></p>
                  </td>
                </tr>
              </table>
                  </td>
                </tr>
              </table>

              <p style="margin:26px 0 0 0;font-family:${FONT_BODY};font-size:14px;line-height:1.55;color:${c.muted};text-align:center;">${keep(`<span style="color:${c.muted};">Didn't ask for this? Ignore this email.<br>Your password won't change.</span>`)}</p>

              <p style="margin:56px 0 8px 0;font-family:${FONT_BODY};font-size:14px;line-height:1.55;color:${c.fg};text-align:center;">${keep(`<span style="color:${c.fg};">Every memory becomes a star.<br>Every place, a constellation.</span>`)}</p>
              <p style="margin:0;font-family:${FONT_BODY};font-size:11px;line-height:1.6;letter-spacing:3px;color:${c.muted};text-align:center;">${keep(`<span style="color:${c.muted};">دوّنها &middot; DAWENHA</span>`)}</p>

              <!--[if gte mso 9]></v:textbox></v:rect><![endif]-->
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};
