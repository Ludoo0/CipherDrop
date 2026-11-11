import { describe, expect, test } from "bun:test";
import { SecretRegisterRequestSchema } from "@/Schemas/SecretRegisterRequestSchema";
import { UserLoginRequestSchema } from "@/Schemas/UserLoginRequestSchema";
import { UserRegisterRequestSchema } from "@/Schemas/UserRegisterRequestSchema";

describe("UserRegisterRequestSchema", () => {
  const valid = {
    username: "alice",
    email: "alice@example.com",
    password: "correct horse",
  };

  test("accepts a valid registration", () => {
    expect(UserRegisterRequestSchema.safeParse(valid).success).toBe(true);
  });

  test("rejects passwords that exceed bcrypt's 72-byte limit", () => {
    // 36 two-byte characters = 72 bytes is fine, one more is not.
    expect(
      UserRegisterRequestSchema.safeParse({
        ...valid,
        password: "ä".repeat(36),
      }).success,
    ).toBe(true);
    expect(
      UserRegisterRequestSchema.safeParse({
        ...valid,
        password: "ä".repeat(37),
      }).success,
    ).toBe(false);
  });

  test("rejects short passwords and invalid emails", () => {
    expect(
      UserRegisterRequestSchema.safeParse({ ...valid, password: "short" })
        .success,
    ).toBe(false);
    expect(
      UserRegisterRequestSchema.safeParse({ ...valid, email: "nope" }).success,
    ).toBe(false);
  });
});

describe("UserLoginRequestSchema", () => {
  test("trims the username", () => {
    const result = UserLoginRequestSchema.parse({
      username: "  alice ",
      password: "correct horse",
    });
    expect(result.username).toBe("alice");
  });
});

describe("SecretRegisterRequestSchema", () => {
  const valid = { message: "cd2:a:b:c", controlmessage: "v2:x" };

  test("defaults burnsAfterXOpens to 1 and leaves ttl unset", () => {
    const result = SecretRegisterRequestSchema.parse(valid);
    expect(result.burnsAfterXOpens).toBe(1);
    expect(result.ttl).toBeUndefined();
  });

  test("enforces TTL bounds of one minute to one day", () => {
    const parse = (ttl: number) =>
      SecretRegisterRequestSchema.safeParse({ ...valid, ttl }).success;
    expect(parse(59)).toBe(false);
    expect(parse(60)).toBe(true);
    expect(parse(86400)).toBe(true);
    expect(parse(86401)).toBe(false);
  });

  test("enforces open limits", () => {
    const parse = (burnsAfterXOpens: number) =>
      SecretRegisterRequestSchema.safeParse({ ...valid, burnsAfterXOpens })
        .success;
    expect(parse(0)).toBe(false);
    expect(parse(100)).toBe(true);
    expect(parse(101)).toBe(false);
    expect(parse(1.5)).toBe(false);
  });

  test("rejects oversized attachments", () => {
    const result = SecretRegisterRequestSchema.safeParse({
      ...valid,
      file: {
        name: "a.bin",
        type: "application/octet-stream",
        data: "x".repeat(25_000_001),
      },
    });
    expect(result.success).toBe(false);
  });
});
