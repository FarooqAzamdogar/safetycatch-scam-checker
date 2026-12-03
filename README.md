# SafetyCatch Mobile

**Check a message or link before you tap. See what a QR code will do before anything opens.**

SafetyCatch Mobile is the phone companion of the [SafetyCatch](../README.md) suite: an installable, offline web app (PWA). It runs the suite's [detection engine](../safetycatch-engine/) on your own phone and explains the result in plain language. Nothing you check ever leaves the device.

- **Share to check (Android).** In WhatsApp, Messages or the browser, choose **Share**, then **SafetyCatch**. The message and every link in it are checked and you get one clear verdict.
- **Paste to check (every phone, including iPhone).** A big text box and a **Paste** button.
- **Suspicious call?** A one-page offline guide for the moment someone phones as "your bank", "the police" or "your son": when to hang up, what to do next, and how a family code word works.
- **Safe QR scanner.** Point the camera at a code, or pick a photo or screenshot. SafetyCatch tells you **what the code does** ("Links a new device to your WhatsApp account", "Asks you to pay 499.00 INR to Example Store", "Adds the Wi-Fi network “Cafe Guest”", "Opens a Microsoft page where you type a sign-in code") and never opens it by itself.

**Try it: https://safetycatch.github.io/safetycatch-scam-checker/** (open it on your phone; on Android choose **Install** to get SafetyCatch in the Share menu).

**Status: 0.1.0, a test version.** 261 unit tests and 81 real-browser smoke checks pass, on the local build and on the published site (headless Chrome on a desktop). It has **not** been tested on a real phone yet, and the translations are machine translations that still need native speakers. See [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md).

## Who it is for

People who get texts, chat messages and QR codes and want a second opinion before acting, especially those who are not technical: parents, grandparents, small-shop owners, anyone on a cheap Android phone. The interface is in English, Spanish, French, Portuguese, Arabic, Hindi, Urdu and Indonesian.

## What a result looks like

- A big verdict: an **icon, words and a colour** (never colour alone). The five levels of the suite are used: no warning signs found, low, medium, high, critical. If the check could not finish, the app says "Could not check", never "safe".
- **Why**: the top reasons in plain language. **What to do**: the engine's advice. **Details**: every finding with its explanation.
- Every link is shown with its **website name first** (`paypa1.example`), the full link broken into lines with the website underlined, and for international names both what it looks like and its real encoded form (`аpple.example` / `xn--pple-43d.example`).
- **Share this result** sends the verdict as text so that someone can ask a family member. The message itself is not included, and website names are written so that they cannot be tapped (`paypa1[.]example`).

### Nothing opens by itself

| Verdict | Opening a link |
|---|---|
| no warning signs, low | one tap on **Open this link** |
| medium, could not check | a dialog shows the destination and asks again |
| high, critical | a dialog where you must tick "I understand the risk" and wait five seconds |
| "link a device" codes, wallet and authenticator links, links that run code | never opened from SafetyCatch |

## Install on a phone

The app must first be put on an HTTPS web address ([docs/DEPLOY.md](docs/DEPLOY.md)). Then:

- **Android (Chrome):** open the address, open the menu (three dots), choose **Add to Home screen** or **Install app**. After that SafetyCatch appears in the **Share** menu of other apps.
- **iPhone and iPad (Safari):** open the address, tap the Share button, choose **Add to Home Screen**. An iPhone does not show web apps in the Share menu, so use **Paste** and the QR scanner.

The same instructions are in the app under **More**.

## Run it locally

Requirements: Node.js 22.18 or newer, and the engine in the sibling folder.

```bash
cd ../safetycatch-engine && pnpm install --frozen-lockfile && pnpm run build     # once
cd ../safetycatch-scam-checker
pnpm install --frozen-lockfile
pnpm run check        # typecheck + 251 tests + build into dist/
pnpm run serve        # http://localhost:8080/
pnpm run smoke        # real-browser test; needs Chrome or Edge (set CHROME_PATH if it is not found)
```

| Script | What it does |
|---|---|
| `pnpm run typecheck` | `tsc --noEmit` for the app and for the two worker scripts |
| `pnpm test` | Node's test runner on the TypeScript files in `test/` |
| `pnpm run build` | bundles into `dist/`, draws the icons, writes the manifest, the CSP and the service worker, then checks the output |
| `pnpm run check` | typecheck + test + build |
| `pnpm run serve` | static server for `dist/` with the same security headers a real host should send |
| `pnpm run smoke` | drives headless Chrome over the DevTools Protocol with a temporary profile and a fake camera. `SMOKE_SCREENSHOTS=<folder>` saves phone-sized screenshots; `SMOKE_THEME=light` or `dark` picks the theme |

