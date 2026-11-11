import { describe, expect, test } from "bun:test";
import { needsIdMigration } from "@/Utils/Database";
import { safeEqual } from "@/Utils/safeEqual";
import { parseTrustProxy } from "@/Utils/trustProxy";

describe("safeEqual", () => {
  test("matches identical strings", () => {
    expect(safeEqual("v2:abc", "v2:abc")).toBe(true);
  });

  test("rejects different strings, including different lengths", () => {
    expect(safeEqual("v2:abc", "v2:abd")).toBe(false);
    expect(safeEqual("v2:abc", "v2:abcd")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});

describe("parseTrustProxy", () => {
  test("parses hop counts and booleans", () => {
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy(" 2 ")).toBe(2);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("FALSE")).toBe(false);
  });

  test("parses address lists", () => {
    expect(parseTrustProxy("loopback, 10.0.0.0/8")).toEqual([
      "loopback",
      "10.0.0.0/8",
    ]);
  });

  test("rejects empty values", () => {
    expect(() => parseTrustProxy(" , ")).toThrow();
  });
});

describe("needsIdMigration", () => {
  test("skips an up-to-date column", () => {
    expect(
      needsIdMigration({
        data_type: "character varying",
        character_maximum_length: 36,
        column_default: null,
      }),
    ).toBe(false);
  });

  test("migrates the original SERIAL column", () => {
    expect(
      needsIdMigration({
        data_type: "integer",
        character_maximum_length: null,
        column_default: "nextval('secrets_id_seq'::regclass)",
      }),
    ).toBe(true);
  });

  test("migrates a VARCHAR column that still has a default", () => {
    expect(
      needsIdMigration({
        data_type: "character varying",
        character_maximum_length: 36,
        column_default: "'x'::character varying",
      }),
    ).toBe(true);
  });

  test("does nothing when the column is missing", () => {
    expect(needsIdMigration(undefined)).toBe(false);
  });
});
