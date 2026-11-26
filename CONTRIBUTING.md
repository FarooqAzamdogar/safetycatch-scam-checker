# Contributing to SafetyCatch Mobile

Thank you for helping. This app is used by people who are not technical, often at a moment when someone is trying to cheat them. Two things come before everything else: **what they check never leaves their phone**, and **the app never tells them something is fine when it does not know**.

The suite-wide rules are in [../docs/CONVENTIONS.md](../docs/CONVENTIONS.md). This page covers what is specific to this project.

## Set up

You need Node.js 22.18 or newer and the engine in the sibling folder (`../safetycatch-engine`).

```bash
cd ../safetycatch-engine && pnpm install --frozen-lockfile && pnpm run build
cd ../safetycatch-scam-checker && pnpm install --frozen-lockfile
pnpm run check      # typecheck, tests, build: must pass before you open a pull request
pnpm run smoke      # real-browser test (Chrome or Edge); run it when you touch src/app/ or scripts/
pnpm run serve      # try it at http://localhost:8080/
pnpm run knip       # unused files, exports and dependencies (Knip via pnpm dlx; CI runs it on Linux)
```

No native build tools are needed. TypeScript is run directly by Node (type stripping), so the code uses erasable syntax only: no `enum`, no `namespace`, no constructor parameter properties.

## Where things go

| You want to | Look at |
|---|---|
| change how verdicts are combined, or add an app-level rule | `src/lib/check.ts` and `test/check.test.ts`; describe the rule in `docs/ARCHITECTURE.md` |
| explain a new kind of QR code | `src/lib/qr-view.ts` (`describePayload`), a sample in `test/helpers/samples.ts`, a test in `test/qr.test.ts` |
| change what can be opened | `src/lib/open-policy.ts`. The allowlist is short on purpose; say why in the pull request |
| change a screen | `src/app/views/` and `src/app/styles.css` |
| change detection itself | not here: that is [safetycatch-engine](../safetycatch-engine/) |

Logic without the DOM goes in `src/lib/` and gets unit tests. `src/app/` holds only what needs a browser, and is covered by the smoke test.

## Rules for code

- **Untrusted text everywhere.** Shared text, links, QR payloads, picture pixels, and whatever was stored earlier are hostile. Build the interface with `createElement` and `textContent` (use the `h()` helper). Never `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function`. A test and the Content Security Policy both enforce this.
- **Show untrusted values through `visible()`** (`src/lib/text.ts`) and cap their length. Put links and codes in an element with class `ltr`.
- **No network.** Only the service worker may call `fetch`, and only for the app's own files. A test and a build check enforce this. Do not add a dependency that phones home.
- **Nothing opens without a tap.** Opening goes through `openActionFor` and `requestOpen`. Do not add another path.
- **Fail safe.** When something goes wrong, show "Could not check" or an error message, never a clean verdict.
- **No new runtime dependency** without a strong reason. It must be pure JavaScript or WebAssembly, permissively licensed, maintained, pinned to an exact version, and justified in the README and the NOTICE.
- Regular expressions must be safe on long hostile input: one bounded character class, no nested repetition.
- Keep the page bundle small. Heavy work belongs in the background worker.

## Strings and translations

All interface text lives in `src/lib/i18n/`. English (`en.ts`) is the source. Write for a 12-year-old: short sentences, say what to do, no jargon, no fear.

To change or add a string:

1. Edit `en.ts`.
2. Add the same key to every other language file. The type checker and `test/i18n.test.ts` fail until every language has every key with the same `{placeholders}`.
3. A machine translation is acceptable for the first version of a string. The file header says so.

To add a language: add the file, add it to `LOCALES` in `index.ts`, to the loader in `src/app/locales.ts` and to the test. The engine must support the language too (`SUPPORTED_LOCALES`), otherwise findings stay in English.

**Native speakers: reviews are the most valuable contribution right now.** Read through one language file, fix what sounds wrong or frightening, and say in the pull request that you reviewed it as a native speaker. When a whole file has been reviewed, its `reviewed` flag in `index.ts` can be set and the notice in its header removed.

## Test data

- Reserved example domains only (`example.com`, `*.example`, `*.test`, `*.invalid`). Never a live malicious link.
- Build scam-like sample texts from fragments at run time (see `test/helpers/samples.ts`). Antivirus software may quarantine files that contain realistic attack strings, and may refuse to start a program whose command line contains one.
- No real people's messages, numbers or photos. Pictures are drawn by code. QR pictures come from `test/helpers/qr-encode.ts`.
- Never test with a real device-linking code of a real account.

## Pull requests

- One topic per pull request, with tests.
- `pnpm run check` passes. If you touched the browser part, say that `pnpm run smoke` passes and on which browser.
- If you changed behaviour a person will notice, update `CHANGELOG.md`, and the README if it changes a promise or a limitation.
- If you tested on a real phone, say which phone, system and browser, and which parts of [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md) you ran. Real-phone results are especially welcome.
- Changes to the Content Security Policy, the service worker, the open policy or the share handling get a second reviewer.

## Reporting security problems

Not in public issues. See [SECURITY.md](SECURITY.md).

## Licence

By contributing you agree that your contribution is licensed under Apache-2.0, the licence of this project.
