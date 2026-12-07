import { defineConfig, devices } from "@playwright/test";

/**
 * Böngészős, végponttól végpontig tartó tesztek (11.9 alfejezet).
 *
 * A tesztek a már futó Docker Compose stacket érik el (alapértelmezés szerint a
 * http://localhost:8080 címen), a gépre telepített Chrome böngészővel, így
 * külön böngésző letöltésére nincs szükség. Futtatás: `npm run test:e2e`.
 * `E2E_SCREENSHOTS=1` esetén a tesztek a dokumentáció képernyőképeit is elkészítik.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    locale: "hu-HU",
    timezoneId: "Europe/Budapest",
    colorScheme: "light",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "asztali",
      testIgnore: /mobil\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], channel: "chrome", viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobil",
      testMatch: /mobil\.spec\.ts/,
      use: { ...devices["Pixel 7"], channel: "chrome" },
    },
  ],
});
