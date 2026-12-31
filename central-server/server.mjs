import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openErpDatabase } from './db.mjs';
import { createErpEngine } from './erp-engine.mjs';
import { createStudioAuthService } from './studio-auth.mjs';
import { renderDocumentHtml } from './documents.mjs';
import {
  createAdminAuth,
  createLoginGuard,
  createRateLimiter,
  getClientIp,
  getCorsHeaders,
  getSecurityHeaders,
  isHttpsRequest,
  logSecurityEvent,
} from './security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Optional local env files (gitignored). Real process environment always wins.
for (const envFile of [path.resolve(__dirname, '..', '.env'), path.join(__dirname, '.env')]) {
  if (!fs.existsSync(envFile)) continue;
  try {
    process.loadEnvFile(envFile);
  } catch (err) {
    console.warn(`[ENV] Could not load ${envFile}: ${err?.message || err}`);
  }
}

const PUBLIC_DIR = path.join(__dirname, 'public');
const STUDIO_DIST_DIR = path.resolve(__dirname, '../web/dist');
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = process.env.ERP_DB_PATH || path.join(DATA_DIR, 'erp_v2.sqlite');
const PORT = Number(process.env.PORT || 4180);
const SERVE_STUDIO = process.env.SERVE_STUDIO === '1';
const HOST =
  process.env.HOST ||
  (process.env.RAILWAY_ENVIRONMENT || SERVE_STUDIO ? '0.0.0.0' : '127.0.0.1');

const db = openErpDatabase(DB_PATH);
const engine = createErpEngine(db, { seed: true });
const studioAuth = createStudioAuthService(db, engine, { seed: true });
const adminAuth = createAdminAuth(db);
const authRateLimiter = createRateLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
const apiRateLimiter = createRateLimiter({ max: 120, windowMs: 60 * 1000 });
const loginGuard = createLoginGuard({ maxFailures: 5, lockMs: 15 * 60 * 1000 });

const AUTH_PATHS = new Set([
  '/api/v2/studio/login',
  '/api/v2/studio/register',
  '/api/v2/studio/restore',
  '/api/v2/studio/forgot-password',
  '/api/v2/studio/reset-password',
  '/api/v2/studio/oauth/start',
  '/api/v2/studio/oauth/exchange',
  '/api/v2/studio/oauth/complete',
  '/api/v2/studio/oauth/google/callback',
  '/api/v2/admin/login',
]);

function isPublicApiPath(pathname) {
  if (pathname === '/api/health') return true;
  if (pathname === '/api/print-events' || pathname.startsWith('/api/rfq')) return true;
  if (
    pathname === '/api/v2/admin/login' ||
    pathname === '/api/v2/admin/logout' ||
    pathname === '/api/v2/admin/me'
  ) {
    return true;
  }
  if (pathname.startsWith('/api/v2/studio/') && !pathname.startsWith('/api/v2/studio/admin/')) {
    return true;
  }
  return false;
}

function getBodyLimit(pathname) {
  if (AUTH_PATHS.has(pathname)) return 64 * 1024;
  if (pathname === '/api/v2/studio/labels') return 512 * 1024;
  return 1024 * 1024;
}

// Background autonomous daemon
const DAEMON_MS = 15_000;
const daemon = setInterval(() => {
  try {
    const cfg = engine.getAutomationConfig();
    if (cfg.enabled && cfg.mode !== 'manual') {
      engine.runAutonomousCycle('scheduler');
    }
    studioAuth.purgeExpiredDeletedAccounts();
  } catch (err) {
    console.error('[ERP-v2 scheduler error]', err.message);
  }
}, DAEMON_MS);
daemon.unref();

function baseHeaders(req) {
  return {
    ...getSecurityHeaders(req),
    ...getCorsHeaders(req),
  };
}

