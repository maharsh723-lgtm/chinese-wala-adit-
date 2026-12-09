import { authenticateCfRequest, createD1DbAdapter } from './cfAuth.js';
import { handleOpsRoutes } from './cfD1Ops.js';
import { handlePosRoutes } from './cfD1Pos.js';
import {
  buildPLCsvReport,
  buildPLExcelHtml,
  buildPLPdfBuffer,
  computePLReportDataD1,
  getProcurementDashboardD1,
  getProcurementReportsD1
} from './cfD1Reports.js';
import { dbBatch, logStructured, parseIncomingRequestBody, parseRequestUrl, sendJson, sendText } from './cfHelpers.js';
import { getPublicQrOrderStatus, placePublicQrOrder, resolvePublicQrMenu } from './qrService.js';
import {
  assignEmployeeRoleAndBranch,
  deleteCustomRole,
  getPermissionMatrixForAdmin,
  listRolesWithAccess,
  resetRoleToDefault,
  upsertRolePermissions
} from './rolePermissionsService.js';
import { hashPasswordPbkdf2, isSecureRequest, verifyPasswordWebDetailed } from './security/cryptoWeb.js';
import {
  getSecurityHeaders,
  isSuspiciousProbePath,
  sanitizeEmployeePublicProfile,
  validateCsrfRequest,
  verifyAggregatorWebhookRequest,
  verifyTelegramWebhookRequest
} from './security/containment.js';
import { PERMISSIONS, authorize, getPermissionsForRole } from './security/rbac.js';
import {
  appendSecurityAudit,
  bootstrapInitialOwner,
  changeUserPassword,
  checkApiRateLimit,
  enrollTotpMfa,
  isMfaPendingAllowedRoute,
  loginWithPassword,
  logoutAuthSession,
  recordScannerProbeAbuse,
  refreshAuthSession,
  verifyAndActivateTotpMfa,
  verifyStepUpTotp
} from './security/sessionEngine.js';

function applyResponseSecurityHeaders(res, isHttps) {
  const secHeaders = getSecurityHeaders({ isHttps, isApi: true });
  for (const [k, v] of Object.entries(secHeaders)) {
    res.setHeader(k, v);
  }
}

