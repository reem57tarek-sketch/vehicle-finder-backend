# Vehicle Finder API

Express + MongoDB API with email-OTP verification, JWT access tokens with rotating refresh tokens, and password recovery.
Requires Node.js 22 or newer.

## Run locally

```bash
npm ci
cp .env.example .env     # fill MONGODB_URI, JWT_SECRET and the email settings
npm start                # or: npm run dev
npm test
```

Swagger (light/dark, with examples): `/api-docs/` · health: `/health` · spec: `/openapi.json`

## Authentication flow

1. `POST /api/auth/register` → a 6-digit code is emailed (valid 10 minutes, 5 attempts).
2. `POST /api/auth/verify-otp` `{ email, otp }` → verifies the account and returns `token` + `refresh_token`.
3. Send `Authorization: Bearer <token>` on protected routes. The token lasts 1 hour.
4. `POST /api/auth/refresh` `{ refresh_token }` → new pair (refresh tokens are single use, 30 days).
5. `POST /api/auth/logout` (this device) · `POST /api/auth/logout-all` (all devices).
6. `POST /api/auth/forgot-password` → code by email → `POST /api/auth/reset-password` `{ email, otp, newPassword }`.

Changing or resetting a password signs out every other device immediately. Passwords need 8-72 bytes with a letter and a number.
Errors look like `{ message, code, requestId }`; validation errors add `errors: [{ field, message }]`.

## Email (Brevo)

1. Create a free account at brevo.com (about 300 emails/day).
2. *Senders, Domains & Dedicated IPs → Senders* → add the sender address and confirm it from its inbox.
3. *SMTP & API → API Keys* → create a key.
4. Set `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY` and `EMAIL_FROM="Vehicle Finder <that-sender@...>"`.

Free-mail senders (gmail.com and similar) work for testing, but Brevo rewrites the sender address and some inboxes (notably Outlook/Hotmail) may file the codes as spam. For production, authenticate your own domain in Brevo (DKIM/DMARC). Resend and SMTP are also supported.

## Deploy

**MonsterASP.NET (Node via IIS):** upload the project to `/wwwroot` with `node_modules` and `web.config`; the settings live in `web.config` (never commit it). Restart the site, then open `/health`.
**Render:** `render.yaml` is included (set the `sync: false` variables). **Docker:** `Dockerfile` is included.

Free hosts sleep when idle and the free Atlas cluster pauses when unused: point an uptime monitor (e.g. UptimeRobot) at `/health` every 5 minutes.

## Security notes

Passwords: bcrypt. OTP codes and refresh tokens: only keyed hashes are stored. Rate limits on all auth routes (per account and per IP), `helmet` headers, no-store caching for API responses, gzip, CORS allow-list, request size limit, redacted logs.
All settings are documented in `.env.example`. Hide the docs in production with `DOCS_ENABLED=false`.

## هيكل المشروع (Route → Controller → Model)

- `routes/` : العناوين + فحص المدخلات + الحماية (validate / authMiddleware)
- `controllers/` : منطق الأعمال (try/catch ثم next(error))
- `services/` : أدوات مساعدة (OTP، التوكنات، الإيميل)
- `models/user.model.js` : **Mongoose Schema** للمستخدم (الحقول، القواعد، الـ indexes، إخفاء الأسرار من الـ JSON)
- `models/User.js` : استعلامات المستخدم (إنشاء / قراءة / تعديل)
- `config/db.js` : الاتصال بـ MongoDB (Mongoose) وإنشاء الـ indexes
