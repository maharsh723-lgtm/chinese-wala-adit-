import { createRequire } from 'module';
import path from 'path';
import 'dotenv';
import 'express';
import 'compression';
import 'multer';
import 'pdf-parse';
import 'pdfkit';
import 'xlsx';
import 'jsonwebtoken';

const require = createRequire(import.meta.url);
let cachedServer = null;

function getServerModule() {
  if (!cachedServer) {
    const serverPath = path.join(process.cwd(), 'server.cjs');
    cachedServer = require(serverPath);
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
  const { app, dbReady } = getServerModule();
  if (typeof dbReady === 'function') {
    await dbReady();
  } else {
    await dbReady;
  }
  return app(req, res);
}
