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
} as const;

if (env.JWT_ACCESS_SECRET.length < 32) {
  throw new Error("JWT_ACCESS_SECRET must be at least 32 characters");
}
