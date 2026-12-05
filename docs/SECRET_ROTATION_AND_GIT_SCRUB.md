# Secret Rotation, Secret Management & Git Cleanup Runbook

> **Policy**: Previously committed secrets and live/backup databases are treated as compromised. Execute these steps **manually** alongside Phase 3 containment deployment so live tokens rotate cleanly without printing secret values into logs, code, or terminal history.

---

## 1. Compromised Credential Inventory (No Secret Values Shown)

| Secret / Credential | Previously Exposed Location(s) | Rotation Target |
|---|---|---|
| `JWT_SECRET` | `env/.env` (Git-tracked), hardcoded fallback in `lib/cfAuth.js:3` & `server.cjs:26` | **Cloudflare Workers Secrets** (`JWT_SECRET`) + VPS/local `env/.env` (outside Git) |
| `TELEGRAM_BOT_TOKEN` & Chat ID | `env/.env`, hardcoded fallback in `server.cjs:2528,2669` | Revoke via `@BotFather` -> `/revoke`, issue new token, configure `secret_token` (`TELEGRAM_WEBHOOK_SECRET`), store in secret managers only |
| VPS SSH Host / Password | `deploy_vps.cjs:99,102`, `scratch/check_vps_status.cjs:24,27` | Rotate VPS root/deploy user password, enforce SSH key-only login (`PasswordAuthentication no` in `sshd_config`), retire `deploy_vps.cjs` password deployment |
| Local & VPS SQLite DB Snapshots | `database.db`, `database.db-wal`, `database.db-shm`, `database.db.backup-safety.db`, `vps_backups/*`, `tunnel_url.txt` | Delete backup dumps from Git workspace after archiving securely offline with encryption; update `.gitignore` |
| Seeded Employee / Owner Credentials | `db.cjs:567-643`, hardcoded emergency strings in `server.cjs:4215-4241` & `lib/cfD1Ops.js:214-234` | Rotate all D1 & SQLite user passwords (`bk2022`, `OWNER101`, `EMP103`–`EMP106`, `LP`, `manager/123`) after Phase 3/4 auth deployment + enroll TOTP MFA for privileged roles |
| Other Env Keys in `env/.env` | `PORT`, `NODE_ENV`, `DB_FILE`, `RECIPE_EXCEL_FILE`, `SUPPLIER_PHONE`, `SUPPLIER_EMAIL`, `SUPPLIER_NAME` + optional `FAST2SMS_API_KEY` | Keep runtime config in Cloudflare Worker Env/Secrets or local/VPS ignored `env/.env` only; rotate `FAST2SMS_API_KEY` if ever set |

---

## 2. Exact Manual Rotation Steps (Owner Action)

### A. Generate Cryptographic Production Secrets (Run Locally, Never Paste in Chat)
Use OpenSSL / Node `crypto.randomBytes(48).toString('hex')` to generate independent secrets for:
1. `JWT_SECRET` (64-byte hex)
2. `COOKIE_SIGNING_KEY` (64-byte hex)
3. `TOTP_ENCRYPTION_KEY` (32-byte base64/hex for encrypting `mfa_credentials.totp_secret_enc`)
4. `TELEGRAM_WEBHOOK_SECRET` (32-byte hex for Telegram `setWebhook` `secret_token`)
5. `SWIGGY_WEBHOOK_SECRET` & `ZOMATO_WEBHOOK_SECRET` (HMAC shared secrets per aggregator)
6. `AUDIT_HMAC_KEY` (32-byte hex for tamper-evident log signatures)

### B. Configure Cloudflare Workers Secrets (Production)
Run from the project root after signing in with `npx wrangler login`:
```powershell
npx wrangler secret put JWT_SECRET
npx wrangler secret put COOKIE_SIGNING_KEY
npx wrangler secret put TOTP_ENCRYPTION_KEY
npx wrangler secret put AUDIT_HMAC_KEY
```
*(Optional if Telegram/aggregator webhooks run on Workers later: set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SWIGGY_WEBHOOK_SECRET`, `ZOMATO_WEBHOOK_SECRET` via `wrangler secret put` too.)*

### C. Rotate Telegram Bot Token & Set Webhook Secret
1. Open `@BotFather` in Telegram -> select the Chinese Wala bot -> **`Revoke current token`**.
2. Save the new token only in server environment secrets (never in JS source files).
3. Register webhook **only** over verified HTTPS with `secret_token`:
   ```powershell
   # Run against the production webhook endpoint using TELEGRAM_WEBHOOK_SECRET
   # (Do NOT allow server.cjs local startup to overwrite webhook URL)
   ```

### D. Rotate VPS SSH Credentials (If VPS Remains Active)
1. SSH into VPS and change account password (`passwd`).
2. Add your Ed25519 SSH public key to `~/.ssh/authorized_keys`.
3. Disable password SSH logins (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`) in `/etc/ssh/sshd_config` and reload `sshd`.

---

## 3. Git History Cleanup (Requires Explicit Owner Coordination)

Untracking files in a normal commit (`git rm --cached`) removes them from `HEAD`, **but previous commits still retain `env/.env`, `database.db`, `vps_backups/*`, `deploy_vps.cjs`**.

To scrub compromised files from full Git history safely:
1. Ensure all collaborators have pushed work and you hold a verified backup mirror (`git clone --mirror`).
2. Use `git filter-repo` (recommended over BFG):
   ```bash
   git filter-repo --invert-paths \
     --path env/.env \
     --path database.db \
     --path database.db-shm \
     --path database.db-wal \
     --path database.db.backup-safety.db \
     --path deploy_vps.cjs \
     --path tunnel_url.txt \
     --path scratch/check_vps_status.cjs \
     --path-glob 'vps_backups/**'
   ```
3. Force-push cleaned `main` & tags (`git push origin --force --all && git push origin --force --tags`) and purge any GitHub PR/fork caches; all collaborators must re-clone cleanly.
4. Rotate all secrets listed in Section 1 **before or immediately after** force-pushing, because GitHub clones/forks/caches already fetched prior commits.
