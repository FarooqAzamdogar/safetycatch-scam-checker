# Security policy

SafetyCatch Mobile reads hostile content (scam messages, links, QR codes, pictures) for people who are not technical, and promises that what they check never leaves their device. We take both seriously.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report privately through **GitHub private vulnerability reporting**: open the repository's **Security** tab and choose **Report a vulnerability**. Include:

- what you found and its impact,
- steps or a small proof of concept (synthetic data only: example domains, made-up codes, no real people's messages),
- the app version (**More**, then **About**), the browser and the phone or computer.

We aim to acknowledge reports within 7 days and to agree a disclosure date with you, normally within 90 days. We will credit you in the CHANGELOG unless you prefer otherwise.

If the problem is in the detection rules or in an analyzer, it probably belongs to [safetycatch-engine](../safetycatch-engine/SECURITY.md); report it there, or here if you are not sure.

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | Yes (current) |

Only the latest release receives fixes.

## Especially interesting

- Anything that is **opened, called or paid without a tap**, or that gets past the tick box and the wait for a high or critical verdict.
- A link, QR payload or message for which the screen shows **a different website or text than what would be opened** (display spoofing, hidden or direction-changing characters, look-alike handling).
- Any **network request** made by the page, the background worker or the service worker to another server, or any way around the Content Security Policy or Trusted Types.
- Any input that reaches an HTML or script sink.
- A **false "no warning signs"** caused by a failure: a crash, a timeout, a truncated check or an analyzer error shown as a clean result.
- A dangerous QR payload that is described as harmless (for example a device-linking or wallet code shown as plain text).
- Shared content that stays in the address, the browser history or storage longer than described, or that is forwarded to a server by the service worker.
- A crafted picture or text that makes the app hang or use excessive memory.
- Supply-chain concerns with the two runtime dependencies (`safetycatch-engine`, `qr`).

Plain detection misses (a scam text the rules do not catch) are not vulnerabilities, but they are very welcome as normal issues in the engine repository, with a defanged sample.

See [THREAT_MODEL.md](THREAT_MODEL.md) for what is in and out of scope.
