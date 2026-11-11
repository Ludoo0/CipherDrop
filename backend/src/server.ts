import { createApp } from "@/app";
import { pool, setup } from "@/Utils/Database";
import { env } from "@/Utils/env";
import { Logger } from "@/Utils/Logger";
import redisClient, { connectRedis } from "@/Utils/Redis";

await setup();
await connectRedis();

const app = createApp();

const server = app.listen(env.PORT, () => {
  Logger.log(
    Logger.logLevels.INFO,
    Logger.contexts.GENERAL,
    `Server started on port ${env.PORT}`,
  );
});

async function shutdown(signal: string) {
  Logger.log(
    Logger.logLevels.INFO,
    Logger.contexts.GENERAL,
    `Received ${signal}; closing connections`,
  );
  server.close(async () => {
    await Promise.allSettled([redisClient.quit(), pool.end()]);
    process.exit(0);
  });
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
