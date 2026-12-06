const mongoose = require('mongoose');
const config = require('./index');

async function connectDB(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`[db] connected to ${uri.replace(/\/\/[^@]*@/, '//***@')}`);
}

module.exports = connectDB;
