import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { API_PORT, API_URL, APP_PORT, APP_URL } from './e2e/support/servers'

/** Emptied by Playwright before each run, so no run sees data of an earlier one. */
const OUTPUT_FOLDER = join(import.meta.dirname, 'test-results')
const APP_FOLDER = join(OUTPUT_FOLDER, 'app')
const BACKEND_DATA_FOLDER = join(OUTPUT_FOLDER, 'backend')
/** Has to have the packages of app/backend/requirements.txt. */
const PYTHON = process.env.NECTAR_PYTHON ?? 'python'
const SERVER_START_TIMEOUT_MS = 180_000

export default defineConfig({
  testDir: 'e2e',
  outputDir: OUTPUT_FOLDER,
  // The specs share one backend. Together they send three uploads and start two audits,
  // which is what its rate limits allow in one minute.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: APP_URL,
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: `"${PYTHON}" -m uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT} --log-level warning`,
      cwd: '../backend',
      url: `${API_URL}/health`,
      timeout: SERVER_START_TIMEOUT_MS,
      env: {
        NECTAR_USE_REAL_AGENTS: 'false',
        NECTAR_LOG_LEVEL: 'WARNING',
        NECTAR_MOCK_AUDIT_SECONDS: '3',
        NECTAR_CHROMA_PATH: join(BACKEND_DATA_FOLDER, 'chroma'),
        NECTAR_LOG_FILE_PATH: join(BACKEND_DATA_FOLDER, 'backend.log'),
        NECTAR_AUDIT_REPORT_DIR: join(BACKEND_DATA_FOLDER, 'reports'),
      },
    },
    {
      // The tests run against the production build, which also has the content security policy.
      command: `npx vite build --outDir "${APP_FOLDER}" && npx vite preview --outDir "${APP_FOLDER}" --host 127.0.0.1 --port ${APP_PORT} --strictPort --bypass-lock`,
      url: APP_URL,
      timeout: SERVER_START_TIMEOUT_MS,
      env: { VITE_API_BASE_URL: API_URL },
    },
  ],
})