export async function handleCloudflareApiRequest(req, res, cfEnv) {
  const startMs = Date.now();
  const db = cfEnv && cfEnv.DB;
  if (!db) {
    return sendJson(res, 500, { error: 'Cloudflare D1 binding (env.DB) is not configured.' });
  }

  const isHttps = isSecureRequest(req);
  applyResponseSecurityHeaders(res, isHttps);

  const method = String(req.method || 'GET').toUpperCase();
  const { pathname, query } = parseRequestUrl(req);
  const respondJson = (status, data, extraHeaders = {}) => {
    const merged = { ...getSecurityHeaders({ isHttps, isApi: true }), ...extraHeaders };
    return sendJson(res, status, data, merged);
  };
  const respondText = (status, content, contentType, extraHeaders = {}) => {
    const merged = { ...getSecurityHeaders({ isHttps, isApi: true }), ...extraHeaders };
    return sendText(res, status, content, contentType, merged);
  };
  const respondPdf = (filename, buf) => {
    res.statusCode = 200;
    applyResponseSecurityHeaders(res, isHttps);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${String(filename).replace(/[^A-Za-z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.end(buf);
  };

  try {
    const { body, file, rawBody } = await parseIncomingRequestBody(req);
    const headers = req.headers || {};
    const dbAdapter = createD1DbAdapter(db);
    const clientIp = String(headers['cf-connecting-ip'] || headers['x-real-ip'] || 'cloudflare-edge');

    if (isSuspiciousProbePath(pathname)) {
      await recordScannerProbeAbuse({ dbAdapter, ip: clientIp, pathname });
      return respondJson(403, { error: 'Access denied.' });
    }

    const rateBucket = pathname.startsWith('/api/auth/')
      ? { name: 'cf_auth', max: 40 }
      : pathname === '/api/public/qr/orders'
          ? { name: 'cf_qr_order', max: 10 }
          : pathname.startsWith('/api/public/qr/orders/')
              ? { name: 'cf_qr_status', max: 30 }
              : pathname.startsWith('/api/public/qr/')
                  ? { name: 'cf_qr_menu', max: 60 }
                  : (pathname.startsWith('/api/export/') || pathname.endsWith('/pdf'))
                      ? { name: 'cf_export', max: 30 }
                      : pathname.startsWith('/api/pos/customers')
                          ? { name: 'cf_customers', max: 60 }
                          : { name: 'cf_api', max: 240 };

    const rateCheck = await checkApiRateLimit({
      dbAdapter,
      ip: clientIp,
      bucket: rateBucket.name,
      maxRequests: rateBucket.max,
      windowMs: 60000,
      fastRead: rateBucket.name === 'cf_qr_menu'
    });
    if (!rateCheck.allowed) {
      return respondJson(
        429,
        { error: 'Too many requests. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
    }

    const cfAllowedOrigins = new Set(
      [
        'https://chinese-wala-adit.evania-digital.workers.dev',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
        ...(cfEnv && cfEnv.ALLOWED_ORIGINS ? String(cfEnv.ALLOWED_ORIGINS).split(',').map((s) => s.trim()) : [])
      ].filter(Boolean)
    );
    const csrfCheck = validateCsrfRequest({ method, pathname, headers, allowedOrigins: cfAllowedOrigins });
    if (!csrfCheck.ok) {
      await appendSecurityAudit({
        dbAdapter,
        action: 'CSRF_BLOCKED',
        resourceType: 'api',
        resourceId: pathname,
        result: 'DENY',
        details: { method, reason: csrfCheck.error },
        ip: clientIp
      });
      return respondJson(csrfCheck.status || 403, { error: csrfCheck.error });
    }

    // === PUBLIC ALLOWLIST (Strictly Limited, Non-Secret / Own-Auth Endpoints) ===
    if (pathname === '/api/config' && method === 'GET') {
      return respondJson(200, {
        supplierPhone: (cfEnv && cfEnv.SUPPLIER_PHONE) || '+91 99786 73137',
        supplierEmail: (cfEnv && cfEnv.SUPPLIER_EMAIL) || 'supplies@chinesewala.com',
        supplierName: (cfEnv && cfEnv.SUPPLIER_NAME) || 'GM Supplies',
        realtimeSocket: false,
        authRequired: Boolean(cfEnv && cfEnv.ENFORCE_LOGIN === 'true')
      });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const loginRes = await loginWithPassword({
        body,
        headers,
        ip: clientIp,
        trustForwardedIp: true,
        dbAdapter,
        cfEnv,
        hashPasswordFn: hashPasswordPbkdf2,
        verifyPasswordFn: verifyPasswordWebDetailed,
        isHttps
      });
      return respondJson(loginRes.status, loginRes.body, loginRes.headers || {});
    }

    if (pathname === '/api/auth/refresh' && method === 'POST') {
      const refRes = await refreshAuthSession({
        req,
        body,
        headers,
        ip: clientIp,
        trustForwardedIp: true,
        dbAdapter,
        cfEnv,
        isHttps
      });
      return respondJson(refRes.status, refRes.body, refRes.headers || {});
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const outRes = await logoutAuthSession({ req, dbAdapter, cfEnv, isHttps });
      return respondJson(outRes.status, outRes.body, outRes.headers || {});
    }

    if (pathname === '/api/auth/bootstrap' && method === 'POST') {
      const bootRes = await bootstrapInitialOwner({
        body,
        headers,
        ip: clientIp,
        dbAdapter,
        cfEnv,
        hashPasswordFn: hashPasswordPbkdf2
      });
      return respondJson(bootRes.status, bootRes.body, bootRes.headers || {});
    }

    // Fail-closed Webhook Endpoints (require cryptographic secret/HMAC verification)
    if (pathname === '/api/telegram/webhook' && method === 'POST') {
      const tgVerify = await verifyTelegramWebhookRequest(headers, cfEnv && cfEnv.TELEGRAM_WEBHOOK_SECRET);
      if (!tgVerify.ok) {
        await appendSecurityAudit({
          dbAdapter,
          action: 'WEBHOOK_REJECTED',
          resourceType: 'telegram_webhook',
          result: 'DENY',
          details: { reason: tgVerify.error },
          ip: clientIp
        });
        return respondJson(tgVerify.status, { error: tgVerify.error });
      }
      return respondJson(200, { ok: true });
    }

    if (pathname === '/api/webhooks/swiggy/order' && method === 'POST') {
      const swVerify = await verifyAggregatorWebhookRequest({
        headers,
        rawBody,
        secret: cfEnv && cfEnv.SWIGGY_WEBHOOK_SECRET,
        provider: 'swiggy',
        dbAdapter
      });
      if (!swVerify.ok) {
        await appendSecurityAudit({
          dbAdapter,
          action: 'WEBHOOK_REJECTED',
          resourceType: 'swiggy_webhook',
          result: 'DENY',
          details: { reason: swVerify.error },
          ip: clientIp
        });
        return respondJson(swVerify.status, { error: swVerify.error });
      }
      return respondJson(501, { error: 'Swiggy webhook processing is disabled on edge endpoint unless explicitly configured.' });
    }

    if (pathname === '/api/webhooks/zomato/order' && method === 'POST') {
      const zoVerify = await verifyAggregatorWebhookRequest({
        headers,
        rawBody,
        secret: cfEnv && cfEnv.ZOMATO_WEBHOOK_SECRET,
        provider: 'zomato',
        dbAdapter
      });
      if (!zoVerify.ok) {
        await appendSecurityAudit({
          dbAdapter,
          action: 'WEBHOOK_REJECTED',
          resourceType: 'zomato_webhook',
          result: 'DENY',
          details: { reason: zoVerify.error },
          ip: clientIp
        });
        return respondJson(zoVerify.status, { error: zoVerify.error });
      }
      return respondJson(501, { error: 'Zomato webhook processing is disabled on edge endpoint unless explicitly configured.' });
    }

    // === PUBLIC TABLE QR MENU & SELF-ORDERING ROUTES (Strictly Token-Scoped, Server-Authoritative Pricing) ===
    const qrExtraHeaders = { 'Referrer-Policy': 'no-referrer' };
    if (pathname === '/api/public/qr/menu' && method === 'GET') {
      const qrRes = await resolvePublicQrMenu({
        dbAdapter,
        rawToken: (query && (query.t || query.token)) || '',
        clientIp,
        catalogCacheKey: db
      });
      return respondJson(qrRes.status, qrRes.body, qrExtraHeaders);
    }

    if (pathname === '/api/public/qr/orders' && method === 'POST') {
      const rawBytes = rawBody ? new TextEncoder().encode(rawBody).length : 0;
      if (rawBytes > 32768) {
        return respondJson(413, { error: 'QR order payload too large (max 32 KB).' }, qrExtraHeaders);
      }
      const qrOrderRes = await placePublicQrOrder({
        dbAdapter,
        batchFn: (stmts) => dbBatch(db, stmts),
        headers,
        body,
        clientIp,
        rawBodyLength: rawBytes
      });
      return respondJson(qrOrderRes.status, qrOrderRes.body, qrExtraHeaders);
    }

    const qrOrderMatch = pathname.match(/^\/api\/public\/qr\/orders\/([^/]+)$/);
    if (qrOrderMatch && method === 'GET') {
      const qrStatusRes = await getPublicQrOrderStatus({
        dbAdapter,
        rawToken: (query && (query.t || query.token)) || '',
        orderId: decodeURIComponent(qrOrderMatch[1]),
        orderViewToken: (query && query.ot) || headers['x-qr-order-token'] || '',
        clientIp
      });
      return respondJson(qrStatusRes.status, qrStatusRes.body, qrExtraHeaders);
    }

    // === MANDATORY FAIL-CLOSED AUTHENTICATION GATE FOR ALL REMAINING /api/* ROUTES ===
    const authRes = await authenticateCfRequest(req, cfEnv, {
      allowMfaPending: isMfaPendingAllowedRoute(pathname)
    });
    if (!authRes.ok || !authRes.user) {
      return respondJson(authRes.status || 401, {
        error: authRes.error || 'Authentication required.',
        ...(authRes.code ? { code: authRes.code } : {}),
        ...(authRes.mfaEnrollmentRequired !== undefined ? { mfaEnrollmentRequired: authRes.mfaEnrollmentRequired } : {})
      });
    }
    const user = authRes.user;

    // Authenticated self-service identity, MFA & password routes
    if (pathname === '/api/auth/me' && method === 'GET') {
      const effectivePerms = Array.isArray(user.effectivePermissions)
        ? user.effectivePermissions
        : Array.from(getPermissionsForRole(user.normalizedRole || user.roleKey));
      const baseRole = user.baseRoleKey || user.normalizedRole || 'cashier';
      const canPreviewRoles = Boolean(user.directNoLogin || baseRole === 'owner' || baseRole === 'super_admin');
      const rolesCatalog = canPreviewRoles
        ? await listRolesWithAccess({ dbAdapter, cacheKey: db })
        : [];
      return respondJson(200, {
        user: sanitizeEmployeePublicProfile(user),
        permissions: effectivePerms,
        allowedPanels: Array.isArray(user.allowedPanels) ? user.allowedPanels : ['dashboard'],
        ...(canPreviewRoles ? { rolesCatalog } : {})
      });
    }

    // === OWNER ROLE & FEATURE PERMISSIONS MANAGEMENT ===
    if (pathname === '/api/permissions/matrix' && method === 'GET') {
      const permRes = await getPermissionMatrixForAdmin({ dbAdapter, user, cacheKey: db });
      return respondJson(permRes.status, permRes.body);
    }

    if (pathname === '/api/permissions/roles' && method === 'POST') {
      const createRes = await upsertRolePermissions({
        dbAdapter,
        actor: user,
        body: body || {},
        isCreate: true,
        cacheKey: db,
        ip: clientIp
      });
      return respondJson(createRes.status, createRes.body);
    }

    const roleResetMatch = pathname.match(/^\/api\/permissions\/roles\/([^/]+)\/reset$/);
    if (roleResetMatch && method === 'POST') {
      const resetRes = await resetRoleToDefault({
        dbAdapter,
        actor: user,
        roleKeyParam: decodeURIComponent(roleResetMatch[1]),
        cacheKey: db,
        ip: clientIp
      });
      return respondJson(resetRes.status, resetRes.body);
    }

    const roleItemMatch = pathname.match(/^\/api\/permissions\/roles\/([^/]+)$/);
    if (roleItemMatch && method === 'PUT') {
      const updRes = await upsertRolePermissions({
        dbAdapter,
        actor: user,
        roleKeyParam: decodeURIComponent(roleItemMatch[1]),
        body: body || {},
        isCreate: false,
        cacheKey: db,
        ip: clientIp
      });
      return respondJson(updRes.status, updRes.body);
    }
    if (roleItemMatch && method === 'DELETE') {
      const delRes = await deleteCustomRole({
        dbAdapter,
        actor: user,
        roleKeyParam: decodeURIComponent(roleItemMatch[1]),
        cacheKey: db,
        ip: clientIp
      });
      return respondJson(delRes.status, delRes.body);
    }

    const empRoleAssignMatch = pathname.match(/^\/api\/employees\/([^/]+)\/role$/);
    if (empRoleAssignMatch && method === 'PUT') {
      const assignRes = await assignEmployeeRoleAndBranch({
        dbAdapter,
        actor: user,
        targetEmpId: decodeURIComponent(empRoleAssignMatch[1]),
        body: body || {},
        cacheKey: db,
        ip: clientIp
      });
      return respondJson(assignRes.status, assignRes.body);
    }

    if (pathname === '/api/auth/mfa/enroll' && method === 'POST') {
      const enrollRes = await enrollTotpMfa({ user, dbAdapter, cfEnv });
      return respondJson(enrollRes.status, enrollRes.body, enrollRes.headers || {});
    }

    if (pathname === '/api/auth/mfa/verify' && method === 'POST') {
      const verRes = await verifyAndActivateTotpMfa({
        user,
        code: body && body.code,
        dbAdapter,
        cfEnv,
        ip: clientIp,
        isHttps: isSecureRequest(req)
      });
      return respondJson(verRes.status, verRes.body, verRes.headers || {});
    }

    if (pathname === '/api/auth/step-up' && method === 'POST') {
      const stepRes = await verifyStepUpTotp({
        user,
        code: body && body.code,
        recoveryCode: body && body.recoveryCode,
        dbAdapter,
        cfEnv,
        ip: clientIp
      });
      return respondJson(stepRes.status, stepRes.body, stepRes.headers || {});
    }

    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const pwRes = await changeUserPassword({
        user,
        currentPassword: body && body.currentPassword,
        newPassword: body && body.newPassword,
        dbAdapter,
        hashPasswordFn: hashPasswordPbkdf2,
        verifyPasswordFn: verifyPasswordWebDetailed,
        ip: clientIp
      });
      return respondJson(pwRes.status, pwRes.body, pwRes.headers || {});
    }

    // Reporting & Dashboard endpoints (RBAC + branch-isolated)
    if (pathname === '/api/pl/live-summary' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.FINANCE_READ, { requestedStore: query.branch || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      const data = await computePLReportDataD1(db, user, query, auth.store);
      return respondJson(200, data);
    }

    if (pathname === '/api/export/csv' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.PL_EXPORT, { requestedStore: query.branch || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      const data = await computePLReportDataD1(db, user, query, auth.store);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const csv = buildPLCsvReport(data);
      return respondText(200, csv, 'text/csv; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.csv"`
      });
    }

    if (pathname === '/api/export/excel' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.PL_EXPORT, { requestedStore: query.branch || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      const data = await computePLReportDataD1(db, user, query, auth.store);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const html = buildPLExcelHtml(data);
      return respondText(200, html, 'application/vnd.ms-excel; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.xls"`
      });
    }

    if (pathname === '/api/export/pdf' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.PL_EXPORT, { requestedStore: query.branch || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      const data = await computePLReportDataD1(db, user, query, auth.store);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const pdfBuf = buildPLPdfBuffer(data);
      return respondPdf(`${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.pdf`, pdfBuf);
    }

    if (pathname === '/api/procurement/dashboard' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.PROCUREMENT_READ, { requestedStore: query.store || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      return respondJson(200, await getProcurementDashboardD1(db, auth.store === 'All' ? 'ADIT CAMPUS' : auth.store));
    }

    if (pathname === '/api/procurement/reports' && method === 'GET') {
      const auth = authorize(user, PERMISSIONS.PROCUREMENT_READ, { requestedStore: query.store || null });
      if (!auth.ok) return respondJson(auth.status, { error: auth.error });
      return respondJson(200, await getProcurementReportsD1(db, auth.store === 'All' ? 'ADIT CAMPUS' : auth.store));
    }

    const ctx = {
      db,
      dbAdapter,
      cfEnv,
      method,
      pathname,
      query,
      body,
      file,
      rawBody,
      headers,
      user,
      clientIp,
      sendJson: respondJson,
      sendText: respondText,
      sendPdf: respondPdf
    };

    const handledOps = await handleOpsRoutes(ctx);
    if (handledOps !== false) {
      logStructured('info', 'cf_api_request', { method, pathname, userId: user.id, durationMs: Date.now() - startMs });
      return handledOps;
    }

    const handledPos = await handlePosRoutes(ctx);
    if (handledPos !== false) {
      logStructured('info', 'cf_api_request', { method, pathname, userId: user.id, durationMs: Date.now() - startMs });
      return handledPos;
    }

    logStructured('warn', 'cf_api_not_found', { method, pathname, durationMs: Date.now() - startMs });
    return respondJson(404, { error: `API route not found: ${method} ${pathname}` });
  } catch (err) {
    const status = err && Number(err.statusCode) ? Number(err.statusCode) : 500;
    logStructured('error', 'cf_api_error', { method, pathname, error: err && err.message ? err.message : String(err) });
    return respondJson(status, { error: status === 413 ? err.message : 'Internal server error' });
  }
}
