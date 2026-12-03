import { createRequire } from 'module';
import path from 'path';
import 'dotenv';
import 'express';
import 'compression';
import 'multer';
import 'pdfkit';
import 'xlsx';
import 'jsonwebtoken';
import 'better-sqlite3';

import { handleCloudflareApiRequest } from '../../lib/cfD1Api';

let cachedServer = null;

function getCloudflareEnv() {
  try {
    const ctx = globalThis[Symbol.for('__cloudflare-context__')];
    return ctx && ctx.env ? ctx.env : null;
  } catch {
    return null;
  }
}

function getServerModule() {
  if (!cachedServer) {
    const pkgPath = path.join(process.cwd(), 'package.json');
    const cjsRequire = createRequire(pkgPath);
    const serverPath = path.join(process.cwd(), 'server.cjs');
    cachedServer = cjsRequire(serverPath);
  }
  return cachedServer;
}

export const config = {
  api: {
    bodyParser: false,
    externalResolver: true,
  },
};

export default async function handler(req, res) {
  try {
    const cfEnv = getCloudflareEnv();
    if (cfEnv && cfEnv.DB) {
      return await handleCloudflareApiRequest(req, res, cfEnv);
    }

    const { app, dbReady } = getServerModule();
    if (typeof dbReady === 'function') {
      await dbReady();
    } else {
      await dbReady;
    }
    return app(req, res);
  } catch (err) {
    console.error('[API Handler Error]', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err?.message || 'Internal Server Error',
        code: err?.code || 'API_INIT_ERROR',
      });
    }
  }
}
