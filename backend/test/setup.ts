// Defaults so modules that parse the environment on import can be loaded in tests.
// Integration tests use these to reach the Postgres and Redis test services.
process.env.NODE_ENV ??= "test";
process.env.SESSION_SECRET ??= "test-session-secret-with-at-least-32-chars";
process.env.DB_HOST ??= "localhost";
process.env.DB_PASSWORD ??= "cipherdrop";
process.env.REDIS_URL ??= "redis://localhost:6379";
