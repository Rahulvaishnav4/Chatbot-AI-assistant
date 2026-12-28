# AarogyaCare — Hospital AI Assistant

A full hospital AI assistance platform built **on top of the existing VICTUS codebase** (React + Vite + TypeScript, animated 3D assistant orb, voice, memory, graph, settings — all preserved and working). The universal chatbot is now grounded in a hospital database: doctors, departments, appointments, beds, pharmacy, labs, charges and prescriptions — with role-based access for **patients, doctors and admins**, an analytics & response-review dashboard, and Excel exports.

> **Medical safety:** Aarogya provides hospital information and navigation help. It never diagnoses illness and never prescribes or changes medicine. Dosage/timing is shown **only** from a treating doctor's recorded prescription, serious symptoms trigger emergency guidance, and every medical answer carries a disclaimer.

---

## Quick start

```bash
npm install
npm run dev        # http://127.0.0.1:5173 — frontend AND hospital API (/api/*) in one process, zero config
```

The first API request seeds a realistic demo hospital database at `data/hospital-db.json` (persistent on disk). No environment variables are required for local demo use.

Production build / preview:

```bash
npm run build      # typechecks + builds dist/
npm run preview    # http://127.0.0.1:4173 (API included via preview plugin)
```

Tests:

```bash
npm test           # unit tests (legacy engine + offline hospital mirror) — 19 tests
npm run test:api   # end-to-end API smoke tests against the real router — 52 checks
npm run typecheck
```

---

## Demo login accounts

| Role | Email | Password | What you can do |
|---|---|---|---|
| **Admin** | `admin@aarogyacare.in` | `Admin@123` | Everything: manage doctors/departments/medicines, all patients & appointments, users & roles, billing, analytics + response review, Excel downloads, audit log |
| **Doctor** | `dr.sharma@aarogyacare.in` | `Doctor@123` | Own profile, assigned appointments (confirm/complete/cancel), availability & leave, prescriptions you issued |
| **Doctor** | `dr.patel@aarogyacare.in` | `Doctor@123` | Same, scoped to Dr. Meera Patel |
| **Patient** | `patient@demo.in` | `Patient@123` | Priya Verma (PAT-2026-0001): own profile, appointments, prescriptions with dosage, bills, chat history |
| Guest | — | — | Chat, register as patient, track appointments (booking requires sign-in) |

Try in chat (guest): *"Mere pet mein dard ho raha hai"* → clickable MCQs. *"Doctor ki monthly salary kitni hai?"* → blocked for guests/patients/doctors, answered for admins.

---

## Implemented features

### Hospital AI assistant (database-grounded)
- Answers from the hospital database (never invented): doctors & specializations, availability/schedules, joining dates & leave, OPD/emergency services, fees & charges, departments & locations, room/bed availability, lab tests & report times, pharmacy stock & prices, visiting hours, registration/admission procedures, billing info, emergency contacts.
- Verified knowledge base answers first; admin-corrected answers join it instantly.
- Optional server-side LLM (OpenRouter): when `OPENROUTER_API_KEY` is set on the server, the API answers with retrieved hospital facts in context + medical-safety rules. The key never reaches the browser. Client-side provider settings from the original app (Settings → AI & Model, `VITE_VICTUS_*` env) still work as the fallback engine for non-hospital questions.

### Patient registration & appointments
- Full forms with per-field validation, server-side duplicate checks (409), unique `PAT-…` / `APT-…` IDs, success confirmations.
- Appointment form is dependent (department → doctors → date → live slots with booked slots disabled) and rejects past dates, wrong-department doctors and double-booked slots on the server.
- Track any appointment by ID + contact number; signed-in patients/doctors/admins see their scoped lists.

### Excel integration
Every registration, appointment, feedback and contact submission is saved in the server database and included in admin `.xlsx` downloads: **Patient Registrations**, **Doctor Appointments**, **Patient Feedback**, **Contact Requests** (individually or one combined workbook). Files are genuine Office Open XML generated server-side (no client-only storage). Downloads are admin-only and audit-logged.

### MCQ symptom intake
Unclear symptoms start one-question-at-a-time clickable flows (abdominal pain, fever, headache, chest discomfort, cough — plus a generic router). Answers can be changed by tapping a different option (flow restarts from that step). Chest-pain and severe-symptom paths short-circuit to emergency guidance. Final summaries suggest a department/doctor from the database with fees and timings — informational only, always with a disclaimer. An offline mirror (`src/hospital/localEngine.ts`) keeps MCQs working if the API is unreachable.

### Analytics & response review (Admin)
Total conversations/prompts, answered/unanswered/failed, positive/negative feedback, average latency, tokens consumed, estimated cost **only when the provider reports `usage.cost`**, 14-day prompt chart, most frequent questions. Every turn records question, answer, timestamp, status, feedback, MCQ answers, model, token usage and API errors. Admins filter by feedback/verdict/unanswered, mark responses **verified** or **incorrect** (kept separate from user feedback — nothing is auto-labeled true/false), and add corrected answers into the knowledge base.

