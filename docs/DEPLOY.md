# Deploying SafetyCatch Mobile

The build output (`dist/`) is a plain static site. Any host that serves files over **HTTPS** works.

**Published copy:** https://safetycatch.github.io/safetycatch-scam-checker/ (GitHub Pages, first deployed on 4 December 2026 by the workflow below).

## What the host must do

| Requirement | Why |
|---|---|
| **HTTPS** | Service workers, the camera, the clipboard and installing the app only work on secure pages. (`http://localhost` also counts, for development.) |
| Serve `sw.js` from the app's own folder | The service worker controls the folder it is served from. |
| Do **not** cache `sw.js` and `index.html` for a long time | Otherwise updates arrive late. All other files may be cached. |
| Keep all files in one folder | Every address in the app is relative (`./`), so it works at the top of a domain or in any sub-folder. |

The host does **not** need to answer the share target (`POST ./share-target`). The service worker answers it inside the browser.

## Build

Both repositories must sit side by side, because the app uses the engine from `../safetycatch-engine`:

```bash
cd safetycatch-engine && pnpm install --frozen-lockfile && pnpm run build && cd ..
cd safetycatch-scam-checker && pnpm install --frozen-lockfile && pnpm run check      # typecheck, tests, build -> dist/
pnpm run smoke                                         # optional: real-browser test (needs Chrome or Edge)
```

Upload the **contents** of `dist/`.

## GitHub Pages

The workflow is [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml). It runs only when started by hand (**Actions**, then **Deploy to GitHub Pages**, then **Run workflow**) or when a tag such as `v0.1.1` is pushed; ordinary pushes do not publish. Pages is set to Source: **GitHub Actions** in the repository settings. In a fork, set that too before the first run.

After each deploy, run the smoke test against the published copy:

```bash
SMOKE_URL=https://safetycatch.github.io/safetycatch-scam-checker/ pnpm run smoke
```

It runs the same 81 checks as the local run; where the local run shuts its server down, it switches the browser to offline mode. The first run on 4 December 2026 passed 81 of 81.

The workflow checks out this repository and the engine next to each other, builds the engine, runs `pnpm audit --prod` and `pnpm run check`, and publishes `dist/`. Every action is pinned to a commit. If the engine repository is private, give the workflow a token that can read it.

The app will be at `https://<owner>.github.io/<repository>/`. A project site lives in a sub-folder; that is fine because all addresses are relative.

**What GitHub Pages cannot do:** it cannot send custom HTTP headers. The app is built for that:

- The Content Security Policy is also in a `<meta>` tag, which works everywhere.
- `frame-ancestors` and `Permissions-Policy` only exist as headers. Without them the app protects itself from being framed with a script check, and the camera permission keeps its normal browser default (allowed for the page itself, asked for every time).
- The `Referrer-Policy` is also set with a `<meta>` tag.
- The optional text reader (`ocr/`, about 17 MB of files of which a visitor downloads 7 to 9 MB, and only on request) is served like any other file. Its worker needs WebAssembly: on a host with headers the header policy allows it for that worker; on GitHub Pages the worker file has no policy of its own. This was tested with the local server (headers) in Chrome only.

## Hosts with header support (recommended)

`dist/_headers` is written by the build for hosts that read that file (Cloudflare Pages, Netlify). It sets the Content Security Policy as a header for every file, including the worker scripts, plus `Referrer-Policy`, `X-Content-Type-Options`, `Permissions-Policy` (camera for the app itself only) and `Cross-Origin-Opener-Policy`, and `Cache-Control: no-cache` for `sw.js` and `index.html`.

For other servers, send the same headers. They are listed in `src/app/csp.ts`. Example for nginx:

```nginx
location /safetycatch/ {
  add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; manifest-src 'self'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'; frame-ancestors 'none'" always;
  add_header Referrer-Policy "no-referrer" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Permissions-Policy "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=(), display-capture=()" always;
  add_header Cross-Origin-Opener-Policy "same-origin" always;
  location ~ /(sw\.js|index\.html)$ { add_header Cache-Control "no-cache"; }
}
```

Note that the header allows `connect-src 'self'` (the service worker has to download the app's own files) while the page's `<meta>` policy says `connect-src 'none'`. Both apply to the page, so the page cannot connect anywhere. Do not "simplify" the header to `'none'`: the app could no longer be stored for offline use.

Turn off access logs for this site if you can, or at least do not log query strings. A link of the form `…/?text=…` (made by another tool) carries text in the address on the very first visit, before the service worker exists.

## Trying it on a phone before deploying

The camera and installing need HTTPS, so `pnpm run serve` on your computer is not enough for a phone on the same network. Options:

- **Android, USB:** connect the phone, open `chrome://inspect/#devices` on the computer, add a port forwarding rule `8080 -> localhost:8080`, run `pnpm run serve`, and open `http://localhost:8080/` in Chrome on the phone. `localhost` is a secure context, so the camera, the clipboard and offline mode work. Whether Chrome installs a full app (which is what puts SafetyCatch into the Share menu) from `localhost` has not been tried; to test sharing, use a real HTTPS address.
- **Any phone:** deploy to a private preview address of your static host and use that.

## Updating

Deploy the new `dist/`. Each build has a version made of the app version and a hash of all files. The service worker of the new build is installed in the background and waits; people get the new version the next time they open the app, or at once with **More**, then **Update now**. Old caches are deleted when the new version takes over.

## After deploying: checklist

1. Open the site in a private window and check that the page loads.
2. **More** shows "Ready to work without the internet". Switch to flight mode and reload: the app still works.
3. Browser developer tools, Network tab: checking a message makes **no** request.
4. Publish a second build (any small change) and open the app again: **More** shows "A new version is ready", and **Update now** reloads into the new version. This update path is not covered by the automated tests.
5. Run through [MANUAL_TEST.md](MANUAL_TEST.md) on a real Android phone and a real iPhone.
