const fs = require('fs');
const path = require('path');
const config = require('../config');

// Clip files live on the Pi's disk under CLIPS_DIR. Only files inside that
// folder are ever removed, whatever path a record or MQTT message carries.
function insideClipsDir(filePath) {
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  return resolved.startsWith(path.resolve(config.clipsDir) + path.sep) ? resolved : null;
}

// Deletes a clip file. Returns the bytes freed (0 if it was already gone or is outside the folder).
async function removeFile(filePath) {
  const file = insideClipsDir(filePath);
  if (!file) return 0;
  try {
    const { size } = await fs.promises.stat(file);
    await fs.promises.unlink(file);
    return size;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`[clips] could not delete ${file}: ${err.message}`);
    return 0;
  }
}

module.exports = { insideClipsDir, removeFile };
