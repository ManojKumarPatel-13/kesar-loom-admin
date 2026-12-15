'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const connectDB = require('./lib/db');
const Product = require('./models/Product');
const Inquiry = require('./models/Inquiry');
const AdminUser = require('./models/AdminUser');

const TOKEN_TTL = '7d';
const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // equalises timing for unknown emails

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

/* ----------------------------- helpers ----------------------------- */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function getSecret() {
  if (!process.env.JWT_SECRET) {
    console.error('JWT_SECRET is not set');
    throw new HttpError(500, 'Server is not configured correctly');
  }
  return process.env.JWT_SECRET;
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL),
    maxAge: COOKIE_MAX_AGE_MS,
    path: '/',
  };
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function requireValidId(id) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(400, 'Invalid ID');
}

function parseSizes(value) {
  let list;
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') list = value.split(',');
  else throw new HttpError(400, 'sizes must be a list or comma-separated text');
  return list.map((s) => String(s).trim()).filter(Boolean).slice(0, 30);
}

// Validates and normalises product input. `partial` = PATCH (only supplied fields).
function buildProductData(body, partial) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  const data = {};

  const text = (key, { required = false, max }) => {
    if (body[key] === undefined || body[key] === null) {
      if (required && !partial) throw new HttpError(400, `${key} is required`);
      return;
    }
    if (typeof body[key] !== 'string') throw new HttpError(400, `${key} must be text`);
    const v = body[key].trim();
    if (required && !v) throw new HttpError(400, `${key} cannot be empty`);
    if (v.length > max) throw new HttpError(400, `${key} must be ${max} characters or fewer`);
    data[key] = v;
  };

  text('code', { required: true, max: 40 });
  text('title', { required: true, max: 150 });
  text('category', { required: true, max: 60 });
  text('fabric', { max: 100 });
  text('description', { max: 2000 });
  text('imageUrl', { max: 500 });

  if (data.imageUrl && !/^(https?:\/\/|\/)/i.test(data.imageUrl)) {
    throw new HttpError(400, 'imageUrl must start with http://, https:// or /');
  }

  if (body.price === undefined || body.price === null) {
    if (!partial) throw new HttpError(400, 'price is required');
  } else {
    const raw = body.price;
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    if (!Number.isFinite(n) || n < 0) throw new HttpError(400, 'price must be a number 0 or higher');
    data.price = n;
  }

  if (body.sizes !== undefined && body.sizes !== null) data.sizes = parseSizes(body.sizes);

  for (const key of ['inStock', 'featured']) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'boolean') throw new HttpError(400, `${key} must be true or false`);
      data[key] = body[key];
    }
  }

  if (partial && Object.keys(data).length === 0) {
    throw new HttpError(400, 'No valid fields to update');
  }
  return data;
}

/* ------------------------------ auth ------------------------------- */

const requireAuth = wrap(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : readCookie(req, 'token');
  if (!token) throw new HttpError(401, 'Authentication required');

  const secret = getSecret();
  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch (err) {
    throw new HttpError(401, 'Invalid or expired token');
  }

  const user = await AdminUser.findById(payload.sub).select('-passwordHash');
  if (!user) throw new HttpError(401, 'Invalid or expired token');
  req.user = user;
  next();
});

/* ------------------------------ routes ----------------------------- */

app.get('/api/health', (req, res) => res.json({ ok: true }));

// Static frontend. Served unconditionally (local and Vercel). process.cwd() is
// the project root on Vercel, and vercel.json bundles public/** with this function.
const publicDir = path.join(process.cwd(), 'public');

app.get('/', (req, res, next) => {
  res.sendFile(path.join(publicDir, 'index.html'), (err) => {
    if (err) next(err);
  });
});
app.use(express.static(publicDir));

// Everything below needs the database.
app.use(
  '/api',
  wrap(async (req, res, next) => {
    await connectDB();
    next();
  })
);

app.post(
  '/api/auth/login',
  wrap(async (req, res) => {
    const body = req.body || {};
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    if (!email || !password) throw new HttpError(400, 'Email and password are required');

    const user = await AdminUser.findOne({ email });
    const match = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !match) throw new HttpError(401, 'Incorrect email or password');

    const token = jwt.sign({ sub: user.id, email: user.email }, getSecret(), { expiresIn: TOKEN_TTL });
    res.cookie('token', token, cookieOptions());
    res.json({ token, user: { name: user.name, email: user.email } });
  })
);

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('token', { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { name: req.user.name, email: req.user.email } });
});

