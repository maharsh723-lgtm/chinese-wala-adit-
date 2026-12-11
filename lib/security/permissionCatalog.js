// Canonical Panel & Feature Permission Catalog for Dynamic Role Builder
// Zero Node-only imports; shared across Cloudflare Workers, Express SQLite, and POS UI.

export const PANEL_CATALOG = Object.freeze([
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'POS & Floor Operations',
    description: 'Daily KPIs, revenue summary, live shift card, and store health.',
    defaultPerms: ['menu:read']
  },
  {
    id: 'billing',
    label: 'Billing',
    group: 'POS & Floor Operations',
    description: 'Create POS orders, apply coupons, and print customer bills.',
    defaultPerms: ['menu:read', 'order:create', 'order:read']
  },
  {
    id: 'tables',
    label: 'Tables & Bills',
    group: 'POS & Floor Operations',
    description: 'Manage active tables, reservations, QR table codes, and final bills.',
    defaultPerms: ['table:read', 'table:manage', 'order:finalize']
  },
  {
    id: 'kitchen',
    label: 'Kitchen',
    group: 'POS & Floor Operations',
    description: 'Table-based live kitchen display with per-dish Preparing, Complete, Dispatched, and Delivered tracking.',
    defaultPerms: ['table:read', 'kds:read', 'kds:update']
  },
  {
    id: 'live-sales-stream',
    label: 'Live Sales Stream & KDS',
    group: 'POS & Floor Operations',
    description: 'Real-time order stream, kitchen tickets (KDS), and delivery tracking.',
    defaultPerms: ['kds:read', 'order:read']
  },
  {
    id: 'daily-expenses',
    label: 'Daily Expenses',
    group: 'Finance & Accounting',
    description: 'Record and view daily outlet operational expenses.',
    defaultPerms: ['finance:read', 'expense:write']
  },
  {
    id: 'opening-checklist',
    label: 'Opening Checklist',
    group: 'Kitchen & Store Operations',
    description: 'Morning hygiene, equipment checks, and opening sign-off.',
    defaultPerms: ['checklist:write']
  },
  {
    id: 'closing-checklist',
    label: 'Closing Checklist',
    group: 'Kitchen & Store Operations',
    description: 'Night closing verification and sanitation checklist.',
    defaultPerms: ['checklist:write']
  },
  {
    id: 'inventory-overview',
    label: 'Inventory Management',
    group: 'Inventory & Costing',
    description: 'Monitor stock levels, low-stock alerts, and stock adjustments.',
    defaultPerms: ['inventory:read']
  },
  {
    id: 'procurement-module',
    label: 'Smart Procurement',
    group: 'Inventory & Costing',
    description: 'Purchase orders, supplier records, and stock receiving.',
    defaultPerms: ['procurement:read', 'procurement:create', 'procurement:receive']
  },
  {
    id: 'recipe-management',
    label: 'Recipe Costing',
    group: 'Inventory & Costing',
    description: 'Standardized dish ingredient ratios and portion costing.',
    defaultPerms: ['recipe:read']
  },
  {
    id: 'wastage-management',
    label: 'Wastage Control',
    group: 'Inventory & Costing',
    description: 'Log kitchen/expired ingredient wastage.',
    defaultPerms: ['wastage:write']
  },
  {
    id: 'material-reconciliation',
    label: 'Auto Reconciliation',
    group: 'Inventory & Costing',
    description: 'Compare theoretical recipe usage vs physical stock.',
    defaultPerms: ['inventory:read']
  },
  {
    id: 'pl-automation',
    label: 'P&L Automation',
    group: 'Finance & Accounting',
    description: 'End-of-day (EOD) closing ledger and cash reconciliation.',
    defaultPerms: ['finance:read', 'eod:write']
  },
  {
    id: 'monthly-pl-report',
    label: 'Monthly P&L Report',
    group: 'Finance & Accounting',
    description: 'Consolidated monthly Profit & Loss statement and exports.',
    defaultPerms: ['finance:read']
  },
  {
    id: 'branch-wise-pl',
    label: 'Branch-wise P&L',
    group: 'Finance & Accounting',
    description: 'Compare branch performance and financial margins.',
    defaultPerms: ['finance:read']
  },
  {
    id: 'pl-management-dashboard',
    label: 'P&L Dashboard',
    group: 'Finance & Accounting',
    description: 'Executive P&L charts, margins, and cost breakdowns.',
    defaultPerms: ['finance:read']
  },
  {
    id: 'attendance-system',
    label: 'Attendance Tracker',
    group: 'Staff & Guests',
    description: 'Clock in/out shifts, leave requests, and staff roster.',
    defaultPerms: ['staff:self_attendance']
  },
  {
    id: 'reports-portal',
    label: 'Reports & Analytics',
    group: 'Staff & Guests',
    description: 'Sales reports, bill history, and GST/operational exports.',
    defaultPerms: ['order:read', 'finance:read']
  },
  {
    id: 'item-sales-analytics',
    label: 'Item Sales Analytics',
    group: 'Staff & Guests',
    description: 'Dish-level velocity, popularity, and item revenue trends.',
    defaultPerms: ['order:read', 'finance:read']
  },
  {
    id: 'guest-intelligence',
    label: 'Guest Intelligence',
    group: 'Staff & Guests',
    description: 'Customer profiles, visit history, and loyalty insights.',
    defaultPerms: ['customer:read']
  },
  {
    id: 'national-overview',
    label: 'National Overview',
    group: 'Enterprise & Settings',
    description: 'High-level national network metrics.',
    defaultPerms: ['finance:read']
  },
  {
    id: 'area-manager',
    label: 'Area Monitoring',
    group: 'Enterprise & Settings',
    description: 'Multi-outlet regional comparison console.',
    defaultPerms: ['finance:read']
  },
  {
    id: 'sop-management',
    label: 'SOP Management',
    group: 'Enterprise & Settings',
    description: 'Configure and review store standard operating procedures.',
    defaultPerms: ['sop:read']
  },
  {
    id: 'settings-panel',
    label: 'Settings & Menu Editor',
    group: 'Enterprise & Settings',
    description: 'Edit menu items, prices, and store parameters (Permissions remain Owner-only).',
    defaultPerms: ['menu:write']
  }
]);

