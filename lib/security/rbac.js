// Shared zero-trust 9-role RBAC policy and branch isolation module
// Compatible with both Cloudflare Workers ESM and Node 24 require()

export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  OWNER: 'owner',
  MANAGER: 'manager',
  CASHIER: 'cashier',
  KITCHEN_STAFF: 'kitchen_staff',
  INVENTORY_MANAGER: 'inventory_manager',
  ACCOUNTANT: 'accountant',
  DELIVERY_STAFF: 'delivery_staff',
  AUDITOR: 'auditor'
});

export const MFA_REQUIRED_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.OWNER,
  ROLES.MANAGER,
  ROLES.ACCOUNTANT,
  ROLES.AUDITOR
]);

export const ORG_WIDE_ELIGIBLE_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.OWNER,
  ROLES.ACCOUNTANT,
  ROLES.AUDITOR
]);

export const PERMISSIONS = Object.freeze({
  SYSTEM_ADMIN: 'system:admin',
  STAFF_READ: 'staff:read',
  STAFF_WRITE: 'staff:write',
  STAFF_RESET_PASSWORD: 'staff:reset_password',
  STAFF_SELF_ATTENDANCE: 'staff:self_attendance',
  STAFF_LEAVE_APPROVE: 'staff:leave_approve',
  MENU_READ: 'menu:read',
  MENU_WRITE: 'menu:write',
  MENU_IMPORT: 'menu:import',
  ORDER_CREATE: 'order:create',
  ORDER_READ: 'order:read',
  ORDER_FINALIZE: 'order:finalize',
  ORDER_VOID_DELETE: 'order:void_delete',
  ORDER_REFUND: 'order:refund',
  PAYMENT_VERIFY_REJECT: 'payment:verify_reject',
  TABLE_READ: 'table:read',
  TABLE_MANAGE: 'table:manage',
  KDS_READ: 'kds:read',
  KDS_UPDATE: 'kds:update',
  DELIVERY_READ: 'delivery:read',
  DELIVERY_UPDATE: 'delivery:update',
  DELIVERY_SIMULATE: 'delivery:simulate',
  CUSTOMER_READ: 'customer:read',
  CUSTOMER_WRITE: 'customer:write',
  CUSTOMER_PII_FULL: 'customer:pii_full',
  INVENTORY_READ: 'inventory:read',
  INVENTORY_ADJUST: 'inventory:adjust',
  INVENTORY_CLEAR: 'inventory:clear',
  WASTAGE_WRITE: 'wastage:write',
  WASTAGE_DELETE: 'wastage:delete',
  RECIPE_READ: 'recipe:read',
  RECIPE_WRITE: 'recipe:write',
  RECIPE_CLEAR: 'recipe:clear',
  PROCUREMENT_READ: 'procurement:read',
  PROCUREMENT_CREATE: 'procurement:create',
  PROCUREMENT_APPROVE_PAY: 'procurement:approve_pay',
  PROCUREMENT_RECEIVE: 'procurement:receive',
  SUPPLIER_WRITE: 'supplier:write',
  FINANCE_READ: 'finance:read',
  EXPENSE_WRITE: 'expense:write',
  PL_EXPORT: 'pl:export',
  PL_CLEAR: 'pl:clear',
  ORDERS_CLEAR: 'orders:clear',
  ITEM_SALES_CLEAR: 'item_sales:clear',
  CHECKLIST_WRITE: 'checklist:write',
  EOD_WRITE: 'eod:write',
  SOP_READ: 'sop:read',
  SOP_WRITE: 'sop:write',
  TRAINING_READ: 'training:read',
  TRAINING_SELF_PROGRESS: 'training:self_progress',
  TRAINING_ADMIN_WRITE: 'training:admin_write',
  TRAINING_ADMIN_DASHBOARD: 'training:admin_dashboard',
  AUDIT_READ: 'audit:read',
  INCIDENT_MANAGE: 'incident:manage'
});

export const STEP_UP_PERMISSIONS = new Set([
  PERMISSIONS.SYSTEM_ADMIN,
  PERMISSIONS.STAFF_WRITE,
  PERMISSIONS.STAFF_RESET_PASSWORD,
  PERMISSIONS.MENU_WRITE,
  PERMISSIONS.MENU_IMPORT,
  PERMISSIONS.ORDER_VOID_DELETE,
  PERMISSIONS.ORDER_REFUND,
  PERMISSIONS.INVENTORY_CLEAR,
  PERMISSIONS.RECIPE_CLEAR,
  PERMISSIONS.PL_CLEAR,
  PERMISSIONS.ORDERS_CLEAR,
  PERMISSIONS.ITEM_SALES_CLEAR,
  PERMISSIONS.PROCUREMENT_APPROVE_PAY,
  PERMISSIONS.INCIDENT_MANAGE
]);

const ALL_PERMS = Object.values(PERMISSIONS);

