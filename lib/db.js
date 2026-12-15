'use strict';

const mongoose = require('mongoose');

// Cache the connection on `global` so warm serverless invocations (Vercel)
// and dev-server reloads reuse one connection instead of opening new ones.
const cache = global.__kesarLoomMongo || (global.__kesarLoomMongo = { promise: null });

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set');
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!cache.promise) {
    cache.promise = mongoose
      .connect(uri, {
        dbName: process.env.MONGODB_DB || 'kesar_loom',
        serverSelectionTimeoutMS: 8000,
        maxPoolSize: 5,
      })
      .then((m) => m.connection)
      .catch((err) => {
        cache.promise = null; // allow a retry on the next request
        throw err;
      });
  }

  return cache.promise;
}

module.exports = connectDB;