function normalizeHttpOrigin(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function getPublicBaseUrl(req) {
  const configured = normalizeHttpOrigin(process.env.STUDIO_PUBLIC_URL || process.env.PUBLIC_BASE_URL || '');
  if (configured) return configured;
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  const host = String(req.headers.host || `${HOST}:${PORT}`);
  return normalizeHttpOrigin(`${proto}://${host}`) || `${proto}://${host}`;
}

function getOAuthReturnOrigin(req, publicBase) {
  const allowed = getCorsHeaders(req)['Access-Control-Allow-Origin'];
  return normalizeHttpOrigin(allowed) || publicBase;
}

function isTrustedReturnOrigin(req, origin) {
  const clean = normalizeHttpOrigin(origin);
  if (!clean) return false;
  if (clean === getPublicBaseUrl(req)) return true;
  return getCorsHeaders({ headers: { origin: clean, host: req.headers.host } })['Access-Control-Allow-Origin'] === clean;
}

function writeJson(req, res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    ...baseHeaders(req),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function writeHtml(req, res, status, html) {
  res.writeHead(status, {
    ...baseHeaders(req),
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(html);
}

function writeText(req, res, status, text, contentType = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(status, {
    ...baseHeaders(req),
    'Content-Type': contentType,
    'Cache-Control': 'no-cache',
    ...extraHeaders,
  });
  res.end(text);
}

function parseJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        const err = new Error('Payload too large');
        err.status = 413;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function sendFileFromDir(req, res, baseDir, relPath, fallbackFile = null) {
  const full = path.resolve(baseDir, `.${relPath}`);
  if (!full.startsWith(baseDir)) {
    writeText(req, res, 403, 'Forbidden');
    return;
  }
  fs.readFile(full, (err, buf) => {
    if (err) {
      if (fallbackFile) {
        fs.readFile(path.join(baseDir, fallbackFile), (err2, buf2) => {
          if (err2) writeText(req, res, 404, 'Not found');
          else writeText(req, res, 200, buf2, 'text/html; charset=utf-8');
        });
        return;
      }
      writeText(req, res, 404, 'Not found');
      return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      ...baseHeaders(req),
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(buf);
  });
}

function serveStaticWithReq(req, res, urlPath) {
  const clean = urlPath === '/' ? '/index.html' : urlPath;

  if (SERVE_STUDIO && fs.existsSync(STUDIO_DIST_DIR)) {
    if (urlPath === '/erp' || urlPath === '/erp/') {
      sendFileFromDir(req, res, PUBLIC_DIR, '/index.html');
      return;
    }
    if (
      urlPath === '/erp.css' ||
      urlPath === '/app.js' ||
      urlPath === '/erp/erp.css' ||
      urlPath === '/erp/app.js'
    ) {
      sendFileFromDir(req, res, PUBLIC_DIR, `/${path.basename(urlPath)}`);
      return;
    }
    const hasExt = Boolean(path.extname(clean));
    sendFileFromDir(req, res, STUDIO_DIST_DIR, clean, hasExt ? null : 'index.html');
    return;
  }

  sendFileFromDir(req, res, PUBLIC_DIR, clean, urlPath === '/' || !path.extname(clean) ? 'index.html' : null);
}

const server = http.createServer(async (req, res) => {
  const method = req.method || 'GET';
  const ip = getClientIp(req);

  const sendJson = (_r, status, data, extraHeaders = {}) => writeJson(req, res, status, data, extraHeaders);
  const sendHtml = (_r, status, content) => writeHtml(req, res, status, content);
  const sendText = (_r, status, content, ct, extra) => writeText(req, res, status, content, ct, extra);
  const serveStatic = (_r, urlPath) => serveStaticWithReq(req, res, urlPath);

  if (method === 'OPTIONS') {
    res.writeHead(204, baseHeaders(req));
    res.end();
    return;
  }

  let parsed;
  try {
    parsed = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  } catch {
    sendJson(res, 400, { ok: false, error: 'Bad URL' });
    return;
  }

  const pathname = decodeURIComponent(parsed.pathname);
  const query = parsed.searchParams;
  const readJsonBody = (r) => parseJsonBody(r, getBodyLimit(pathname));

  try {
    // Rate Limiting on /api/*
    if (pathname.startsWith('/api/')) {
      const rl = AUTH_PATHS.has(pathname)
        ? authRateLimiter(`${ip}:${pathname}`)
        : apiRateLimiter(ip);
      if (!rl.allowed) {
        logSecurityEvent(db, 'RATE_LIMIT_BLOCK', pathname, ip, `Retry-After ${rl.retryAfterSec}s`);
        sendJson(
          res,
          429,
          { ok: false, code: 'RATE_LIMITED', error: 'Too many requests. Please wait and try again.' },
          { 'Retry-After': String(rl.retryAfterSec) },
        );
        return;
      }
    }

    /* ============ ERP ADMIN AUTH ============ */
    if (method === 'GET' && pathname === '/api/v2/admin/me') {
      const adm = adminAuth.authenticate(req);
      sendJson(res, 200, { ok: true, authenticated: Boolean(adm), adminEmail: adm?.adminEmail || '' });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/admin/login') {
      const body = await readJsonBody(req);
      const emailKey = `admin:${String(body.email || '').trim().toLowerCase()}`;
      const lock = loginGuard.isLocked(emailKey);
      if (lock.locked) {
        sendJson(
          res,
          429,
          { ok: false, code: 'ACCOUNT_LOCKED', error: 'Too many failed admin logins. Try again later.' },
          { 'Retry-After': String(lock.retryAfterSec) },
        );
        return;
      }
      if (!adminAuth.verifyCredentials(body.email, body.password)) {
        loginGuard.recordFailure(emailKey);
        logSecurityEvent(db, 'ADMIN_LOGIN_FAIL', String(body.email || ''), ip, 'Invalid credentials');
        sendJson(res, 401, { ok: false, code: 'INVALID_CREDENTIALS', error: 'Invalid admin email or password.' });
        return;
      }
      loginGuard.recordSuccess(emailKey);
      const sess = adminAuth.createSession(ip);
      logSecurityEvent(db, 'ADMIN_LOGIN_SUCCESS', sess.adminEmail, ip, 'Session issued');
      sendJson(
        res,
        200,
        { ok: true, authenticated: true, adminEmail: sess.adminEmail, token: sess.token },
        { 'Set-Cookie': adminAuth.buildSetCookie(req, sess.token) },
      );
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/admin/logout') {
      adminAuth.logout(req);
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': adminAuth.buildClearCookie(req) });
      return;
    }

    // Protect ALL ERP & Studio Admin API routes behind valid Admin session
    if (pathname.startsWith('/api/') && !isPublicApiPath(pathname)) {
      const adm = adminAuth.authenticate(req);
      if (!adm) {
        sendJson(res, 401, { ok: false, code: 'ADMIN_AUTH_REQUIRED', error: 'Admin sign-in required.' });
        return;
      }
    }
    /* ============ HEALTH ============ */
    if (method === 'GET' && pathname === '/api/health') {
      const cfg = engine.getAutomationConfig();
      const tb = engine.getTrialBalance();
      sendJson(res, 200, {
        ok: true,
        service: 'activeLABEL Autonomous Label ERP v2',
        engine: 'node:sqlite ACID',
        dbPath: path.basename(DB_PATH),
        mode: cfg.mode,
        glBalanced: tb.isBalanced,
        crypto: studioAuth.getCryptoProfile(),
        time: new Date().toISOString(),
      });
      return;
    }

    /* ============ BACKWARD-COMPATIBLE TELEMETRY & ANALYTICS ============ */
    if (method === 'POST' && pathname === '/api/print-events') {
      const body = await readJsonBody(req);
      const events = Array.isArray(body) ? body : (Array.isArray(body.events) ? body.events : [body]);
      const result = engine.ingestPrintEvents(events);
      sendJson(res, 200, result);
      return;
    }

    if (method === 'GET' && pathname === '/api/stats') {
      const stats = engine.getPrintStats(query.get('customerId') || 'all');
      sendJson(res, 200, stats);
      return;
    }

    if (method === 'GET' && pathname === '/api/events') {
      const stats = engine.getPrintStats(query.get('customerId') || 'all');
      sendJson(res, 200, { events: stats.events });
      return;
    }

    if (method === 'GET' && pathname === '/api/customers') {
      const snap = engine.getBootstrapSnapshot('all');
      sendJson(res, 200, { customers: snap.customers });
      return;
    }

    /* ============ BACKWARD-COMPATIBLE /api/rfq (activeLABEL Studio) ============ */
    if (method === 'GET' && pathname === '/api/rfq/export.csv') {
      const data = engine.queryOrders({
        customerId: query.get('customerId') || 'all',
        status: query.get('status') || 'all',
        q: query.get('q') || '',
        pageSize: 200,
      });
      const header = ['RFQ', 'QT', 'PO', 'SPO', 'INV', 'BN', 'DO', 'GRN', 'Customer', 'SKU', 'Item', 'Qty', 'Unit', 'Status', 'Subtotal', 'VAT', 'GrandTotal'];
      const rows = data.rfqs.map((o) => [
        o.id, o.qtNo || '', o.poNo || '', o.spoNo || '', o.invNo || '', o.bnNo || '', o.doNo || '', o.grnNo || '',
        o.customerName, o.sku, o.itemName, o.qty, o.unit, o.status, o.subtotal, o.vatAmount, o.grandTotal,
      ].map(csvCell).join(','));
      sendText(res, 200, [header.join(','), ...rows].join('\n'), 'text/csv; charset=utf-8', {
        'Content-Disposition': 'attachment; filename="activelabel-erp-orders.csv"',
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/rfq') {
      const data = engine.queryOrders({
        customerId: query.get('customerId') || 'all',
        status: query.get('status') || 'all',
        q: query.get('q') || '',
        sort: query.get('sort') || 'newest',
        page: query.get('page') || 1,
        pageSize: query.get('pageSize') || 50,
      });
      sendJson(res, 200, data);
      return;
    }

    if (method === 'POST' && pathname === '/api/rfq') {
      const body = await readJsonBody(req);
      const lines = Array.isArray(body.lines) && body.lines.length
        ? body.lines
        : [{ sku: body.sku || 'LBL-50x25-DT', itemName: body.itemName, qty: body.qty || 10, unit: body.unit, unitPrice: body.unitPrice }];
      const order = engine.createSalesOrder({
        customerId: body.customerId || 'siam-apparel',
        customerName: body.customerName,
        lines,
        source: body.source || 'studio_app',
        note: body.note || '',
        autoAdvance: body.autoAdvance !== false,
      });
      sendJson(res, 201, { ok: true, rfq: order });
      return;
    }

    if (method === 'POST' && pathname === '/api/rfq/bulk') {
      const body = await readJsonBody(req);
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const action = body.action;
      let updated = 0;
      for (const id of ids) {
        try {
          if (action === 'quote') engine.issueQuotation(id);
          else if (action === 'accept') engine.confirmCustomerPo(id);
          else if (action === 'invoice') engine.issueTaxInvoice(id);
          else if (action === 'ship') engine.dispatchDeliveryOrder(id);
          else if (action === 'receive') engine.confirmCustomerGrn(id);
          else if (action === 'cancel') engine.cancelSalesOrder(id, { reason: 'Bulk cancelled by operator' });
          updated += 1;
        } catch {
          // continue others
        }
      }
      sendJson(res, 200, { ok: true, updated });
      return;
    }

    const rfqDocMatch = pathname.match(/^\/api\/rfq\/([^/]+)\/doc\/([^/]+)$/);
    if (method === 'GET' && rfqDocMatch) {
      const [, id, docType] = rfqDocMatch;
      const snap = engine.getBootstrapSnapshot('all');
      const ord = snap.orderData.rfqs.find((o) => o.id === id);
      const docNo = docType === 'qt' ? (ord?.qtNo || id)
        : docType === 'po' ? (ord?.poNo || id)
          : docType === 'inv' ? (ord?.invNo || id)
            : docType === 'do' ? (ord?.doNo || id)
              : docType === 'grn' ? (ord?.grnNo || id)
                : docType === 'spo' ? (ord?.spoNo || id)
                  : docType === 'hgrn' ? (ord?.hgrnNo || id)
                    : id;
      const html = renderDocumentHtml(snap, docType, docNo);
      if (!html) {
        sendText(res, 404, 'Document not found');
        return;
      }
      sendHtml(res, 200, html);
      return;
    }

    const rfqActionMatch = pathname.match(/^\/api\/rfq\/([^/]+)\/([a-z-]+)$/);
    if (method === 'POST' && rfqActionMatch) {
      const [, id, action] = rfqActionMatch;
      const body = await readJsonBody(req);
      let result = null;
      if (action === 'quote') result = { ok: true, rfq: engine.issueQuotation(id, body) };
      else if (action === 'accept') {
        const resPo = engine.confirmCustomerPo(id, body);
        result = { ...resPo, rfq: resPo.order };
      } else if (action === 'invoice') result = { ok: true, rfq: engine.issueTaxInvoice(id, body) };
      else if (action === 'ship') result = { ok: true, rfq: engine.dispatchDeliveryOrder(id, body) };
      else if (action === 'receive') result = { ok: true, rfq: engine.confirmCustomerGrn(id, body) };
      else if (action === 'supplier-po') {
        const ord = engine.getOrderFull(id);
        const lines = (ord?.lines || []).map((l) => ({ sku: l.sku, qty: l.qty, unitCost: l.cost_unit }));
        const po = engine.createPurchaseOrder({ kind: 'back_to_back', linkedOrderId: id, supplierId: body.supplierId || 'sup-siam-factory', lines });
        result = { ok: true, po, rfq: engine.getOrderFull(id) };
      } else if (action === 'supplier-ship') {
        const ord = engine.getOrderFull(id);
        if (!ord?.spoNo) throw new Error('No linked SPO');
        result = { ok: true, po: engine.shipPurchaseOrder(ord.spoNo, body), rfq: engine.getOrderFull(id) };
      } else if (action === 'hub-receive') {
        const ord = engine.getOrderFull(id);
        if (!ord?.spoNo) throw new Error('No linked SPO');
        const rec = engine.receivePurchaseOrderQc(ord.spoNo, body);
        engine.matchVendorInvoice3Way(ord.spoNo, {});
        result = { ...rec, rfq: engine.getOrderFull(id) };
      } else {
        sendJson(res, 404, { ok: false, error: `Unknown action: ${action}` });
        return;
      }
      sendJson(res, 200, result);
      return;
    }

    /* ============ ERP V2 FULL API SURFACE ============ */
    if (method === 'GET' && pathname === '/api/v2/bootstrap') {
      const snap = engine.getBootstrapSnapshot(query.get('customerId') || 'all');
      sendJson(res, 200, snap);
      return;
    }

    const lineageMatch = pathname.match(/^\/api\/v2\/lineage\/(.+)$/);
    if (method === 'GET' && lineageMatch) {
      sendJson(res, 200, engine.getDocumentLineage(lineageMatch[1]));
      return;
    }

    const glAcctMatch = pathname.match(/^\/api\/v2\/gl-account\/([^/]+)$/);
    if (method === 'GET' && glAcctMatch) {
      sendJson(res, 200, engine.getAccountLedger(glAcctMatch[1]));
      return;
    }

    const stockCardMatch = pathname.match(/^\/api\/v2\/wms\/stock-card\/(.+)$/);
    if (method === 'GET' && stockCardMatch) {
      sendJson(res, 200, engine.getSkuStockCard(stockCardMatch[1]));
      return;
    }

    const v2DocMatch = pathname.match(/^\/api\/v2\/doc\/([^/]+)\/([^/]+)$/);
    if (method === 'GET' && v2DocMatch) {
      const [, docType, docNo] = v2DocMatch;
      const snap = engine.getBootstrapSnapshot('all');
      const html = renderDocumentHtml(snap, docType, docNo);
      if (!html) {
        sendText(res, 404, `Document ${docType.toUpperCase()} ${docNo} not found`);
        return;
      }
      sendHtml(res, 200, html);
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/orders') {
      const body = await readJsonBody(req);
      const order = engine.createSalesOrder(body);
      sendJson(res, 201, { ok: true, order });
      return;
    }

    const v2OrderAct = pathname.match(/^\/api\/v2\/orders\/([^/]+)\/([a-z-]+)$/);
    if (method === 'POST' && v2OrderAct) {
      const [, id, action] = v2OrderAct;
      const body = await readJsonBody(req);
      let result = null;
      if (action === 'quote') result = { ok: true, order: engine.issueQuotation(id, body) };
      else if (action === 'confirm-po') result = engine.confirmCustomerPo(id, body);
      else if (action === 'invoice') result = { ok: true, order: engine.issueTaxInvoice(id, body) };
      else if (action === 'dispatch') result = { ok: true, order: engine.dispatchDeliveryOrder(id, body) };
      else if (action === 'grn') result = { ok: true, order: engine.confirmCustomerGrn(id, body) };
      else if (action === 'cancel') result = { ok: true, order: engine.cancelSalesOrder(id, body) };
      else if (action === 'cn-dn') {
        const ord = engine.getOrderFull(id);
        if (!ord?.invNo) throw new Error('Order has no Tax Invoice yet');
        const note = engine.issueCreditDebitNote({ invNo: ord.invNo, kind: body.kind || 'CN', amount: body.amount, reason: body.reason });
        result = { ok: true, note, order: engine.getOrderFull(id) };
      } else {
        sendJson(res, 404, { ok: false, error: `Unknown order action: ${action}` });
        return;
      }
      sendJson(res, 200, result);
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/procurement/po') {
      const body = await readJsonBody(req);
      const po = engine.createPurchaseOrder(body);
      sendJson(res, 201, { ok: true, po });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/procurement/auto-replenish') {
      sendJson(res, 200, engine.runAutoReplenishment());
      return;
    }

    const v2PoAct = pathname.match(/^\/api\/v2\/procurement\/([^/]+)\/([a-z0-9-]+)$/);
    if (method === 'POST' && v2PoAct) {
      const [, poNo, action] = v2PoAct;
      const body = await readJsonBody(req);
      if (action === 'ship') sendJson(res, 200, { ok: true, po: engine.shipPurchaseOrder(poNo, body) });
      else if (action === 'receive') sendJson(res, 200, engine.receivePurchaseOrderQc(poNo, body));
      else if (action === 'match-3way') sendJson(res, 200, engine.matchVendorInvoice3Way(poNo, body));
      else sendJson(res, 404, { ok: false, error: `Unknown PO action: ${action}` });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/wms/adjust') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, product: engine.adjustStock(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/wms/quarantine-dispose') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, product: engine.disposeQuarantineStock(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/tms/stop') {
      const body = await readJsonBody(req);
      sendJson(res, 200, engine.recordDeliveryStopOutcome(body.stopId || body.doNo, body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/ar/billing-note') {
      const body = await readJsonBody(req);
      sendJson(res, 201, { ok: true, billingNote: engine.createBillingNote(body.customerId, body.invNos) });
      return;
    }

    const bnPayMatch = pathname.match(/^\/api\/v2\/ar\/billing-note\/([^/]+)\/pay$/);
    if (method === 'POST' && bnPayMatch) {
      const body = await readJsonBody(req);
      sendJson(res, 201, engine.collectBillingNotePayment({ bnNo: bnPayMatch[1], ...body }));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/ar/receipt') {
      const body = await readJsonBody(req);
      sendJson(res, 201, engine.recordCustomerReceipt(body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/ar/dunning') {
      sendJson(res, 200, engine.runAutoDunning());
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/treasury/cheque') {
      const body = await readJsonBody(req);
      sendJson(res, 200, engine.updateChequeStatus(body.rcNo, body.status));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/ap/payment') {
      const body = await readJsonBody(req);
      sendJson(res, 201, engine.recordSupplierPayment(body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/service/ticket') {
      const body = await readJsonBody(req);
      sendJson(res, 201, { ok: true, ticket: engine.createServiceTicket(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/service/resolve') {
      const body = await readJsonBody(req);
      sendJson(res, 200, engine.resolveServiceTicket(body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/service/rma') {
      const body = await readJsonBody(req);
      sendJson(res, 201, engine.processRmaClaim(body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/service/pm-reset') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, device: engine.completePrintheadPm(body) });
      return;
    }

    const srvActMatch = pathname.match(/^\/api\/v2\/service\/([^/]+)\/([a-z-]+)$/);
    if (method === 'POST' && srvActMatch) {
      const [, ticketNo, action] = srvActMatch;
      const body = await readJsonBody(req);
      if (action === 'update') sendJson(res, 200, engine.updateServiceCase(ticketNo, body));
      else if (action === 'parts') sendJson(res, 200, engine.issueServiceSparePart(ticketNo, body));
      else if (action === 'invoice') sendJson(res, 200, engine.billServiceCase(ticketNo, body));
      else if (action === 'complete') sendJson(res, 200, engine.completeServiceCase(ticketNo, body));
      else sendJson(res, 404, { ok: false, error: `Unknown service action: ${action}` });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/customer') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, customer: engine.upsertCustomer(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/supplier') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, supplier: engine.upsertSupplier(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/product') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, product: engine.upsertProduct(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/fleet') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, fleet: engine.upsertFleet(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/account') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, account: engine.upsertGlAccount(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/master/period') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, period: engine.closeAccountingPeriod(body.ym, body.status || 'CLOSED', body.note || '') });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/automation/config') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, automation: engine.updateAutomationConfig(body) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/automation/run') {
      sendJson(res, 200, engine.runAutonomousCycle('manual'));
      return;
    }

    const excMatch = pathname.match(/^\/api\/v2\/exceptions\/([^/]+)\/resolve$/);
    if (method === 'POST' && excMatch) {
      const [, excId] = excMatch;
      sendJson(res, 200, { ok: true, result: engine.resolveException(excId) });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/simulate') {
      const body = await readJsonBody(req);
      sendJson(res, 200, engine.simulateScenario(body.scenario));
      return;
    }

    /* ============ STUDIO ACCOUNTS, PACKAGES & CLOUD LABEL SYNC ============ */
    if (method === 'GET' && pathname === '/api/v2/studio/plans') {
      sendJson(res, 200, { ok: true, plans: studioAuth.listPlans({ includeInactive: false }) });
      return;
    }

    if (method === 'GET' && pathname === '/api/v2/studio/oauth/providers') {
      sendJson(res, 200, { ok: true, providers: studioAuth.getOAuthProviders() });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/oauth/start') {
      const body = await readJsonBody(req);
      const publicBase = getPublicBaseUrl(req);
      const redirectUri =
        String(process.env.GOOGLE_OAUTH_REDIRECT_URI || '').trim() ||
        `${publicBase}/api/v2/studio/oauth/google/callback`;
      const result = studioAuth.startOAuth({
        provider: body.provider || 'google',
        redirectUri,
        returnOrigin: getOAuthReturnOrigin(req, publicBase),
        rememberMe: body.rememberMe !== false,
      });
      sendJson(res, 200, result);
      return;
    }

    const oauthCallbackMatch = pathname.match(/^\/api\/v2\/studio\/oauth\/([a-z0-9_-]+)\/callback$/);
    if (method === 'GET' && oauthCallbackMatch) {
      const provider = oauthCallbackMatch[1];
      try {
        const result = await studioAuth.completeOAuthCallback({
          provider,
          code: query.get('code') || '',
          state: query.get('state') || '',
          error: query.get('error') || '',
          ip,
        });
        const returnOrigin = isTrustedReturnOrigin(req, result.returnOrigin)
          ? result.returnOrigin
          : getPublicBaseUrl(req);
        const target = new URL('/', returnOrigin);
        target.searchParams.set('oauth_code', result.handoffCode);
        target.searchParams.set('oauth_provider', provider);
        res.writeHead(302, {
          ...baseHeaders(req),
          Location: target.toString(),
          'Cache-Control': 'no-store',
        });
        res.end();
      } catch (err) {
        const returnOrigin =
          err && err.returnOrigin && isTrustedReturnOrigin(req, err.returnOrigin)
            ? err.returnOrigin
            : getPublicBaseUrl(req);
        const target = new URL('/', returnOrigin);
        target.searchParams.set('oauth_error', String(err?.code || 'OAUTH_FAILED'));
        target.searchParams.set('oauth_provider', provider);
        res.writeHead(302, {
          ...baseHeaders(req),
          Location: target.toString(),
          'Cache-Control': 'no-store',
        });
        res.end();
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/oauth/exchange') {
      const body = await readJsonBody(req);
      const result = studioAuth.exchangeOAuthCode({ code: body.code, ip });
      sendJson(res, 200, result);
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/oauth/complete') {
      const body = await readJsonBody(req);
      // Legacy local-dev completion must never trust verifiedOAuth/providerSubject from the client.
      const result = studioAuth.oauthLoginOrRegister({
        provider: body.provider,
        email: body.email,
        fullName: body.fullName,
        companyName: body.companyName,
        avatarUrl: body.avatarUrl,
        verifiedOAuth: false,
        rememberMe: body.rememberMe !== false,
      });
      sendJson(res, result.isNewAccount ? 201 : 200, result);
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/register') {
      const body = await readJsonBody(req);
      const result = studioAuth.register({ ...body, ip });
      sendJson(res, result.restored ? 200 : 201, result);
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/restore') {
      const body = await readJsonBody(req);
      const emailKey = String(body.email || '').trim().toLowerCase();
      const lock = loginGuard.isLocked(emailKey);
      if (lock.locked) {
        sendJson(
          res,
          429,
          { ok: false, code: 'ACCOUNT_LOCKED', error: 'Too many failed attempts. Please wait 15 minutes.' },
          { 'Retry-After': String(lock.retryAfterSec) },
        );
        return;
      }
      try {
        const result = studioAuth.restoreAccount({ ...body, ip });
        loginGuard.recordSuccess(emailKey);
        sendJson(res, 200, result);
      } catch (err) {
        if (err.code === 'INVALID_CREDENTIALS') {
          loginGuard.recordFailure(emailKey);
          logSecurityEvent(db, 'STUDIO_RESTORE_FAIL', emailKey, ip, 'Invalid credentials');
        }
        throw err;
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/login') {
      const body = await readJsonBody(req);
      const emailKey = String(body.email || '').trim().toLowerCase();
      const lock = loginGuard.isLocked(emailKey);
      if (lock.locked) {
        sendJson(
          res,
          429,
          { ok: false, code: 'ACCOUNT_LOCKED', error: 'Too many failed sign-in attempts. Please wait 15 minutes or reset your password.' },
          { 'Retry-After': String(lock.retryAfterSec) },
        );
        return;
      }
      try {
        const result = studioAuth.login(body);
        loginGuard.recordSuccess(emailKey);
        logSecurityEvent(db, 'STUDIO_LOGIN_SUCCESS', emailKey, ip, '');
        sendJson(res, 200, result);
      } catch (err) {
        if (err.code === 'INVALID_CREDENTIALS') {
          loginGuard.recordFailure(emailKey);
          logSecurityEvent(db, 'STUDIO_LOGIN_FAIL', emailKey, ip, 'Invalid credentials');
        }
        throw err;
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/forgot-password') {
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.requestPasswordReset({ email: body.email, ip }));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/reset-password') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        studioAuth.resetPassword({
          email: body.email,
          code: body.code,
          newPassword: body.newPassword,
          ip,
        }),
      );
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/logout') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (auth) studioAuth.logout(auth.token);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (method === 'GET' && pathname === '/api/v2/studio/me') {
      const auth = studioAuth.authenticateDetailed(req.headers.authorization);
      if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, code: auth.code, error: auth.error });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        user: auth.user,
        org: auth.org,
        entitlements: auth.entitlements,
        expiresAt: auth.expiresAt,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/v2/studio/labels') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      sendJson(res, 200, { ok: true, labels: studioAuth.listLabels(auth), entitlements: auth.entitlements });
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/labels') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.upsertLabel(auth, body));
      return;
    }

    const studioLabelDelMatch = pathname.match(/^\/api\/v2\/studio\/labels\/([^/]+)$/);
    if (method === 'DELETE' && studioLabelDelMatch) {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      sendJson(res, 200, studioAuth.deleteLabel(auth, studioLabelDelMatch[1]));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/upgrade-request') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.requestUpgrade(auth, body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/profile') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.updateProfile(auth, body));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/change-password') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.changePassword(auth, { ...body, ip }));
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/cancel-membership') {
      const auth = studioAuth.authenticate(req.headers.authorization);
      if (!auth) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required.' });
        return;
      }
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.cancelMembership(auth, { ...body, ip }));
      return;
    }

    /* ============ STUDIO ADMIN (ERP CONTROL TOWER) ============ */
    if (method === 'GET' && pathname === '/api/v2/studio/admin/overview') {
      sendJson(res, 200, studioAuth.getAdminOverview());
      return;
    }

    if (method === 'POST' && pathname === '/api/v2/studio/admin/plans') {
      const body = await readJsonBody(req);
      sendJson(res, 200, { ok: true, plan: studioAuth.upsertPlan(body) });
      return;
    }

    const studioOrgMatch = pathname.match(/^\/api\/v2\/studio\/admin\/orgs\/([^/]+)$/);
    if (method === 'POST' && studioOrgMatch) {
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.updateOrgSubscription(studioOrgMatch[1], body));
      return;
    }

    const studioUserResetMatch = pathname.match(/^\/api\/v2\/studio\/admin\/users\/([^/]+)\/reset-code$/);
    if (method === 'POST' && studioUserResetMatch) {
      const adm = adminAuth.authenticate(req);
      sendJson(res, 200, studioAuth.adminIssueResetCode(studioUserResetMatch[1], adm?.adminEmail || 'admin', ip));
      return;
    }

    const studioUserMatch = pathname.match(/^\/api\/v2\/studio\/admin\/users\/([^/]+)$/);
    if (method === 'POST' && studioUserMatch) {
      const body = await readJsonBody(req);
      sendJson(res, 200, studioAuth.updateUserStatus(studioUserMatch[1], body));
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
      return;
    }

    serveStatic(res, pathname);
  } catch (err) {
    const status = Number(err.status) || 400;
    console.error(`[API ERROR] ${method} ${pathname}:`, err.message);
    const payload = { ok: false, error: err.message || 'Internal error' };
    if (err.code) payload.code = err.code;
    if (err.entitlements) payload.entitlements = err.entitlements;
    if (err.feature) payload.feature = err.feature;
    if (err.recovery) payload.recovery = err.recovery;
    sendJson(res, status, payload);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`activeLABEL Autonomous Label ERP v2 listening on http://${HOST}:${PORT}`);
  console.log(`SQLite ACID DB: ${DB_PATH}`);
});
