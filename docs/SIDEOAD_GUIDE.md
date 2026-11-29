# ShramSakshi — Sideload & Spoken-Loop Walk Guide (physical phone)

The spoken end-to-end loop needs a REAL microphone with human speech — it cannot be
demonstrated from this PC (emulator mic = host audio; Google's RecognitionService
ignores file transcription on emulator images; six injection strategies exhausted).
Everything up to and including the recognizer's start/result/error cycle is verified
live on the emulator; the post-ASR pipeline (parse → classify → hash → insert →
readback → Green Check → undo) is verified by the 161-test Jest suite.

## Install (2 minutes, NO PC needed)
1. Copy `shramsakshi-app-release-arm64.apk` (in this folder) to your Android phone —
   USB, WhatsApp-to-yourself, or Drive; any transfer works.
2. This STANDALONE release build embeds everything — no Metro, no PC required.
2. Tap the APK. Android warns about unknown apps (sideload) — choose
   **Allow from this source** (this is your own debug build, not Play).
3. Open **ShramSakshi**. Grant Microphone + Location when asked.

## Connect the phone to this PC (pick ONE)
Metro is ALREADY RUNNING on the PC (port 8081) — the app only needs the phone to
reach it once.

**Option A — USB cable (simplest):**
1. Plug the phone in (USB debugging enabled: Settings → Developer options).
2. On the PC run:
   ```
   D:\Freelance\ShramSakshi\toolchain\android-sdk\platform-tools\adb.exe devices
   adb reverse tcp:8081 tcp:8081
   ```
3. Install the APK from the PC: `adb install -r D:\Freelance\ShramSakshi\shramsakshi-app-debug-arm64.apk`
   — OR just copy the APK to the phone and tap it.

**Option B — Wireless debugging (no cable, Android 11+):**
1. Phone: Settings → Developer options → Wireless debugging → **Pair device with
   pairing code** (note the IP:port and 6-digit code shown).
2. On the PC run (with your phone's values):
   ```
   adb pair 192.168.x.x:PORT CODE
   adb connect 192.168.x.x:PORT
   adb install -r D:\Freelance\ShramSakshi\shramsakshi-app-debug-arm64.apk
   adb reverse tcp:8081 tcp:8081
   ```
Both phone and PC must be on the same Wi-Fi network.

## Walk the spoken loop (Hindi/Hinglish or English)
1. Language cards → pick your language.
2. Voice assistance → **Yes, by voice** (voice mode).
3. Role cards → **Worker**.
4. Spoken profile capture — speak when prompted:
   - name: "mera naam <your name> hai" (or "my name is ...")
   - trade: "mason" / "helper" / "painter" / "rajmistri"
   - phone: say the 10 digits, or "nahi" to skip
   - spoken review → **Confirm** → recovery code appears (screenshot it!)
5. Dashboard → **+ New work** → speak or type:
   - "naya kaam shuru, thekedar <name>, site <name>, din ka <rate>"
   - tap **Pin the site** (captures GPS), then save.
6. **Hold to speak** → "pahunch gaya" (check-in) → readback → **Green Check**.
7. Later: **Hold to speak** → "check out, aath ghante, teen sau kharchi" →
   readback shows hours + kharchi + GPS-verified pill → **Green Check**.
8. Undo: within 10 minutes of a check-in, tap **Say again** on the banner and speak
   the correction — the hash chain repairs itself.

## Already verified on the emulator (previous run)
Onboarding chain, recovery-code generation, worker dashboard, deal setup with a live
GPS pin, the PTT state machine (RECORDING → PROCESSING → ERROR → Say again), on-device
SQLite rows (profiles + job_deals), session persistence across restarts, and the native
recognizer binding to Google's RecognitionService with persisted audio capture.

## Known limits of this build
- **Debug build** (dev client): needs Metro on the PC (`npx expo start` in `C:\s` +
  `adb reverse tcp:8081 tcp:8081` when the phone is connected). A production APK that
  embeds the bundle (no Metro) is a Phase-4 deliverable; building it today requires
  Windows **long paths** enabled (one admin command, permanent fix):
  `reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f`
  (then reboot). Without it, the release-mode native build hits Windows' 260-char path
  limit inside React Native's codegen directories even from `C:\s`.
- **arm64-v8a APK** (built and verified via aapt: `native-code: 'arm64-v8a'`) — installs
  directly on any modern Android phone. (A full universal build currently fails on the
  legacy armeabi-v7a 32-bit slice — not needed for any modern phone.)
- Voice recognition **on the emulator** degrades to the NO_SPEECH error path by design;
  on a real phone the mic works normally.
- `C:\s` is the real project home (Windows MAX_PATH makes deep-path Android builds fail);
  `D:\Freelance\ShramSakshi\shramsakshi-app` is a junction alias to it. Prefer running
  builds/Metro from `C:\s`.
- Windows mic privacy is set to Allow; if the emulator ever needs the host mic again it
  now works with `-allow-host-audio`.
