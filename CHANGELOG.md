# Changelog

## 1.0.0 – 2026-11-11

### Fixed
- Reading the last allowed open of an anonymous message failed with HTTP 500 and deleted the message anyway (JSON `null` owner was treated as set in the Redis script).
- The schema migration for `secrets.id` no longer rewrites the table on every start; it only runs when the column is outdated and is serialised across instances.
- Removed a stray `http://127:` entry from `docker-compose.yml`.

### Security
- The web app sends a strict Content Security Policy plus `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and cross-origin isolation headers.
- Hourly upload quotas per IP address and account, a stricter rate limit for anonymous message creation, and a Redis memory cap (`noeviction`, HTTP 503 when full).
- `TRUST_PROXY` makes the proxy hop count configurable, so rate limits work behind an additional HTTPS proxy.
- Login takes the same time for unknown users and wrong passwords.
- Control values are compared in constant time.
- Removed the unused URL-encoded body parser.
- Backend and web containers run as unprivileged users; base images are pinned.

### Changed
- Docker Compose defaults to `NODE_ENV=production`.
- The web container listens on port 8080 internally (still published on `127.0.0.1:8001`).
- Backend and frontend share version 1.0.0.

### Added
- Unit and integration tests (`bun test`), run in CI against PostgreSQL and Redis.
