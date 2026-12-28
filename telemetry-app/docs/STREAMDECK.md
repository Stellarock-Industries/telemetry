# Stream Deck

The app can be driven from an Elgato Stream Deck. Keys can send a Star Citizen game action, press a keyboard key, or show a live value (health, speed, fuel...). It works through a local loopback server (`127.0.0.1`), with a token that only works from this PC. It cannot be used from other devices on your network.

## Set up

1. In the app open **Setup → 05 / Stream Deck**, turn **Turn the Stream Deck local server on** on.
2. Press **Create Stream Deck token** and copy the token. It is shown once; creating a new one replaces the old one.
3. In the Stream Deck software install a plugin that can send web requests with headers, for example *API Ninja* or *Web Requests*, and drag its action onto a key.

Every request needs the header `Authorization: Bearer <token>` and goes to `http://127.0.0.1:47821` (the port shown in Setup).

## Requests

| Key does | Method and path | Body |
|---|---|---|
| Game action | `POST /action` | `{"action": "v_toggle_landing_system", "hold": 0}` (action names are listed in the Controls tab) |
| Keyboard key (Windows) | `POST /key` | `{"keys": ["lctrl", "k"], "mode": "tap"}` (`mode`: `tap`, `down`, `up`) |
| Read a value | `GET /value?path=actor.vitals.health&format=text` | none |
| Whole state | `GET /state` | none |

Value paths are the keys of the Telemetry tab data, for example `actor.vitals.health`, `actor.vitals.heart_rate`, `ship.hull`, `ship.flight.speed`, `ship.flight.fuel_qt`. Use `format=text` to get a plain value a key title can show; without it you get `{"ok": true, "value": ...}`.

POST bodies need the header `Content-Type: application/json`.

## Notes

- If **Only send keys and actions while Star Citizen is connected** is on in Setup, actions and keys return `409` until the game is connected.
- Game actions and keys are rate limited.
- Press **Revoke token** in Setup to revoke the active token.
