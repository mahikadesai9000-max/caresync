# CareSync – cloud deploy (no laptop needed)

## 1. Database (Supabase, free) – ~3 min
1. supabase.com -> New project.
2. SQL Editor -> run `supabase/migrations/20261212_app_state.sql`.
3. Project Settings -> API: copy **Project URL** and the **service_role** key (server only, never in the app).

## 2. Backend (Render, free) – ~5 min
1. Push this project to GitHub.
2. Render -> New -> Blueprint (uses `render.yaml`) or New Web Service: Root Directory `server`, Build `npm install`, Start `node index.js`.
3. Env vars: `NODE_ENV=production`, `TOKEN_SECRET=<openssl rand -hex 32>`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.
4. Open `https://<service>.onrender.com/health` -> should show `{"ok":true,"persistent":true}`.
   (`persistent:false` = Supabase vars missing/wrong -> data will reset on restart.)
5. Free tier sleeps after 15 min idle (first request ~50 s). Open /health before your demo.

## 3. Frontend (Vercel, optional – the APK bundles its own copy)
Import repo, Framework Vite, env var `VITE_API_BASE_URL=https://<service>.onrender.com`.

## 4. Rebuild the APK (Windows cmd, in project root)
```
set VITE_API_BASE_URL=https://<service>.onrender.com
npm install
npm run build
npx cap sync android
cd android
gradlew assembleDebug
```
APK: `android\app\build\outputs\apk\debug\app-debug.apk`. Uninstall the old APK first.

## Local dev
Terminal 1: `npm run server`   Terminal 2: `npm run dev`

## Demo accounts (seeded)
Family 1 (Rajesh): caregiver@caresync.org / son@caresync.org, pw `caregiver123`, patient code `FAM-101`
Family 2 (Sunita): caregiver2@caresync.org, pw `caregiver123`, patient code `FAM-202`
