Built on telemetry main (v1.0.6 / dab395d), the already-released voice-channels
branch. Copy these into their matching folders in telemetry-app/ (main.js,
preload.js at the top; renderer/* into renderer/, including the new sfx/
folder of 7 short generated tone files; src/uploader.js into src/; and
test/voice-tests.js if you want the new unit test). Replace the top-level
README.md if you want the updated Voice channels section.

1. INVITE-ONLY ROOM FIX
   The "add people" panel for an invite-only room was real and functional, but
   it sat right at the bottom of the page, below the chat log - which stretches
   to fill the window - so it needed scrolling past to find. Moved it to sit
   right under the Join/Leave buttons, so it's the first thing you see when you
   open or create an invite-only room. Creating one now also shows a note
   ("Nobody but leaders can join until you add people below") and focuses the
   search box.

2. SOUNDS (new "Sounds" panel under the room list)
   - Ship push-to-talk, command push-to-talk, someone joins, someone leaves,
     and "command channel transmitting" (plays once when someone else starts
     talking in the command channel, even if your own key isn't held) - each
     pick from 7 short generated tones (or Off), with one master volume and
     on/off switch. Saved per-device, like your PTT keys.
   - These are tones I generated for this (sine blips/chimes), not copied from
     anywhere, so there's nothing to license.
   - Had to loosen the app's Content-Security-Policy slightly (media-src now
     allows 'self' as well as the LiveKit mediastream: it already allowed) so
     the app's own bundled sound files can play - nothing external was opened.

3. AUTO SHIP-GROUPING (new)
   - The Online tab's ship cards get a "Join ship voice" button once enough of
     your online crewmates share that ship (the website's new "Auto ship-group:
     minimum crew" setting - 0 hides the button everywhere). Clicking it asks
     the site for that ship's voice room (creating it the first time) and jumps
     to the Voice tab already in it. Everyone who clicks it for the same ship
     session lands in the same room.
   - It's a normal, public ship channel under the hood - this doesn't change
     manual ship-channel creation at all, and doesn't auto-connect anyone's mic.

`npm test` passes (added one new test for the voice_auto call). Not tried on
Windows with a real LiveKit server or real game telemetry.
