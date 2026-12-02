# Threat model

SafetyCatch Mobile is a web app that reads hostile content (scam messages, links, QR codes, pictures) on behalf of people who are not technical, and tells them what it will do. This page lists what it protects, from whom, and what it does not cover.

## What we protect

| Asset | Why it matters |
|---|---|
| **The person's decision** | The verdict must not say "no warning signs" when the check failed or was incomplete, and must never push someone toward a risky step. |
| **What the person checks** | Messages, links, QR payloads (which can hold Wi-Fi passwords, payment details, one-time-code secrets, device-linking tokens), pictures, camera frames. None of it may leave the device. |
| **The device's actions** | The app must never open a link, start a payment, link a device or call a number by itself. |
| **The app's integrity** | Hostile input must not be able to run code in the app, change what it shows about another check, or make it talk to a server. |
| **Local data** | Settings and the optional history in the browser's storage. |

## Who attacks

1. **The sender of a message, link or QR code** (the main attacker). Controls every byte of the text, link or payload and, for pictures, every pixel. Wants the person to tap, scan, pay or type a code. May craft input to crash the check, to look harmless, to break the page layout, to hide characters, or to make the result screen show something misleading.
2. **A page that links to or frames the app.** Can send someone to the app with text in the address (`?text=…`), or try to put the app in a frame and trick taps (clickjacking).
3. **Someone with the phone in hand** for a moment (a partner, a relative, a thief with an unlocked phone). Can read the history if it is on.
4. **The web host and the network.** Deliver the app's files. A hostile or compromised host can replace the app.
5. **A dependency.** The engine, the `qr` decoder and `tldts` run inside the app.

## Trust boundaries and defences

**Hostile text and payloads into the engine and the interface**

- The engine is synchronous, never throws, caps its input at 100,000 characters and has no network code. The app caps input too and treats a failed analyzer as "Could not check".
- The engine and the QR decoder run in a **background worker** with no page to tamper with. The worker deletes its own network functions before the engine is loaded.
- The interface is built only with `createElement` and `textContent`. There is no `innerHTML` in the source (a test checks this) and Trusted Types are required by the policy, so a string cannot become markup or script.
- Everything shown from untrusted input is sanitised and capped (`src/lib/text.ts`): invisible and direction-changing characters are spelled out as `<U+202E>`, so a name or link cannot hide characters or reverse its reading order. Values placed inside sentences are wrapped in Unicode isolates. Links and codes are always laid out left to right.
- Links show the **registrable domain** first, so `https://paypal.com@evil.example/` and `https://paypal.com.evil.example/` are shown as `evil.example`. International names show both the look-alike form and the real encoded form.

**From a verdict to an action**

- Nothing opens without a tap. The schemes that can be opened at all are an allowlist (`http`, `https`, `tel`, `sms`, `mailto`, `geo`, `upi`); `javascript:`, `data:`, `file:`, `intent:` and unknown schemes can never be opened, and the scheme is checked again at the moment of opening.
- The address that is opened is the normalised address that was analysed, not the raw text. For QR links the app refuses to offer opening if its address differs from the one the engine reports.
- High and critical verdicts need a tick box and a five-second wait. Device-linking codes, wallet links and authenticator links are never opened from the app.
- Links open in a new browsing context with `noopener noreferrer`, so the opened page learns nothing about the app.

**The page and the network**

- Content Security Policy: own files only, `connect-src 'none'` for the page, no inline code, no `eval`, no WebAssembly in the page, `form-action 'none'`, `base-uri 'none'`, Trusted Types.
- The service worker refuses every request to another origin and every method except GET, with one exception: the share-target POST, which it reads itself and never forwards.
- The optional text reader (Tesseract, WebAssembly) parses untrusted pictures. It runs in its own worker, which gets the picture and the language data by message, has its network and storage functions removed before the reader's code starts, can load exactly one script (the reader, from the app's own folder) and is closed after every picture. The service worker downloads the reader's files only from the app's own `ocr/` folder and only the file names it knows.
- Framing: `frame-ancestors 'none'` where the host can send headers, and a script check that refuses to run inside a frame everywhere else.
- No third-party scripts, fonts, analytics or CDNs. The build fails if the page code contains a network call or a remote address.

**Shares**

- A share arrives as a POST handled inside the browser by the service worker. The text never appears in the address. It waits in a private cache for at most ten minutes and is deleted when read.
- A link of the form `?text=…` is also accepted. The text is taken out of the address immediately. Someone could send such a link pre-filled with harmless text to make the app show a clean result; the result screen therefore always shows what was checked and that it was "Shared to SafetyCatch".

**Local data**

- The history is off by default, stores no message, no full link and no code content, is capped at 50 entries, and is validated again when read. It is not encrypted: anyone who can open the browser profile can read it. That is why it holds so little.

**Supply chain**

- Two runtime dependencies, pinned to exact versions, with a lock file; `pnpm audit --prod` is part of CI. No install scripts are needed. The `qr` decoder is one readable JavaScript file with no dependencies of its own.
- GitHub Actions are pinned to commit hashes with read-only permissions.

## Out of scope and known gaps

- **A compromised or hostile host.** Whoever serves the files controls the app. Use a host you trust, or host it yourself; reproducible builds and signed releases are on the roadmap. The service worker keeps serving the stored version, but an attacker who controls the host can publish an "update".
- **A share without a service worker.** If the site data was cleared but the app is still installed, Android posts the shared text to the web server. The app cannot prevent this. It is described in the README.
- **A compromised phone or browser**, malicious browser extensions, screen recorders, keyboards that upload what is typed, and other people looking at the screen.
- **What a link leads to.** The app never fetches anything, so it cannot see redirects, the content of a page, or whether a website is on a blocklist. New phishing websites with neutral names pass.
- **Detection accuracy.** The engine is rule-based and can be wrong in both directions. Attackers can read the open rules and write around them.
- **Other barcode types** are not read.
- **Text read from a picture can be wrong**, and a scammer can make a picture that is read wrongly on purpose (odd fonts, low contrast). A misread message can pass without a warning. The app shows the text it read.
- **A flaw in the text reader.** Tesseract and Leptonica are large C++ programs. A crafted picture that breaks them is contained by WebAssembly and by the worker having no network or storage, but it could make the reader return any text. The header policy allows WebAssembly (`'wasm-unsafe-eval'`) for that worker; the page's own policy does not.
- **Worker policy differs by browser.** The design relies on a worker following the policy of its own file. A browser that applies the page's policy to the worker instead will refuse the reader (the app then says it cannot read pictures); it does not make the page weaker.
- **The browser's own decoder.** On Android the QR code is decoded by the browser (`BarcodeDetector`), which this project does not control.
- **Denial of service by huge or odd input** is limited by size caps, time limits in the decoder and a 45-second timeout for the worker, but a crafted picture or text could still make one check slow.
- **Clickjacking on old browsers** that ignore both the header and the script check.

## Questions for reviewers

- Can any input make the result screen show text or a website name that differs from what will be opened?
- Can any input reach an HTML or script sink despite Trusted Types?
- Is there any path on which something is opened, called or paid without a tap?
- Can a crafted QR payload or picture make the worker hang or use excessive memory?
