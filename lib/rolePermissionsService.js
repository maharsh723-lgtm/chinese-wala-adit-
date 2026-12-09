/**
 * Shared Dynamic Role & Feature Permissions Service (Cloudflare D1 & Express SQLite).
 * Zero Node-only imports so both runtimes share identical authorization & persistence logic.
 */

import {
  ASSIGNABLE_PERMISSIONS,
  BUILTIN_ROLE_META,
  CAPABILITY_CATALOG,
  PANEL_CATALOG,
  VALID_PANEL_IDS,
  sanitizeCustomRoleKey
} from './security/permissionCatalog.js';
import {
  PERMISSIONS,
  ROLES,
  canAssignRole,
  normalizeRoleKey
} from './security/rbac.js';
import {
  invalidateRolePermissionsCache,
  listRolesWithAccess,
  resolveEffectiveRoleAccess
} from './security/roleStore.js';
import { filterEmployeesMapForUser } from './security/containment.js';
import { appendSecurityAudit } from './security/sessionEngine.js';

export { invalidateRolePermissionsCache, listRolesWithAccess, resolveEffectiveRoleAccess };

function isOwnerOrSuperAdmin(user) {
  const base = normalizeRoleKey((user && (user.baseRoleKey || user.roleKey || user.role)) || '');
  return base === ROLES.OWNER || base === ROLES.SUPER_ADMIN;
}

export async function getPermissionMatrixForAdmin({ dbAdapter, user, cacheKey = null }) {
  if (!isOwnerOrSuperAdmin(user)) {
    return { status: 403, body: { error: 'Forbidden: Only Franchise Owner or Super Admin can manage roles and permissions.' } };
  }
  const [roles, empRows] = await Promise.all([
    listRolesWithAccess({ dbAdapter, cacheKey }),
    dbAdapter.all('SELECT id, name, role, mobile, shiftStart, roleKey, status, store FROM employees ORDER BY id ASC')
  ]);

  const safeEmployees = Object.values(filterEmployeesMapForUser(empRows || [], user));
  const actorBase = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
  const rolesPublic = roles.filter((r) => r.roleKey !== ROLES.SUPER_ADMIN || actorBase === ROLES.SUPER_ADMIN);

  return {
    status: 200,
    body: {
      roles: rolesPublic,
      employees: safeEmployees,
      panelCatalog: PANEL_CATALOG,
      capabilityCatalog: CAPABILITY_CATALOG
    }
  };
}

