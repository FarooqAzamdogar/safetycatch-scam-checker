# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Built with detection engine 0.1.17. New warning people will see: "Account scare that sends you to a link", for texts such as "Your account has been locked, recover it immediately, click the link below" or "Si no reconoce este acceso verifique inmediatamente:", in seven languages. These were low before when the link itself looked harmless. Links such as `amazn-verify.<tld>` (a misspelt brand next to "verify" or "login") are now high. On the IMC25 test half, 4,206 of 12,307 reported scam texts are flagged (was 3,886); no honest message in the benchmark sets is newly flagged.
- Built with detection engine 0.1.16: "your bank account is blocked, send your ATM card number and PIN to this number" is now high risk in every app language ("Asks for your card number together with its PIN or security code"). Before, only the Urdu version was flagged; the other seven were low. A bank's own warning ("never share your card number and PIN") is not flagged.
- Built with detection engine 0.1.15. New warnings people will see in the app:
  - a scanned QR code whose link goes through someone else's redirect, a translation proxy or IPFS, or carries an email address ("This code hides where it really goes"; high when both);
  - texts that ask you to "reply Y and reopen this message to activate the link";
  - fake DMV and traffic-ticket texts that threaten your licence or credit score;
  - recruiter messages that promise a daily pay figure.
  New warnings come with translations in all seven languages (machine translation).

### Added

- **Read the text in a screenshot.** When a picture (chosen on the scan screen or shared to the app) has no QR code, the app offers "Read the text in this picture". The text is read on the device by Tesseract (WebAssembly, tesseract.js 7.0.0) in the app's language plus English, then checked like a pasted message. The result says that the text came from a picture, and the text is put in the box on the first screen so it can be compared and corrected.
  - The reader (about 4 MB) and the language data (0.7 to 3 MB per language) are **not** part of the app's first download. They are fetched from the app's own site the first time a picture is read (7 to 9 MB in total, said on the screen before the tap), stored in their own cache that survives app updates, and work offline after that.
  - The page still cannot make any network request and still cannot run WebAssembly. The service worker downloads the files (only the file names it knows), and the reader runs in a separate worker whose network and storage functions are removed before its code starts (`src/app/ocr-guard.ts`). That worker is closed after every picture.
  - Measured in the smoke test (headless Chrome, clean black-on-white text drawn by the browser): an English scam SMS was read and rated high; an Urdu one was read 26 of 26 words correct and rated critical. **Not measured:** real phone screenshots, photos of a screen, Nastaliq Urdu fonts, dark mode, iPhone and Firefox.

- **"Is this call real?"** A short offline guide for the moment of a suspicious phone call, opened from the first screen: seven things a real bank, police officer or relative does not ask for on the phone (codes, a "safe account", installing an app, staying on a video call, secrecy, gift cards or crypto, urgent money for a relative), four steps (hang up, call back on a number you already know, talk to someone, call the bank if you already paid) and how a family code word works. In all eight languages (machine translations, like the rest). The app cannot hear or check a call, and the page says so. One new smoke check.
- With safetycatch-engine 0.1.6 the message check also recognises "pay a fee to withdraw", "safe account", "what to tell your bank", task scams and app files sent by chat, and has Urdu and Arabic patterns.

### Changed

