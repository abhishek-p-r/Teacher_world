# TeacherWorld — End-to-End Educator & Institution Hiring Platform

**TeacherWorld** is a full-stack recruitment, communication, and interview platform connecting **Teachers / Educators** with **Schools, Colleges, Universities, and Coaching Institutions**.

It includes role-based onboarding with email OTP verification, geospatial job discovery, job posting and application tracking, real-time messaging via Socket.io, interview scheduling (including Zoom & live interview rooms), study material sharing, and an AI-powered assistant.

---

## Table of Contents

- [Tech Stack](#tech-stack)
- [System Architecture](#system-architecture)
- [End-to-End Workflows](#end-to-end-workflows)
  - [1. Registration & OTP Verification Flow](#1-registration--otp-verification-flow)
  - [2. Email Delivery Pipeline](#2-email-delivery-pipeline)
  - [3. Authentication & Token Refresh Flow](#3-authentication--token-refresh-flow)
  - [4. Institution Job Posting & Geospatial Search Flow](#4-institution-job-posting--geospatial-search-flow)
  - [5. Application, Messaging & Interview Flow](#5-application-messaging--interview-flow)
- [Project Structure](#project-structure)
- [Database Schema Overview](#database-schema-overview)
- [REST API Reference](#rest-api-reference)
- [Frontend Routes](#frontend-routes)
- [Environment Configuration](#environment-configuration)
- [Local Development Setup](#local-development-setup)
- [Deployment Architecture](#deployment-architecture)

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, Vite 7, React Router v6, Axios, Socket.io Client, Lucide React, `@react-oauth/google`, Leaflet (OpenStreetMap) |
| **Backend** | Node.js, Express 4, Mongoose 7, Socket.io 4, JWT (`jsonwebtoken`), `bcryptjs`, Multer |
| **Database** | MongoDB / MongoDB Atlas (`2dsphere` geospatial index, TTL OTP index) |
| **Email & OTP** | Brevo REST API, Resend REST API, Brevo SMTP Relay, Custom SMTP, Nodemailer (Gmail SMTP fallback) |
| **AI & Integrations** | Google Gemini (`@google/genai`), OpenStreetMap Nominatim & India Post PIN API, Zoom OAuth / Meetings |
| **Hosting** | Frontend on **Vercel** (`frontend/vercel.json`), Backend on **Render** (`render.yaml`) |

---

## System Architecture

```mermaid
flowchart LR
    U["Browser (Teacher / Institution)"] --> FE["React + Vite Frontend (Vercel / localhost:5173)"]
    FE -- "REST API (HTTPS + JWT Bearer)" --> BE["Express API Server (Render / localhost:5000)"]
    FE -- "WebSocket (Socket.io)" --> BE

    BE --> MW["Auth & Role Middleware (JWT + Auto InstitutionProfile)"]
    MW --> CTRL["Domain Controllers (Auth, Jobs, Apps, Profiles, Messages, Interviews, Chat)"]
    CTRL --> DB[("MongoDB Atlas")]
    CTRL --> FS["Local Uploads (/uploads/*)"]

    CTRL --> MAIL["Mailer Pipeline (Brevo API -> Resend API -> SMTP -> Gmail)"]
    CTRL --> GEO["Geocoding (Nominatim + InstitutionProfile coords)"]
    CTRL --> AI["Google Gemini AI"]
    CTRL --> ZOOM["Zoom API"]
```

### Key Architectural Design Decisions

1. **Flexible Route Mounting:** `backend/server.js` mounts API routers on both `/api/<resource>` and `/<resource>` (plus `/api/auth`, `/auth`, `/api`, `/`) to prevent prefix mismatches between local proxies and deployed frontends.
2. **Stateless JWT + Refresh Tokens:** Access tokens expire in `1h` and refresh tokens in `7d` (`backend/src/config/jwt.js`). `frontend/src/lib/auth.js` exposes `refreshAccessToken()` for seamless recovery on `401`/`403` responses.
3. **Auto-Provisioned Profiles:** `authenticateToken` (`backend/src/middleware/auth.js`) resolves `req.user.institutionProfileId` for institution users and auto-creates a minimal `InstitutionProfile` if missing, preventing orphaned accounts from being blocked when posting jobs.
4. **Real-Time Events:** `Socket.io` is attached to the same HTTP server (`global.io`) to deliver private chat messages, typing indicators, interview notifications, and `otp_sent` status events.

---

## End-to-End Workflows

### 1. Registration & OTP Verification Flow

1. User submits registration details on `/register-teacher` or `/register-institution`:
   - Password rules enforced on both client and server: minimum 8 characters, at least one letter, one number, and one special symbol.
2. Backend (`authController.registerTeacher` / `registerInstitution`) validates input, checks `OtpToken.checkRateLimit(email)` (max 6 requests per 5 minutes), upserts an unverified `User` + `TeacherProfile` or `InstitutionProfile`, and generates a cryptographically random 6-digit OTP (`crypto.randomInt`) distinct from recent active tokens.
3. `OtpToken.createHashedOTP` hashes the OTP with `bcrypt`, invalidates prior unused registration OTPs for that email, and sets a 15-minute TTL (`expiresAt`).
4. Backend attempts delivery via the configured email pipeline:
   - **Success:** Returns `201` with `emailSent: true` and `deliveryProvider`.
   - **Dev / Fallback Mode (`NODE_ENV !== "production"` or `ALLOW_OTP_FALLBACK=true`):** Returns `201` with `emailSent: false` and `debugOtp` so local testing continues uninterrupted.
   - **Strict Production Email Failure:** Returns `502` with `otpPending: true`, and the frontend still advances to Step 2 so the user can retry via **Resend OTP** rather than getting stuck on Step 1.
5. User enters the 6-digit OTP on Step 2 (or `/verify-otp`, which is also reachable from unverified `403` login errors). `POST /api/auth/verify-otp` verifies the bcrypt hash (up to 5 attempts per token), marks `User.verified = true`, issues `accessToken` + `refreshToken`, and returns the `user` payload (including `institutionId` for institutions).

### 2. Email Delivery Pipeline

`backend/src/config/mailer.js` reads environment variables dynamically on every send (`getMailerConfig()`) and tries providers in priority order:

1. **Brevo Transactional REST API (`BREVO_API_KEY`)** — HTTPS port 443 (recommended for cloud hosts like Render that block outbound SMTP).
2. **Resend REST API (`RESEND_API_KEY`)** — HTTPS port 443.
3. **Brevo SMTP Relay (`BREVO_SMTP_KEY` + `BREVO_SMTP_USER`)** — port 587 STARTTLS.
4. **Custom SMTP (`SMTP_HOST` + `SMTP_USER` + `SMTP_PASS`)** — port 465/587.
5. **Gmail SMTP (`GMAIL_USER` + `GMAIL_PASSWORD`)** — port 465 SSL then port 587 STARTTLS with `family: 4` IPv4 preference and bounded timeouts.

### 3. Authentication & Token Refresh Flow

- **Email/Password Login (`POST /api/auth/login`):** Validates credentials against `User.password`. If `verified === false`, responds `403` with `requiresVerification: true` so the login page shows a direct **Verify Email / Resend OTP** action.
- **Google OAuth (`POST /api/auth/google/callback`):** Verifies the Google ID token via `google-auth-library` (or access token in `socialAuthController`), creates the user as `verified: true` with an appropriate profile if new, and returns JWT tokens.
- **Password Reset (`POST /api/auth/forgot-password` & `/reset-password`):** Issues a `purpose: "password-reset"` `OtpToken` (with dev `debugOtp` fallback when `NODE_ENV !== "production"` or `ALLOW_OTP_FALLBACK=true`), verifies it via `otpToken.verifyOTP(otp)`, and hashes the new password on `user.save()`.

### 4. Institution Job Posting & Geospatial Search Flow

1. Institution navigates to `/institution/post-job` (`InstitutionPostJob.jsx`).
2. Entering a 6-digit Indian PIN code auto-fills `city` and `state` via `https://api.postalpincode.in/pincode/:pin`. Coordinates can be set manually, picked interactively on `KarnatakaMap` (Leaflet), resolved via browser geolocation, or geocoded via Nominatim.
3. Frontend normalizes `jobType` and `employmentType` to lowercase schema enums (`full-time`, `part-time`, `contract`, `temporary`, `teaching`, `internship`, `freelance`, `remote`) and automatically refreshes expired JWT tokens on `401`/`403`.
4. Backend `jobController.createJob`:
   - Confirms `req.user.role === "institution"` and `req.user.institutionProfileId`.
   - Normalizes list fields (`qualifications`, `responsibilities`, `requirements`, `benefits`), optional dates, numeric fields, and enums.
   - Resolves coordinates in order: **request `latitude`/`longitude` -> server-side Nominatim geocode (5s timeout) -> `InstitutionProfile.coordinates`**. If coordinates are still unavailable, the job is saved without `coordinates` (using a sparse `2dsphere` index on `Job.coordinates`) rather than failing.
5. Teachers browse jobs via `GET /api/jobs` (filtered by `city`, `state`, `pinCode`, `subject`, `search`) or `GET /api/jobs/nearby` / `GET /api/location/nearby` (`$near` geospatial query).

### 5. Application, Messaging & Interview Flow

- **Applications:** Teachers apply via `POST /api/applications`; institutions manage applicants (`applied`, `viewed`, `shortlisted`, `interviewed`, `accepted`, `rejected`) and view aggregated counts via `GET /api/applications/stats/institution`.
- **Messaging:** Real-time 1:1 messaging per application via Socket.io (`join`, `private_message`, `typing`) backed by MongoDB `Message` persistence and unread counts.
- **Interviews & Zoom:** Institutions schedule interviews via `POST /api/interviews` (optionally creating a Zoom meeting or live WebRTC/room session) and can trigger email status notifications via `mailer.sendStatusUpdate`.
- **AI Assistant:** `ChatBot.jsx` sends prompts to `POST /api/chat`, backed by `@google/genai` on the server.

---

## Project Structure

```text
Updated Code/
├── backend/
│   ├── server.js                      # Express + Socket.io bootstrap, CORS, MongoDB retry, route mounts
│   ├── test-connection.js             # MongoDB, Gmail SMTP, and env diagnostic script
│   ├── .env.example                   # Backend environment template
│   ├── seeds/seed.js                  # Database seed script
│   ├── tests/                         # Jest controller tests
│   └── src/
│       ├── config/                    # apiConfig.js, db.js, jwt.js, mailer.js, passport.js
│       ├── controllers/               # auth, socialAuth, job, application, profile, message,
│       │                              # interview, liveInterview, location, material, chat,
│       │                              # institutionTeam, zoom
│       ├── lib/                       # activityLogger.js, geminiClient.js
│       ├── middleware/                # auth.js, checkInstitutionProfile.js, upload.js
│       ├── models/                    # 12 Mongoose schemas (User, OtpToken, Job, etc.)
│       ├── routes/                    # 14 Express route modules
│       └── server.js                  # Re-exports root backend/server.js
│
├── frontend/
│   ├── index.html
│   ├── vite.config.js                 # Vite config + /api dev proxy
│   ├── vercel.json                    # SPA rewrite rules for Vercel
│   ├── .env.example                   # Frontend environment template
│   └── src/
│       ├── App.jsx                    # React Router routes
│       ├── config/api.js              # Centralized API_URL & BASE_URL helper
│       ├── lib/                       # auth.js (token & refresh helpers), socket.js, geminiClient.js
│       ├── hooks/useSocket.js         # Socket.io React hook
│       ├── components/                # Logo, ChatBot, KarnatakaMap, JobsMapView, InterviewList, etc.
│       ├── pages/                     # Full application pages (Auth, OTP, Dashboards, Jobs, etc.)
│       └── screens/                   # Modular teacher/institution screen components
│
├── package.json                       # Root convenience scripts
└── render.yaml                        # Render web service deployment blueprint
```

---

## Database Schema Overview

| Model | File | Key Fields & Indexes |
| --- | --- | --- |
| `User` | `backend/src/models/User.js` | `email` (unique, lowercase), `password` (`select: false`, bcrypt pre-save hook), `name`, `role` (`teacher`, `institution`, `admin`), `verified`, `googleId`, `linkedInId` |
| `OtpToken` | `backend/src/models/OtpToken.js` | `email`, `otpHash`, `purpose` (`registration`, `password-reset`, `username-recovery`), `attempts` (max 5), `used`, TTL index on `expiresAt` (15 min) |
| `TeacherProfile` | `backend/src/models/TeacherProfile.js` | `userId`, `subjects`, `experience`, `degrees`, `certificates`, `resumeUrl`, `marksCardUrl`, `photo`, location & preferences |
| `InstitutionProfile` | `backend/src/models/InstitutionProfile.js` | `userId`, `institutionName`, `type`, `address`, `city`, `state`, `coordinates`, `photo`, Zoom OAuth tokens |
| `Job` | `backend/src/models/Job.js` | `institutionId`, `title`, `subject`, `jobType`, `employmentType`, `pinCode`, `city`, `state`, `coordinates` (sparse `2dsphere` index), `status`, `viewCount`, `applicationCount` |
| `Application` | `backend/src/models/Application.js` | `jobId`, `teacherId`, `institutionId`, `status`, timestamps |
| `Message` | `backend/src/models/Message.js` | `senderId`, `receiverId`, `applicationId`, `content`, read state |
| `Interview` | `backend/src/models/Interview.js` | `teacher`, `institution`, `jobId`, `scheduledDate`, `interviewType`, `zoomMeetingId`, `zoomJoinUrl`, `status` |
| `StudyMaterial` | `backend/src/models/StudyMaterial.js` | `institutionId`, `title`, uploaded file metadata |
| `InstitutionTeamMember` | `backend/src/models/InstitutionTeamMember.js` | `institutionId`, member email/role |
| `ActivityLog` | `backend/src/models/ActivityLog.js` | Audit log for auth, OTP, and user actions |

---

## REST API Reference

Base URL: `<API_BASE>/api` (all domain routers are also mounted without the `/api` prefix).

### Health & Diagnostics
- `GET /` / `GET /api` — Basic server alive response
- `GET /api/health` — Server uptime and MongoDB connection status
- `GET /api/version` — Service version and key endpoints
- `GET /api/debug/token` — Inspects Bearer JWT token (dev diagnostic)
- `GET /api/debug/test-email?to=<email>` — Tests configured email providers and returns `getMailerDiagnostics()`

### Authentication (`/api/auth`)
- `POST /register-teacher` (alias `/register`) — Register teacher & issue registration OTP
- `POST /register-institution` (alias `/register/institution`) — Register institution & issue registration OTP
- `POST /verify-otp` — Verify 6-digit registration OTP and issue JWT access/refresh tokens
- `POST /resend-otp` — Issue a fresh distinct 6-digit OTP (rate-limited)
- `POST /login` — Email/password login (`403` with `requiresVerification: true` if unverified)
- `POST /refresh` — Exchange refresh token for new access/refresh tokens
- `POST /forgot-password` — Send password-reset OTP
- `POST /reset-password` — Verify reset OTP and update password
- `POST /forgot-username` — Recover account email/username
- `POST /google/callback` — Google OAuth login/signup
- `POST /linkedin/callback` — LinkedIn OAuth login/signup

### Jobs (`/api/jobs` & `/api/location`)
- `POST /api/jobs` *(auth: institution)* — Create a new job posting
- `GET /api/jobs` — Search/list active jobs (`city`, `state`, `pinCode`, `subject`, `search`, `skip`, `limit`)
- `GET /api/jobs/nearby` *(auth)* — Geospatial search (`latitude`, `longitude`, `radius`)
- `GET /api/jobs/institution/jobs` *(auth: institution)* — List jobs posted by the logged-in institution
- `GET /api/jobs/:id` — Get job details and increment `viewCount`
- `PUT /api/jobs/:id` *(auth: institution)* — Update job details/coordinates
- `DELETE /api/jobs/:id` *(auth: institution)* — Delete job and related applications
- `GET /api/location/nearby` & `GET /api/location/search` — Location-based job search

### Profiles (`/api/profile`)
- `GET /api/profile/teacher` & `GET /api/profile/teacher/:teacherId` *(auth)*
- `PUT /api/profile/teacher` *(auth: teacher, multipart)* — Update profile, resume, marks card
- `POST /api/profile/teacher/photo|resume|marks-card|certificate` *(auth: teacher, multipart)*
- `POST /api/profile/teacher/education` *(auth: teacher)*
- `GET /api/profile/institution`, `PUT /api/profile/institution`, `POST /api/profile/institution/photo` *(auth: institution)*

### Applications, Messaging, Interviews, Materials & AI
- **Applications (`/api/applications`):** `POST /`, `GET /my-applications`, `GET /job/:jobId`, `GET /institution/applications`, `PATCH /:applicationId`, `PUT /:applicationId`, `DELETE /:applicationId`, `DELETE /institution/:applicationId`, `GET /stats/institution`
- **Messages (`/api/messages`):** `GET /conversations`, `GET /unread-count`, `GET /:applicationId`, `POST /`, `PUT /:applicationId/read`, `DELETE /:messageId`
- **Interviews (`/api/interviews`):** `POST /`, `GET /`, `GET /:id`, `PUT /:id`, `PATCH /:id/status`, `DELETE /:id`
- **Live Interviews (`/api/live-interviews`):** `POST /create-room`, `GET /room-info/:roomName`, `GET /participants/:roomName`, `POST /join/:roomName`, `DELETE /room/:roomName`
- **Zoom (`/api/zoom`):** `POST /create-meeting`, `GET /meetings`, `GET /meeting/:meetingId`, `PATCH /meeting/:meetingId`, `DELETE /meeting/:meetingId`, `GET /meeting/:meetingId/recordings`, `POST /meeting/:meetingId/registrants`, `GET /meeting/:meetingId/participants`, `POST /instant-meeting`
- **Teams (`/api/institution/teams`):** `GET /`, `POST /`, `PUT /:id`, `DELETE /:id`
- **Materials (`/api/materials`):** `POST /`, `GET /`, `GET /my-materials`, `DELETE /:id`
- **AI Chat (`/api/chat`):** `POST /`

---

## Frontend Routes

- **Public & Auth:** `/`, `/jobs`, `/jobs/:id`, `/register-teacher`, `/register-institution`, `/login-teacher`, `/login-institution`, `/verify-otp`, `/forgot-password`, `/forgot-username`, `/social-callback`, `/contact`, `/services`, `/policy`, `/materials`
- **Teacher:** `/dashboard/teacher`, `/teacher/profile`, `/teacher/applications`, `/teacher/messages`, `/teacher/analytics`, `/teacher/notifications`, `/teacher/interviews`, `/teacher/settings`, `/teacher/jobs/:jobId`
- **Institution:** `/dashboard/institution`, `/institution/post-job`, `/institution/edit-job/:id`, `/institution/search-teachers`, `/institution/applications`, `/institution/messages`, `/institution/interviews`, `/institution/teams`, `/institution/billing`, `/institution/settings`

---

## Environment Configuration

### Backend (`backend/.env` — see `backend/.env.example`)

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB Atlas / local connection string (fallback: `mongodb://localhost:27017/teacher-portal`) |
| `JWT_SECRET` | Yes | Secret for signing 1h access tokens |
| `JWT_REFRESH_SECRET` | Yes | Secret for signing 7d refresh tokens |
| `PORT` | No | Server port (default `5000`) |
| `NODE_ENV` | No | `development` or `production` |
| `FRONTEND_URL` | No | Comma-separated allowed CORS origins |
| `BREVO_API_KEY` | Recommended | Brevo REST API key for HTTPS email delivery in production |
| `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` | Recommended | Verified sender identity for Brevo |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Optional | Resend REST API email provider |
| `GMAIL_USER` / `GMAIL_PASSWORD` | Optional | Gmail + 16-char App Password for SMTP fallback |
| `ALLOW_OTP_FALLBACK` | Optional | Set `true` only if you want `debugOtp` returned when email delivery fails |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional | Enables the AI chatbot (`ChatBot.jsx`) |
| `GOOGLE_CLIENT_ID` | Optional | Google OAuth verification |
| `ZOOM_CLIENT_ID` / `ZOOM_CLIENT_SECRET` / `ZOOM_REDIRECT_URL` / `ZOOM_ACCOUNT_ID` | Optional | Zoom interview integration |

### Frontend (`frontend/.env` — see `frontend/.env.example`)

| Variable | Description |
| --- | --- |
| `VITE_API_URL` | Backend API base URL (e.g. `http://localhost:5000/api` for local dev, `https://teacher-world.onrender.com/api` for Render) |
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps API key |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth Client ID |

---

## Local Development Setup

### Prerequisites
- **Node.js** 18+ and **npm**
- **MongoDB** (local instance or MongoDB Atlas URI)

### 1. Install Dependencies
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 2. Configure Environment Files
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```
Update `backend/.env` with your `MONGODB_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, and email/AI keys. Set `NODE_ENV=development` for local development, and set `VITE_API_URL=http://localhost:5000/api` in `frontend/.env` if running against the local backend.

### 3. Verify Backend Connections & Seed (Optional)
```bash
cd backend
node test-connection.js
npm run seed
```

### 4. Run Backend & Frontend
Terminal 1 (Backend on port `5000`):
```bash
cd backend
npm run dev
```

Terminal 2 (Frontend on port `5173`):
```bash
cd frontend
npm run dev
```

### 5. Run Tests
```bash
cd backend && npx jest
cd frontend && npm test
```

---

## Deployment Architecture

- **Backend (Render):** Configured in `render.yaml` (`cd backend && npm install`, `cd backend && npm start`). Use an HTTPS email provider (`BREVO_API_KEY` or `RESEND_API_KEY`) in Render environment variables because outbound SMTP ports `465`/`587` may be restricted on cloud containers. Check `/api/health` and `/api/debug/test-email` after deploy.
- **Frontend (Vercel):** Configured with `frontend/vercel.json` to rewrite all SPA routes to `/index.html`. Set `VITE_API_URL` in Vercel project settings to point to your Render backend `/api` URL.