app.get(
  '/api/admin/summary',
  requireAuth,
  wrap(async (req, res) => {
    const [totalProducts, outOfStockCount, newInquiriesCount, totalInquiries] = await Promise.all([
      Product.countDocuments({}),
      Product.countDocuments({ inStock: false }),
      Inquiry.countDocuments({ status: 'New' }),
      Inquiry.countDocuments({}),
    ]);
    res.json({ totalProducts, outOfStockCount, newInquiriesCount, totalInquiries });
  })
);

app.get(
  '/api/admin/products',
  requireAuth,
  wrap(async (req, res) => {
    const { category, search, inStock } = req.query;
    const filter = {};

    if (category) filter.category = String(category);

    if (inStock !== undefined && inStock !== '') {
      if (inStock !== 'true' && inStock !== 'false') throw new HttpError(400, 'inStock must be true or false');
      filter.inStock = inStock === 'true';
    }

    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(String(search).trim().slice(0, 80)), 'i');
      filter.$or = [{ title: rx }, { code: rx }, { fabric: rx }, { category: rx }];
    }

    const products = await Product.find(filter).sort({ createdAt: -1 }).limit(500).lean();
    res.json(products);
  })
);

app.post(
  '/api/admin/products',
  requireAuth,
  wrap(async (req, res) => {
    const data = buildProductData(req.body, false);
    const product = await Product.create(data); // duplicate code -> 11000 -> 409 in error handler
    res.status(201).json(product);
  })
);

app.patch(
  '/api/admin/products/:id',
  requireAuth,
  wrap(async (req, res) => {
    requireValidId(req.params.id);
    const data = buildProductData(req.body, true);
    const product = await Product.findByIdAndUpdate(req.params.id, { $set: data }, { new: true, runValidators: true });
    if (!product) throw new HttpError(404, 'Product not found');
    res.json(product);
  })
);

app.delete(
  '/api/admin/products/:id',
  requireAuth,
  wrap(async (req, res) => {
    requireValidId(req.params.id);
    const product = await Product.findByIdAndDelete(req.params.id);
    if (!product) throw new HttpError(404, 'Product not found');
    res.json({ ok: true, id: req.params.id });
  })
);

app.get(
  '/api/admin/inquiries',
  requireAuth,
  wrap(async (req, res) => {
    const { status, inquiryType } = req.query;
    const filter = {};

    if (status) {
      if (!Inquiry.STATUSES.includes(status)) throw new HttpError(400, 'Invalid status filter');
      filter.status = status;
    }
    if (inquiryType) {
      if (!Inquiry.TYPES.includes(inquiryType)) throw new HttpError(400, 'Invalid inquiryType filter');
      filter.inquiryType = inquiryType;
    }

    const inquiries = await Inquiry.find(filter).sort({ createdAt: -1 }).limit(500).lean();
    res.json(inquiries);
  })
);

app.patch(
  '/api/admin/inquiries/:id',
  requireAuth,
  wrap(async (req, res) => {
    requireValidId(req.params.id);
    const status = req.body && req.body.status;
    if (!Inquiry.STATUSES.includes(status)) {
      throw new HttpError(400, `status must be one of: ${Inquiry.STATUSES.join(', ')}`);
    }
    const inquiry = await Inquiry.findByIdAndUpdate(req.params.id, { $set: { status } }, { new: true, runValidators: true });
    if (!inquiry) throw new HttpError(404, 'Inquiry not found');
    res.json(inquiry);
  })
);

app.use('/api', (req, res, next) => next(new HttpError(404, 'Route not found')));

// Anything else that is not a static file or an API route.
app.use((req, res) => res.status(404).type('text/plain').send('Not found'));

/* -------------------------- error handling ------------------------- */

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    if (err.status === 401) res.set('WWW-Authenticate', 'Bearer');
    return res.status(err.status).json({ error: err.message });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || 'value';
    return res.status(409).json({ error: `A record with this ${field} already exists` });
  }
  if (err && err.name === 'ValidationError') {
    const msg = Object.values(err.errors || {}).map((e) => e.message).join('; ') || 'Validation failed';
    return res.status(400).json({ error: msg });
  }
  if (err && err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid value provided' });
  }
  console.error('Unhandled error:', err && err.message ? err.message : err);
  res.status(500).json({ error: 'Something went wrong on the server' });
});

module.exports = app;

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Admin dashboard running at http://localhost:${PORT}`));
}