export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.SUPER_ADMIN]: new Set(ALL_PERMS),

  [ROLES.OWNER]: new Set(
    ALL_PERMS.filter((p) => p !== PERMISSIONS.SYSTEM_ADMIN)
  ),

  [ROLES.MANAGER]: new Set([
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.STAFF_LEAVE_APPROVE,
    PERMISSIONS.MENU_READ,
    PERMISSIONS.ORDER_CREATE,
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.ORDER_FINALIZE,
    PERMISSIONS.ORDER_VOID_DELETE,
    PERMISSIONS.ORDER_REFUND,
    PERMISSIONS.PAYMENT_VERIFY_REJECT,
    PERMISSIONS.TABLE_READ,
    PERMISSIONS.TABLE_MANAGE,
    PERMISSIONS.KDS_READ,
    PERMISSIONS.KDS_UPDATE,
    PERMISSIONS.DELIVERY_READ,
    PERMISSIONS.DELIVERY_UPDATE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_WRITE,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.WASTAGE_WRITE,
    PERMISSIONS.RECIPE_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.PROCUREMENT_CREATE,
    PERMISSIONS.PROCUREMENT_RECEIVE,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.EXPENSE_WRITE,
    PERMISSIONS.CHECKLIST_WRITE,
    PERMISSIONS.EOD_WRITE,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.SOP_WRITE,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS,
    PERMISSIONS.TRAINING_ADMIN_DASHBOARD
  ]),

  [ROLES.CASHIER]: new Set([
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.MENU_READ,
    PERMISSIONS.ORDER_CREATE,
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.ORDER_FINALIZE,
    PERMISSIONS.TABLE_READ,
    PERMISSIONS.TABLE_MANAGE,
    PERMISSIONS.KDS_READ,
    PERMISSIONS.DELIVERY_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_WRITE,
    PERMISSIONS.CHECKLIST_WRITE,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS
  ]),

  [ROLES.KITCHEN_STAFF]: new Set([
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.MENU_READ,
    PERMISSIONS.KDS_READ,
    PERMISSIONS.KDS_UPDATE,
    PERMISSIONS.DELIVERY_READ,
    PERMISSIONS.WASTAGE_WRITE,
    PERMISSIONS.RECIPE_READ,
    PERMISSIONS.CHECKLIST_WRITE,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS
  ]),

  [ROLES.INVENTORY_MANAGER]: new Set([
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.MENU_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.WASTAGE_WRITE,
    PERMISSIONS.WASTAGE_DELETE,
    PERMISSIONS.RECIPE_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.PROCUREMENT_CREATE,
    PERMISSIONS.PROCUREMENT_RECEIVE,
    PERMISSIONS.SUPPLIER_WRITE,
    PERMISSIONS.CHECKLIST_WRITE,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS
  ]),

  [ROLES.ACCOUNTANT]: new Set([
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.PAYMENT_VERIFY_REJECT,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.EXPENSE_WRITE,
    PERMISSIONS.PL_EXPORT,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.RECIPE_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.EOD_WRITE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS
  ]),

  [ROLES.DELIVERY_STAFF]: new Set([
    PERMISSIONS.STAFF_SELF_ATTENDANCE,
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.DELIVERY_READ,
    PERMISSIONS.DELIVERY_UPDATE,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_SELF_PROGRESS
  ]),

  [ROLES.AUDITOR]: new Set([
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.MENU_READ,
    PERMISSIONS.ORDER_READ,
    PERMISSIONS.TABLE_READ,
    PERMISSIONS.KDS_READ,
    PERMISSIONS.DELIVERY_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.RECIPE_READ,
    PERMISSIONS.PROCUREMENT_READ,
    PERMISSIONS.FINANCE_READ,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.SOP_READ,
    PERMISSIONS.TRAINING_READ,
    PERMISSIONS.TRAINING_ADMIN_DASHBOARD
  ])
});

const ROLE_ALIAS_MAP = new Map([
  ['super_admin', ROLES.SUPER_ADMIN],
  ['superadmin', ROLES.SUPER_ADMIN],
  ['super admin', ROLES.SUPER_ADMIN],
  ['admin', ROLES.SUPER_ADMIN],
  ['owner', ROLES.OWNER],
  ['franchise owner', ROLES.OWNER],
  ['manager', ROLES.MANAGER],
  ['branch manager', ROLES.MANAGER],
  ['sm', ROLES.MANAGER],
  ['bm', ROLES.MANAGER],
  ['cashier', ROLES.CASHIER],
  ['staff', ROLES.CASHIER],
  ['crew', ROLES.CASHIER],
  ['crew member', ROLES.CASHIER],
  ['kitchen_staff', ROLES.KITCHEN_STAFF],
  ['kitchen staff', ROLES.KITCHEN_STAFF],
  ['kitchen', ROLES.KITCHEN_STAFF],
  ['inventory_manager', ROLES.INVENTORY_MANAGER],
  ['inventory manager', ROLES.INVENTORY_MANAGER],
  ['accountant', ROLES.ACCOUNTANT],
  ['delivery_staff', ROLES.DELIVERY_STAFF],
  ['delivery staff', ROLES.DELIVERY_STAFF],
  ['delivery', ROLES.DELIVERY_STAFF],
  ['auditor', ROLES.AUDITOR]
]);