## Privacy

- **Everything is checked on your device.** Messages, links, pictures and camera images are never uploaded. There are no accounts, no ads and no tracking.
- **The camera** is asked for only after you tap **Start the camera**, and the screen explains why first. Frames are looked at in memory and never stored. The camera is switched off as soon as a code is found or you leave the screen.
- **History is off** unless you turn it on. It keeps only the time, the kind of check, the verdict and the website name, in your browser's storage. It never keeps the message, the full link or the content of a code. There is a **Clear the history** button, and turning the history off deletes it.
- The app remembers two settings: the language and whether the history is on.
- Shared text is not left in the address bar or the browser history.

## Network use

**None for your data.** The only network traffic is your browser downloading the app's own files from the address you opened: on the first visit, and when a new version is published. After the first visit the app works without the internet.

How this is enforced, in three layers:

1. **Content Security Policy.** The page may load only its own scripts, styles and icons. `connect-src 'none'`: scripts in the page cannot make any request at all. No inline code, no `eval`, no WebAssembly in the page, no forms that post anywhere, Trusted Types required.
2. **Service worker.** It refuses every request to any other server and never forwards a share.
3. **Background workers.** The worker that runs the engine and the QR decoder deletes its own network functions when it starts. So does the optional text reader's worker (below).

**One download on request.** Reading the text in a screenshot needs a text reader (Tesseract as WebAssembly) and language data, 7 to 9 MB together. They are not part of the app. The first time you tap "Read the text in this picture", the service worker fetches them from the app's own site and keeps them; after that it works offline. The picture is never sent anywhere: it is read in a worker that has no network functions.

The smoke test checks all three in a real browser, and the build fails if the page code contains a network call.

One case you should know about is described under Limitations ("If the offline copy is gone").

## Permissions

| Permission | When it is asked | Why |
|---|---|---|
| Camera | when you tap **Start the camera** | to read QR codes; optional, "Scan from a picture" works without it |
| Clipboard (read) | when you tap **Paste** (some browsers ask) | to paste the copied message; optional, you can paste by hand |
| Share target | when the app is installed on Android | to appear in the Share menu |

No location, no contacts, no notifications, no SMS access, no storage access beyond the picture you choose.

## Limitations

Please read these. A tool that hides its limits is dangerous.

- **"No warning signs found" is not "safe".** The engine uses rules, not a list of known bad websites and no reputation service. A brand-new phishing website with an ordinary-looking name and an ordinary message can pass without a warning.
- **It cannot read your SMS inbox or any other app**, by design. You choose what to check. It also cannot warn you by itself while you are reading a message.
- **No Share menu on iPhone.** iOS does not allow web apps to receive shares. Use Paste and the scanner.
- **Reading text in pictures makes mistakes.** A screenshot of a message can be read on the device, but letters and links can be misread, most of all in photos of a screen, small or decorative fonts and Nastaliq Urdu. The app shows the text it read so you can compare it. It was tested with clean screenshots in Chrome only; on iPhone and Firefox it may say that it cannot read pictures.
- **QR codes can be hard to read** when blurred, tilted, small, on a glossy screen or in poor light, especially on iPhone, where the app has to use its own decoder (see [docs/QR_DECODER.md](docs/QR_DECODER.md)). Dense codes, such as a WhatsApp or Signal linking code, need the camera close. Only QR codes are read, no other barcode types.
- **It sees the code, not where it leads.** It does not follow links, so it cannot see a redirect behind a link shortener or what a page shows after it loads.
- **The first check is slow.** The engine needs one to two and a half seconds to get ready on a fast computer (measured in the smoke test) and probably several seconds on a cheap phone (not measured yet). The app prepares it in the background, but a check right after opening (which is what a share does) waits for it.
- **If the offline copy is gone.** If you clear the site data but keep the installed app, the next share has no service worker to receive it, and Android sends the shared text to the web server the app was installed from. A static host answers with an error and keeps nothing, but the text did leave the phone. Opening the app once restores the offline copy.
- **Languages.** Everything except English is a machine translation that still needs review by native speakers, and many of the engine's explanations exist only in English (the app says so when that happens). The engine's rules know English best; message rules in other languages are partial.
- **Not tested on real phones yet**, and not with screen readers on a phone. The camera preview under the strict media policy is verified only in Chrome, not in Safari. The "Update now" path (a new version replacing an old one) is not covered by the automated tests, and the path for Android's built-in QR detector has only been run with a stand-in detector.
- **Opening an app link** (call, text, payment) hands over to whatever app your phone chooses. What happens when no such app is installed has not been tested.
- The few rules the app adds on top of the engine (for example: dangerous schemes in a QR code are rated like the link analyzer rates them) can be wrong in both directions.

