// Queues admin actions for the units they concern.
const { Command, Account } = require('../models');
const ApiError = require('../utils/ApiError');

function by(req) {
  return { createdBy: req.admin?._id, createdByName: req.admin?.name };
}

// One command per unit the account is on.
async function forAccount(req, account, type, extra = {}, summary) {
  if (!account.links.length) throw ApiError.conflict('This account is not on any vehicle unit');
  // A newer decision replaces older ones still waiting for the same account.
  const replaces = type === 'reset_password' ? ['reset_password'] : ['suspend_user', 'unsuspend_user', 'delete_user'];
  await Command.updateMany(
    { account: account._id, type: { $in: replaces }, status: 'pending' },
    { status: 'cancelled', error: 'Replaced by a newer action', doneAt: new Date() }
  );
  return Command.insertMany(account.links.map((l) => ({
    site: l.site,
    type,
    account: account._id,
    payload: { userId: l.remoteId, ...extra },
    summary,
    ...by(req),
  })));
}

async function forDevice(req, device, type, extra = {}, summary) {
  // An older rename / settings change still waiting is replaced by this one.
  if (['rename_device', 'set_detection', 'update_settings'].includes(type)) {
    await Command.updateMany(
      { device: device._id, type, status: 'pending' },
      { status: 'cancelled', error: 'Replaced by a newer action', doneAt: new Date() }
    );
  }
  const owner = device.owner ? await Account.findById(device.owner).select('_id') : null;
  return Command.create({
    site: device.site._id || device.site,
    type,
    device: device._id,
    account: owner?._id || null,
    payload: { deviceRemoteId: device.remoteId, deviceId: device.deviceId, ...(device.ownerRemoteId && { ownerRemoteId: device.ownerRemoteId }), ...extra },
    summary,
    ...by(req),
  });
}

async function forEvent(req, event, type, extra = {}, summary) {
  return Command.create({
    site: event.site,
    type,
    event: event._id,
    account: event.owner,
    device: event.device,
    payload: { eventRemoteId: event.remoteId, ...extra },
    summary,
    ...by(req),
  });
}

module.exports = { forAccount, forDevice, forEvent };
