# Roadmap

Version 0.1.0 is built and passes its automated tests on a desktop computer. It has not been deployed and has not been used on a real phone. The order below is the order of work.

## Next: before anyone uses it (0.1.x)

1. **Real-phone testing.** Run [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md) on at least one cheap Android phone, one recent Android phone and one iPhone. The open questions: how long the first check takes on a slow phone, how well the bundled decoder reads codes on iPhone, whether the camera preview works under the strict media policy in Safari, and what happens when an app link has no app to open it.
2. **First deployment** to a static HTTPS host with header support, then the checklist at the end of [docs/DEPLOY.md](docs/DEPLOY.md).
3. **Native review of the seven translations.** They are machine translations. Wording about money and danger has to be right, and not frightening.
4. **Screen-reader pass** with TalkBack and VoiceOver, and a test with people who are not technical. Watch where they hesitate.
5. **Run the smoke test in CI.** The job exists but has never run on a hosted runner.

## Soon (0.2)

- **Text from screenshots.** On-device text recognition, so that a screenshot of a message can be shared and checked. Needs a recognition engine that is small enough, permissively licensed, and works for Arabic, Urdu and Hindi script. Until then the app says clearly that it cannot read text in pictures.
- **A faster start.** The engine needs about a second on a fast computer before its first check (see "Engine issues" in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)). This is an engine change: cheaper word boundaries, or rules loaded per language. The app would then drop its warm-up.
- **Forwarded-message helper for WhatsApp and Telegram.** Recognise the "Forwarded many times" pattern and chain-message tricks, explain what a forward does and does not prove, and make sharing a single message from those apps one tap shorter where the apps allow it.
- **Voice-call guide, next steps.** The guide and the family code word explanation are in ("Is this call real?"). Still open: country-specific lines (official fraud phone numbers such as 1930 in India or 159 in the UK, each with a source), and a large-print one-page version to print for a relative.
- **Better camera scanning.** Tap to focus and zoom where the browser allows it, a choice of camera on phones with several, a visible outline around the detected code, and decoding of dense codes from a zoomed crop when the native detector is used.
- **An optional stronger decoder.** Offer the WebAssembly build of zxing-cpp as a second decoder that is downloaded only when a person asks for it ("Having trouble scanning?"). Costs about 420 kB and a looser script policy, so it stays opt-in. See [docs/QR_DECODER.md](docs/QR_DECODER.md).
- **Other barcode types that carry links** (Data Matrix, Aztec, PDF417), which appear on tickets and parcels.
- **More kinds of QR payloads explained**: national payment formats beyond UPI, Pix and EMV (for example SEPA "Girocode", Swiss QR-bill, Bharat QR details), event and vaccination passes shown as "this is a pass, not a link", and calendar entries.

## Later

- **Native Android wrapper** (Trusted Web Activity) for Google Play and F-Droid. Gives a store listing people can find and trust, and a share target that does not depend on Chrome minting the app. For F-Droid the build has to be reproducible and free of Google libraries, which may need a small WebView wrapper instead.
- **Optional, privacy-preserving reputation lookups.** Off by default and started by a tap. Only designs where the service cannot learn the link are acceptable: a hash-prefix lookup (k-anonymity) or a downloaded, compressed blocklist that is checked on the device. Any network use will be listed in the README.
- **More languages through community review**: Bengali, Swahili, Turkish, Vietnamese, Filipino, Hausa and others, each with a native reviewer. This needs the same languages in the engine.
- **"Explain it to me" mode**: one screen per scam type (parcel fee, "new number", QR device linking, sign-in codes) with a picture, for showing to a family member. Offline.
- **A report hand-off.** After a high or critical result, show how to report the message in the person's country (forward to 7726 where that exists, national fraud lines) without the app sending anything itself.
- **A warning list the person owns.** "Remember that I decided this website is fine" and "always warn me about this sender", stored locally.
- **Reproducible builds and signed releases**, so that a host can prove it serves the published files.
- **An iOS Shortcut** that sends the clipboard or a shared item to the app, as the nearest thing to a share target on iPhone.
- **Desktop hand-off**: scan a code with the phone to check a link that is on a computer screen, without either device sending the link anywhere else.

## Ideas that came up while building

- The engine could classify a link by what it **does** in one call (today that knowledge sits in the QR analyzer, so the app sends every link through it as well).
- A "why was this fine?" section for clean results, listing what was checked, so that "No warning signs found" teaches rather than reassures.
- A practice mode with made-up messages, so that people can try the app before they need it.
- Show the result as a card that fits one screen for screenshots, with the links already made untappable.
- A large-print, high-contrast mode beyond what the system offers.

## Known gaps

- No access to the SMS inbox or to other apps, by design. The app cannot warn by itself.
- No share target on iPhone.
- No reputation data: a new scam website with a neutral name can pass.
- Text in pictures is read with Tesseract, tested only on clean screenshots in Chrome. Open: real phone screenshots and photos of a screen, Nastaliq Urdu, dark mode, iPhone and Firefox (worker policy), a measured error rate per language, and reading chat screenshots so that the two speakers stay apart.
- If the offline copy was cleared while the app stays installed, a share reaches the web server (see the README).
- The first check after a share is slow on slow phones.
- The fallback decoder is weaker than a phone's own scanner on blurred, tilted or very dense codes.
- The translations are unreviewed, and many engine explanations exist only in English.
- Not tested on real phones.
