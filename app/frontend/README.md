# Frontend

## Prerequisites

- Node.js 24 (22.22.2 or newer also works)
- npm 10 or newer
- Backend API running (default: http://127.0.0.1:8000)

## First-time setup (Git Bash)

```bash
cd app/frontend
cp .env.example .env
npm ci
```

Use `npm install` only to change dependencies, and commit the updated `package-lock.json`.

## Start frontend (Git Bash)

```bash
cd app/frontend
npm run dev -- --host 127.0.0.1 --port 5173
```

Frontend URL:

- http://127.0.0.1:5173/

## Environment variable

Set backend API URL in `app/frontend/.env`:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

The value is read when the app is started or built. Without it the app calls port 8000 of the
host that serves the page.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run lint` | ESLint, warnings fail |
| `npm run typecheck` | TypeScript check of the app and the tests |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright) |
| `npm run build` | Type check of the app and production build in `dist/` |
| `npm run preview -- --host 127.0.0.1 --port 4173` | Serves the production build |

## End-to-end tests

The tests build the app and start it together with the backend in mock mode, so no API key is
needed. Their data goes to `test-results/`, and ports 4199 and 8199 have to be free.

```bash
npx playwright install chromium   # once
source ../backend/.venv/Scripts/activate
npm run test:e2e
```

The backend is started with `python`. Set `NECTAR_PYTHON` to use another Python that has the
packages of `app/backend/requirements.txt`. The first run downloads the embedding model of the
backend.

## Deployment

- Serve `dist/` over HTTPS. The app needs `crypto.randomUUID`, which browsers offer only on HTTPS
  pages and on localhost.
- Set `VITE_API_BASE_URL` before the build. The build also writes the address of the API into the
  Content Security Policy of the page (`csp.ts`), so a new address needs a new build. Without the
  address the build prints a warning, because the page may then call port 8000 of every host.
- Add the address of the app to the CORS list of the backend:
  `NECTAR_CORS_ALLOWED_ORIGINS=["https://app.example.com"]`
- The names of the files in `dist/assets/` change with their content, so they can be served with
  `Cache-Control: public, max-age=31536000, immutable`. This is also true for the folder
  `pdfjs-<version>`, whose files the browser loads only for PDFs that need them.
- Send these headers from the web server, because a page cannot set them itself:

```text
Content-Security-Policy: frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Strict-Transport-Security: max-age=31536000
```
