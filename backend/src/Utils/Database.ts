import { Pool, type PoolClient } from "pg";
import type { SecretData } from "@/types/types";
import { env } from "@/Utils/env";
import { Logger } from "@/Utils/Logger";

export const pool = new Pool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on("error", (error) => {
  Logger.log(
    Logger.logLevels.ERROR,
    Logger.contexts.DB,
    `Unexpected pool error: ${error.message}`,
  );
});

export type ColumnInfo = {
  data_type: string;
  character_maximum_length: number | null;
  column_default: string | null;
};

/** The original schema used a SERIAL id; current versions store UUIDs as VARCHAR(36) without a default. */
export function needsIdMigration(column: ColumnInfo | undefined) {
  if (!column) return false;
  return (
    column.data_type !== "character varying" ||
    column.character_maximum_length !== 36 ||
    column.column_default !== null
  );
}

// Arbitrary constant that serialises schema setup across backend instances.
const schemaLockId = 0x43_44_01;

export async function setup() {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [schemaLockId]);
    return await setupSchema(client);
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1)", [schemaLockId])
      .catch(() => undefined);
    client.release();
  }
}

async function setupSchema(client: PoolClient) {
  await client.query(`
        CREATE TABLE IF NOT EXISTS users (
            username VARCHAR(50) PRIMARY KEY,
            email VARCHAR(100) UNIQUE NOT NULL,
            passwordhash VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            isadmin BOOLEAN DEFAULT FALSE
        );
        CREATE TABLE IF NOT EXISTS secrets (
            id VARCHAR(36) PRIMARY KEY,
            owner VARCHAR(50) REFERENCES users(username) ON DELETE CASCADE,
            secret_data TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    `);

  const column = await client.query<ColumnInfo>(
    `SELECT data_type, character_maximum_length, column_default
       FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'secrets'
        AND column_name = 'id'`,
  );
  const migrated = needsIdMigration(column.rows[0]);
  if (migrated) {
    // Upgrade the original SERIAL id column without discarding existing rows.
    // This rewrites the table, so it only runs when the column is outdated.
    Logger.log(
      Logger.logLevels.INFO,
      Logger.contexts.DB,
      "Migrating secrets.id to VARCHAR(36)",
    );
    await client.query(`
        ALTER TABLE secrets ALTER COLUMN id DROP DEFAULT;
        ALTER TABLE secrets ALTER COLUMN id TYPE VARCHAR(36) USING BTRIM(id::text);
    `);
  }
  await client.query(
    "CREATE INDEX IF NOT EXISTS secrets_owner_idx ON secrets(owner)",
  );
  Logger.log(
    Logger.logLevels.INFO,
    Logger.contexts.DB,
    "Database schema ready",
  );
  return { migrated };
}

function parseSecret(value: unknown): SecretData | undefined {
  if (!value) return undefined;
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== "object") return undefined;
  return parsed as SecretData;
}

export async function getPersistentSecret(id: string) {
  const result = await pool.query(
    "SELECT secret_data FROM secrets WHERE id = $1",
    [id],
  );
  return parseSecret(result.rows[0]?.secret_data);
}

export async function getUserByName(username: string) {
  const result = await pool.query("SELECT * FROM users WHERE username = $1", [
    username,
  ]);
  return result.rows[0];
}

export async function getAllUsers() {
  const result = await pool.query(
    "SELECT username, email, created_at, isadmin FROM users ORDER BY created_at DESC",
  );
  return result.rows;
}

export async function getPersistentSecretsByOwner(username: string) {
  const result = await pool.query(
    "SELECT secret_data FROM secrets WHERE owner = $1 ORDER BY created_at DESC",
    [username],
  );
  return result.rows
    .map((row) => parseSecret(row.secret_data))
    .filter((value): value is SecretData => Boolean(value));
}
