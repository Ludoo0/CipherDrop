import redisClient from "@/Utils/Redis";

/**
 * Reserves `bytes` of the caller's hourly upload budget. Returns false (and
 * releases the reservation) when the budget would be exceeded.
 */
export async function reserveUploadQuota(
  key: string,
  bytes: number,
  limit: number,
  windowSeconds: number,
) {
  const quotaKey = `quota:${key}`;
  const [used] = await redisClient
    .multi()
    .incrBy(quotaKey, bytes)
    .expire(quotaKey, windowSeconds, "NX")
    .exec();
  if (Number(used) <= limit) return true;
  await redisClient.decrBy(quotaKey, bytes);
  return false;
}

export async function releaseUploadQuota(key: string, bytes: number) {
  await redisClient.decrBy(`quota:${key}`, bytes).catch(() => undefined);
}
