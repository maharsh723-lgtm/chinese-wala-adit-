import { authenticateCfRequest } from './cfAuth.js';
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
import { logStructured, parseIncomingRequestBody, parseRequestUrl, sendJson, sendText } from './cfHelpers.js';

export async function handleCloudflareApiRequest(req, res, cfEnv) {
  const startMs = Date.now();
  const db = cfEnv && cfEnv.DB;
  if (!db) {
    return sendJson(res, 500, { error: 'Cloudflare D1 binding (env.DB) is not configured.' });
  }

  const method = String(req.method || 'GET').toUpperCase();
  const { pathname, query } = parseRequestUrl(req);
  const respondJson = (status, data, extraHeaders) => sendJson(res, status, data, extraHeaders);
  const respondText = (status, content, contentType, extraHeaders) => sendText(res, status, content, contentType, extraHeaders);
  const respondPdf = (filename, buf) => {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.end(buf);
  };

  try {
    const user = await authenticateCfRequest(req, cfEnv, query);
    const { body, file } = await parseIncomingRequestBody(req);
    const headers = req.headers || {};

    // Reporting & Dashboard endpoints
    if (pathname === '/api/pl/live-summary' && method === 'GET') {
      const data = await computePLReportDataD1(db, user, query);
      return respondJson(200, data);
    }

    if (pathname === '/api/export/csv' && method === 'GET') {
      const data = await computePLReportDataD1(db, user, query);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const csv = buildPLCsvReport(data);
      return respondText(200, csv, 'text/csv; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.csv"`
      });
    }

    if (pathname === '/api/export/excel' && method === 'GET') {
      const data = await computePLReportDataD1(db, user, query);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const html = buildPLExcelHtml(data);
      return respondText(200, html, 'application/vnd.ms-excel; charset=utf-8', {
        'Content-Disposition': `attachment; filename="${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.xls"`
      });
    }

    if (pathname === '/api/export/pdf' && method === 'GET') {
      const data = await computePLReportDataD1(db, user, query);
      if (data.summary.totalSales === 0 && data.summary.totalExpenses === 0) {
        return respondJson(400, { error: 'No data available for export.' });
      }
      const pdfBuf = buildPLPdfBuffer(data);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${data.activeBranch}_PnL_${new Date().toISOString().split('T')[0]}.pdf"`);
      return res.end(pdfBuf);
    }

    if (pathname === '/api/procurement/dashboard' && method === 'GET') {
      return respondJson(200, await getProcurementDashboardD1(db, query.store || 'ADIT CAMPUS'));
    }

    if (pathname === '/api/procurement/reports' && method === 'GET') {
      return respondJson(200, await getProcurementReportsD1(db, query.store || 'ADIT CAMPUS'));
    }

    const ctx = {
      db,
      cfEnv,
      method,
      pathname,
      query,
      body,
      file,
      headers,
      user,
      sendJson: respondJson,
      sendText: respondText,
      sendPdf: respondPdf
    };

    const handledOps = await handleOpsRoutes(ctx);
    if (handledOps !== false) {
      logStructured('info', 'cf_api_request', { method, pathname, durationMs: Date.now() - startMs });
      return handledOps;
    }

    const handledPos = await handlePosRoutes(ctx);
    if (handledPos !== false) {
      logStructured('info', 'cf_api_request', { method, pathname, durationMs: Date.now() - startMs });
      return handledPos;
    }

    logStructured('warn', 'cf_api_not_found', { method, pathname, durationMs: Date.now() - startMs });
    return respondJson(404, { error: `API route not found: ${method} ${pathname}` });
  } catch (err) {
    logStructured('error', 'cf_api_error', { method, pathname, error: err && err.message ? err.message : String(err) });
    return respondJson(500, { error: (err && err.message) || 'Cloudflare D1 API error' });
  }
}
