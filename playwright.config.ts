import { defineConfig, devices } from '@playwright/test';

// E2E_BASE=/r1-diario/ testa o app servido num subcaminho, como no GitHub Pages.
const base = process.env.E2E_BASE ?? '/';
const origin = 'http://localhost:4173';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: origin + base,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
  },
  webServer: {
    command: `VITE_BASE=${base} npx vite build && VITE_BASE=${base} npx vite preview --port 4173 --strictPort`,
    url: origin + base,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: 'iphone', use: { ...devices['iPhone 14'], browserName: 'chromium' } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
});
