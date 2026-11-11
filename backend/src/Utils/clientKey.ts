import type { Request } from "express";
import { ipKeyGenerator } from "express-rate-limit";

/** Identifies the caller for rate limits and quotas: the account if logged in, otherwise the IP (IPv6 grouped by /56). */
export function clientKey(req: Request) {
  if (req.session?.username) return `user:${req.session.username}`;
  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
}