export async function upsertRolePermissions({
  dbAdapter,
  actor,
  roleKeyParam = null,
  body = {},
  isCreate = false,
  cacheKey = null,
  ip = 'unknown'
}) {
  if (!isOwnerOrSuperAdmin(actor)) {
    return { status: 403, body: { error: 'Forbidden: Only Franchise Owner or Super Admin can configure role permissions.' } };
  }

  const rawKey = isCreate ? (body.roleKey || body.displayName) : (roleKeyParam || body.roleKey);
  const cleanKey = normalizeRoleKey(rawKey) || sanitizeCustomRoleKey(rawKey);
  if (!cleanKey) {
    return { status: 400, body: { error: 'Invalid role identifier. Use letters, numbers, or underscores (e.g., floor_captain).' } };
  }

  if (cleanKey === ROLES.OWNER || cleanKey === ROLES.SUPER_ADMIN) {
    return { status: 403, body: { error: 'Built-in Owner and Super Admin roles are locked to prevent administrative lockout.' } };
  }

  const existingRoles = await listRolesWithAccess({ dbAdapter, cacheKey });
  const existing = existingRoles.find((r) => r.roleKey === cleanKey);
  if (isCreate && existing) {
    return { status: 409, body: { error: `Role '${cleanKey}' already exists. Edit it instead.` } };
  }
  if (!isCreate && !existing && !BUILTIN_ROLE_META[cleanKey]) {
    return { status: 404, body: { error: `Role '${cleanKey}' not found.` } };
  }

  const cleanDisplayName = String(body.displayName || (existing && existing.displayName) || cleanKey)
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, 60);
  if (cleanDisplayName.length < 2) {
    return { status: 400, body: { error: 'Role display name must be at least 2 characters.' } };
  }

  const requestedBase = normalizeRoleKey(body.baseRoleKey || (existing && existing.baseRoleKey) || ROLES.CASHIER);
  if (!requestedBase || requestedBase === ROLES.OWNER || requestedBase === ROLES.SUPER_ADMIN) {
    return { status: 400, body: { error: 'Base template cannot be Owner or Super Admin.' } };
  }

  const inputPanels = Array.isArray(body.panels) ? body.panels : (existing ? existing.panels : ['dashboard']);
  const sanitizedPanels = Array.from(new Set(inputPanels.map((p) => String(p || '').trim()).filter((p) => VALID_PANEL_IDS.has(p))));
  if (sanitizedPanels.length === 0) {
    return { status: 400, body: { error: 'Select at least one sidebar panel for this role.' } };
  }

  const inputPerms = Array.isArray(body.permissions) ? body.permissions : [];
  const invalidRestricted = inputPerms.filter((p) => p === PERMISSIONS.SYSTEM_ADMIN || p === PERMISSIONS.INCIDENT_MANAGE || !ASSIGNABLE_PERMISSIONS.has(p));
  if (invalidRestricted.length > 0) {
    return { status: 400, body: { error: `Unsupported or restricted permission key(s): ${invalidRestricted.join(', ')}` } };
  }

  const permSet = new Set([PERMISSIONS.MENU_READ, PERMISSIONS.STAFF_SELF_ATTENDANCE]);
  for (const pid of sanitizedPanels) {
    const def = PANEL_CATALOG.find((x) => x.id === pid);
    if (def && Array.isArray(def.defaultPerms)) {
      for (const dp of def.defaultPerms) {
        if (ASSIGNABLE_PERMISSIONS.has(dp)) permSet.add(dp);
      }
    }
  }
  for (const p of inputPerms) {
    if (ASSIGNABLE_PERMISSIONS.has(p)) permSet.add(p);
  }

  const cleanDesc = String(body.description ?? (existing ? existing.description : '')).replace(/[<>]/g, '').trim().slice(0, 200);
  const isSystemFlag = BUILTIN_ROLE_META[cleanKey] ? 1 : 0;
  const nowIso = new Date().toISOString();
  const sanitizedPermsArr = Array.from(permSet);

  await dbAdapter.run(
    `INSERT INTO role_permissions (
      role_key, display_name, base_role_key, description, panels_json, permissions_json,
      is_system, is_locked, updated_at, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(role_key) DO UPDATE SET
      display_name = excluded.display_name,
      base_role_key = excluded.base_role_key,
      description = excluded.description,
      panels_json = excluded.panels_json,
      permissions_json = excluded.permissions_json,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by`,
    [
      cleanKey,
      cleanDisplayName,
      requestedBase,
      cleanDesc,
      JSON.stringify(sanitizedPanels),
      JSON.stringify(sanitizedPermsArr),
      isSystemFlag,
      nowIso,
      actor.id || 'owner'
    ]
  );

  invalidateRolePermissionsCache(cacheKey);
  await appendSecurityAudit({
    dbAdapter,
    action: isCreate ? 'CUSTOM_ROLE_CREATED' : 'ROLE_PERMISSIONS_UPDATED',
    user: actor,
    resourceType: 'role_permissions',
    resourceId: cleanKey,
    result: 'SUCCESS',
    details: { displayName: cleanDisplayName, panelsCount: sanitizedPanels.length, permsCount: sanitizedPermsArr.length },
    ip
  });

  const actorBase = normalizeRoleKey(actor.baseRoleKey || actor.roleKey || actor.role);
  const updatedRoles = await listRolesWithAccess({ dbAdapter, cacheKey });
  return {
    status: isCreate ? 201 : 200,
    body: {
      success: true,
      role: updatedRoles.find((r) => r.roleKey === cleanKey),
      roles: updatedRoles.filter((r) => r.roleKey !== ROLES.SUPER_ADMIN || actorBase === ROLES.SUPER_ADMIN)
    }
  };
}

export async function resetRoleToDefault({ dbAdapter, actor, roleKeyParam, cacheKey = null, ip = 'unknown' }) {
  if (!isOwnerOrSuperAdmin(actor)) {
    return { status: 403, body: { error: 'Forbidden: Only Franchise Owner or Super Admin can reset role permissions.' } };
  }
  const cleanKey = normalizeRoleKey(roleKeyParam);
  if (!cleanKey || !BUILTIN_ROLE_META[cleanKey]) {
    return { status: 404, body: { error: 'Built-in role not found.' } };
  }
  if (cleanKey === ROLES.OWNER || cleanKey === ROLES.SUPER_ADMIN) {
    return { status: 403, body: { error: 'Owner and Super Admin defaults cannot be modified.' } };
  }
  await dbAdapter.run('DELETE FROM role_permissions WHERE role_key = ?', [cleanKey]);
  invalidateRolePermissionsCache(cacheKey);
  await appendSecurityAudit({
    dbAdapter,
    action: 'ROLE_PERMISSIONS_RESET',
    user: actor,
    resourceType: 'role_permissions',
    resourceId: cleanKey,
    result: 'SUCCESS',
    ip
  });
  const actorBase = normalizeRoleKey(actor.baseRoleKey || actor.roleKey || actor.role);
  const roles = await listRolesWithAccess({ dbAdapter, cacheKey });
  return {
    status: 200,
    body: {
      success: true,
      role: roles.find((r) => r.roleKey === cleanKey),
      roles: roles.filter((r) => r.roleKey !== ROLES.SUPER_ADMIN || actorBase === ROLES.SUPER_ADMIN)
    }
  };
}

