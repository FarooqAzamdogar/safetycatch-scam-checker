# Architecture

SafetyCatch Mobile is a static web app: a folder of files (`dist/`) that any HTTPS host can serve. There is no server-side code and no account. This page explains how the pieces fit, the rules the app adds on top of the engine, and the engine issues found while building it.

## The pieces

```
        page (app.js, about 44 kB)                    background worker (checker.js, about 453 kB)
 ┌─────────────────────────────────────┐   messages   ┌──────────────────────────────────────────┐
 │ interface, languages, camera,       │ ───────────▶ │ lockdown.ts   removes fetch, XHR, ...     │
 │ canvas, storage, open dialog        │              │ protocol.ts   one request at a time       │
 │                                     │ ◀─────────── │ check.ts      engine -> one result        │
 │ no engine, no decoder, no network   │   results    │ qr-view.ts    "what this QR code does"    │
 └──────────────┬──────────────────────┘              │ safetycatch-engine                        │
                │ register                            │ qr-decode.ts  bundled `qr` decoder,       │
                ▼                                     │               loaded only when needed     │
                                                      └──────────────────────────────────────────┘
        service worker (sw.js, about 3 kB)
  stores every file for offline use, refuses every other server,
  receives shares (POST) and never forwards them
```

| Folder | What is in it |
|---|---|
| `src/lib/` | Pure logic with no DOM: share parsing, link extraction and display, the combined verdict, QR view-models, the open policy, history, settings, the share text, the still-picture search plan, the worker protocol, the message catalogs. Everything here is unit-tested in Node. |
| `src/app/` | The browser part: `main.ts` (start-up and navigation), `views/` (check, scan, result, more), `scanner.ts` (camera and pictures), `open-dialog.ts` (friction), `checker.ts` (talks to the worker), `worker.ts`, `sw.ts`, `csp.ts`, `manifest.ts`, `styles.css`, `index.html`. |
| `scripts/` | `build.ts` (esbuild, icons, manifest, CSP, precache list, safety checks), `serve.ts` (local static server with the security headers), `smoke.ts` (real-browser test over the Chrome DevTools Protocol), `icons.ts` and `png.ts` (icons drawn by code). |
| `test/` | Node test runner tests, plus helpers: a QR encoder written for the tests, a Y4M writer for the fake camera, and synthetic samples. |

### Why a background worker

The engine's message rules are several hundred regular expressions with Unicode word boundaries. A JavaScript engine prepares each of them the first time it runs and again, into a faster form, the second time. Measured on a fast desktop (Node 24), the first two calls of `analyzeMessage` take about 0.9 seconds each, whatever the text; later calls take about a millisecond. On a cheap phone that is several seconds. Run on the page, it would freeze the screen.

So the engine runs in a worker. The page stays responsive and shows "Checking…". When the app is opened normally, the worker is started right after the first screen has been painted and prepares the engine in the background (two passes); choosing a language does not start it. Before, it started before the first screen was drawn and competed with it for the network and the processor (see [PERFORMANCE.md](PERFORMANCE.md)). When the app is opened by a share, the shared text is checked first and the second pass runs after the result is shown. In the smoke test on a desktop (headless Chrome), a check made right after opening the app, or a share that opens it, takes between 1.2 and 2.5 seconds when the computer is idle (up to 5 seconds when it is busy). Later checks take about 20 to 170 milliseconds.

The QR decoder runs in the same worker (it is loaded there only when it is needed). Camera frames are copied to a canvas on the page and their pixels are handed over (transferred, not copied). A side effect: text and pictures from strangers are parsed in a place that has no page to tamper with and no network functions.

### What the page loads

- `app.js`: the interface and the English strings. It contains no engine code, and a build check fails if it ever contains `fetch(`, `innerHTML`, `eval(` and similar calls.
- One small file per language (`chunks/es-….js`), loaded only when that language is used.
- The camera and picture code (`chunks/scanner-….js`), loaded on the first scan.
- `checker.js`: the engine, loaded by the worker, off the main thread. The worker is a module worker, so it can load the QR decoder (`worker/qr-decode-….js`, 41 kB) later, and only when a frame or picture has to be decoded there. On Android phones with Chrome, whose browser has its own detector, the decoder is never loaded.
- Everything is stored by the service worker on the first visit, so later starts need no network.

## One result from several verdicts

`src/lib/check.ts` runs the engine and combines its verdicts.

