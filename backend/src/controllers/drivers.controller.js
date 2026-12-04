const { DriverProfile, Device } = require('../models');
const ApiError = require('../utils/ApiError');
const pick = require('../utils/pick');
const bridge = require('../realtime/mqttBridge');

const FIELDS = ['displayName', 'isPrimary', 'isAuthorized'];

async function findOwned(req) {
  const driver = await DriverProfile.findOne({ _id: req.params.id, owner: req.ownerId }).select('+faceEmbeddings');
  if (!driver) throw ApiError.notFound('Driver not found');
  return driver;
}

async function list(req, res) {
  const drivers = await DriverProfile.find({ owner: req.ownerId }).select('+faceEmbeddings').sort({ createdAt: 1 });
  res.json(drivers);
}

async function create(req, res) {
  const driver = await DriverProfile.create({ ...pick(req.body, FIELDS), owner: req.ownerId });
  res.status(201).json(driver);
}

async function update(req, res) {
  const driver = await findOwned(req);
  driver.set(pick(req.body, FIELDS));
  await driver.save();
  await bridge.publishDriversForOwner(req.ownerId);
  res.json(driver);
}

async function remove(req, res) {
  const driver = await findOwned(req);
  await driver.deleteOne();
  await bridge.publishDriversForOwner(req.ownerId);
  res.status(204).end();
}

const ENROLL_MESSAGES = {
  preview: 'Starting the camera…',
  capture: 'Capturing. Hold still and look at the camera.',
  cancel: 'Enrollment cancelled',
};

// Drives face enrollment on the edge device: 'preview' streams the camera view
// to the app, 'capture' takes the photo and face samples, 'cancel' stops.
// Progress and the result arrive over the WebSocket.
async function enroll(req, res) {
  const action = req.body?.action || 'preview';
  if (!ENROLL_MESSAGES[action]) throw ApiError.badRequest('action must be preview, capture or cancel');
  const driver = await findOwned(req);
  const device = await Device.findOne({ owner: req.ownerId, ...(req.body?.deviceId && { _id: req.body.deviceId }) });
  if (!device) throw ApiError.badRequest('Pair a device before enrolling a driver');
  if (!device.online && action !== 'cancel') throw ApiError.conflict('The vehicle unit is offline');
  bridge.requestEnrollment(device, driver, action);
  res.status(202).json({ message: ENROLL_MESSAGES[action] });
}

const MAX_PHOTOS = 5;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** JPEG, PNG or WebP by their first bytes (never trust the file name or type). */
function imageKind(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

// Enrollment from photos taken with the phone's camera or picked from its gallery
// (1 to 5 photos of the driver). The vehicle unit finds the face, checks each photo
// and computes the embedding with the same model as its own camera; the result
// arrives over the WebSocket like a camera enrollment.
async function enrollPhotos(req, res) {
  const photos = req.body?.photos;
  if (!Array.isArray(photos) || photos.length < 1 || photos.length > MAX_PHOTOS) {
    throw ApiError.badRequest(`Send between 1 and ${MAX_PHOTOS} photos`);
  }
  const clean = photos.map((p, i) => {
    const b64 = typeof p === 'string' ? p.replace(/^data:[^,]*,/, '').replace(/\s/g, '') : '';
    if (!b64 || !BASE64.test(b64)) throw ApiError.badRequest(`Photo ${i + 1} is not a valid image`);
    const bytes = Buffer.from(b64, 'base64');
    if (bytes.length > MAX_PHOTO_BYTES) throw ApiError.badRequest(`Photo ${i + 1} is too large (6 MB at most)`);
    if (!imageKind(bytes)) throw ApiError.badRequest(`Photo ${i + 1} must be a JPEG, PNG or WebP image`);
    return b64;
  });
  const driver = await findOwned(req);
  const device = await Device.findOne({ owner: req.ownerId, ...(req.body?.deviceId && { _id: req.body.deviceId }) });
  if (!device) throw ApiError.badRequest('Pair a device before enrolling a driver');
  if (!device.online) throw ApiError.conflict('The vehicle unit is offline: it is needed to read the face from the photos');
  bridge.requestPhotoEnrollment(device, driver, clean);
  res.status(202).json({ message: `Checking ${clean.length} photo${clean.length === 1 ? '' : 's'} on the vehicle unit…` });
}

async function clearEmbeddings(req, res) {
  const driver = await findOwned(req);
  driver.faceEmbeddings = [];
  driver.photo = null;
  await driver.save();
  await bridge.publishDriversForOwner(req.ownerId);
  res.json(driver);
}

module.exports = { list, create, update, remove, enroll, enrollPhotos, clearEmbeddings, MAX_PHOTOS };
