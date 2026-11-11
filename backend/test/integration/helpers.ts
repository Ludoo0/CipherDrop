import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createApp } from "@/app";
import type { AppConfigOverrides } from "@/Utils/config";
import { setup } from "@/Utils/Database";
import redisClient, { connectRedis } from "@/Utils/Redis";

export const integrationEnabled = Boolean(process.env.TEST_INTEGRATION);

export async function prepareServices() {
  await connectRedis();
  await setup();
  await resetQuotas();
}

/** Quota counters survive between runs; tests start with a clean budget. */
export async function resetQuotas() {
  for await (const keys of redisClient.scanIterator({
    MATCH: "quota:*",
    COUNT: 100,
  })) {
    if (keys.length) await redisClient.del(keys);
  }
}

/** Generous limits so the functional tests are not throttled. */
export const relaxedLimits: AppConfigOverrides = {
  rateLimits: {
    global: 10_000,
    auth: 10_000,
    secrets: 10_000,
    registerAnonymous: 10_000,
    registerUser: 10_000,
  },
};

export async function startServer(overrides: AppConfigOverrides = {}) {
  const app = createApp(overrides);
  const server: Server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** Minimal HTTP client that keeps the session cookie between requests. */
export class Client {
  private cookie = "";

  constructor(private readonly baseUrl: string) {}

  async request(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookie) headers.Cookie = this.cookie;
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) this.cookie = setCookie.split(";")[0] ?? "";
    const text = await response.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      // Non-JSON responses keep an empty body.
    }
    return { status: response.status, body: json };
  }

  post(path: string, body?: unknown) {
    return this.request("POST", path, body);
  }

  get(path: string) {
    return this.request("GET", path);
  }

  delete(path: string) {
    return this.request("DELETE", path);
  }
}

export function uniqueName(prefix: string) {
  return `${prefix}${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

export async function registerUser(client: Client, username: string) {
  const response = await client.post("/users/register", {
    username,
    email: `${username}@example.test`,
    password: "integration-password",
  });
  if (response.status !== 201)
    throw new Error(`Registration failed with ${response.status}`);
}
