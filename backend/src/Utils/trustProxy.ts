export type TrustProxySetting = boolean | number | string[];

/** Converts the TRUST_PROXY variable into a value for Express' "trust proxy" setting. */
export function parseTrustProxy(value: string): TrustProxySetting {
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const addresses = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (addresses.length === 0) throw new Error("TRUST_PROXY must not be empty");
  return addresses;
}