**For text** (pasted or shared): `analyzeMessage` on the whole text (it also runs the sign-in check on every link and classifies app links such as `tg://login`); then for every web link `analyzeUrl`, `analyzeAuthFlow` (told that the link came in a message, so the level shown on the link matches) and `analyzeQrPayload` (the last one knows what certain links *do*: link a device, connect a wallet, download an app file). If the text is one link and nothing else, the message analyzer is skipped. A link written without a scheme (`example.com/a`) is treated as `https://`, as browsers do.

**For a QR code**: `analyzeQrPayload`. Plain text in a code goes through the text path above.

**Combining rules** (function `combineVerdicts`, all unit-tested):

1. The level is the most severe level of any part.
2. Reasons from all parts are merged and sorted, most severe first. The message analyzer repeats what it finds in links; the copy that names the website is kept.
3. Advice comes from the parts that raised a warning, most severe first, at most four lines. A clean result has no "What to do" section; the verdict line already says that "no warning signs" is not a guarantee.
4. **Fail safe:** if any analyzer failed (`meta.incomplete`), the result is never "safe" or "low". It shows "Could not check" unless another part found something at medium or above.
5. **Partial check:** if the text was cut at 100,000 characters or has more than 10 links, the result is at least "low" with the reason "Not everything was checked".
6. **Sign-in code link in a message:** a device sign-in code page (for example `microsoft.com/devicelogin`) is a real page on a trusted website, so the link analyzer finds nothing and the sign-in analyzer alone says "medium". When that link arrives inside a message, the engine (0.1.1 and later) rates it high (`auth.device-code.from-message`), both in the message check and in the link's own sign-in check. Earlier versions of this app added that rule themselves.

**Opening** (function `openActionFor` in `open-policy.ts`):

| Verdict | What "Open" does |
|---|---|
| no warning signs, low | One tap on the labelled button opens the link in the browser. |
| medium, could not check | A dialog shows the destination and asks again. |
| high, critical | A dialog where the person must tick "I understand the risk" and wait five seconds before "Open anyway" unlocks. The safe button has the focus. |
| "link a device" codes, wallet and authenticator links, `javascript:`, `data:`, `file:`, `intent:`, unknown app schemes | Never opened from the app. For device-link codes the screen says how to do it properly (scan from inside the real app). |

Only `http`, `https`, `tel`, `sms`, `mailto`, `geo` and `upi` can be opened at all, and handing over to another app always asks first. A link inside a risky message is opened with the friction of the whole message, even if the link alone looks harmless. The address that is opened is the normalised address that was analysed, never the raw text.

## Share target

The manifest declares one share target: `POST ./share-target`, `multipart/form-data`, with `title`, `text`, `url` and pictures. A POST keeps the shared text out of the address.

1. Android sends the POST as a navigation. The service worker intercepts it (`classifyRequest` returns `share`), reads the form, stores the text and up to four pictures in a private cache (`safetycatch-scam-checker-share-v1`) and answers with a redirect to `./?share-target=1`.
2. The page reads the stored share, deletes it, removes the flag from the address, and checks: pictures are searched for QR codes first, then the text is checked.
3. A stored share older than ten minutes is ignored and deleted.

The app also understands `./?title=…&text=…&url=…` (GET), for links made by other tools and for tests. The shared text is removed from the address at once.

**Honest limit:** if the app's offline copy was removed (site data cleared) while the app is still installed, there is no service worker to answer the POST, and Android sends the shared text to the web server the app was installed from. A static host answers with an error and stores nothing, but the text did leave the phone. Opening the app once restores the offline copy. See [THREAT_MODEL.md](../THREAT_MODEL.md).

## QR decoding

1. The browser's own `BarcodeDetector` when it exists and supports QR codes (Chrome on Android).
2. Otherwise the bundled `qr` package in the worker ([QR_DECODER.md](QR_DECODER.md) explains the choice).

For still pictures `still-plan.ts` plans up to ten looks at the picture: the whole picture (shrunk to at most 1600 px, or enlarged when tiny), then for big photos nine overlapping half-size pieces at higher resolution. Each look is tried in normal and in inverted colours. All codes in a picture are checked; the riskiest one is shown and the count is mentioned.

## Content Security Policy

Defined once in `src/app/csp.ts`.

