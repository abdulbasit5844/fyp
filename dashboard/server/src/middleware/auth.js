const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const config = require('../config');
const ApiError = require('../utils/ApiError');
const { Admin, Site } = require('../models');

const COOKIE = 'dms_admin';

function setSession(res, admin) {
  const token = jwt.sign({ sub: admin.id, role: admin.role, v: admin.sessionVersion || 0 }, config.jwtSecret, { expiresIn: config.sessionTtlSec });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict', // with the JSON-only API this also stops cross-site form posts
    secure: config.cookieSecure,
    maxAge: config.sessionTtlSec * 1000,
    path: '/',
  });
}

function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

// Dashboard pages: the admin's session cookie.
async function requireAdmin(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw ApiError.unauthorized();
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw ApiError.unauthorized('Your session has expired. Please sign in again.');
  }
  const admin = await Admin.findById(payload.sub);
  if (!admin) throw ApiError.unauthorized();
  if ((payload.v || 0) !== (admin.sessionVersion || 0)) {
    throw ApiError.unauthorized('Your password was changed. Please sign in again.');
  }
  req.admin = admin;
  next();
}

// Viewers can look; changing anything needs the admin role.
function requireEditor(req, res, next) {
  if (req.admin?.role !== 'admin') throw ApiError.forbidden('Your account can view the dashboard but not change anything');
  next();
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function newSiteKey(siteId) {
  const secret = crypto.randomBytes(32).toString('base64url');
  return { key: `${siteId}.${secret}`, keyHash: sha256(secret), keyHint: secret.slice(-4) };
}

// Units: "Authorization: Bearer <siteId>.<secret>".
async function requireSite(req, res, next) {
  const header = req.get('authorization') || '';
  const raw = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const dot = raw.lastIndexOf('.');
  if (dot < 1) throw ApiError.unauthorized('Sync key missing');
  const siteId = raw.slice(0, dot);
  const secret = raw.slice(dot + 1);
  const site = await Site.findOne({ siteId }).select('+keyHash');
  const ok = site && crypto.timingSafeEqual(Buffer.from(sha256(secret)), Buffer.from(site.keyHash));
  if (!ok) throw ApiError.unauthorized('Unknown sync key');
  if (!site.enabled) throw ApiError.forbidden('This unit has been disabled on the dashboard');
  req.site = site;
  next();
}

module.exports = { setSession, clearSession, requireAdmin, requireEditor, requireSite, newSiteKey, sha256, COOKIE };
