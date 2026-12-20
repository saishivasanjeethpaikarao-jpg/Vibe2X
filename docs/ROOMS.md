# Rooms

One phone hosts a room, other phones join it, and every phone plays the same song at the same moment. No
cloud, no account, no internet on the guests. The host phone is the room: it serves the audio, keeps the
clock and owns the queue.

Status: **v1, built on branch `rooms-v1`, not yet run on a phone.** Everything below that is a number is a
design target until it is measured on hardware; the readout exists so the first real number comes from a
device rather than from me.

---

## What is here

| Path | What it is |
| --- | --- |
| `modules/room-net` | The native transport. An HTTP/1.1 + WebSocket server on the host, byte-range serving for the audio it has, and a UDP broadcast responder so a typed room code can find a host. |
| `src/rooms/protocol.ts` | The messages, and the validation for everything that arrives from the network. |
| `src/rooms/clock.ts` | The guest's clock against the host's, with the error bound it reports. |
| `src/rooms/timeline.ts` | Anchor maths: where the track should be, when to start, what to correct. |
| `src/rooms/syncEngine.ts` | A guest's playback: its own player, pre-roll, rate trim, hard resync. |
| `src/rooms/hostRoom.ts` | The host: server, members, anchors, and mirroring the host's own player. |
| `src/rooms/guestRoom.ts` | A guest: socket, probes, state, reconnect. |
| `src/rooms/readout.ts` | The measured numbers, the verdicts and the shareable report. |
| `src/screens/rooms/` | Create, join, and the live room sheet. |

## How it works, in one paragraph

The host starts a server on port 47777 and shows a QR and a four-character code. A guest joins by scanning
the QR, by tapping the invite link (address, port, token), or by typing the code, which is resolved by a UDP
broadcast on the local network. All three carry the same room; the QR and the link are the same string. The
host downloads the song it is about to play, once, and serves that file to the room. Each guest measures the
host's clock with NTP-style probes and reports its own measured offset once a second. A track change is one
anchor: "this position, at this host-clock instant". Guests pre-roll, start early by a learned lead, then
trim the playback rate by up to 0.5% to stay inside 15 ms, with a hard seek above 120 ms.

## What has been checked here

- `npx tsc --noEmit` clean, `npx vitest run` 508 passing.
- The host's QR was rendered to a PNG and decoded with OpenCV's `QRCodeDetector`: it came back as exactly
  `vibe2x://room?v=1&h=192.168.43.1&p=47777&c=K7M4&k=...&n=...`, the same string `buildInvite` produces and
  the share sheet sends. So the code on the host's screen is a real, scannable code, not a picture of one.

## What is measured, not claimed

Every device reports its own numbers to the host: clock error bound, measured playback offset, speaker trim,
stall count, and link type. The host's room sheet shows them all; a guest sees its own. The report is plain
text and can be shared.

`PLAY` is the device's own position minus the position the room timeline says it should be at, in
milliseconds. `NET` is `PLAY` minus that device's speaker trim. A speaker that is 150 ms late reads
`PLAY +150 ms, TRIM +150 ms, NET 0 ms`: the app did its job and the speaker did not.

---

## What only a phone can prove

The arithmetic is tested (66 tests, including a simulated four-guest room with clock error, crystal drift, a
30-second stall and seek noise). None of that proves two speakers play together. These are the checks that
need hardware, in order:

1. **Release build, not debug.** A release APK can load `http://<host>:47777/...` and open `ws://`. Debug
   builds allow cleartext by default; release builds do not. If this fails, nothing else matters.
2. **Two phones, same Wi-Fi.** Host starts a room, guest joins, both play the same song. Listen: one
   source, no echo, no flam.
3. **Two phones, host hotspot, guest with mobile data off.** Same result, and the guest's data counter does
   not move.
4. **Readout.** Both phones' numbers, screenshotted. `PLAY` under 25 ms and `NET` under 25 ms on the host's
   sheet.
5. **The click test.** A third phone records the room for 20 seconds while both phones play the sync test
   click. Open the recording in any editor: the spacing between the two phones' transients is the real
   acoustic offset, Bluetooth included. This is the only measurement that does not depend on the app's own
   numbers.
