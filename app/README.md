# QR Shield (proof of concept)

Expo SDK 58 app. Scans a QR code with the in-app camera, from a photo, or from a pasted link,
then checks it on the phone: payload parser -> rules -> model score -> verdict.

## Run it on your phone (Expo Go)
1. Install Node.js 20 or later on your Mac, and the Expo Go app on your phone.
2. In Terminal, from this `app` folder:
       npm install
       npx expo start
3. Scan the QR code shown in Terminal with the iPhone camera, or from inside Expo Go on Android.
   The phone and the Mac must be on the same Wi-Fi network (otherwise use `npx expo start --tunnel`).

## Checks
- `npm run typecheck`: TypeScript compiles without errors.
- `npm run test:parity`: the TypeScript features and model score match the Python reference on
  every case in `src/model/golden.json`.

## Where things are
- `src/core/normalize.ts`, `src/core/features.ts`: ports of `../src/urlnorm.py` and `../src/features.py`.
- `src/core/model.ts`: forward pass of the exported MLP (`src/model/model.json`, written by `../src/export_model.py`).
- `src/core/analyze.ts`: payload types, rules, and the Block > Warn > Safe policy.
- `src/storage.ts`: the auto-open setting and the local decision log.
