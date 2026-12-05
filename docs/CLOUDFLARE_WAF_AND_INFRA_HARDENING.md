# Chinese Wala POS — Cloudflare WAF, Bot Defence, Source Protection & Infrastructure Runbook

## 1. Repository & Source Code IP Protection (GitHub Controls)

1. **Change Repository Visibility to Private immediately**:
   - Repository `https://github.com/maharsh723-lgtm/chinese-wala-adit-` currently resolves publicly (`HTTP 200`).
   - GitHub Settings -> Danger Zone -> **Change repository visibility -> Make private**.
2. **Enable GitHub Native Protections**:
   - **Secret Scanning & Push Protection** (Settings -> Code security).
   - **Branch Protection Rules** on `main`: require pull request reviews before merging, restrict force-pushes, require status checks (`tests/security/phase3.test.cjs` + `tests/security/phase4.test.cjs`).
3. **Coordinated History Rewrite & Credential Rotation (After Approval Only)**:
   - See `docs/SECRET_ROTATION_AND_GIT_SCRUB.md` for rotating exposed credentials BEFORE scrubbing historical `.env`, `database.db`, `deploy_vps.cjs`, and `vps_backups/*` from Git history with `git filter-repo`.

## 2. Cloudflare WAF, Bot Management & Rate Limiting Rules

Apply the following edge rules in Cloudflare Dashboard (**Security -> WAF -> Custom rules** & **Rate limiting rules**) once the hardened deployment is promoted:

### 2.1 Edge Scanner & Exploit Probe Block Rule (Custom WAF Rule — Action: Block)
Block automated vulnerability scanners, config-theft bots, and static archive probes at the edge before invoking Workers compute:
```text
(http.request.uri.path contains "/.env") or
(http.request.uri.path contains "/.git") or
(http.request.uri.path contains "/wp-admin") or
(http.request.uri.path contains "/wp-login") or
(http.request.uri.path contains "/phpmyadmin") or
(http.request.uri.path contains "/phpinfo") or
(http.request.uri.path contains "/actuator") or
(http.request.uri.path contains "/swagger") or
(http.request.uri.path contains "/api-docs") or
(http.request.uri.path contains "/handbook/") or
(http.request.uri.path contains "/vps_backups") or
(http.request.uri.path contains "/docs_and_backups") or
(ends_with(http.request.uri.path, ".map")) or
(ends_with(http.request.uri.path, ".sql")) or
(ends_with(http.request.uri.path, ".sqlite")) or
(ends_with(http.request.uri.path, ".db")) or
(ends_with(http.request.uri.path, ".bak")) or
(ends_with(http.request.uri.path, ".cjs"))
```

### 2.2 AI Agent & Scraper Policy (`public/robots.txt` + WAF)
- `public/robots.txt` disallows AI corpus crawlers (`GPTBot`, `ChatGPT-User`, `OAI-SearchBot`, `ClaudeBot`, `anthropic-ai`, `CCBot`, `Google-Extended`, `Bytespider`, `PerplexityBot`, `Amazonbot`) while permitting legitimate search indexing of `/` and disallowing `/api/`, `/_next/`, `/handbook/`, `/storage/`, `/env/`.
- In Cloudflare **Security -> Bots**: enable **Bot Fight Mode** / **Block AI Bots**, while keeping **Verified Bots** allowed on `/` if public SEO discovery is desired.
- Enforce **Zero Trust / Cloudflare Access** (or IP allowlist) on any staging or admin preview hostname (`*.workers.dev`) if customer-facing QR traffic moves to a custom POS domain.

### 2.3 Cloudflare Edge Rate Limiting Rules
1. **Authentication Brute-Force Shield**:
   - Match: `http.request.uri.path in {"/api/auth/login" "/api/auth/refresh" "/api/auth/bootstrap"}` and `http.request.method eq "POST"`
   - Threshold: `10 requests per 1 minute` per `ip.src` -> **Block / Managed Challenge for 15 minutes**.
2. **Authenticated POS API Flood Protection**:
   - Match: `starts_with(http.request.uri.path, "/api/")`
   - Threshold: `240 requests per 1 minute` per `ip.src` -> **Block / Challenge for 1 minute** (mirrors Worker-level `checkApiRateLimit`).
3. **Export & Heavy Report Throttle**:
   - Match: `http.request.uri.path in {"/api/export/excel" "/api/export/csv" "/api/export/pdf" "/api/training/handbook/download"}`
   - Threshold: `20 requests per 1 minute` per `ip.src` -> **Managed Challenge / 429**.

### 2.4 TLS, DNS & Transport Hardening
- Cloudflare SSL/TLS mode: **Full (Strict)** with **Always Use HTTPS**, **Minimum TLS Version = 1.2**, **TLS 1.3 = Enabled**, and **Automatic HTTPS Rewrites**.
- Security headers enforced at both Next.js (`next.config.mjs`) and Worker API (`lib/cfD1Api.js`): `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`, `Referrer-Policy`, and `X-Robots-Tag: noindex, nofollow, noarchive` on `/api/*` & `/_next/*`.

## 3. Secrets & Initial Owner Enrollment Sequence (Do Not Execute Until Approved)

```bash
# Set Worker secrets interactively (values never placed in git or logs)
npx wrangler secret put JWT_SECRET
npx wrangler secret put TOTP_ENCRYPTION_KEY
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put SWIGGY_WEBHOOK_SECRET
npx wrangler secret put ZOMATO_WEBHOOK_SECRET
npx wrangler secret put OWNER_BOOTSTRAP_TOKEN

# Apply D1 additive security tables (preserving all business rows)
npx wrangler d1 execute chinese-wala-adit-db --remote --file=./d1/migrations/0001_security_foundation.sql

# Deploy hardened Workers build
npm run deploy

# Enroll initial Owner once, verify login + TOTP MFA, then IMMEDIATELY delete OWNER_BOOTSTRAP_TOKEN
npx wrangler secret delete OWNER_BOOTSTRAP_TOKEN
```

## 4. Database Protection, Encrypted Backups & Retention Schedule

- **Consistent Encrypted SQLite Snapshots**:
  ```bash
  # Uses SQLite VACUUM INTO + gzip + scrypt + AES-256-GCM
  node tools/encrypted_backup.cjs backup ./database.db ./encrypted_backups/cw_$(date +%Y%m%d).db.enc
  node tools/encrypted_backup.cjs restore ./encrypted_backups/cw_YYYYMMDD.db.enc ./tmp/verify_restore.db
  ```
- **Cloudflare D1 Time Travel & Logical Exports**:
  - Enable D1 Time Travel point-in-time recovery and export scheduled encrypted snapshots (`wrangler d1 export`) before schema updates.
- **Retention Pruning (`data_retention_policies`)**:
  - Clean expired sessions, idempotency keys, lockouts, and used reset tokens via:
  ```bash
  node tools/encrypted_backup.cjs prune ./database.db
  ```

## 5. Legacy Express / VPS Retirement & Isolation

- **Do NOT expose `server.cjs` directly to the public internet** once Cloudflare Workers is authoritative.
- Keep `TRUST_PROXY=false` (default) unless explicitly placed behind an authenticated single-hop reverse proxy.
- Remove public direct IP access to port `3000` via host firewall (`ufw deny 3000/tcp`) or bind Express strictly to `127.0.0.1` (`HOST=127.0.0.1`).
- Keep handbook PDFs exclusively inside private `storage/private/handbook/` served via authenticated `GET /api/training/handbook/download` — never place operational manuals inside `public/`.