### Cross-conversation memory
Conversations persist server-side per user (guest device-id for anonymous sessions). Follow-ups like *"Ab mujhe kya karna chahiye?"* in a *new* chat recall your earlier symptom context — scoped strictly to your own account. On sign-in, this browser's existing chats are imported once. Patients can view/delete their server conversations from their dashboard; other users' data is never exposed.

### Role-based access (enforced on the server)
Three roles (admin/doctor/patient) with scrypt password hashing and HMAC-signed expiring tokens. Every route re-derives the role from the database — the client cannot elevate privileges. Salary/financial aggregates are admin-only (chat enforces this too), doctors see only their own appointments/patients, patients only their own prescriptions/bills/appointments, and admin actions write to an audit log.

### Preserved VICTUS features
3D animated assistant (unchanged `Core3D`), voice assistant & Hinglish replies, local memory + knowledge graph, library/document analysis, tools, image/video studios, model settings (OpenAI/OpenRouter/Groq/Gemini/Ollama/custom), themes (light/dark), keyboard shortcuts — all still functional alongside the hospital sections.

---

## Google Sheets sync (patient registrations)

Every patient registration is saved to the hospital database first, then automatically appended as a **new row** in Google Sheets (13 columns: Registration ID, Patient Name, Age, Gender, Email, Mobile, Blood Group, Disease/Health Concern, Address, Additional Message, Registration Date, Registration Time — IST — and Sync Status). Existing rows are never overwritten, and syncs are **idempotent by Registration ID**, so admin retries can never duplicate a row.

**Flow:** form → validation → unique `PAT-…` ID → database record (`Pending`) → Sheets append → status becomes `Synced`. If Sheets is unreachable, the registration still succeeds and the record is marked `Failed` (or stays `Pending` when not configured) for one-click retry in **Admin Dashboard → Google Sheets** (totals, last-synced time, per-record and bulk retry).

**Setup — Option A: Apps Script (recommended, ~2 minutes)**
1. Open your sheet → **Extensions → Apps Script**, paste [`google-apps-script/Code.gs`](google-apps-script/Code.gs), Save.
2. **Deploy → New deployment → Web app** → Execute as **Me**, Who has access **Anyone** → Deploy → copy the Web app URL.
3. Vercel → Settings → Environment Variables → add `GOOGLE_APPS_SCRIPT_URL` = that URL → Redeploy.
4. Test: register a patient — a new row appears in the sheet. (Open the deployed URL in a browser to health-check: `{"ok":true,...}`.)

