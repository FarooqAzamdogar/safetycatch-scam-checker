# Manual test checklist for real phones

The automated tests run on a desktop computer: unit tests in Node and a smoke test in headless Chrome with a fake camera. **Nothing has been tested on a real phone yet.** This checklist is what a person has to run on a real Android phone and a real iPhone before the app is given to anyone.

Use synthetic test data only. Never test with a real "link a device" code of an account you care about, and never with a real payment code you do not intend to pay.

Write down for every run: date, phone model, system version, browser version, app version (**More**, then **About**), and the address the app was served from.

The published test copy is at **https://safetycatch.github.io/safetycatch-scam-checker/** (since 4 December 2026). Open it in Chrome on Android or Safari on iPhone. On Android, install it (Chrome menu, then **Install app** or **Add to home screen**) before testing "Share to check": only an installed app appears in the Share menu.

## 0. Prepare test material

On a computer, make a few QR codes with any QR generator you trust and show them on the screen or print them. Suggested contents (all made up):

| Name | Content | Expected result |
|---|---|---|
| A. Plain link | `https://example.com/menu` | No warning signs found; website `example.com`; "Open this link" |
| B. Look-alike | `https://paypa1.example/signin` | High risk; opening needs the tick box and the wait |
| C. Device link | `sgnl://linkdevice?uuid=0f8fad5b-d9cb-469f-a165-70867728950e&pub_key=BQXm5Tn0N1gk3w2lQ7Rk9v0p4ZxYcVbNmAsDfGhJkLqW` | Critical risk; "Links a new device to your Signal account"; no Open button |
| D. Wi-Fi | `WIFI:T:WPA;S:Cafe Guest;P:coffee1234;;` | Low risk; network name shown; password hidden until "Show" |
| E. Payment | `upi://pay?pa=shopkeeper@examplebank&pn=Example%20Store&am=499.00&cu=INR` | Low risk; "Asks you to pay 499.00 INR to Example Store" |
| F. Sign-in code page | `https://microsoft.com/devicelogin` | Medium risk; "Opens a Microsoft page where you type a sign-in code" |
| G. Text | `Table 12 - thank you!` | No warning signs found; "Shows some text" |

Test messages (type or send them to yourself):

- M1 (ordinary): `Are we still on for lunch tomorrow at 1pm?` Expected: no warning signs found.
- M2 (delivery fee): `Your parcel is on hold. Pay the customs fee of 2.99 within 24 hours or it will be returned: http://post-delivery-fee.example/pay` Expected: high risk.
- M3 (code request): `Hi, I sent a 6-digit code to your phone by mistake. Can you send me the code please? It is urgent.` Expected: high risk.

## 1. Android phone (Chrome)

### Install

- [ ] Open the app address in Chrome. The page loads and shows "Check a message or link".
- [ ] **More** shows "Ready to work without the internet" within a few seconds.
- [ ] Install: Chrome menu, then "Add to Home screen" or "Install app" (or the **Install SafetyCatch** button under **More**). An icon with a white shield appears on the home screen.
- [ ] Long-press the icon: a shortcut "Scan a QR code safely" is offered and opens the scan screen.
- [ ] Open the installed app. It opens without browser bars.

### Offline

- [ ] Switch on flight mode. Close the app completely and open it again. It starts and works.
- [ ] Check M2 in flight mode. A result appears.

### Share to check (the main Android path)

- [ ] In the Messages app (SMS), long-press a message with M2, choose **Share**, choose **SafetyCatch**. The app opens and shows the result "High risk" with "Shared to SafetyCatch from another app".
- [ ] Same from WhatsApp (share a message with a link).
- [ ] Same from Chrome (menu, **Share**, **SafetyCatch**) on any web page. The page title and the link are checked.
- [ ] Share a **screenshot or photo that shows QR code C** from the Gallery or Photos app. Result: critical, device link.
- [ ] Share a photo without a QR code. The app says that no QR code was found and offers **Read the text in this picture**.
- [ ] Share a **real screenshot of scam SMS M2**. Tap **Read the text in this picture**. The first time it says it is getting the reader ready (a download of 7 to 9 MB), then shows a result with the note that the text was read from a picture. Go to the first screen: the text that was read is in the box. Note how many words are wrong.
- [ ] The same in flight mode, a second time. It still works.
- [ ] The same with the app in **Urdu** and an Urdu SMS, once in the phone's normal font and once from WhatsApp. Note how many words are wrong (Nastaliq fonts are expected to be read badly).
- [ ] The same with a dark-mode screenshot and with a photo of another phone's screen.
- [ ] On **iPhone (Safari)** and in **Firefox**: choose a screenshot on the scan screen and tap **Read the text in this picture**. Note whether it reads the text or says that this browser cannot read pictures.
- [ ] Share while the app is already open with another result on screen. The new result replaces it.
- [ ] Share in flight mode. It still works.
- [ ] After each share, the address bar (if visible) or **Details** shows no leftover of the shared text, and pressing Back does not repeat the check.
- [ ] Time from tapping SafetyCatch in the Share menu to the result. Write it down. (The first check after starting the app is the slowest; see the note below.)

### Paste

