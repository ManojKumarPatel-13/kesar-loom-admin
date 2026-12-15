# Kesar & Loom Textiles: Admin Dashboard

Mobile-first inventory and inquiry dashboard (vanilla JS + Express + Mongoose 9). It reads and writes the same MongoDB database (`kesar_loom`) as the customer showroom, using identical `Product` and `Inquiry` schemas.

## Setup

```bash
npm install
cp .env.example .env      # then edit MONGODB_URI and JWT_SECRET
npm run seed              # creates/updates the admin user (safe to re-run)
npm run dev               # http://localhost:3000
```

Local demo login (from `.env.example`): `admin@kesarloom.com` / `Admin@12345`.
Change `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `ADMIN_NAME` before seeding a live database.

## Rebranding for another client

Edit `public/js/config.js` only: `shopName`, `currencySymbol`, `categories`, `inquiryTypes`, and the optional `demoCredentials` box (set `show: false` for production).

## API

| Method | Route | Notes |
| --- | --- | --- |
| GET | `/api/health` | `{ ok: true }` |
| POST | `/api/auth/login` | returns `{ token, user }` and sets an HttpOnly cookie |
| GET | `/api/auth/me` | protected |
| GET | `/api/admin/summary` | protected |
| GET/POST | `/api/admin/products` | `?category=&search=&inStock=`; POST returns 409 on duplicate `code` |
| PATCH/DELETE | `/api/admin/products/:id` | 400 invalid ID, 404 missing |
| GET | `/api/admin/inquiries` | `?status=&inquiryType=`, newest first |
| PATCH | `/api/admin/inquiries/:id` | body `{ "status": "New" | "Contacted" | "Closed" }` |

Protected routes accept `Authorization: Bearer <token>` or the session cookie.

```bash
curl -s localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@kesarloom.com","password":"Admin@12345"}'
```

## Deploy to Vercel

```bash
npm i -g vercel
vercel                    # first deploy / link project
vercel env add MONGODB_URI
vercel env add MONGODB_DB       # kesar_loom
vercel env add JWT_SECRET
vercel --prod
```

Run `npm run seed` locally (with `MONGODB_URI` pointing at the production cluster) to create the admin user. In MongoDB Atlas, allow Vercel's IPs under Network Access (typically `0.0.0.0/0` for serverless).

`vercel.json` sends every request to the exported Express app (`server.js`) and bundles `public/**` into that function via `includeFiles`, so Express serves `index.html` and the static assets in production exactly as it does locally.