**Setup — Option B: Sheets API + service account**
Create a Google Cloud service account key (JSON), enable the Sheets API, share the spreadsheet with the service-account email as **Editor**, then set `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (keep the `\n` escapes as-is) and optionally `GOOGLE_SHEET_ID` / `GOOGLE_SHEET_RANGE` (defaults: the AarogyaCare sheet, `Sheet1!A:M`) in Vercel env and redeploy. Credentials are read only on the server — never exposed to the browser.

Admin endpoints: `GET /api/admin/sheets-sync`, `POST /api/admin/sheets-sync/retry` (optional `{patientId}`; omitting it retries all Pending/Failed, max 25 per call).

---

## Database structure

Persistent store: `data/hospital-db.json` locally (seeded automatically; delete the file to re-seed). On Vercel it falls back to `/tmp` — see Limitations for the production-database path.

| Collection | Contents |
|---|---|
| `hospital` | Name, address, phones (incl. emergency/ambulance), OPD & visiting hours, registration/admission/billing procedures |
| `departments` | 11 departments with location, floor, phone, description, head doctor |
| `doctors` | 11 doctors: specialization, qualification, experience, fee, room, joining date, leave window, weekly schedule, bookable slots, bio, rating, **salary (admin-only)** |
| `users` | Accounts with roles (admin/doctor/patient), scrypt password hashes, linked doctor/patient IDs |
| `patients` | Registrations from the form + seeds (`PAT-…` IDs): demographics, problem, blood group, address |
| `appointments` | Bookings (`APT-…` IDs): patient, department, doctor, date, slot, reason, status (Pending/Confirmed/Completed/Cancelled) |
| `prescriptions` | Doctor-issued prescriptions with medicine, dosage, timing, duration, advice (the only dosage source) |
| `medicines` | Pharmacy inventory: price, stock, Rx-required flag, counter location, expiry |
| `rooms` | Wards/rooms with total/occupied beds and per-day charges |
| `labTests`, `charges`, `billing` | Diagnostics with prices/report times/fasting, hospital charge list, patient bill entries |
| `feedback`, `contactRequests` | Patient feedback form + contact form submissions (the Excel sheets) |
| `conversations`, `mcqSessions` | Per-user chat history (cross-conversation memory) and active MCQ intake sessions |
| `analyticsEvents` | One record per chat turn: question/answer/status/model/tokens/latency/errors/feedback/admin verdict |
| `knowledgeBase` | Verified Q&A incl. admin corrections served by the chatbot |
| `auditLogs` | Admin/doctor activity log (sign-ins, CRUD, reviews, exports) |
| `counters` | Sequential PAT/APT ID generators |

All list endpoints are paginated (`?page=&limit=`) with search/filter support.

---

## API overview (`/api/*`)

`GET /health` · `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` · `GET /public/snapshot` (salary-free) · `GET /doctors`, `GET /medicines`, `GET /labs`, `GET /rooms`, `GET /hospital` · `POST /patients/register`, `GET /patients` (scoped) · `POST /appointments`, `GET /appointments` (scoped), `GET /appointments/slots`, `GET /appointments/track`, `PATCH /appointments/:id/status` · `GET /prescriptions/mine`, `GET /billing/mine`, `PATCH /doctor/me/availability` · `POST /feedback`, `POST /contact`, `POST /feedback/response` · `POST /chat` (returns `{fallthrough}` for non-hospital topics so the legacy engine answers), `GET/DELETE /conversations`, `POST /conversations/import` · Admin: `GET /admin/overview`, CRUD `/admin/doctors|departments|medicines`, `GET/PATCH /admin/users`, `GET /admin/billing`, `GET /admin/analytics`, `PATCH /admin/analytics/:id/review`, `GET /admin/export/{patients|appointments|feedback|contact|all}.xlsx`, `GET /admin/audit-logs`.

The same router (`server/router.mjs`) is mounted by Vite in dev/preview and by `api/[...path].js` on Vercel — one audited code path everywhere. (`vercel.json`'s SPA fallback explicitly excludes `/api/*` so API POSTs can never be rewritten to the static index — that exclusion is what prevents 405s on Vercel.)

---

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `HOSPITAL_AUTH_SECRET` | Server (Vercel/env) | Signs session tokens. **Set a long random value in production** (dev default is clearly-marked insecure). |
| `OPENROUTER_API_KEY` | Server only | Enables server-side OpenRouter answers (key never sent to the browser). Optional. |
| `OPENROUTER_MODEL` | Server only | Model id for the above (default `openai/gpt-4o-mini`). |
| `HOSPITAL_DB_PATH` | Server | JSON DB location override (default `./data/hospital-db.json`; `/tmp/hospital-db.json` on Vercel). |
| `VITE_VICTUS_BASE_URL` / `VITE_VICTUS_MODEL` / `VITE_VICTUS_API_KEY` / `VITE_VICTUS_PROVIDER_NAME` / `VITE_VICTUS_CONTEXT` | Browser (`.env.local`) | Legacy VICTUS zero-config model bootstrap — preserved from the original app. Prefer Settings in-app for keys; never commit real keys. |

See `.env.example` for annotated examples.

---

## Deployment (Vercel)

1. Push this repo to GitHub; in Vercel, **Import** it (framework preset: Vite — defaults work; `vercel.json` adds the SPA fallback and the catch-all API function routes automatically).
2. In **Settings → Environment Variables** add at minimum:
   - `HOSPITAL_AUTH_SECRET` — long random string.
   - `OPENROUTER_API_KEY` (+ optionally `OPENROUTER_MODEL`) — for server-side AI answers.
3. Deploy. Frontend is served from `dist/`; every `/api/*` request runs `api/[...path].mjs` → `server/router.mjs`.

**Database on Vercel — read this:** serverless filesystems are ephemeral, so the JSON DB lives in `/tmp` and re-seeds on cold starts (data last-warm-instance only). For durable production data, swap the two functions in `server/db.mjs` (`loadDb`/`persist`) for a hosted DB (e.g. Turso/libSQL, Neon Postgres, Supabase) or a volume-backed host — all routes go through that module, and `HOSPITAL_DB_PATH` can point at a mounted persistent path for self-hosted deploys. Change the demo passwords after first admin sign-in in any real deployment.

---

## Limitations

- **Persistence:** local/dev is fully persistent (`data/hospital-db.json`). Vercel `/tmp` is ephemeral (above). Multi-instance production needs a real database behind `server/db.mjs`.
- **LLM:** server-side OpenRouter is used only when `OPENROUTER_API_KEY` is configured; otherwise answers are database-grounded (plus the original in-browser provider from Settings for general questions). Token counts come from provider responses; cost is displayed only when the provider reports it.
- **Dummy data:** all hospital records are realistic demo data for demonstration, clearly seeded — replace `seedDb()` in `server/db.mjs` with real imports before production use.
- **Email/SMS:** confirmations are in-app only (no mailer configured); wire `sendFeedback`/booking hooks to your provider in production.
- Voice input requires Chrome/Edge (browser SpeechRecognition), as in the original app.
