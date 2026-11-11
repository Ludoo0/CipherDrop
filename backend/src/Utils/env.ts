import { z } from "zod";

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().default(8000),
  BASE_URL: z.url().default("http://localhost:8001"),
  SESSION_SECRET: z.string().min(32),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().default(5432),
  DB_USER: z.string().min(1).default("cipherdrop"),
  DB_PASSWORD: z.string().min(1),
  DB_NAME: z.string().min(1).default("cipherdropdb"),
  REDIS_URL: z.string().min(1).default("redis://redis:6379"),
  COOKIE_SECURE: z.stringbool().default(false),
  // Number of reverse proxies in front of the backend (Nginx counts as one),
  // "true"/"false", or a comma-separated list of trusted proxy addresses.
  TRUST_PROXY: z.string().min(1).default("1"),
  // Upload volume (bytes per hour) per anonymous IP address and per account.
  UPLOAD_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(100 * 1024 * 1024),
  USER_UPLOAD_QUOTA_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(500 * 1024 * 1024),
});

export const env = schema.parse(process.env);
