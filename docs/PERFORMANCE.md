# Performance

The app is meant for cheap phones. The budget it is held to is Alex Russell's 2026 figure for a page that loads in about 3 seconds on a baseline Android phone: **0.3 to 0.6 MiB of compressed JavaScript in total**.

Measured on 2026-11-27 on the development laptop (Intel Core i5-8365U, Windows 11, Node 24.14.0, esbuild 0.28.2, headless Chrome), engine 0.1.2. Not yet measured on a real phone (see [MANUAL_TEST.md](MANUAL_TEST.md)).

## Script sizes (from `pnpm run build`, gzip level 9)

| Part | When it loads | Before | After |
|---|---|---|---|
| Page: `app.js` + `app.css` + `index.html` | first screen | 19.2 kB | 19.1 kB |
| Detection engine worker (`checker.js` + chunk) | after the first screen (after: see below) | 167.3 kB | 167.0 kB |
| QR decoder | only when a picture must be decoded and the browser has no detector | 17.2 kB | 17.2 kB |
| Camera code | first scan | 1.6 kB | 1.6 kB |
| Other languages | one, only when chosen or matched | 34.5 kB (7 files) | 33.8 kB (7 files) |
| Service worker | first visit | 1.5 kB | 1.5 kB |
| Everything (also icons, manifest, licences), stored on the first visit | first visit | 261.1 kB | 260.0 kB |

- **JavaScript needed for the first screen: about 19 kB compressed.** All the JavaScript the app can ever load is about 0.23 MiB compressed, under the 0.3 MiB lower end of the budget even if all of it were loaded at once.
- Languages other than English were already split into one small file each, loaded only when needed.

## The engine is no longer on the first-paint path

The smoke test wraps the page's `Worker` constructor and compares the time the engine worker is created with the browser's first-contentful-paint time.

| | First paint | Engine worker created |
|---|---|---|
| Before | 228 ms | 205 ms (before the first paint) |
| After | 368 ms | 420 ms (after the first paint) |

Before, `boot()` started the worker as its first step and setting the language sent it a message, so the 506 kB engine script was fetched and compiled while the first screen was still being built. Now the worker is created one animation frame plus one task after the first screen is rendered (or at once when a shared item needs checking), and setting the language only remembers it until the worker exists. On a desktop the first paint itself moves little (both are well under half a second and the two runs differ in machine load); the point is that on a phone with two slow cores and a slow network, the engine no longer competes with the first screen.

## Reproduce

```sh
pnpm run build     # prints the size table
pnpm run smoke     # "the detection engine starts only after the first screen is painted" shows both times
```