6. **Bluetooth, separately.** One phone on a Bluetooth speaker, one on its own speaker. Expect the readout
   to say `NET` is fine and the click test to disagree by 100–300 ms. That is speaker latency, and the trim
   is what fixes it: adjust until the click test agrees.
7. **Screen off.** Both phones' screens off for a track. Audio continues, sync holds.
8. **Host leaves.** Kill the host app mid-track. The guest finishes the song from its own buffer, in sync,
   then says the room ended.

## Known limits in v1

- **The host downloads each song twice**: once for its own playback and once for the room's copy. On mobile
  data that is about 2 MB per minute instead of 1. Serving the host's own player from the room server would
  remove it, and needs a change in the playback layer.
- **No buffered-ahead number.** `expo-audio` does not expose how far ahead it has buffered, so the readout
  reports stalls instead of a made-up figure.
- **The camera is the one new permission.** It is asked for only when a guest taps Scan, after a one-line
  explanation on screen, and only to read a room's QR. Declining costs nothing: the four-character code and
  the host's address are on the same screen and do not need the camera, and the sheet says so rather than
  dead-ending. RECORD_AUDIO stays blocked in app.json and the camera plugin is configured with
  recordAudioAndroid false, so the app never asks for the microphone.
- **The host has no trim.** The host is the clock, so its own speaker latency cannot be trimmed against
  itself. If the host is on a slow speaker, every guest is early by that much; use the guest trim instead.
- **No host promotion.** Nobody else has the audio or the reference clock, so a new host cannot be faked.
- **iOS untested.** The native module is Android-only, as the stream extractor already is.

## The three shared-file changes

Three shared files needed one small change each. They are applied on this branch, because a room without
them is either invisible or broken:

| Change | Why |
| --- | --- |
| `<RoomsRoot />` mounted once in `App.tsx` | Without it the room UI never renders. |
| "Listen together" in the Now Playing overflow sheet | The way in. Without it, only a shared invite link reaches the room. |
| `plugins/withRoomNet` registered in `app.json` | Sets `usesCleartextTraffic`. Without it a release build cannot load any guest audio, because Android blocks cleartext from API 28, in release builds only. Debug works and the APK does not, which is the worst way to find out. |
| `CAMERA` out of `blockedPermissions`, `expo-camera` added | Reading a room's QR. The permission is requested at the moment of the tap, after the explanation, and never at launch. |

All three are additive: no existing behaviour changes, and nothing in `src/playback`, `src/hooks/usePlayer.tsx`
or `modules/media-session` was touched.

## Testing what is here without a phone

```sh
npx tsc --noEmit          # the whole app, including the room code
npx vitest run src/rooms  # protocol, clock, timeline, invite, readout, and the simulated room
```

## When a guest is silent

There is no capture, no encoder and no frame stream in this design. The host resolves a song once, downloads
it to its cache, and serves that file over HTTP with byte ranges; a guest fetches it and plays it with
`expo-audio`. So "no audio" has exactly three places it can come from, and the room sheet now shows which
one:

| What the sheet says | What it means |
| --- | --- |
| `No guest has asked this phone for audio yet.` | The guest never got as far as fetching. Its socket is connected, so the room control path works but the audio request never arrived. |
| `Server: N requests, X MB served` | The guest did fetch. If `PLAY` is still large, the problem is on the guest's player, not the network. |
| `The host answered 404 for this song.` | The host has no file registered for that track: its own resolve or download failed. Look at the host's error line. |
| `This phone could not reach the host at 192.168.43.1…` | The guest's preflight could not open an HTTP connection to the host. Wrong network, wrong address, or the host's server is not running. |
| `audio: <player message>` under a guest's row | The host's server answered and the guest's player still refused the stream. That is the player's own error, verbatim. |

The guest screen shows the same thing from its side: the address it is streaming from, the transport, and a
**Try the audio again** button that re-runs the load.

The invite carries every address the host has, not just one, and the guest tries each until one answers. A
phone has a Wi-Fi address and a hotspot address and the guest has no way to know which it can reach.

**The sync test click does not test the audio path.** It plays a bundled tone on each phone, so it proves
the clock and the timeline and nothing about streaming. Test audio with a real song.

