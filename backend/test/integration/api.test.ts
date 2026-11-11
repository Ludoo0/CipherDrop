import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { pool, setup } from "@/Utils/Database";
import redisClient from "@/Utils/Redis";
import {
  Client,
  integrationEnabled,
  prepareServices,
  registerUser,
  relaxedLimits,
  resetQuotas,
  startServer,
  uniqueName,
} from "./helpers";

const control = "v2:test-control-value";

async function createSecret(
  client: Client,
  extra: Record<string, unknown> = {},
) {
  const response = await client.post("/secrets/register", {
    message: "cd2:salt:iv:ciphertext",
    controlmessage: control,
    ttl: 600,
    ...extra,
  });
  expect(response.status).toBe(200);
  return response.body.id as string;
}

function read(client: Client, id: string, controlmessage = control) {
  return client.post(`/secrets/${id}`, { controlmessage });
}

describe.skipIf(!integrationEnabled)("API integration", () => {
  let server: Awaited<ReturnType<typeof startServer>>;

  beforeAll(async () => {
    await prepareServices();
    server = await startServer(relaxedLimits);
  });

  afterAll(async () => {
    await server?.close();
  });

  describe("schema setup", () => {
    test("does not migrate again once the schema is current", async () => {
      expect(await setup()).toEqual({ migrated: false });
    });
  });

  describe("temporary secrets", () => {
    test("reports existence and the encryption version", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client);
      const details = await client.get(`/secrets/exists/${id}`);
      expect(details.body).toEqual({ exists: true, version: 2, salt: "salt" });
    });

    test("burns after a single read", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client);
      const first = await read(client, id);
      expect(first.status).toBe(200);
      expect(first.body.message).toBe("cd2:salt:iv:ciphertext");
      expect(first.body.opens).toBe(1);
      expect((await read(client, id)).status).toBe(404);
      expect((await client.get(`/secrets/exists/${id}`)).body).toEqual({
        exists: false,
      });
    });

    test("allows exactly burnsAfterXOpens reads", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client, { burnsAfterXOpens: 3 });
      for (const expectedOpens of [1, 2, 3]) {
        const response = await read(client, id);
        expect(response.status).toBe(200);
        expect(response.body.opens).toBe(expectedOpens);
      }
      expect((await read(client, id)).status).toBe(404);
    });

    test("rejects a wrong control value without counting an open", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client);
      expect((await read(client, id, "v2:wrong")).status).toBe(403);
      expect((await read(client, id)).status).toBe(200);
    });

    test("never hands out a single-use secret twice under concurrency", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client);
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => read(client, id)),
      );
      const statuses = responses.map((response) => response.status);
      expect(statuses.filter((status) => status === 200)).toHaveLength(1);
      expect(statuses.filter((status) => status === 404)).toHaveLength(9);
    });

    test("still supports the legacy GET read route", async () => {
      const client = new Client(server.url);
      const id = await createSecret(client);
      const response = await client.get(
        `/secrets/${id}?controlmessage=${encodeURIComponent(control)}`,
      );
      expect(response.status).toBe(200);
      expect(response.body.controlmessage).toBe(control);
    });

    test("rejects malformed IDs", async () => {
      const client = new Client(server.url);
      expect((await read(client, "not_valid!")).status).toBe(400);
    });
  });

  describe("accounts and persistent secrets", () => {
    test("stores secrets without TTL in Postgres and burns them there", async () => {
      const client = new Client(server.url);
      await registerUser(client, uniqueName("persist"));
      const id = await createSecret(client, {
        ttl: undefined,
        burnsAfterXOpens: 2,
      });
      const row = await pool.query("SELECT 1 FROM secrets WHERE id = $1", [id]);
      expect(row.rowCount).toBe(1);

      const reader = new Client(server.url);
      expect((await read(reader, id, "v2:wrong")).status).toBe(403);
      expect((await read(reader, id)).status).toBe(200);
      expect((await read(reader, id)).status).toBe(200);
      expect((await read(reader, id)).status).toBe(404);
      const after = await pool.query("SELECT 1 FROM secrets WHERE id = $1", [
        id,
      ]);
      expect(after.rowCount).toBe(0);
    });

    test("never hands out a persistent single-use secret twice", async () => {
      const client = new Client(server.url);
      await registerUser(client, uniqueName("race"));
      const id = await createSecret(client, { ttl: undefined });
      const responses = await Promise.all(
        Array.from({ length: 10 }, () => read(new Client(server.url), id)),
      );
      expect(
        responses.filter((response) => response.status === 200),
      ).toHaveLength(1);
    });

    test("lists own secrets in the dashboard summary", async () => {
      const client = new Client(server.url);
      await registerUser(client, uniqueName("summary"));
      const temporary = await createSecret(client);
      const persistent = await createSecret(client, { ttl: undefined });
      const summary = await client.get("/users/secrets/summary");
      expect(summary.status).toBe(200);
      const ids = (summary.body.secrets as { id: string }[]).map(
        (secret) => secret.id,
      );
      expect(ids.sort()).toEqual([temporary, persistent].sort());
    });

    test("supports login, login status and logout", async () => {
      const username = uniqueName("login");
      await registerUser(new Client(server.url), username);

      const client = new Client(server.url);
      expect((await client.get("/users/loginstatus")).status).toBe(401);
      const wrong = await client.post("/users/login", {
        username,
        password: "not-the-password",
      });
      expect(wrong.status).toBe(401);
      const unknown = await client.post("/users/login", {
        username: uniqueName("nobody"),
        password: "integration-password",
      });
      expect(unknown.status).toBe(401);
      expect(unknown.body.error).toBe(wrong.body.error as string);

      const ok = await client.post("/users/login", {
        username,
        password: "integration-password",
      });
      expect(ok.status).toBe(200);
      const status = await client.get("/users/loginstatus");
      expect(status.body).toEqual({
        loggedIn: true,
        username,
        isAdmin: false,
      });
      expect((await client.delete("/users/logout")).status).toBe(200);
      expect((await client.get("/users/loginstatus")).status).toBe(401);
    });

    test("rejects duplicate usernames", async () => {
      const username = uniqueName("dup");
      await registerUser(new Client(server.url), username);
      const again = await new Client(server.url).post("/users/register", {
        username,
        email: `${uniqueName("other")}@example.test`,
        password: "integration-password",
      });
      expect(again.status).toBe(409);
    });

    test("deleting an account removes its secrets and sessions", async () => {
      const client = new Client(server.url);
      await registerUser(client, uniqueName("delete"));
      const temporary = await createSecret(client);
      const persistent = await createSecret(client, { ttl: undefined });
      expect((await client.delete("/users/delete")).status).toBe(200);
      expect((await client.get("/users/loginstatus")).status).toBe(401);
      const reader = new Client(server.url);
      expect((await read(reader, temporary)).status).toBe(404);
      expect((await read(reader, persistent)).status).toBe(404);
    });
  });

  describe("admin routes", () => {
    test("are forbidden for regular users and anonymous callers", async () => {
      expect((await new Client(server.url).get("/admin/users")).status).toBe(
        403,
      );
      const client = new Client(server.url);
      await registerUser(client, uniqueName("regular"));
      expect((await client.get("/admin/users")).status).toBe(403);
    });

    test("let admins list and delete users", async () => {
      const adminName = uniqueName("admin");
      const victimName = uniqueName("victim");
      await registerUser(new Client(server.url), adminName);
      await registerUser(new Client(server.url), victimName);
      await pool.query("UPDATE users SET isadmin = TRUE WHERE username = $1", [
        adminName,
      ]);

      const admin = new Client(server.url);
      await admin.post("/users/login", {
        username: adminName,
        password: "integration-password",
      });
      const list = await admin.get("/admin/users");
      expect(list.status).toBe(200);
      const names = (list.body.users as { username: string }[]).map(
        (user) => user.username,
      );
      expect(names).toContain(victimName);
      expect(list.body.users).not.toContainEqual(
        expect.objectContaining({ passwordhash: expect.anything() }),
      );

      expect((await admin.delete(`/admin/user/${victimName}`)).status).toBe(
        200,
      );
      expect((await admin.delete(`/admin/user/${victimName}`)).status).toBe(
        404,
      );
    });
  });
});

