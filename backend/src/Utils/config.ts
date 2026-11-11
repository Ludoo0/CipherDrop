import type { Request } from "express";
import { env } from "@/Utils/env";

const fifteenMinutes = 15 * 60 * 1000;

export type AppConfig = {
  trustProxy: boolean | number | string[];
  rateLimits: {
    windowMs: number;
    global: number;
    auth: number;
    secrets: number;
    registerAnonymous: number;
    registerUser: number;
  };
  uploadQuota: {
    windowSeconds: number;
    anonymousBytes: number;
    userBytes: number;
  };
};

export type AppConfigOverrides = {
  trustProxy?: AppConfig["trustProxy"];
  rateLimits?: Partial<AppConfig["rateLimits"]>;
  uploadQuota?: Partial<AppConfig["uploadQuota"]>;
};

export function buildConfig(
  trustProxy: AppConfig["trustProxy"],
  overrides: AppConfigOverrides = {},
): AppConfig {
  return {
    trustProxy: overrides.trustProxy ?? trustProxy,
    rateLimits: {
      windowMs: fifteenMinutes,
      global: 300,
      auth: 10,
      secrets: 60,
      registerAnonymous: 20,
      registerUser: 100,
      ...overrides.rateLimits,
    },
    uploadQuota: {
      windowSeconds: 60 * 60,
      anonymousBytes: env.UPLOAD_QUOTA_BYTES,
      userBytes: env.USER_UPLOAD_QUOTA_BYTES,
      ...overrides.uploadQuota,
    },
  };
}

export function getConfig(req: Request) {
  return req.app.locals.config as AppConfig;
}
