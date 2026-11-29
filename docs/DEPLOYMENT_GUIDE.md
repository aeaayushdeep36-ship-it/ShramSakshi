# ShramSakshi — Phase 3 & Phase 4 Windows PowerShell Deployment Guide (₹0 Free Tier)

## 1. Apply the Updated Package & Run Full Verification Suite

Unzip `ShramSakshi_Phase3_Phase4_Complete.zip` into `D:\Freelance\ShramSakshi\` (replacing/merging `shramsakshi-app/`, `worker/`, `landing/`, and `.github/`), then run:

```powershell
cd D:\Freelance\ShramSakshi\shramsakshi-app
npx tsc --noEmit
npm test
npx expo-doctor
```

## 2. Deploy the ₹0 Cloudflare Worker (`worker/`)

```powershell
cd D:\Freelance\ShramSakshi\worker
npm install
npx wrangler login

# Create free D1 database & R2 bucket (once)
npx wrangler d1 create shramsakshi-ledger
npx wrangler r2 bucket create shramsakshi-evidence
# Paste the printed database_id into worker/wrangler.toml

# Apply D1 schema
npx wrangler d1 execute shramsakshi-ledger --remote --file=./migrations/0001_init.sql

# Generate ECDSA P-256 signing keypair locally (Node 18+)
node -e "crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']).then(async k=>{console.log('PRIVATE_JWK:',JSON.stringify(await crypto.subtle.exportKey('jwk',k.privateKey)));console.log('PUBLIC_JWK:',JSON.stringify(await crypto.subtle.exportKey('jwk',k.publicKey)));})"

# Store free-tier secrets (keys NEVER ship inside the Android APK)
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put RECEIPT_PRIVATE_JWK
npx wrangler secret put RECEIPT_PUBLIC_JWK

# Deploy live Worker
npx wrangler deploy
```

Copy your live Worker URL (`https://shramsakshi-worker.<subdomain>.workers.dev`) and paste it into **ShramSakshi → Settings → Cloudflare Worker URL** (or set `EXPO_PUBLIC_WORKER_URL` before building the APK).

## 3. Deploy the Cloudflare Pages Download & Officer Verification Portal (`landing/`)

```powershell
cd D:\Freelance\ShramSakshi
npx wrangler pages deploy .\landing --project-name shramsakshi
```

Your **Client-Side Officer Verification Dashboard** will be live at `https://shramsakshi.pages.dev/verify/`. Paste any exported `shramsakshi.claim.v1` JSON from the app's **Report** tab to independently audit the SHA-256 hash chain and ECDSA P-256 server timestamp receipts in-browser.

## 4. Build Standalone `arm64-v8a` Release APK on Windows (No Metro Needed)

First ensure Windows long paths are enabled (one-time admin PowerShell + reboot):

```powershell
reg add "HKLM\SYSTEM\CurrentControlSet\Control\FileSystem" /v LongPathsEnabled /t REG_DWORD /d 1 /f
```

Then build the standalone release APK (or push a git tag `v1.0.0` to let `.github/workflows/release.yml` build it for free on Ubuntu):

```powershell
cd D:\Freelance\ShramSakshi\shramsakshi-app
$env:EXPO_PUBLIC_WORKER_URL = "https://shramsakshi-worker.<subdomain>.workers.dev"
npx expo prebuild --platform android --clean
cd android
.\gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Install directly onto your Samsung phone:

```powershell
$env:PATH = "D:\Freelance\ShramSakshi\toolchain\android-sdk\platform-tools;$env:PATH"
adb install -r D:\Freelance\ShramSakshi\shramsakshi-app\android\app\build\outputs\apk\release\app-release.apk
```