export const CAPABILITY_CATALOG = Object.freeze([
  { perm: 'order:create', label: 'Create POS Orders & KOTs', group: 'Billing & Orders', risk: 'standard' },
  { perm: 'order:finalize', label: 'Settle Final Table Bills & Payments', group: 'Billing & Orders', risk: 'standard' },
  { perm: 'order:void_delete', label: 'Void / Delete Bills', group: 'Billing & Orders', risk: 'high' },
  { perm: 'order:refund', label: 'Process Customer Refunds', group: 'Billing & Orders', risk: 'high' },
  { perm: 'payment:verify_reject', label: 'Verify or Reject UPI Payments', group: 'Billing & Orders', risk: 'elevated' },
  { perm: 'table:manage', label: 'Create Reservations & Rotate QR Codes', group: 'Floor & Kitchen', risk: 'standard' },
  { perm: 'kds:update', label: 'Update Kitchen Dish Status (Preparing/Complete/Dispatched/Delivered)', group: 'Floor & Kitchen', risk: 'standard' },
  { perm: 'delivery:update', label: 'Update Delivery Order Dispatch Status', group: 'Floor & Kitchen', risk: 'standard' },
  { perm: 'customer:read', label: 'View Masked Guest Profiles', group: 'Customer Data', risk: 'standard' },
  { perm: 'customer:write', label: 'Create / Update Customer Records', group: 'Customer Data', risk: 'standard' },
  { perm: 'customer:pii_full', label: 'View Full Unmasked Customer Phone & Email PII', group: 'Customer Data', risk: 'high' },
  { perm: 'inventory:adjust', label: 'Adjust Stock Levels & Audits', group: 'Inventory & Procurement', risk: 'elevated' },
  { perm: 'wastage:write', label: 'Log Wastage Entries', group: 'Inventory & Procurement', risk: 'standard' },
  { perm: 'wastage:delete', label: 'Delete Wastage Records', group: 'Inventory & Procurement', risk: 'elevated' },
  { perm: 'recipe:write', label: 'Create / Edit Dish Recipes', group: 'Inventory & Procurement', risk: 'elevated' },
  { perm: 'procurement:create', label: 'Raise Purchase Requisitions & POs', group: 'Inventory & Procurement', risk: 'standard' },
  { perm: 'procurement:receive', label: 'Mark Purchase Deliveries Received', group: 'Inventory & Procurement', risk: 'standard' },
  { perm: 'procurement:approve_pay', label: 'Approve & Pay Purchase Orders', group: 'Inventory & Procurement', risk: 'high' },
  { perm: 'supplier:write', label: 'Manage Suppliers', group: 'Inventory & Procurement', risk: 'elevated' },
  { perm: 'expense:write', label: 'Record & Manage Daily Expenses', group: 'Finance & Accounting', risk: 'elevated' },
  { perm: 'eod:write', label: 'Submit EOD Cash Reconciliations', group: 'Finance & Accounting', risk: 'elevated' },
  { perm: 'pl:export', label: 'Export P&L CSV / Excel / PDF Reports', group: 'Finance & Accounting', risk: 'elevated' },
  { perm: 'menu:write', label: 'Add / Edit / Delete Menu Items', group: 'Menu & Operations', risk: 'high' },
  { perm: 'menu:import', label: 'Bulk Import Menu PDF / Excel', group: 'Menu & Operations', risk: 'high' },
  { perm: 'sop:write', label: 'Modify Store SOPs', group: 'Menu & Operations', risk: 'elevated' },
  { perm: 'staff:read', label: 'View All Branch Staff Rosters', group: 'Staff & Audits', risk: 'standard' },
  { perm: 'staff:leave_approve', label: 'Approve / Reject Staff Leave Requests', group: 'Staff & Audits', risk: 'elevated' },
  { perm: 'staff:write', label: 'Add Employees & Toggle Active Status', group: 'Staff & Audits', risk: 'high' },
  { perm: 'staff:reset_password', label: 'Reset Lower-Role Staff Passwords', group: 'Staff & Audits', risk: 'high' },
  { perm: 'audit:read', label: 'View Security & POS Audit Logs', group: 'Staff & Audits', risk: 'elevated' }
]);