- [ ] Copy M2 in another app. In SafetyCatch tap **Paste**. Chrome may ask for permission to read the clipboard. The text appears; **Check it** gives "High risk".
- [ ] Deny the clipboard permission. The app explains how to paste by hand, and that works.
- [ ] M1 gives "No warning signs found"; M3 gives "High risk".

### Camera

- [ ] **Scan QR**: the screen explains why the camera is needed **before** the system asks for permission.
- [ ] **Start the camera**, allow it. The preview shows the rear camera.
- [ ] Scan codes A to G. Each gives the expected result; the phone vibrates briefly; the camera stops after a code is found (the camera indicator goes away).
- [ ] Nothing opens by itself after any scan.
- [ ] The light button appears on phones with a flash and switches the light.
- [ ] Deny the camera permission (site settings). The app explains and "Scan from a picture" still works.
- [ ] Switch to another app while the camera is on, then come back. The camera has stopped and can be started again.
- [ ] Poor light, a tilted code, a code on a glossy screen, a small code from far away: note what works and what does not.
- [ ] **Scan from a picture** with a screenshot of code C: critical.

### Opening

- [ ] Code A: "Open this link" opens the link in the browser after one tap.
- [ ] Code B: "Open this link" shows the warning dialog. "Open anyway" is greyed out; ticking the box starts a five-second wait; only then can it be tapped. "Go back (safer)" closes the dialog.
- [ ] Code C: there is no Open button, and the screen says to scan from inside the Signal app.
- [ ] Code E: "Open in an app" asks first, then hands over to a UPI app if one is installed. If none is installed, note what happens.

### The rest

- [ ] **Share this result**: the system share sheet opens with text that contains the verdict and reasons, an untappable website name (`post-delivery-fee[.]example`), and not the message itself.
- [ ] Languages: pick Urdu and Arabic. The layout flips to right-to-left, links stay left-to-right, nothing overlaps. Pick Hindi: the text is not cut off.
- [ ] History: off by default. Switch it on, do two checks, see two lines with time, verdict and website name. **Clear the history** empties it. Switching it off empties it too.
- [ ] System dark mode and light mode both look right. System font size set to the largest: nothing is cut off.
- [ ] TalkBack: the result is announced after a check; every button has a spoken name; the warning dialog can be used.
- [ ] A cheap or old phone (2 GB of memory or less): note how long the first check takes and whether scrolling stays smooth while it runs.

## 2. iPhone (Safari)

Sharing **to** a web app does not exist on iPhone. The paths to test are paste and the scanner.

### Install

- [ ] Open the app address in Safari. The page loads.
- [ ] Share button, then **Add to Home Screen**. The icon appears. Open it: it starts without Safari bars.
- [ ] **More**, then **Install the app** shows the iPhone instructions and the note about the Share menu.
- [ ] Flight mode: close and reopen the installed app. It works.

### Paste

- [ ] Copy M2 in Messages. In SafetyCatch tap **Paste**. iOS shows a small "Paste" bubble; tap it. The text appears. **Check it** gives "High risk".
- [ ] Press and hold in the box and choose Paste: also works.
- [ ] The text box does not zoom the page when it gets the focus.

### Camera (uses the bundled decoder, because Safari has no built-in one)

- [ ] **Start the camera**: iOS asks for permission; the preview shows the rear camera **inside the page** (not full screen).
- [ ] The camera preview works. This checks that the strict media policy (`media-src 'none'`) does not block a camera stream in Safari. **If the preview stays black, report it: this is the one policy that could only be verified in Chrome.**
- [ ] Scan codes A to G. Write down which ones need several tries. Dense codes (C) are the hardest: move closer until the code fills the frame.
- [ ] Poor light, tilted, glossy screen: note what works.
- [ ] Opened from the home screen icon: the camera works there too (iOS asks for permission again; that is normal).
- [ ] Leave the app and come back: the camera has stopped.
- [ ] **Scan from a picture**: choose a screenshot of code C from Photos. Result: critical. Try a photo taken with the camera (HEIC): it is read.

### Opening, sharing, languages

- [ ] Code A: "Open this link" opens Safari (or an in-app browser page) after one tap.
- [ ] Code B: the warning dialog with tick box and wait works; VoiceOver reads it.
- [ ] **Share this result** opens the iOS share sheet with the text.
- [ ] Urdu and Arabic: right-to-left layout is correct. The system font for Urdu is readable.
- [ ] VoiceOver: result announced, buttons named, dialog usable.
- [ ] Dark mode and the largest text size.

## 3. Things to report back

- Any case where something opened without a tap. (This must never happen.)
- Any code or message with an obviously wrong verdict, with the exact text.
- How long the first check takes on each phone.
- Codes that could not be scanned although the phone's own camera app reads them.
- Layout problems in any language, with a screenshot.

## Note on speed

The detection engine needs about a second on a fast computer to get ready, and several seconds on a slow phone (see "Engine issues" in [ARCHITECTURE.md](ARCHITECTURE.md)). The app prepares it in the background as soon as it starts, so a check a few seconds after opening is quick. A share opens the app and checks at once, so that first result is the slowest one. If this is too slow on real cheap phones, that is the most important thing to report.