## Languages

English is the source. Spanish, French, Portuguese, Arabic, Hindi, Urdu and Indonesian are **machine translations, flagged "needs native review"** in the app and in each file under `src/lib/i18n/`. Arabic and Urdu are laid out right to left; links and codes always stay left to right. The language follows the browser and can be changed under **More**. Findings and advice are translated by the engine's `localize`.

## Sizes

From `pnpm run build` (minified; gzip in brackets):

| Part | Size |
|---|---|
| Page: `app.js` + `app.css` + `index.html` | 55 kB (19 kB) |
| Camera code (loaded on the first scan) | 3.5 kB (1.6 kB) |
| One language file (only the one in use is loaded) | 12 to 23 kB (about 5 kB) |
| Background worker: detection engine | 453 kB (148 kB) |
| Background worker: QR decoder (loaded only on browsers without their own) | 41 kB (17 kB) |
| Service worker | 3 kB (1.5 kB) |
| Icons, manifest, licence notices | 35 kB (19 kB) |
| **Everything, stored for offline use** | **698 kB (241 kB)** |

The page itself stays small; the engine runs in a background worker so that a slow phone never freezes while it loads.

## Tests

- **251 unit tests** (`node --test`, TypeScript run directly): share-target parsing, link extraction and de-duplication, safe link display, the combined verdict, a view-model for every kind of QR payload, the open policy, history capping, the share text, language catalogs (complete, same placeholders, really translated), the service-worker policy, the manifest and CSP, colour contrast in both themes, the fallback decoder and the still-picture strategy, and the worker's request handler.
- **81 smoke checks** in headless Chrome (`pnpm run smoke`): installs and works offline; the text in an English and an Urdu screenshot is read on the device (first with the one-time download, then offline) and checked; the engine worker starts only after the first paint; scam text is high and an ordinary message is safe; shares arrive by address (GET) and through the service worker (POST, text and picture) with the server switched off; QR pictures drawn by the test's own encoder are decoded by the bundled decoder and classified; **the camera path runs against Chrome's fake camera**; nothing opens without a tap and the friction dialog works; languages and right-to-left; no sideways scrolling at 320 px; history; the camera code and the decoder load only when needed; the path for browsers with their own QR detector (run with a stand-in detector); the CSP blocks every outbound request; no console errors.
- The QR pictures in the tests come from a small encoder written for the tests (`test/helpers/qr-encode.ts`), checked bit for bit against an independent encoder, so the decoder is not tested with its own output.

## Dependencies

Runtime (bundled into `dist/`):

| Package | Version | Licence | Why |
|---|---|---|---|
| [safetycatch-engine](../safetycatch-engine/) | 0.1.0 (`file:../safetycatch-engine`) | Apache-2.0, rules CC-BY-4.0 | All detection. Brings `tldts` 7.6.0 (MIT) with the Public Suffix List (MPL-2.0). |
| [qr](https://github.com/paulmillr/qr) | 0.7.2 (exact) | MIT OR Apache-2.0 | QR decoder for browsers without a built-in one (iPhone, Firefox). Pure JavaScript, no dependencies, 17 kB gzip, last release 2026-09-28. Compared with four alternatives in [docs/QR_DECODER.md](docs/QR_DECODER.md). Only its decoder is shipped. |

Development only: `typescript` 7.0.2, `esbuild` 0.28.2, `@types/node` 24.19.4. No test framework, no browser automation library (the smoke test speaks the DevTools Protocol directly), no UI framework.

`pnpm audit --prod`: 0 vulnerabilities (2026-11-26).

## Documents

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is built, how verdicts are combined, engine issues found
- [docs/DEPLOY.md](docs/DEPLOY.md): hosting on GitHub Pages or any static HTTPS host
- [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md): checklist for a real Android phone and a real iPhone
- [docs/QR_DECODER.md](docs/QR_DECODER.md): why the `qr` decoder was chosen
- [THREAT_MODEL.md](THREAT_MODEL.md), [SECURITY.md](SECURITY.md), [ROADMAP.md](ROADMAP.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

Apache-2.0, see [LICENSE](LICENSE). Third-party notices: [NOTICE](NOTICE); the built app carries them as `licenses.txt`. Copyright 2026 The SafetyCatch Authors.
