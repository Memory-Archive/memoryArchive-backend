import "dotenv/config";

const required = (key: string): string => {
  const value = process.env[key];
  if (value === undefined || value === "") {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
};

export const env = {
  NODE_ENV: process.env.NODE_ENV ?? "development",
  PORT: Number(process.env.PORT ?? 3000),
  DB_HOST: required("DB_HOST"),
  DB_PORT: Number(process.env.DB_PORT ?? 3306),
  DB_USERNAME: required("DB_USERNAME"),
  DB_PASSWORD: process.env.DB_PASSWORD ?? "",
  DB_NAME: required("DB_NAME"),

  JWT_ACCESS_SECRET: required("JWT_ACCESS_SECRET"),
  // Durations like "30s", "15m", "12h", "7d" (parsed in utils/security/token.ts).
  // `||` (not `??`) so a blank value in .env falls back to the default.
  JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || "15m",
  // Refresh tokens are opaque random strings (hashed in auth_sessions), so no signing secret is needed.
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || "7d",

  // Comma-separated list of browser origins allowed to call the API,
  // e.g. "http://localhost:8080,https://dawenha.app". In development any
  // http://localhost:<port> or http://127.0.0.1:<port> is also allowed,
  // because Flutter web picks a new port on each run unless --web-port is set.
  CORS_ORIGINS: required("CORS_ORIGIN")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean),

  // Cloudinary stores memory photos (see utils/cloudinary.ts).
  CLOUDINARY_CLOUD_NAME: required("CLOUDINARY_CLOUD_NAME"),
  CLOUDINARY_API_KEY: required("CLOUDINARY_API_KEY"),
  CLOUDINARY_API_SECRET: required("CLOUDINARY_API_SECRET"),

  // Outgoing email (password reset). Gmail: SMTP_USER is the Gmail address and SMTP_PASS
  // is a 16-character App Password (Google Account -> Security -> App passwords), never
  // the account's real password. Leave SMTP_USER empty in development to print emails
  // to the console instead of sending them.
  SMTP_HOST: process.env.SMTP_HOST || "smtp.gmail.com",
  SMTP_PORT: Number(process.env.SMTP_PORT || 465),
  SMTP_USER: process.env.SMTP_USER ?? "",
  // Google shows App Passwords in groups ("abcd efgh ijkl mnop"); the spaces aren't part of it.
  SMTP_PASS: (process.env.SMTP_PASS ?? "").replace(/\s+/g, ""),
  // Shown as the sender; Gmail only allows the SMTP_USER address (or a verified alias).
  MAIL_FROM: process.env.MAIL_FROM || process.env.SMTP_USER || "",

  // Page/deep link that opens the app's "choose a new password" screen.
  // The email links to `${PASSWORD_RESET_URL}?token=<token>`.
  // The default is the Flutter web app in development (same origin as CORS_ORIGIN
  // in .env.example). Flutter web uses hash URLs, so the route comes after "/#".
  // Has a default so existing .env files keep working after this was added.
  PASSWORD_RESET_URL: process.env.PASSWORD_RESET_URL || "http://localhost:8080/#/reset-password",
} as const;

if (env.NODE_ENV === "production" && (!env.SMTP_USER || !env.SMTP_PASS)) {
  throw new Error("SMTP_USER and SMTP_PASS are required in production (password reset emails)");
}

if (env.JWT_ACCESS_SECRET.length < 32) {
  throw new Error("JWT_ACCESS_SECRET must be at least 32 characters");
}