export function normalizeRoleKey(rawRole) {
  if (!rawRole || typeof rawRole !== 'string') return null;
  const key = rawRole.trim().toLowerCase().replace(/\s+/g, ' ');
  return ROLE_ALIAS_MAP.get(key) || null;
}

export function getPermissionsForRole(roleKey) {
  const normalized = normalizeRoleKey(roleKey);
  if (!normalized) return new Set();
  return ROLE_PERMISSIONS[normalized] || new Set();
}

export function hasPermission(user, permission) {
  if (!user || !permission) return false;
  if (user.effectivePermissions instanceof Set) {
    return user.effectivePermissions.has(permission);
  }
  if (Array.isArray(user.effectivePermissions)) {
    return user.effectivePermissions.includes(permission);
  }
  const normalized = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
  if (!normalized) return false;
  const perms = ROLE_PERMISSIONS[normalized];
  return Boolean(perms && perms.has(permission));
}

export function resolveAuthorizedBranch(user, requestedStore = null) {
  if (!user) return { allowed: false, store: null, reason: 'Unauthenticated user' };
  const roleKey = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
  if (!roleKey) return { allowed: false, store: null, reason: 'Invalid role' };

  const userStore = String(user.store || '').trim();
  const explicitList = Array.isArray(user.authorizedStores)
    ? user.authorizedStores.map((s) => String(s).trim()).filter(Boolean)
    : (userStore && userStore !== 'All' ? [userStore] : []);

  const canReadAll = ORG_WIDE_ELIGIBLE_ROLES.has(roleKey) && userStore === 'All';

  if (!requestedStore || String(requestedStore).trim() === '') {
    if (canReadAll) return { allowed: true, store: 'All' };
    if (explicitList.length > 0) return { allowed: true, store: explicitList[0] };
    return { allowed: false, store: null, reason: 'No authorized branch assigned to account' };
  }

  const reqClean = String(requestedStore).trim();
  if (reqClean === 'All') {
    if (canReadAll) return { allowed: true, store: 'All' };
    return { allowed: false, store: null, reason: 'Cross-branch All scope denied for role' };
  }

  if (canReadAll) {
    return { allowed: true, store: reqClean };
  }

  const matched = explicitList.find((s) => s.toLowerCase() === reqClean.toLowerCase());
  if (!matched) {
    return { allowed: false, store: null, reason: `Cross-branch access denied for store: ${reqClean}` };
  }
  return { allowed: true, store: matched };
}

export function authorize(user, permission, { requestedStore = null, requireMfa = false, requireStepUp = false } = {}) {
  if (!user || !user.id) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  const baseRoleKey = normalizeRoleKey(user.baseRoleKey || user.roleKey || user.role);
  const customRoleKey = (user.effectivePermissions && user.roleKey) ? String(user.roleKey).trim() : null;
  const roleKey = baseRoleKey || customRoleKey;
  if (!baseRoleKey) {
    return { ok: false, status: 403, error: 'Invalid or unassigned security role.' };
  }
  if (!hasPermission(user, permission)) {
    return { ok: false, status: 403, error: `Forbidden: role ${customRoleKey || roleKey} lacks permission ${permission}.` };
  }
  if ((requireMfa || MFA_REQUIRED_ROLES.has(baseRoleKey)) && user.mfaRequired && !user.mfaVerified) {
    return { ok: false, status: 403, error: 'MFA verification required for privileged session.' };
  }
  if ((requireStepUp || STEP_UP_PERMISSIONS.has(permission)) && user.enforceStepUp && !user.stepUpVerified) {
    return { ok: false, status: 403, error: 'Recent step-up re-authentication required for this operation.' };
  }
  const branchCheck = resolveAuthorizedBranch(user, requestedStore);
  if (!branchCheck.allowed) {
    return { ok: false, status: 403, error: branchCheck.reason };
  }
  return {
    ok: true,
    status: 200,
    roleKey: customRoleKey || baseRoleKey,
    baseRoleKey,
    store: branchCheck.store
  };
}

export function canAssignRole(actorRoleKey, targetRoleKey, { allowCustomRoleKey = false } = {}) {
  const actor = normalizeRoleKey(actorRoleKey);
  if (!actor) return false;
  const target = normalizeRoleKey(targetRoleKey);
  if (target) {
    if (actor === ROLES.SUPER_ADMIN) return true;
    if (actor === ROLES.OWNER) {
      return target !== ROLES.SUPER_ADMIN && target !== ROLES.OWNER;
    }
    return false;
  }
  if (allowCustomRoleKey && (actor === ROLES.SUPER_ADMIN || actor === ROLES.OWNER)) {
    const clean = String(targetRoleKey || '').trim().toLowerCase();
    return /^[a-z][a-z0-9_]{1,39}$/.test(clean) && clean !== 'owner' && clean !== 'super_admin';
  }
  return false;
}
