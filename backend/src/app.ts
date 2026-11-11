import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import rateLimit from "express-rate-limit";
import session from "express-session";
import helmet from "helmet";
import AdminRouter from "@/Routes/AdminRouter";
import SecretsRouter from "@/Routes/SecretsRouter";
import UsersRouter from "@/Routes/UsersRouter";
import { clientKey } from "@/Utils/clientKey";
import { type AppConfigOverrides, buildConfig } from "@/Utils/config";
import { env } from "@/Utils/env";
import { Logger } from "@/Utils/Logger";
import { RedisSessionStore } from "@/Utils/RedisSessionStore";
import { parseTrustProxy } from "@/Utils/trustProxy";

function isRedisOutOfMemory(error: unknown) {
  if (!(error instanceof Error)) return false;
  return /\bOOM\b|maxmemory/i.test(error.message);
}

export function createApp(overrides: AppConfigOverrides = {}) {
  const config = buildConfig(parseTrustProxy(env.TRUST_PROXY), overrides);
  const limiter = (limit: number | ((req: Request) => number)) =>
    rateLimit({
      windowMs: config.rateLimits.windowMs,
      limit,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    });

  const app = express();
  app.locals.config = config;
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  app.use(helmet());
  app.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "25mb" }));
  app.use(limiter(config.rateLimits.global));

  app.use(
    session({
      name: "cipherdrop.sid",
      store: new RedisSessionStore(),
      secret: env.SESSION_SECRET,
      resave: false,
      saveUninitialized: false,
      cookie: {
        secure: env.COOKIE_SECURE,
        httpOnly: true,
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000,
      },
    }),
  );

  const authLimiter = limiter(config.rateLimits.auth);
  app.use("/users/login", authLimiter);
  app.use("/users/register", authLimiter);
  app.use("/secrets", limiter(config.rateLimits.secrets));
  app.post(
    "/secrets/register",
    rateLimit({
      windowMs: config.rateLimits.windowMs,
      limit: (req) =>
        req.session?.username
          ? config.rateLimits.registerUser
          : config.rateLimits.registerAnonymous,
      keyGenerator: clientKey,
      standardHeaders: "draft-8",
      legacyHeaders: false,
    }),
  );

  app.use("/secrets", SecretsRouter);
  app.use("/users", UsersRouter);
  app.use("/admin", AdminRouter);
  app.get("/health", (_req, res) => res.status(200).json({ status: "OK" }));

  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      void _next;
      Logger.log(
        Logger.logLevels.ERROR,
        Logger.contexts.GENERAL,
        error instanceof Error ? error.message : "Unexpected request error",
      );
      if (res.headersSent) return;
      if (typeof error === "object" && error !== null && "type" in error) {
        if (error.type === "entity.too.large")
          return res.status(413).json({ error: "Request body is too large" });
        if (error.type === "entity.parse.failed")
          return res.status(400).json({ error: "Invalid JSON request body" });
      }
      if (isRedisOutOfMemory(error))
        return res
          .status(503)
          .json({ error: "Storage is temporarily full, please try later" });
      return res.status(500).json({ error: "Internal server error" });
    },
  );

  return app;
}