export async function deleteCustomRole({ dbAdapter, actor, roleKeyParam, cacheKey = null, ip = 'unknown' }) {
  if (!isOwnerOrSuperAdmin(actor)) {
    return { status: 403, body: { error: 'Forbidden: Only Franchise Owner or Super Admin can delete custom roles.' } };
  }
  const cleanKey = sanitizeCustomRoleKey(roleKeyParam);
  if (!cleanKey || BUILTIN_ROLE_META[cleanKey] || normalizeRoleKey(roleKeyParam)) {
    return { status: 403, body: { error: 'Built-in system roles cannot be deleted.' } };
  }
  const assignedRow = await dbAdapter.first('SELECT COUNT(*) AS cnt FROM employees WHERE LOWER(TRIM(roleKey)) = ?', [cleanKey]);
  if (Number((assignedRow && assignedRow.cnt) || 0) > 0) {
    return { status: 409, body: { error: `Cannot delete '${cleanKey}' while ${assignedRow.cnt} employee(s) are assigned to it. Reassign them first.` } };
  }
  const res = await dbAdapter.run('DELETE FROM role_permissions WHERE role_key = ? AND is_system = 0', [cleanKey]);
  const deleted = Number((res && res.meta && res.meta.changes) || (res && res.changes) || 0);
  if (!deleted) {
    return { status: 404, body: { error: 'Custom role not found.' } };
  }
  invalidateRolePermissionsCache(cacheKey);
  await appendSecurityAudit({
    dbAdapter,
    action: 'CUSTOM_ROLE_DELETED',
    user: actor,
    resourceType: 'role_permissions',
    resourceId: cleanKey,
    result: 'SUCCESS',
    ip
  });
  const actorBase = normalizeRoleKey(actor.baseRoleKey || actor.roleKey || actor.role);
  const roles = await listRolesWithAccess({ dbAdapter, cacheKey });
  return {
    status: 200,
    body: {
      success: true,
      roles: roles.filter((r) => r.roleKey !== ROLES.SUPER_ADMIN || actorBase === ROLES.SUPER_ADMIN)
    }
  };
}

export async function assignEmployeeRoleAndBranch({ dbAdapter, actor, targetEmpId, body = {}, cacheKey = null, ip = 'unknown' }) {
  if (!isOwnerOrSuperAdmin(actor)) {
    return { status: 403, body: { error: 'Forbidden: Only Franchise Owner or Super Admin can assign employee roles.' } };
  }
  const cleanEmpId = String(targetEmpId || '').trim();
  if (!cleanEmpId) {
    return { status: 400, body: { error: 'Employee ID is required.' } };
  }

  const targetEmp = await dbAdapter.first('SELECT id, name, role, roleKey, store FROM employees WHERE id = ?', [cleanEmpId]);
  if (!targetEmp) {
    return { status: 404, body: { error: 'Employee not found.' } };
  }

  const requestedRoleRaw = String((body && body.roleKey) || '').trim();
  const normBuiltin = normalizeRoleKey(requestedRoleRaw);
  const roles = await listRolesWithAccess({ dbAdapter, cacheKey });
  const matchedRole = roles.find((r) => r.roleKey === (normBuiltin || requestedRoleRaw.toLowerCase()));
  if (!matchedRole) {
    return { status: 400, body: { error: `Unknown role '${requestedRoleRaw}'.` } };
  }

  const actorNorm = normalizeRoleKey(actor.baseRoleKey || actor.roleKey || actor.role);
  if (String(targetEmp.id) === String(actor.id) && matchedRole.roleKey !== actorNorm) {
    return { status: 403, body: { error: 'Cannot downgrade or alter your own active Owner/Admin account role here.' } };
  }
  if (!canAssignRole(actorNorm, matchedRole.roleKey, { allowCustomRoleKey: true })) {
    return { status: 403, body: { error: 'Forbidden: cannot assign equal or higher administrative privilege role.' } };
  }

  const nextStore = body && typeof body.store === 'string' && body.store.trim()
    ? body.store.trim().slice(0, 60)
    : targetEmp.store;

  await dbAdapter.run(
    'UPDATE employees SET roleKey = ?, role = ?, store = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?',
    [matchedRole.roleKey, matchedRole.displayName, nextStore, cleanEmpId]
  );

  await appendSecurityAudit({
    dbAdapter,
    action: 'EMPLOYEE_ROLE_ASSIGNED',
    user: actor,
    resourceType: 'employee',
    resourceId: cleanEmpId,
    result: 'SUCCESS',
    details: { prevRole: targetEmp.roleKey, newRoleKey: matchedRole.roleKey, displayName: matchedRole.displayName, store: nextStore },
    ip
  });

  const updatedEmp = await dbAdapter.first(
    'SELECT id, name, role, mobile, shiftStart, roleKey, status, store FROM employees WHERE id = ?',
    [cleanEmpId]
  );

  return {
    status: 200,
    body: {
      success: true,
      employee: updatedEmp
    }
  };
}
