const { Site, Device, Account, Command } = require('../models');
const ApiError = require('../utils/ApiError');
const { newSiteKey } = require('../middleware/auth');
const presenters = require('../services/presenters');
const audit = require('../services/audit');

const shape = async (s) => ({
  ...s.toJSON(),
  online: presenters.siteOnline(s),
  devices: await Device.countDocuments({ site: s._id }),
  accounts: await Account.countDocuments({ 'links.site': s._id }),
  pendingCommands: await Command.countDocuments({ site: s._id, status: { $in: ['pending', 'sent'] } }),
});

async function list(req, res) {
  const sites = await Site.find().sort({ createdAt: 1 });
  res.json(await Promise.all(sites.map(shape)));
}

async function load(id) {
  const s = await Site.findById(id).catch(() => null);
  if (!s) throw ApiError.notFound('Unit not found');
  return s;
}

// The key is shown once; it goes into the unit's backend/.env.
async function create(req, res) {
  const siteId = String(req.body?.siteId || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/i.test(siteId)) {
    throw ApiError.badRequest('Unit id: 2 to 63 letters, digits, dots, dashes or underscores');
  }
  if (await Site.exists({ siteId })) throw ApiError.conflict('A unit with this id already exists');
  const { key, keyHash, keyHint } = newSiteKey(siteId);
  const site = await Site.create({ siteId, name: String(req.body?.name || '').trim().slice(0, 100), keyHash, keyHint });
  audit(req, 'site.create', { targetType: 'site', targetId: site.id, summary: `Added unit ${siteId}` });
  res.status(201).json({ site: await shape(site), key });
}

async function rotate(req, res) {
  const site = await load(req.params.id);
  const { key, keyHash, keyHint } = newSiteKey(site.siteId);
  site.keyHash = keyHash;
  site.keyHint = keyHint;
  await site.save();
  audit(req, 'site.rotate', { targetType: 'site', targetId: site.id, summary: `New sync key for ${site.siteId}` });
  res.json({ site: await shape(site), key });
}

async function update(req, res) {
  const site = await load(req.params.id);
  if (typeof req.body?.name === 'string') site.name = req.body.name.trim().slice(0, 100);
  if (typeof req.body?.enabled === 'boolean') site.enabled = req.body.enabled;
  await site.save();
  audit(req, 'site.update', { targetType: 'site', targetId: site.id, summary: `Updated unit ${site.siteId}${typeof req.body?.enabled === 'boolean' ? (site.enabled ? ' (enabled)' : ' (disabled)') : ''}` });
  res.json(await shape(site));
}

module.exports = { list, create, rotate, update };