- **Published for testing** at https://safetycatch.github.io/safetycatch-scam-checker/ (GitHub Pages). The deploy workflow moved from `docs/workflows/` to `.github/workflows/deploy-pages.yml`; it runs by hand or on a version tag, never on an ordinary push. `SMOKE_URL=<address> pnpm run smoke` runs the real-browser smoke test against a published copy (offline mode in the browser instead of stopping the server); 81 of 81 checks passed on the published site. Still not tested on a real phone.
- Built with detection engine 0.1.14 (no change for this app: the new engine change is for pasted commands).
- Built with detection engine 0.1.13. More French and Spanish scam texts are recognised: fake Chronopost and Correos parcel texts, fake ANTAI fines, refund lures, "an unknown device is connected to your account", "from [date] you cannot use your account", Colombian "clave dinámica" texts. On real reported scam texts the engine now warns on about 36% in French (was 22%) and 28% in Spanish (was 23%). Genuine Spanish card alerts ("si no la reconoces, llama al 900 ...") are left alone on purpose. False alarms on real French and Spanish SMS are not measured (no public set exists).
- Built with detection engine 0.1.12. Three scams common in India now get a warning: "your bank account is blocked, update your KYC / PAN card", "your electricity will be cut tonight, call the officer" and "your reward points worth Rs …, redeem in cash". Honest FASTag toll messages, UIDAI's "your Aadhaar was used for authentication" and honest reward-point reminders are no longer warned on. On real reported English scam texts the engine now warns on about one in three (was about one in four); the false-alarm rate on real Indian bank SMS is not measured (no public set exists).
- Built with detection engine 0.1.11. "Send the money to this number, it is in the name of ..." on its own now gives only a low-level note; it becomes a warning when the message also gives an excuse for the new number ("my account has a problem", "do not send it to the old number"). That halves the false alarms on real honest Portuguese SMS from Mozambique (1.8 to 1.1 in 100) but warns on fewer of the scams (81% to 55%). Every message warning is now shown in all the app's languages; 33 of them were still in English.
- Built with detection engine 0.1.10. Pasted or scanned messages in **Dutch, German and Italian** are now checked for the common scam texts (bank card "expires", fake bailiff, customs fee, "Hi Mum, new number"), with more patterns for Portuguese, Arabic and Indonesian. A message that speaks as a known company ("DHL: ...") but links to another site now gets a warning of its own; 25 Dutch, Belgian, German, Swiss, Italian, Portuguese and Brazilian companies were added for that check. A message that says "send the money to this number, it is in the name of ..." now gets a warning to call back first (Portuguese and Indonesian); about 1 to 2 honest messages in 100 of that kind are flagged too. The app's own screens are not translated into Dutch, German or Italian. On real reported scam texts the engine warns on about one in four (see the engine's `BENCHMARKS.md`); the false-alarm rate in the new languages is not measured. The engine worker grew to about 199 kB compressed.
- Switched from npm to pnpm 11 (`packageManager: pnpm@11.29.0`, `pnpm-lock.yaml`). pnpm keeps one shared copy of each package on disk and hard-links it into every project, which cut the suite's dependency footprint on a development PC. pnpm 11 is used because it is plain JavaScript; pnpm 12 ships an unsigned native executable. Dependency install scripts are not allowed to run (`pnpm-workspace.yaml`). Package scripts chain with `node --run`. The engine is now linked live (`link:../safetycatch-engine`) instead of copied.
- CI uses `pnpm/action-setup` and current pinned versions of `actions/checkout` and `actions/setup-node`.
- The HTTP header policy now has `script-src 'self' 'wasm-unsafe-eval'` so that the text reader's worker can run WebAssembly. The page's own `<meta>` policy is unchanged (`script-src 'self'`), and both apply to the page.
- The engine's start-up now waits for the browser's "first paint" report (with a 1.5 second fallback) instead of an animation frame, which could fire a few milliseconds early.
- The detection engine's worker (about 170 kB compressed) now starts after the first screen is painted instead of before it, and choosing a language no longer starts it. The smoke test checks this (`docs/PERFORMANCE.md`).
- Requires safetycatch-engine 0.1.1 or later. App links in messages (`tg://login`, `sgnl://linkdevice`, wallet links...) are found by the engine (`extractUrls(text, limit, { appLinks: true })`) instead of the app's own pattern. A sign-in code link in a message is rated by the engine (`auth.device-code.from-message`); the app's own rule and its "A sign-in code link that someone sent you" reason are gone, and the link's sign-in check is no longer listed twice.
- The smoke test uses the shared browser helper (`scripts/browser.ts`): the whole headless browser tree is closed and its temporary profile deleted also after a failure or Ctrl+C, and leftovers of a killed run are removed at the next start.

### Removed

- Unused code: the app's app-link pattern and scheme list, the worker `start()` method, and 9 exports only used inside their own module. `noUnusedLocals` and `noUnusedParameters` are on, and `pnpm run knip` (Knip, run in CI on Linux) checks for unused files, exports and dependencies.

## [0.1.0] - 2026-11-26

First version. Not yet released or deployed; not yet tested on real phones (see [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md)).

### Added

- **Share to check (Android):** Web Share Target in the manifest. "Share, then SafetyCatch" from any app sends text, links and pictures to the app; the service worker receives them and never forwards them.
- **Paste or type to check:** a large text box with a Paste button (clipboard, with a "paste by hand" fallback). Works on iPhone.
- **Safe QR scanner:** camera scanning and "scan from a picture", using the browser's `BarcodeDetector` where it exists and the bundled pure-JavaScript `qr` decoder otherwise. Every decoded code is shown as "What this QR code does" (link a device, connect a wallet, pay someone, join Wi-Fi, sign-in code page, app file, and more) and is never opened automatically.
- **One result screen:** a verdict as icon + words + colour, the top reasons, what to do, the website of every link shown prominently (with the decoded and the real form of international names), expandable details, and "Share this result" as text with untappable links.
- **Friction before opening:** a tap for clean links, a confirmation for medium results, and a tick box plus a five-second wait for high and critical results. "Link a device" codes, wallet links and code-running links are never opened from the app.
- **App-level rules on top of the engine:** a device sign-in code link inside a message is at least high; a partly checked text is never "safe"; a failed check shows "Could not check"; dangerous link schemes in QR codes are also run through the link analyzer; app links such as `tg://login` inside messages are found and classified.
- **Languages:** English, plus Spanish, French, Portuguese, Arabic, Hindi, Urdu and Indonesian as machine translations that need native review. Right-to-left layout for Arabic and Urdu. Automatic choice from the browser language, and a picker.
- **Privacy and offline:** everything runs on the device. Strict Content Security Policy (the page cannot make network connections; Trusted Types required), service worker precache with a versioned cache, no telemetry. Network use: none.
- **Optional local history:** off by default; stores the time, the kind of check, the verdict and the website name only; "Clear the history" button.
- **Install help** for Android (Chrome) and iPhone (Safari), with an honest note that sharing to the app needs Android.
- Detection engine and QR decoding run in a background worker so the screen never freezes. The QR decoder and the camera code are separate files that load only when they are needed.
- Tests with Node's test runner, a real-browser smoke test over the Chrome DevTools Protocol (including a fake camera), and docs: architecture, deployment, manual phone test checklist, QR decoder evaluation.
