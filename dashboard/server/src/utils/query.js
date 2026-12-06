// Helpers for list endpoints: paging, safe text search and ids.
const mongoose = require('mongoose');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Case-insensitive "contains" match; null when the text is empty.
function contains(text) {
  const t = String(text ?? '').trim();
  return t ? new RegExp(escapeRegex(t.slice(0, 100)), 'i') : null;
}

function paging(q, { defaultLimit = 25, maxLimit = 100 } = {}) {
  const page = Math.max(1, Math.floor(Number(q.page)) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Math.floor(Number(q.limit)) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

const isId = (v) => typeof v === 'string' && mongoose.isValidObjectId(v) && /^[a-f\d]{24}$/i.test(v);

function dateParam(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const pageResult = (items, total, { page, limit }) => ({ items, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });

module.exports = { escapeRegex, contains, paging, isId, dateParam, pageResult };
