# Stellarock Industries (Android app)

A GameGlass-style second screen for Star Citizen. You build panels from gauges, buttons, readouts and sliders, drag them around in an editor, and they show live ship and player data. Buttons can press keys on your PC.

## What's in it

- **Page templates:** Flight / On foot / Org, Flight / On foot, Flight / Org, and On foot / Org (Settings > Layouts > Add from a template). Layouts with Flight also get a Ship tab.
- **Button designs:** Classic, Neon, Slab, Hex, Tactical, Round, Switch, Minimal, each with an optional icon. Gauges come as Bar, Segments or Ring. Edit mode > select a widget > Edit.
- **Ship hologram:** a rotating wire-frame ship (drag to turn it) with hull and shield state. It is a stylised model of the same type of ship picked from its name, because the game does not send real 3D models. Pick a different model by hand in the widget editor.
- **Fullscreen:** the Android navigation bar is hidden (swipe from the edge to peek). Turn it off in Settings > Display.

## How it connects

| Mode | What it gives you | What you need |
|---|---|---|
| **Website** | Live state, roster, org chat, from anywhere | A device token from the website Account page, and the telemetry app running on the PC |
| **PC (Wi-Fi)** | Same data with lower delay, plus key buttons | Phone and PC on the same network, the telemetry app's **Phone link** switched on |

To pair with the PC: in the telemetry app open **Phone link**, switch it on, press **Pair a phone**, then in this app open Settings, PC link, and enter the address and the 6-digit code. The app stores its own token; the code is single use.

Key buttons only work in PC mode, only on Windows, and only for the keys on the fixed list in the telemetry app. Whether Star Citizen and Easy Anti-Cheat accept injected keys has not been tested. Try it in a private session first.

Traffic on the local network is plain HTTP/WebSocket (it never leaves your network, the phone token is not your account password). Do not enable the phone link on public Wi-Fi.

## Build and signing, automatic

`.github/workflows/android.yml` builds a signed release APK on every push to `main`, on `v*` tags and on demand, runs the type check and tests first, refuses to publish a debug-signed file, and attaches the APK and its SHA-256 to a GitHub release.

### One-time signing setup

Make a keystore once and keep it safe. If you lose it you can no longer update installed copies.

```
keytool -genkeypair -v -storetype PKCS12 -keystore release.keystore -alias stellarock \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.keystore      # macOS: base64 -i release.keystore
```

Add these repository secrets (Settings > Secrets and variables > Actions):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | output of the base64 command |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `stellarock` (or what you chose) |
| `ANDROID_KEY_PASSWORD` | the key password (same as the store password for PKCS12) |

Never commit the keystore (`*.keystore` is git-ignored). The version code is the workflow run number, so every build installs over the last one.

## Develop

```
npm ci
npm test            # protocol, layout and signing tests
npx tsc --noEmit
npx expo start      # needs a development build, the app uses native modules
```

To build locally: `npx expo prebuild --platform android` then `cd android && ./gradlew assembleRelease` (set the `STELLAROCK_*` variables from `plugins/withReleaseSigning.js` to sign, otherwise it signs with the debug key).

## Updates (built in)
**Settings → App updates** checks this repository's GitHub releases (tags `android-<version>`), and the app checks by itself when it opens (at most every 6 hours; you can turn that off).
When a newer version exists the app downloads the APK, checks its SHA-256 against the `.apk.sha256` file published with the release, and only then opens Android's installer. Android asks you to confirm, and only accepts the update if it is signed with the same key as the installed app, so keep using the same keystore.
- The workflow writes the repository name into `src/updateRepo.ts` before it builds; with that file empty the updater switches itself off.
- The installed version is the one baked in by the workflow (for example `1.1.0.57`), so "newer" means a higher build number.
- The first install from a browser needs "Install unknown apps" allowed for that browser. Later updates need it allowed for Stellarock Industries itself; Android asks the first time.
- The website's **Stellarock Software** page reads the same releases and shows the current version and checksum automatically.
- The workflow lives at the repository root as `.github/workflows/android.yml` (the copy in this folder is only for reference).

## Bluetooth controller

The phone can act as a Bluetooth keyboard, mouse and gamepad for any PC, console or tablet (Android 9+; needs a phone whose Bluetooth supports the HID device profile).

- Settings > Controller (Bluetooth): choose the output (PC link, Bluetooth, or both), turn the controller on, press Make discoverable, then pair your phone from the other device's Bluetooth settings (it shows under the phone's own name). Later, use Connect next to it in the paired list.
- Every button in Edit mode has an Action: Keys, Gamepad button, Mouse button or Macro (up to 12 steps), and a mode: Tap, Hold or Toggle.
- The Stick widget gives a left or right analog stick, or a mouse pointer. The "Bluetooth gamepad" template has sticks, face buttons, shoulders, triggers and a D-pad.
- Limits: the gamepad is a generic HID pad, so games that only accept Xbox (XInput) pads will not see it; keyboard and mouse buttons work everywhere. The native module is in `modules/stellarock-hid` (Kotlin).