export const VALID_PANEL_IDS = new Set(PANEL_CATALOG.map((p) => p.id));
export const ASSIGNABLE_PERMISSIONS = new Set([
  'menu:read',
  'order:read',
  'table:read',
  'kds:read',
  'delivery:read',
  'inventory:read',
  'recipe:read',
  'procurement:read',
  'finance:read',
  'checklist:write',
  'sop:read',
  'training:read',
  'training:self_progress',
  'training:admin_dashboard',
  'training:admin_write',
  'staff:self_attendance',
  ...CAPABILITY_CATALOG.map((c) => c.perm)
]);

export const BUILTIN_ROLE_META = Object.freeze({
  super_admin: {
    displayName: 'Super Admin',
    baseRoleKey: 'super_admin',
    description: 'Full platform & security administration across all branches.',
    isLocked: true,
    defaultPanels: PANEL_CATALOG.filter((p) => p.id !== 'national-overview' && p.id !== 'area-manager' && p.id !== 'sop-management').map((p) => p.id)
  },
  owner: {
    displayName: 'Franchise Owner',
    baseRoleKey: 'owner',
    description: 'Full business, financial, menu, staff, and role permission control.',
    isLocked: true,
    defaultPanels: PANEL_CATALOG.filter((p) => p.id !== 'national-overview' && p.id !== 'area-manager' && p.id !== 'sop-management').map((p) => p.id)
  },
  manager: {
    displayName: 'Branch Manager',
    baseRoleKey: 'manager',
    description: 'Full branch floor, POS, Kitchen, inventory, expenses, and staff oversight.',
    isLocked: false,
    defaultPanels: [
      'dashboard', 'billing', 'tables', 'kitchen', 'live-sales-stream', 'daily-expenses',
      'opening-checklist', 'closing-checklist', 'inventory-overview', 'procurement-module',
      'recipe-management', 'wastage-management', 'material-reconciliation', 'pl-automation',
      'monthly-pl-report', 'pl-management-dashboard', 'attendance-system', 'reports-portal',
      'item-sales-analytics', 'guest-intelligence'
    ]
  },
  cashier: {
    displayName: 'Cashier',
    baseRoleKey: 'cashier',
    description: 'Counter POS billing, table orders, kitchen status view, checklists, and personal attendance.',
    isLocked: false,
    defaultPanels: ['dashboard', 'billing', 'tables', 'kitchen', 'live-sales-stream', 'opening-checklist', 'closing-checklist', 'attendance-system']
  },
  kitchen_staff: {
    displayName: 'Kitchen Staff',
    baseRoleKey: 'kitchen_staff',
    description: 'Dedicated Kitchen panel only — live table orders and per-dish preparation tracking.',
    isLocked: false,
    defaultPanels: ['kitchen']
  },
  inventory_manager: {
    displayName: 'Inventory Manager',
    baseRoleKey: 'inventory_manager',
    description: 'Stock management, procurement, recipes, wastage, and reconciliation.',
    isLocked: false,
    defaultPanels: ['dashboard', 'inventory-overview', 'procurement-module', 'recipe-management', 'wastage-management', 'material-reconciliation', 'opening-checklist', 'closing-checklist', 'attendance-system']
  },
  accountant: {
    displayName: 'Accountant',
    baseRoleKey: 'accountant',
    description: 'Expenses, EOD cash reconciliation, P&L statements, and sales analytics.',
    isLocked: false,
    defaultPanels: ['dashboard', 'daily-expenses', 'pl-automation', 'monthly-pl-report', 'branch-wise-pl', 'pl-management-dashboard', 'reports-portal', 'item-sales-analytics', 'attendance-system']
  },
  delivery_staff: {
    displayName: 'Delivery Staff',
    baseRoleKey: 'delivery_staff',
    description: 'Assigned dispatch orders and personal shift attendance.',
    isLocked: false,
    defaultPanels: ['dashboard', 'live-sales-stream', 'attendance-system']
  },
  auditor: {
    displayName: 'Auditor',
    baseRoleKey: 'auditor',
    description: 'Read-only access to reports, analytics, P&L, and audit views.',
    isLocked: false,
    defaultPanels: ['dashboard', 'reports-portal', 'item-sales-analytics', 'monthly-pl-report', 'pl-management-dashboard', 'inventory-overview', 'attendance-system']
  }
});

export function sanitizeCustomRoleKey(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(cleaned)) return null;
  return cleaned;
}
