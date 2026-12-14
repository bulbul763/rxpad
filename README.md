# RxPad

Multi-tenant digital clinical prescription platform built with **Node.js**, **SQLite (`@libsql/client`)**, and vanilla HTML/CSS/JS.

Each registered doctor or clinic operates as an isolated tenant with its own patients, prescriptions, treatment templates, custom items, and print/branding settings—while a central **Admin** account manages all tenants.

---

## Features

- **Multi-Tenant Isolation (`@libsql/client` + SQLite)**
  - Every user account maps to an isolated `tenant_id` in SQLite (`patients`, `prescriptions`, `tenant_kv`, `daily_sequences`, `rx_shares`, `sessions`, `audit_logs`).
  - Automatic daily ID sequences per tenant (`PT-YYYYMMDD-XXXX` and `RX-YYYYMMDD-XXXX`).
- **Authentication & Admin Control Console (`/admin`)**
  - Registration (`/register`), login (`/login`), and scrypt password hashing with `HttpOnly` sessions.
  - Central Admin Console to create, edit, inspect, suspend/activate, reset passwords, delete tenants, view platform audit logs, and impersonate tenant workspaces.
- **Clinical Prescription Writer (`/rx`)**
  - 40,600+ built-in medicine brands (`assets/medicines-data.js`) plus per-tenant custom medicines and remembered dosing defaults.
  - Chief Complaints (C/C), Previous History (including OB/GYN), structured On-Examination (O/E), Investigations, Diagnosis, Bilingual Advice (Bengali + English), and Follow-up.
  - Doctor Profile settings with clinic logo, uploaded **Doctor Signature**, watermark, custom print typography, and left/right A4 print footers.
- **Patient Management (`/patients`)**
  - Dedicated patient registration & directory with blood group, allergies/notes, Rx count, and direct **+ New Rx** launch into `/rx`.
- **Prescription History & Filtering (`/history`)**
  - Unified history view with filters by date range (`Today`, `Yesterday`, `Last 7 Days`, `Last 30 Days`, `This Month`, or custom dates), patient, sex, diagnosis, search (patient, ID, Rx ID, diagnosis, complaints, or medicine), and sort order.
- **Public QR Code & Shareable Prescription URL (`/share/:token`)**
  - Generates an SVG QR code and copyable public URL (`/share/:token`) using `BASE_URL` from `.env`.
  - Responsive mobile/desktop public view with **Print / Save PDF**, uploaded doctor signature, and online-portal verification note.

---

## Getting Started

### Prerequisites
- Node.js `v20+` (verified on `v22.16.0`)

### Installation

```bash
npm install
```

### Configuration (`.env`)

Copy `.env.example` to `.env` and adjust as needed:

```env
PORT=3000
BASE_URL=http://localhost:3000

# Turso (recommended for cloud / multi-instance deployment)
# TURSO_DATABASE_URL=libsql://your-db-name-your-org.turso.io
# TURSO_AUTH_TOKEN=your-turso-auth-token

# Local SQLite fallback (used when TURSO_DATABASE_URL is not set)
# DATABASE_URL=file:./data/rxpad.db
# DATABASE_AUTH_TOKEN=
# ADMIN_EMAIL=admin@rxpad.local
# ADMIN_PASSWORD=Admin@12345
```

- Set `BASE_URL` to your LAN IP or public domain (e.g. `https://rx.example.com`) so generated QR codes and share links point to the right host.
- If `TURSO_DATABASE_URL` and `DATABASE_URL` are omitted, SQLite stores data locally at `./data/rxpad.db`.

### Switching to Turso

1. Create a database on [Turso](https://turso.tech) and get your database URL (`libsql://...`) and auth token.
2. Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to `.env`.
3. *(Optional)* If you already have local records in `./data/rxpad.db`, migrate them into Turso:
   ```bash
   npm run migrate:turso
   ```
4. Start the server (`npm start` or `npm run dev`). Schema tables and the default Admin account are initialized automatically if empty.

### Deploying to Vercel

1. Set the following **Environment Variables** in your Vercel Project Settings:
   - `TURSO_DATABASE_URL` = `libsql://your-db-name-your-org.turso.io`
   - `TURSO_AUTH_TOKEN` = `your-turso-auth-token`
   - `BASE_URL` = `https://your-app.vercel.app`
   - *(Optional)* `ADMIN_EMAIL` and `ADMIN_PASSWORD`
2. Deploy (`vercel.json` + `api/index.js` route all pages and `/api/*` through the serverless handler while serving `css/`, `js/`, and `assets/` from Vercel's CDN).

### Running the Server

```bash
# Production
npm start

# Development (auto-reloads on server changes)
npm run dev
```

Open `http://localhost:3000/`.

### Default Admin Account

On first startup (if no admin account exists), RxPad seeds an admin account using `ADMIN_EMAIL` / `ADMIN_PASSWORD` (defaults below):

- **Email:** `admin@rxpad.local`
- **Password:** `Admin@12345`

---

## Routes

| Route | Description |
| --- | --- |
| `/` | Home page |
| `/login` | Sign in |
| `/register` | Register a new doctor/clinic account |
| `/admin` | Admin Control Console (admin role only) |
| `/rx`, `/rx/:rxId` | Prescription writer / open saved Rx |
| `/patients`, `/patients/register`, `/patients/:id` | Patient directory & registration |
| `/history`, `/history/patient/:patientId` | Prescription history with clinical & date filters |
| `/settings/*` | Doctor profile, display, typography, watermark, backup, database |
| `/templates`, `/advice`, `/custom-items` | Treatment templates, disease advice, and custom items |
| `/share/:token` | Public prescription view (QR / copyable link) & PDF export |

---

## Testing

```bash
npm test
```

Runs the multi-tenant integration suite ([tests/multitenant.test.js](tests/multitenant.test.js)).

---

Created with love by **Dr. Bulbul Ahmed**.
