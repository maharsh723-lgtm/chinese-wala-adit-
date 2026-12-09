/**
 * Dependency-free role permissions store (no sessionEngine import to prevent circular ESM/CJS loops).
 * Shared cleanly by sessionEngine, rolePermissionsService, Cloudflare Workers, and Express SQLite.
 */

import {
  ASSIGNABLE_PERMISSIONS,
  BUILTIN_ROLE_META,
  VALID_PANEL_IDS
} from './permissionCatalog.js';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  normalizeRoleKey
} from './rbac.js';

const ROLE_CACHE_TTL_MS = 30000;
const _roleTableCache = new WeakMap();

export function invalidateRolePermissionsCache(cacheKey = null) {
  if (cacheKey && typeof cacheKey === 'object') {
    _roleTableCache.delete(cacheKey);
  }
}

function safeJsonArray(raw, fallback = []) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export function buildBuiltinRoleRecord(roleKey) {
  const meta = BUILTIN_ROLE_META[roleKey] || BUILTIN_ROLE_META.cashier;
  const defaultPermSet = ROLE_PERMISSIONS[roleKey] || ROLE_PERMISSIONS.cashier;
  return {
    roleKey,
    displayName: meta.displayName,
    baseRoleKey: meta.baseRoleKey || roleKey,
    description: meta.description || '',
    panels: [...meta.defaultPanels],
    permissions: Array.from(defaultPermSet),
    isSystem: true,
    isLocked: Boolean(meta.isLocked),
    updatedAt: null,
    updatedBy: null
  };
}

async function fetchStoredRoleRows(dbAdapter, cacheKey = null) {
  const now = Date.now();
  if (cacheKey && typeof cacheKey === 'object') {
    const cached = _roleTableCache.get(cacheKey);
    if (cached && now < cached.expiresAt) {
      return cached.rows;
    }
  }
  let rows = [];
  if (dbAdapter && typeof dbAdapter.all === 'function') {
    try {
      rows = await dbAdapter.all('SELECT * FROM role_permissions ORDER BY is_system DESC, display_name ASC');
    } catch {
      rows = [];
    }
  }
  const normalizedRows = Array.isArray(rows) ? rows : [];
  if (cacheKey && typeof cacheKey === 'object') {
    _roleTableCache.set(cacheKey, {
      expiresAt: now + ROLE_CACHE_TTL_MS,
      rows: normalizedRows
    });
  }
  return normalizedRows;
}

export async function listRolesWithAccess({ dbAdapter, cacheKey = null }) {
  const storedRows = await fetchStoredRoleRows(dbAdapter, cacheKey);
  const byKey = new Map();

  for (const key of Object.keys(BUILTIN_ROLE_META)) {
    byKey.set(key, buildBuiltinRoleRecord(key));
  }

  for (const row of storedRows) {
    const rk = String(row.role_key || '').trim().toLowerCase();
    if (!rk) continue;
    if (rk === ROLES.OWNER || rk === ROLES.SUPER_ADMIN) continue;

    const base = normalizeRoleKey(row.base_role_key) || normalizeRoleKey(rk) || ROLES.CASHIER;
    const rawPanels = safeJsonArray(row.panels_json, []);
    const cleanPanels = Array.from(new Set(rawPanels.filter((id) => VALID_PANEL_IDS.has(id))));
    const rawPerms = safeJsonArray(row.permissions_json, []);
    const cleanPerms = Array.from(new Set(rawPerms.filter((p) => ASSIGNABLE_PERMISSIONS.has(p))));

    byKey.set(rk, {
      roleKey: rk,
      displayName: String(row.display_name || rk).trim() || rk,
      baseRoleKey: base,
      description: String(row.description || '').trim(),
      panels: cleanPanels.length ? cleanPanels : ['dashboard'],
      permissions: cleanPerms.includes(PERMISSIONS.MENU_READ) ? cleanPerms : [PERMISSIONS.MENU_READ, ...cleanPerms],
      isSystem: Boolean(BUILTIN_ROLE_META[rk]),
      isLocked: false,
      updatedAt: row.updated_at || null,
      updatedBy: row.updated_by || null
    });
  }

  return Array.from(byKey.values());
}

export async function resolveEffectiveRoleAccess({ dbAdapter, roleKey, roleLabel = '', cacheKey = null }) {
  const builtinKey = normalizeRoleKey(roleKey) || normalizeRoleKey(roleLabel);
  const rawLower = String(roleKey || '').trim().toLowerCase();

  if (builtinKey === ROLES.OWNER || builtinKey === ROLES.SUPER_ADMIN) {
    const rec = buildBuiltinRoleRecord(builtinKey);
    return {
      roleKey: rec.roleKey,
      baseRoleKey: rec.baseRoleKey,
      displayName: rec.displayName,
      panels: rec.panels,
      permissions: new Set(rec.permissions)
    };
  }

  const roles = await listRolesWithAccess({ dbAdapter, cacheKey });
  const matched =
    roles.find((r) => r.roleKey === rawLower) ||
    roles.find((r) => builtinKey && r.roleKey === builtinKey) ||
    null;

  if (matched) {
    return {
      roleKey: matched.roleKey,
      baseRoleKey: matched.baseRoleKey,
      displayName: matched.displayName,
      panels: matched.panels,
      permissions: new Set(matched.permissions)
    };
  }

  const fallbackKey = builtinKey || ROLES.CASHIER;
  const fallback = buildBuiltinRoleRecord(fallbackKey);
  return {
    roleKey: fallback.roleKey,
    baseRoleKey: fallback.baseRoleKey,
    displayName: fallback.displayName,
    panels: fallback.panels,
    permissions: new Set(fallback.permissions)
  };
}