- **In the page (`<meta>`):** `default-src 'none'`, own scripts and styles only, `connect-src 'none'` (the page cannot make any network request from script), `form-action 'none'`, `require-trusted-types-for 'script'`. No inline code, no `eval`, no WebAssembly, no remote hosts.
- **Text reader.** `src/app/ocr.ts` (page, loaded on request) asks the service worker to store `ocr/worker.js`, `ocr/core.js` and the language data in a cache of their own (`ocrCacheName()`, kept across updates), takes the language data out of that cache, and hands it with the picture to the reader's worker by message. `ocr/worker.js` is the unchanged tesseract.js worker with `src/app/ocr-guard.ts` placed in front of it by the build. The plan (languages, file names, sizes) is in `src/lib/ocr-plan.ts`.
- **As an HTTP header** (hosts that support `_headers`, and the local server): the same, but `connect-src 'self'` so that the service worker can download the app's own files, plus `frame-ancestors 'none'`, and `'wasm-unsafe-eval'` in `script-src` for the text reader's worker. Both policies apply to the page, so the page still gets `connect-src 'none'` and no WebAssembly.
- On hosts without headers (GitHub Pages), the app refuses to run inside a frame with a script check instead of `frame-ancestors`.
- The service worker refuses every request to another origin, and the worker deletes its own network functions.

## Engine issues found (the engine was not modified)

All of these were fixed in engine 0.1.1. The app now relies on the engine for issues 3 and 4 (the sign-in check in messages, and app links in messages); the other work-arounds are still in place and harmless.

| # | Issue | What the app does about it |
|---|---|---|
| 1 | **Slow start.** The first two calls of `analyzeMessage` take about 0.9 s each on a fast desktop (Node 24), whatever the input: several hundred regular expressions, each with four `[\p{L}\p{M}\p{N}_]` look-arounds per word boundary, are prepared on first use and again when the JavaScript engine optimises them. Expect several seconds on cheap phones. | Runs the engine in a worker and prepares it in the background. |
| 2 | **Dangerous schemes in QR codes are under-rated.** `analyzeQrPayload('javascript:…')`, `data:text/html,…`, `vbscript:…`, `file:…` and `search-ms:…` return `qr.app-link` at **low** ("Opens an app on your device (javascript)"), while `analyzeUrl` rates the same strings critical, high or medium. | Also runs `analyzeUrl` on such payloads and merges the result; the app can never open these schemes. |
| 3 | **Messages do not get the sign-in check.** `analyzeMessage` does not run `analyzeAuthFlow` on links, so a message with a device-code link is "safe". There is also no way to tell `analyzeAuthFlow` "this arrived in a message" other than inventing a referrer. | Ran `analyzeAuthFlow` on every link and added combining rule 6. Since engine 0.1.1: uses the engine's `auth.device-code.from-message` (`analyzeAuthFlow(url, { via: 'message' })`). |
| 4 | **App links inside messages are not seen.** `extractUrls` only finds web links, so "tap to verify: `tg://login?token=…`" is rated low by `analyzeMessage`. | Found such links itself. Since engine 0.1.1: `extractUrls(text, limit, { appLinks: true })` (`findAppLinks`) and passes them to `analyzeQrPayload`. |
| 5 | **Words glued together in details.** Finding parameters are trimmed (`safeEvidence(...).trim()`), which removes the intended leading space of optional parts: "…to Example Store(amount 499.00 INR)", "…for LOJA EXEMPLOin SAO PAULOfor 25.50 BRL", "send bitcoin(0.01) to…". | Shows its own sentence and facts first; the engine's detail text is shown unchanged under "Details". |
| 6 | **"This link" advice for things that are not links.** The default advice of the QR analyzer ("Do not open this link.", "Be careful with this link…") is also given for device-link codes, WalletConnect codes, Wi-Fi and payment codes. | Shown unchanged. |
| 7 | **`extractUrls` compares whole links in lower case**, so two links that differ only in the case of the path count as one. | Documented by a test. The website is the same either way. |
| 8 | **Reverse-DNS app schemes** such as `com.example.app://open` are classified as plain text ("safe") by `analyzeQrPayload`. | Describes any `scheme:rest` payload without spaces as an app link and never opens it. |
| 9 | Minor: a QR code with a bare domain (`example.org/path`) gets "Not encrypted (http)" although no scheme was written (the message analyzer deliberately leaves this finding out). `meta.emv.city`, `amount` and `currency` are not sanitised like `merchant` is. Many message findings have no translation yet (the engine documents this). | Sanitises every value again before showing it; shows a note when explanations are only in English. |
