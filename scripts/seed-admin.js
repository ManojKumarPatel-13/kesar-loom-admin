'use strict';

// Idempotent: creates the admin if missing, otherwise updates name + password.
// Usage: npm run seed

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../lib/db');
const AdminUser = require('../models/AdminUser');

async function main() {
  const email = (process.env.ADMIN_EMAIL || 'admin@kesarloom.com').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'Admin@12345';
  const name = (process.env.ADMIN_NAME || 'Shop Admin').trim();

  await connectDB();

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await AdminUser.findOneAndUpdate(
    { email },
    { $set: { email, name, passwordHash } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true }
  );

  console.log(`Admin ready: ${user.email} (${user.name})`);
  if (!process.env.ADMIN_PASSWORD) {
    console.log('Using the local demo password. Set ADMIN_PASSWORD in .env before going live.');
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
