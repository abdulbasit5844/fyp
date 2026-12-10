const { start } = require('./stack');

// Starts the system once for all tests; the returned function stops it.
module.exports = async () => start();
