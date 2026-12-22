# Stellarock Telemetry (desktop app)

Reads the Star Citizen 5.0 telemetry server on **your own PC** (`127.0.0.1:2942`), shows your stats, and sends them to the org website over signed HTTPS.

## Use it
The website has a full illustrated guide at `/guide/telemetry/` (the app's **Setup guide** button opens it).

1. If your org requires a serial key, enter the website address (`https://…`) and the org serial key (`STRK-…`) on first launch.
2. Website: **My account → Game telemetry → Add a device**, copy the token (shown once).
3. App → **Setup → 01 / Link**: paste the site address (`https://…`) and the token, *Save & test connection*.
4. App → **Setup → 02 / Game**: copy the **Game Telemetry Passphrase** from the game (Options → Comms, FOIP, VR & Head Tracking) and save it. The app sends it as `authorization: Bearer <passphrase>` on every gRPC call (stream, action list, trigger). It is stored encrypted with the OS keystore. Without it the game answers `UNAUTHENTICATED`; if you generate a new one in the game, paste it again.
5. App → **Setup → 03 / Privacy**: choose full or shared-only upload, tick what to share, tick both consent boxes, and *Save sharing*.
6. App → **Setup → 04 / Game**: the official `sc.game.telemetry.v1` protos from the Star Citizen SDK 5.0.0 (`cig-oss/starcitizen-sdk`, same revisions shipped with 5.0.4; reference: https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/) are bundled unmodified in `schema/`. If a patch changes them, use *Download schema* or drop newer files in the schema folder (yours take priority, but a copy from before the 5.0 `header`/`game` fields is ignored). Then *Enable in user.cfg* (backup made) and restart the game.

**Telemetry tab** shows every field of the newest frame (header, game, actor, vehicle, weapons, turret, events, force feedback, plus `game.debug` when the game's debug option is on), with frame rate, sequence/stall detection, a field filter, pause and an event log. The tracked contract, which the game sends in full only once per revision, is kept and filled into later frames.

**Customizable dashboard**: the Dashboard tab has a *Customize* button. Tick or untick the player information, vitals dials, heart rate monitor, bars, atmosphere, environment tiles and ambient radiation bar, move the player card to the bottom, show Environment before Vitals, or switch to compact spacing. Choices are saved on this PC. **Stream Deck**: see `docs/STREAMDECK.md`. **Location sharing**: *Location (system, planet, station)* is a separate sharing option in Setup → Privacy.
Buttons can *send a game action* (one click = one action, never in edit mode), *show / hide a group* of widgets, or *go to a page*. A button can be lit by any telemetry field (e.g. the landing-gear button lights when the gear is deployed).

**Controls tab** lists the game's triggerable actions (`ListTriggerableActions`) and presses one per click (`TriggerGameAction`, with `hold_ms` up to 10 000 for holdable actions). It needs *Game Telemetry Actions* (`server.game.telemetry.trigger.actions.enabled = 1`); the tab can write that line for you. Actions are rate limited by the game and only ever sent in response to a click: no loops, timers or phone-triggered presses.
   If the game doesn't open port 2942, change `cfgVariant` in settings.json to `hyphen` (writes `server-game-telemetry-enabled = 1`). Two different spellings are documented by the community; this is unverified.
7. Start Star Citizen. The **Live** and **Dash** tabs fill in; the site's **Online now** and **My telemetry** pages follow.

## Build the Windows installer
Use Node 20 or 22 (Node 18 works but warns). Signing is switched off in `package.json` (`signAndEditExecutable: false`) because electron-builder's signing toolkit can't unpack on Windows without Developer Mode/admin rights. If you add a code-signing certificate later, set it back to `true` and run the build from an Administrator terminal (or enable Developer Mode).
Needs Windows (or CI): `npm install && npm run dist`. The included GitHub Actions workflow (`.github/workflows/build.yml`) builds `.exe` files on a Windows runner. Unsigned builds trigger SmartScreen warnings; code-signing needs your own certificate.

## Try it without the game
`node test/mockGame.js` starts a fake telemetry server on 2942 using `test/schema`. `npm test` runs the unit tests and (if `TEL_SITE`, `TEL_TOKEN`, `TEL_SESS` are set) a full end-to-end test against a dev site.

## Voice channels

The **Voice** tab uses your org's own LiveKit server (set up on the website under Admin → Configuration → Voice rooms).

- **Ship channels:** any member can make one (e.g. "Carrack crew") and anyone can join. You're in one ship channel at a time; joining another switches. The creator can rename, limit or delete it, and it closes after 10 minutes with nobody in it.
- **Command channel:** for chain-of-command ranks (Captain and up by default). You can be in it and a ship channel at the same time, and hear both.
- **Invite-only rooms:** leaders (rank toggle *Manage voice rooms*) make these. Nobody but leaders can join until you add people - the "Members who can join" list sits right under Channel settings as soon as you create or open the room, with a search box to add people. Leaders can also mute or remove anyone. A leader (or anyone else with *Manage voice rooms*) can always join any room, invite-only or not, for moderation - if that feels too open, narrow which ranks have that permission on the website under Admin → Ranks.
- **Who can join** is decided by the website, which hands the app a short-lived token; the app never sees the LiveKit key.
- **Auto ship channels:** on the Online tab, a ship card shows a *Join ship voice* button once enough of your online crewmates share that ship (set on the website under Admin → Configuration → Voice rooms; 0 turns it off). Everyone who clicks it for the same ship lands in the same channel. It's a ship channel like any other - public, and alongside any you make by hand - this just saves a crew from each making their own.
- **Sounds:** open *Sounds* under the room list to set a push-to-talk blip (different for ship and command), an alert for when someone else transmits in the command channel, and join/leave sounds for yourself and others, each with its own volume and on/off.
- **Two keys:** the ship key (default V) talks in your ship channel; the command key (default B) talks to command. While you hold the command key your ship channel can't hear you. Both rebind to any key or a mouse side button. The ship channel can use open mic instead; command is always push-to-talk. Each channel also has a text chat.
- **Keys in any window:** the app uses an optional native key hook (`uiohook-napi`). It only compares each key press with your two keys; nothing else is read, stored or sent. If the hook can't start, the Voice tab says why and the keys only work while the app has focus. If the game runs as administrator, run this app as administrator too, or Windows hides the game's key presses from it.
- **Network:** the app only connects to the LiveKit address the site gives it, and only if that address is `wss://` on the same domain as your site. Anything else the page tries to reach is blocked.
- **Microphone:** Windows may ask for permission the first time (Settings → Privacy → Microphone).

## Security design
- HTTPS only (plain http only for localhost dev). TLS certificates are always verified.
- Per-device token; each request is signed with HMAC-SHA256 (method, path, timestamp, nonce, body hash). The secret is never sent.
- Server rejects stale timestamps (±60 s), replayed nonces, oversized bodies, unknown fields; rate-limits per device; stores the secret encrypted; token can be revoked on the site at once.
- Token stored with Windows encryption (Electron `safeStorage`); if unavailable it is kept in memory only.
- Electron hardening: sandbox, context isolation, no Node in the page, strict CSP, no navigation, all permissions denied, single instance.
- Privacy is enforced on the server too; "shared only" mode keeps private data off the network entirely.
- Honest limit: no system is "unhackable". This removes the common attacks (sniffing, replay, tampering, token theft from the DB, leaking private fields). Someone with malware on your PC can still read the game's open local port and your memory.

## Caveats
The game's telemetry API (`sc.game.telemetry.v1`) is versioned and may change between game patches. Set `SC_TELEMETRY_DEBUG=1` to log the first raw frame.

The app streams telemetry continuously and only calls `TriggerGameAction` when a person clicks an action in the Controls tab or from a paired phone / Stream Deck key (never automatically).

## Automatic versions & releases

Pushing to `main` runs `.github/workflows/build.yml`: tests, version `MAJOR.MINOR.<run number>` (MAJOR.MINOR come from `package.json`), builds the Windows installer and portable exe, and publishes a GitHub Release.
Stable download links (set once in the website's Admin → Telemetry app):

- `https://github.com/<you>/<repo>/releases/latest/download/Stellarock-Telemetry-Setup.exe`
- `https://github.com/<you>/<repo>/releases/latest/download/Stellarock-Telemetry-Portable.exe`

This file layout assumes the repo root is this `telemetry-app` folder. Pushes that only change `.md` files do not trigger a build.

## Self-updating

- **Installed (Setup .exe) build:** checks GitHub Releases at start and every hour (and whenever the website says a newer version exists), downloads the update in the background and shows **Restart & update**. It also installs when the app is next closed.
- **Portable build / running from source:** cannot replace itself; it shows a banner with a link to the website's download button.
- **Website:** set the repository (`owner/name`) in Admin → Telemetry app. The download buttons then always serve the newest release, and an optional **oldest version allowed** makes the site refuse older apps (they are told to update).
- **Checksums:** every release carries a `SHA256SUMS.txt` (installer + portable). The website reads it (or GitHub's per-file digests) and shows both SHA-256 values on the setup guide.
- Releases are unsigned; the updater verifies the SHA-512 in `latest.yml` but Windows code-signing would be needed for publisher verification.

## Windows environment variable

Setup → Game telemetry → **Set variable** runs the equivalent of `setx GRPC_CLIENT_SERVER_ENABLED true` (only that fixed name/value). Restart the RSI Launcher and the game afterwards.

## Beta, linking and statuses
- The app is marked **BETA** (header tag, window title, version label).
- **Auto-link:** the device token is stored encrypted (Windows DPAPI via Electron safeStorage). On every launch the app reads it, tests it against the website and shows "Linked as <name>", retrying with backoff while the network or site is not reachable. If the saved token cannot be decrypted on this PC the Status pill says so; paste the token once more in Setup.
- **Statuses (same on the site):** **In-Game** = Star Citizen running and telemetry active; **Online** = the app or the website is open, not in game (the app pings the site every 30 s and says goodbye when it closes); **Offline** = neither. "Show me online" off still hides you from other members.
- The update banner lives inside the sticky header, so it can no longer slide under the menu bar, and an element with the `hidden` attribute is always hidden (the empty yellow strip).