describe.skipIf(!integrationEnabled)("abuse protection", () => {
  beforeAll(async () => {
    await prepareServices();
  });

  test("rate-limits anonymous secret creation", async () => {
    const server = await startServer({
      rateLimits: { ...relaxedLimits.rateLimits, registerAnonymous: 2 },
    });
    try {
      const client = new Client(server.url);
      await createSecret(client);
      await createSecret(client);
      const third = await client.post("/secrets/register", {
        message: "x",
        controlmessage: control,
      });
      expect(third.status).toBe(429);
    } finally {
      await server.close();
    }
  });

  test("enforces the hourly upload quota", async () => {
    const server = await startServer({
      ...relaxedLimits,
      uploadQuota: { anonymousBytes: 4_000 },
    });
    try {
      await resetQuotas();
      const client = new Client(server.url);
      const message = "x".repeat(1_200);
      await createSecret(client, { message });
      await createSecret(client, { message });
      const third = await client.post("/secrets/register", {
        message,
        controlmessage: control,
      });
      expect(third.status).toBe(429);
      // A rejected upload does not consume budget: a small secret still fits.
      await createSecret(client, { message: "small" });
    } finally {
      await server.close();
    }
  });

  test("answers 503 when Redis is out of memory", async () => {
    const server = await startServer(relaxedLimits);
    const previous =
      (await redisClient.configGet("maxmemory")).maxmemory ?? "0";
    const previousPolicy =
      (await redisClient.configGet("maxmemory-policy"))["maxmemory-policy"] ??
      "noeviction";
    try {
      await redisClient.configSet({
        maxmemory: "1",
        "maxmemory-policy": "noeviction",
      });
      const response = await new Client(server.url).post("/secrets/register", {
        message: "x",
        controlmessage: control,
      });
      expect(response.status).toBe(503);
    } finally {
      await redisClient.configSet({
        maxmemory: previous,
        "maxmemory-policy": previousPolicy,
      });
      await server.close();
    }
  });
});
