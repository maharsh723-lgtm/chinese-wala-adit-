# Initial Owner Bootstrap & Administrator Recovery Procedure

This runbook defines the fail-closed Owner enrollment and recovery workflow for both **Cloudflare Workers + D1** and **Node.js / Express + SQLite**.

---

## 1. Security Guarantees

- **Zero default passwords** or hardcoded fallback accounts exist in runtime code or seeds.
- **`POST /api/auth/bootstrap` is strictly locked down**:
  1. Returns `403` permanently if `OWNER_BOOTSTRAP_TOKEN` (`>= 32` chars) is unset in server secrets.
  2. Returns `403` permanently if `security_bootstrap_state.bootstrap_completed = 1` OR any active Owner/Super Admin account with a non-empty hashed password already exists.
  3. Validates `x-bootstrap-token` with constant-time comparison.
  4. Validates Owner password complexity (`>= 12` chars, mixed classes, blocks compromised defaults).
  5. Enforces TOTP MFA enrollment and records an audited event (`OWNER_BOOTSTRAP`).
  6. Disables bootstrap immediately upon completion (`bootstrap_completed = 1`).
- Existing production Owner/Manager accounts remain intact across upgrades without forced wipes; old PBKDF2-SHA512 hashes verify in constant time and upgrade transparently on next login.

---

## 2. Fresh Environment Bootstrap (Empty Database)

### Cloudflare Workers + D1
1. Configure runtime secrets first (never commit to Git):
   ```powershell
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put TOTP_ENCRYPTION_KEY
   npx wrangler secret put OWNER_BOOTSTRAP_TOKEN
   ```
2. Apply additive schema migration:
   ```powershell
   npx wrangler d1 execute chinese-wala-adit-db --remote --file d1/migrations/0001_security_foundation.sql
   ```
3. Enroll the initial Owner either via CLI (`tools/bootstrap_owner.cjs`) or one-time authenticated `POST /api/auth/bootstrap`:
   ```powershell
   node tools/bootstrap_owner.cjs --runtime d1 --id CW_OWNER_01 --name "Franchise Owner" --enable-mfa --apply-remote
   ```
4. Delete `OWNER_BOOTSTRAP_TOKEN` immediately after verification:
   ```powershell
   npx wrangler secret delete OWNER_BOOTSTRAP_TOKEN
   ```

### Express + SQLite
1. Set `JWT_SECRET`, `TOTP_ENCRYPTION_KEY`, and `OWNER_BOOTSTRAP_TOKEN` in ignored `env/.env` (`env/` is untracked & gitignored).
2. Run:
   ```powershell
   node tools/bootstrap_owner.cjs --runtime sqlite --id CW_OWNER_01 --name "Franchise Owner" --enable-mfa
   ```
3. Remove `OWNER_BOOTSTRAP_TOKEN` from `env/.env` after enrollment.

---

## 3. Authorized Administrator Recovery Procedure (Existing Databases / Lockout Recovery)

If the authorized Owner forgets their password or loses their TOTP device:
1. Verify physical/Cloudflare operator access to the server/Wrangler CLI (never expose an unauthenticated web reset endpoint for Owner accounts).
2. Rotate Owner password, re-enroll MFA, revoke all existing sessions, and record `OWNER_RECOVERY_ROTATION` in audit logs:
   - **SQLite**:
     ```powershell
     node tools/bootstrap_owner.cjs --runtime sqlite --recover --id <existing_owner_id> --name "Franchise Owner" --enable-mfa
     ```
   - **Cloudflare D1**:
     ```powershell
     node tools/bootstrap_owner.cjs --runtime d1 --recover --id <existing_owner_id> --name "Franchise Owner" --enable-mfa --apply-remote
     ```
3. Record the generated TOTP authenticator URI and 8 single-use recovery codes in the Owner password manager.
