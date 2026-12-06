const { Account, Device } = require('../models');
const { contains } = require('../utils/query');

// The search box in the top bar: people by email or name, cars by name or unit id.
async function search(req, res) {
  const text = contains(req.query.q);
  if (!text) return res.json({ users: [], devices: [] });
  const [users, devices] = await Promise.all([
    Account.find({ $or: [{ email: text }, { name: text }] }).select('name email role suspended').sort({ name: 1 }).limit(8).lean(),
    Device.find({ $or: [{ deviceId: text }, { name: text }] }).select('name deviceId owner').populate('owner', 'name email').limit(6).lean(),
  ]);
  res.json({
    users: users.map(({ _id, ...u }) => ({ ...u, id: String(_id) })),
    devices: devices.map(({ _id, owner, ...d }) => ({ ...d, id: String(_id), owner: owner && { name: owner.name, email: owner.email } })),
  });
}

module.exports = { search };
