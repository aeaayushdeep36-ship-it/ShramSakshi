# ShramSakshi: Complete Research, Architecture, Legal Grounding & Native Android App Build Plan

**Hackathon:** [India Runs on Voice — Scaler × Wispr Flow (2026)](https://hackos.scaler.com/wispr/)
**Track:** Track 01 — Civic Services (Informal Labor Rights & Welfare Access)
**Platform:** Native Android Mobile App (React Native + Expo, built on Windows, distributed as an installable `.apk`)
**Backend & Deployment:** 100% free tier — Cloudflare Workers (voice proxy + signed timestamp receipts), D1 (ledger mirror), R2 (audio backup + APK hosting), Pages (download site + officer verification dashboard); Firebase limited to free Spark features (Crashlytics / FCM / anonymous auth). Total infrastructure cost: ₹0.
**Companion Spec:** [DASHBOARD_SPEC.md](./DASHBOARD_SPEC.md) — Worker vs. Contractor dashboards, statutory audit (Code on Wages / OSHWC 2026 Rules, BOCW, DPDP), and the asymmetric privacy matrix.
**Core Thesis:** A push-to-talk, vernacular voice-first daily work diary and tamper-evident legal evidence vault that turns informal construction workers' spoken agreements and daily check-ins into verifiable wage claims and 90-day BOCW welfare proof.

## 1. Executive Summary & Naming Verification

Informal construction workers in India—masons, helpers, painters, bar-benders, and daily-wage *mazdoors*—operate in an almost entirely oral economy. Agreements with sub-contractors (*thekedars*) are made verbally, attendance is kept privately in the *thekedar*'s pocket diary, and small cash food advances (*kharchi*) go unreceipted. When a contractor withholds wages or refuses to sign a 90-day work certificate, the worker has zero contemporaneous proof.

**ShramSakshi** (*Shram* = labor, *Sakshi* = witness) is an **offline-first native Android application** designed for ₹6,000–₹12,000 budget Android devices used at noisy, sun-glared construction sites. Workers never type forms or navigate English menus. Using the exact push-to-talk muscle memory they already use for WhatsApp voice notes, they lock their Day-1 oral wage deal, speak 3-second arrival and 15-second exit/*kharchi* check-ins, hear spoken readback confirmations, and generate a **bilingual (Hindi + English) Wage Claim & 90-Day BOCW Evidence Packet** backed by capture-point SHA-256 hashing aligned with **Section 63 of the Bharatiya Sakshya Adhiniyam (BSA), 2023**.

**Important Naming Catch:** Do **not** name the app *ShramShakti*. The Ministry of Tribal Affairs already operates an official government migration portal named [ShramShakti](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1691237). Keeping the name **ShramSakshi** avoids brand collision and communicates the core value proposition ("a witness for your labor") immediately.

## 2. Deep Problem & Market Research (2024–2026 Verified Evidence)

### 2.1 The Unspent BOCW Welfare Cess Paradox

Under the [Building and Other Construction Workers (BOCW) Act, 1996](https://apps.labour.gov.in/bocw/), state welfare boards collect a cess from construction projects to fund healthcare, accident insurance, maternity benefits, pensions, and children's scholarships for construction workers.

| Metric | Verified Finding (2025–2026) | Source |
| :--- | :--- | :--- |
| Total BOCW cess collected nationwide | **₹1.17–₹1.18 lakh crore** | [The India Forum (Feb 2026)](https://www.theindiaforum.in/forum/law-only-paper-welfare-construction-workers), [Policy Edge (Aug 2026)](https://www.policyedge.in/p/platform-work-is-testing-indias-welfare-board-model) |
| Total BOCW cess spent vs. unspent | **₹68,167 crore spent; ₹48,000+ crore unspent** | [The India Forum (Feb 2026)](https://www.theindiaforum.in/forum/law-only-paper-welfare-construction-workers) |
| Active site workers unregistered (MP CAG site audit) | **99.55% (222 of 223 workers)** across 40 random sites | [Business & Human Rights Resource Centre (Apr 2025)](https://www.business-humanrights.org/en/latest-news/india-prioritizing-construction-workers-welfare-cag-report-flags-inr-41633-cr-diversion-in-madhya-pradesh/) |
| Registered workers receiving benefits (UP CAG audit) | Only **6%–31%** of registered workers benefited | [IMPRI (Oct 2026)](https://www.impriindia.com/insights/policy-update/ups-construction-worker-welfare-system-assessing-whether-labour-cess-reaches-the-workers-it-is-meant-to-protect/) |
| Mandatory eligibility hurdle for Labour Card | Must prove **90 days of construction work** in the past 12 months | [myScheme — Labour Card & Renewal](https://www.myscheme.gov.in/schemes/lcrlc), [MAHABOCW Guide](https://genzcfo.com/growthx/mahabocw-registration-for-construction-workers-in-maharashtra) |

### 2.2 The Informal Wage-Theft Reality

* **Oral-only employment:** Migrant construction workers rely on verbal commitments from sub-contractors (*thekedars*) with no written contracts, no worker-visible muster rolls, and unreceipted cash *kharchi* deductions ([Surviving Precarity Study](http://digitallibrary.loyolacollegekerala.edu.in:8080/jspui/bitstream/123456789/3373/1/12.%20SURVIVING%20PRECARITY.pdf)).
* **Proven demand for wage recovery:** Human-run voice helplines demonstrate massive latent demand—**India Labourline** logged over 3,600 wage disputes worth **₹8 crore** and recovered **₹2.1 crore (~26%)** in 9 months, while **Aajeevika Bureau's** helpline recovers **₹40–₹50 lakh per month** in disputed wages ([Scroll / IndiaSpend](https://scroll.in/article/1029692/rs-2-crore-in-9-months-a-helpline-is-assisting-workers-in-recovering-wages)).
* **The structural gap:** Helplines intervene *after* wage theft occurs—when dates, hours, and *kharchi* amounts have to be reconstructed from memory weeks later. Government portals assume the worker already possesses a signed 90-day work certificate. **Nobody owns the pre-dispute, worker-side evidence capture layer.**

## 3. Competitor & Public-DPI Whitespace Audit

Every adjacent government platform and Indian startup was audited to ensure ShramSakshi does not duplicate existing progress:

| Existing Platform / Startup | What It Already Covers (2024–2026) | Why ShramSakshi Is Distinct Whitespace |
| :--- | :--- | :--- |
| [CPGRAMS Samadhan Didi](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2266985) | AI multilingual voice grievance bot launched May 2026 for filing central/state administrative complaints | Files post-hoc civic complaints; does not record daily work presence, wage terms, or *kharchi* ledgers |
| [UMANG](https://www.pib.gov.in/FactsheetDetails.aspx?Id=149256&reg=3&lang=2), [Namaste Bharat](https://www.pib.gov.in/PressReleaseDetail.aspx?PRID=2338864&reg=21&lang=1), [Jugalbandi](https://news.microsoft.com/source/asia/features/with-help-from-next-generation-ai-indian-villagers-gain-easier-access-to-government-services/), [Haqdarshak](https://www.haqdarshak.com/) | Welfare scheme discovery, eligibility lookup, and application assistance across 14–23 languages | Helps workers *apply* for schemes, but cannot generate the underlying 90-day work proof required to qualify |
| [ShramShakti (MoTA)](https://www.pib.gov.in/PressReleasePage.aspx?PRID=1691237) | Government demographic & migration data repository for tribal migrant workers | Macro policy database; not a personal voice ledger or legal evidence tool for workers |
| [Powerplay](https://www.getpowerplay.in/), [Yojo Hindi](https://yojoapp.com/en/construction-app-hindi/), [PagarBook](https://pagarbook.com/) | Contractor/employer-owned site attendance, material tracking, and SME payroll apps | Controlled exclusively by the employer/*thekedar*; the worker has zero independent ownership or tamper-proof copy |
| [NYAYA-SETU](https://nyayasetu.doj.gov.in/), [Tele-Law](https://www.drishtiias.com/daily-updates/daily-news-editorials/transforming-india-s-judicial-landscape), [KanoonGPT](https://kanoongpt.in/), [Sama ODR](https://www.sama.live/faqs) | Legal Q&A, lawyer matching, and online dispute resolution | Provides legal advice *after* a dispute starts; lacks contemporaneous, GPS-verified daily field evidence |

## 4. Legal & Evidentiary Grounding in India (BSA 2023 & Labor Law)

To ensure ShramSakshi's exported PDFs carry real weight before Labour Commissioners, NGO mediators, and courts, the architecture aligns directly with current Indian evidence law:

1. **Bharatiya Sakshya Adhiniyam (BSA), 2023 — Section 63 (Effective July 1, 2024):**
   * Section 63 replaced Section 65B of the Indian Evidence Act and explicitly covers electronic records stored in **semiconductor memory (smartphones)** and communication devices ([Nandi Car Accessories BSA Guide, Sep 2026](https://nandicaraccessories.com/blogs/news/dash-cam-footage-evidence-section-63-india-2026); [Dr. Prashant Mali Judicial Guide, Jul 2026](https://jajharkhand.in/wp-content/uploads/2026/07/Electronic_Evidence_BSA2023_Comprehensive_Guide_for_Judges_by_Dr_PrashantMali.pdf)).
   * Audio recordings and digital logs are admissible in Indian proceedings **only when accompanied by a Section 63(4) certificate** stating device ownership/control, regular ordinary use, proper functioning, and the **cryptographic hash value (SHA-256)** of the record ([Advocate Junction, Nov 2026](https://www.advocatejunction.com/legal-essentials/whatsapp-chats-as-evidence-in-court/); [iPleaders, Jun 2026](https://blog.ipleaders.in/whatsapp-chats-as-evidence-in-india/)).
   * **Capture-Point Hash Chaining:** ShramSakshi hashes every raw audio file and structured daily record with **SHA-256 at the exact moment of capture**, chaining each day's hash to the previous day's hash (`entry_hash_n = SHA256(prev_hash | canonical_json | audio_sha256)`). This makes silent backdating mathematically detectable and lets the app auto-append a **pre-filled BSA Section 63(4) Electronic Evidence Certificate** to every exported Claim Packet PDF. When connectivity allows, each sealed hash additionally receives a **neutral Cloudflare-Worker-signed timestamp receipt** (`HMAC/ECDSA(entry_hash | server_time)`), hardening the certificate with third-party attestation.
2. **Burden-of-Proof Leverage in Conciliation:**
   * Under Indian labor statutes (BOCW Act and wage-payment rules), contractors and principal employers are legally required to maintain muster rolls and wage registers. When a contractor has no statutory muster roll and a worker presents 40+ days of server/device-timestamped, GPS-verified, hash-chained daily logs, conciliation leverage shifts decisively toward the worker.
3. **BOCW 90-Day Self-Declaration & Work Proof:**
   * State BOCW boards require proof of 90 days of construction work in the prior 12 months—via employer/contractor certificate, union certification, or verified self-declaration depending on the state ([myScheme](https://www.myscheme.gov.in/schemes/lcrlc)). ShramSakshi aggregates multi-site workdays over a rolling 365-day window into a single audit-ready 90-Day Dossier.

## 5. Native Android App Architecture (Windows-First Build Stack)

### 5.1 Why a Native Android App (Not a Website or PWA)

* **Target hardware reality:** Indian migrant construction workers overwhelmingly use ₹6,000–₹12,000 Android smartphones (Redmi, Realme, Lava, Samsung M-series) with 3–4 GB RAM, spotty 4G/2G inside concrete structures, and zero iOS penetration.
* **Why websites fail here:** Mobile browsers drop Web Speech API sessions unpredictably, lack reliable local audio-file persistence for SHA-256 hashing, lose `localStorage` under OS cache sweeps, and cannot provide crisp native haptic/hardware Push-to-Talk responsiveness or 1-tap native WhatsApp PDF sharing.

### 5.2 Framework Choice: React Native (Expo SDK) vs. Flutter on Windows

| Criterion | React Native + Expo (TypeScript) | Flutter (Dart) | Winner for ShramSakshi |
| :--- | :--- | :--- | :--- |
| **Windows-native Android `.apk` builds** | Local Gradle APK (`expo prebuild` → `gradlew assembleRelease`) or free GitHub Actions CI; EAS optional | Requires full Android SDK + Gradle locally | **Expo (fastest on Windows)** |
| **Offline SQLite + SHA-256 + PDF + Share** | First-party maintained modules (`expo-sqlite`, `expo-crypto`, `expo-print`, `expo-sharing`) | Requires stitching 4+ community pub.dev plugins | **Expo** |
| **Voice AI & JSON parsing speed** | Native JS/TS JSON handling + Worker-routed REST/FormData calls (Groq Whisper / BHASHINI) | Extra Dart serialization boilerplate | **Expo** |
| **Rapid hackathon iteration** | Live reload on physical Android device via Expo Dev Client / USB | Good hot reload, slower native plugin config | **Expo** |

### 5.3 Exact Tech Stack (100% Free-Tier, Zero-Cost at Scale)

* **App Framework:** React Native + **Expo (TypeScript)** with `expo-router` for clean 5-screen navigation.
* **Local Offline-First Database:** [`expo-sqlite`](https://docs.expo.dev/versions/latest/sdk/sqlite/) — stores all job deals, daily logs, *kharchi*, settlements, hash chains, and offline audio sync queues permanently on-device.
* **Secure Session & Identity:** `expo-secure-store` (Android Keystore-backed) — stores the persistent profile session and recovery secret; the app never asks the worker to sign in twice. An encrypted profile copy backs up to the Worker/D1 keyed by a 12-character recovery code so a lost phone or reinstall restores everything.
* **Audio Capture:** `expo-audio` / `expo-av` (16 kHz mono `.m4a` recording for small file sizes ~150 KB per 15s clip).
* **Voice TTS Readback:** `expo-speech` (on-device Android system TTS — the guaranteed primary, free and offline) with BHASHINI TTS as optional online polish, routed through the Worker.
* **Speech-to-Text Routing (keys never ship inside the APK):** All cloud voice traffic goes through the ShramSakshi Cloudflare Worker — **Groq `whisper-large-v3-turbo`** as the online primary (free tier ≈2,000 req/day, ≈28,800 audio-seconds/day ≈ 1,440 workers/day at 20s each) and **BHASHINI ULCA/Dhruva ASR** as the public-DPI fallback. The on-device Android `SpeechRecognizer` is the guaranteed always-available tier — the app tries online first with a short timeout and falls back gracefully.
* **Structured Extraction:** Deterministic local Hinglish parser is the primary (instant, ₹0); optional LLM strict-JSON extraction (Gemini Flash-Lite free quota via the Worker) is an online enhancer only — the app never depends on it.
* **Location & Geofencing:** [`expo-location`](https://docs.expo.dev/versions/latest/sdk/location/) — **Foreground Dual-Anchor GNSS + Network Fused Snapshots** (deliberately avoiding background geofence daemons that budget Android OEMs kill).
* **Cryptographic Integrity:** `expo-crypto` — capture-point SHA-256 hashing of raw audio bytes and chained JSON records.
* **Signed Server Timestamps:** Cloudflare Worker returns HMAC/ECDSA-signed `{entry_hash, server_time}` receipts — neutral third-party attestation that strengthens every BSA §63(4) packet.
* **Bilingual PDF & WhatsApp Sharing:** `expo-print` (renders clean Hindi + English HTML with Noto Sans Devanagari into a signed PDF) + `expo-sharing` (1-tap native Android share sheet straight to WhatsApp / Labour Helpline).
* **Backend Backbone (Cloudflare free tier only):** **Workers** (100k req/day) for voice proxy, receipt signing, sync endpoint and per-device rate limiting; **D1** (100k row-writes/day, 5 GB) as the hashed ledger mirror; **R2** (10 GB, zero egress) for audio backup and release-`.apk` hosting; **Pages** for the download landing page + QR code, privacy policy, and a client-side **Officer Verification Dashboard** (paste a claim JSON → in-browser hash-chain audit, no server trust needed).
* **Firebase (Spark plan only, optional):** Crashlytics, Analytics, FCM push and anonymous auth are free. Explicitly excluded because they require paid Blaze: Cloud Functions, Cloud Storage (default buckets), Phone/SMS auth.
* ~~Supabase~~ **dropped:** its free tier pauses projects after ~1 week of inactivity — unacceptable for an evidence vault that must serve records months later during a dispute.

### 5.4 Recommended Project Directory Structure

```text
shramsakshi/                    # D:\Freelance\ShramSakshi (monorepo)
├── shramsakshi-app/              # Expo Router app (5 focused screens)
│   ├── app/
│   │   ├── _layout.tsx           # Root layout, SQLite init, language provider, voice-optin modal
│   │   ├── language.tsx          # Onboarding 0: Language cards (7 native-script tiles)
│   │   ├── role-select.tsx       # Onboarding 2: Worker / Contractor role cards
│   │   ├── profile-setup.tsx     # Onboarding 3: Minimal profile + BOCW Kit (voice Q&A or manual)
│   │   ├── restore.tsx           # "Continue as Ramesh" one-tap restore + recovery-code entry
│   │   ├── index.tsx             # Worker Tab 1: Big PTT Mic + Live Hisaab & 90-Day Meters
│   │   ├── deal-setup.tsx        # Worker: Day-1 Oral Deal Lock
│   │   ├── timeline.tsx          # Worker Tab 2: My Days + Verification Tier Badges
│   │   ├── officer-report.tsx    # Worker Tab 3: Claim & BOCW Packet + BSA 63(4) PDF Export
│   │   ├── contractor.tsx        # Contractor Tab 1: Headcount + Approvals Queue + Payouts
│   │   ├── crew-roster.tsx       # Contractor Tab 2: Toli + 90-Day Certificate Issuer
│   │   ├── compliance.tsx        # Contractor Tab 3: Form IX / IV / XVI exports
│   │   └── settings.tsx          # Language, Voice on/off, Demo Role Switcher, Offline Queue
│   ├── src/
│   │   ├── voice/
│   │   │   ├── voiceGateway.ts   # Worker-routed online STT/TTS (Groq Whisper + BHASHINI)
│   │   │   ├── offlineVoice.ts   # Android SpeechRecognizer + expo-speech (guaranteed primary)
│   │   │   └── utteranceParser.ts # Local Hinglish parser (primary) + optional LLM JSON via Worker
│   │   ├── engine/
│   │   │   ├── geofenceVerifier.ts   # Haversine drift tolerance + hour-inflation detector
│   │   │   ├── hashChain.ts          # Capture-point SHA-256 chain + integrity auditor
│   │   │   ├── ledgerMath.ts         # Unpaid balance, kharchi, partial UPI, 90-day BOCW counter
│   │   │   └── undoGuard.ts          # 10-minute undo window before immutable seal
│   │   ├── db/
│   │   │   ├── schema.ts         # SQLite DDL migrations (incl. server receipt columns)
│   │   │   └── repository.ts     # Typed CRUD + offline sync queue
│   │   ├── pdf/
│   │   │   └── claimPacketHtml.ts # Bilingual Hindi/English Wage Claim + BSA 63(4) Certificate
│   │   └── i18n/                 # Pre-cached spoken prompts & UI labels (HI, EN, MR, TA, TE, OR, BHO)
│   ├── app.json                  # Android permissions (RECORD_AUDIO, ACCESS_FINE_LOCATION)
│   └── package.json
├── worker/                       # Cloudflare Worker (deployed with wrangler)
│   ├── src/index.ts              # /v1/transcribe, /v1/speak, /v1/receipt, /v1/sync
│   └── wrangler.toml             # D1 + R2 bindings, secrets (Groq/Bhashini/Gemini keys)
├── landing/                      # Cloudflare Pages: APK download + QR, privacy policy
│   └── verify/                   # Client-side Officer Verification Dashboard (hash-chain audit)
└── .github/workflows/release.yml # Free CI: signed APK on tag push → upload to R2
```

## 6. Voice AI Pipeline & 3-Tier Resilience Stack

Because Indian construction sites have unpredictable mobile data and heavy background noise, ShramSakshi uses a **3-tier cascading voice architecture** so the app *never* stalls. All cloud tiers are routed through the Cloudflare Worker (API keys never ship inside the APK), and the offline tier is the guaranteed primary — online tiers are enhancements with a short timeout and graceful fallback:

| Tier | STT (Speech-to-Text) | Structured Extraction | TTS (Spoken Readback) | Verified Free-Tier Capacity (Nov 2026) |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1 (Online Enhancement)** | **Groq `whisper-large-v3-turbo`** via Worker | Local Hinglish parser primary; optional **Gemini Flash-Lite** strict-JSON via Worker when daily quota allows | **BHASHINI TTS** via Worker (natural Indic voice polish) | ~2,000 req/day and ~28,800 audio-sec/day → **≈1,440 workers/day** at 20s audio each ([Groq rate limits](https://console.groq.com/docs/rate-limits)) |
| **Tier 2 (Public DPI Fallback)** | **BHASHINI ULCA/Dhruva ASR** (13+ ASR languages) via Worker | Local parser | **BHASHINI TTS** (with pre-cached static prompts) | Free for POC/hackathon use ([CodePrism Case Study](https://codeprismtechnologies.com/case-studies/bhashini-multilingual-stt-tts-pipeline)) |
| **Tier 3 (Guaranteed Primary — 100% Offline)** | On-device Android `SpeechRecognizer` (or queued audio file) | Deterministic local Hinglish regex + number normalizer | On-device `expo-speech` Android TTS | **₹0, unlimited** (works with zero internet in basements) |

### Verified Unit Economics: ₹0.00 (True Free-Tier Deployment)

Every tier of the production stack runs on free quotas — there is no paid dependency anywhere. Sarvam AI was evaluated and **removed** from the stack (paid beyond ₹100 signup credits; unnecessary for a hackathon deployment):

| Resource | Free Quota (verified Nov 2026) | Consumption per Worker-Month (26 workdays) | Headroom |
| :--- | :--- | :--- | :--- |
| Groq Whisper audio | ~28,800 audio-sec/day | ~520 audio-sec (20s/day) | ≈1,440 worker-days/day |
| Cloudflare Workers requests | 100,000/day | ~110 requests (STT + receipts + sync) | ≈27,000 worker-days/day |
| Cloudflare D1 row writes | 100,000/day | ~3 rows (2 logs + receipt) | ≈33,000 workers/day |
| Cloudflare R2 storage | 10 GB, zero egress | ~3.9 MB (150 KB × 26 clips) | ≈2,500 worker-months |
| On-device STT/TTS (Tier 3) | Unlimited | Baseline whenever offline or quota exceeded | ∞ |

**Total infrastructure cost per worker per month: ₹0.00.** Quota overflow degrades gracefully to the offline tier instead of failing.

## 7. Database Schema & Cryptographic Hash-Chain Specification

### 7.1 SQLite Relational Schema (`expo-sqlite`)

```sql
CREATE TABLE IF NOT EXISTS job_deals (
  id TEXT PRIMARY KEY,
  contractor_name TEXT NOT NULL,
  contractor_phone TEXT,
  site_name TEXT NOT NULL,
  site_lat REAL NOT NULL,
  site_lon REAL NOT NULL,
  site_radius_m REAL DEFAULT 150.0,
  daily_rate REAL NOT NULL,
  overtime_rate REAL NOT NULL,
  payout_cycle TEXT DEFAULT 'WEEKLY',
  audio_uri TEXT,
  audio_sha256 TEXT,
  created_at TEXT NOT NULL,
  server_receipt_at TEXT,            -- Neutral Worker-signed timestamp (optional attestation)
  server_receipt_sig TEXT            -- HMAC/ECDSA over (entry_hash | server_receipt_at)
);

CREATE TABLE IF NOT EXISTS daily_logs (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES job_deals(id),
  work_date TEXT NOT NULL,
  checkin_at TEXT,
  checkin_lat REAL,
  checkin_lon REAL,
  checkout_at TEXT,
  checkout_lat REAL,
  checkout_lon REAL,
  spoken_hours REAL NOT NULL,
  geofence_mins INTEGER NOT NULL,
  half_day INTEGER DEFAULT 0,
  overtime_hours REAL DEFAULT 0,
  kharchi_amount REAL DEFAULT 0,
  net_earned REAL NOT NULL,
  verification_tier TEXT NOT NULL,   -- SELF_LOGGED | GEOFENCE_VERIFIED | PEER_CONFIRMED | MISMATCH_FLAGGED
  mismatch_flag INTEGER DEFAULT 0,
  peer_witness_audio_uri TEXT,
  peer_witness_sha256 TEXT,
  raw_transcript TEXT NOT NULL,
  audio_uri TEXT,
  audio_sha256 TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  locked_at TEXT,                    -- Sealed automatically 10 minutes after created_at
  server_receipt_at TEXT,            -- Neutral Worker-signed timestamp (optional attestation)
  server_receipt_sig TEXT,           -- HMAC/ECDSA over (entry_hash | server_receipt_at)
  synced_at TEXT                     -- Mirrored to Cloudflare D1/R2; NULL = device-only
);

CREATE TABLE IF NOT EXISTS settlements (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES job_deals(id),
  amount REAL NOT NULL,
  mode TEXT NOT NULL,                -- CASH | UPI
  upi_ref TEXT,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL,                -- WORKER | CONTRACTOR
  name TEXT NOT NULL,
  trade TEXT,                        -- mason | helper | painter | bar-bender | ...
  language TEXT NOT NULL,
  phone TEXT,
  voice_mode INTEGER DEFAULT 1,
  -- BOCW Kit (fillable later, also by voice)
  dob TEXT,
  gender TEXT,
  home_district TEXT,
  home_state TEXT,
  bank_account TEXT,
  bank_ifsc TEXT,
  photo_uri TEXT,
  recovery_code_hash TEXT,           -- SHA-256 of the 12-char recovery code
  created_at TEXT NOT NULL
);
```

**Bilateral-Review Additions to `daily_logs` (from DASHBOARD_SPEC.md §3/§4):**

* `contractor_review_status TEXT` — `PENDING | APPROVED | FLAGGED | UNCONTESTED_48H` (uncontested entries auto-resolve after the 48-hour window).
* `contractor_reviewed_at TEXT`
* `kharchi_source TEXT DEFAULT 'WORKER'` — distinguishes worker-logged vs. contractor-logged *kharchi*.
* `kharchi_confirmed INTEGER` — dual-entry confirmation; contractor-entered *kharchi* triggers the worker's spoken confirm prompt and stays separate until confirmed.
* Production cross-device linking: `site_links(id, contractor_profile_id, join_code, site_name, created_at)` — worker joins a contractor's site via code/QR; the hackathon demo uses the on-phone Role Switcher instead.

### 7.2 Tamper-Evident Hash-Chain Formula

For every sealed daily log `n`:

`entry_hash_n = SHA256(prev_hash || "|" || canonical_sorted_json(log_payload_n) || "|" || audio_sha256_n)`

Where `prev_hash` for entry 1 is `"GENESIS"`, and for entry `n > 1` is `entry_hash_(n-1)`. Any post-hoc edit to a past wage rate, *kharchi* amount, or timestamp breaks the chain from that row onward and is immediately flagged by the built-in **Chain Integrity Auditor** in the Labour Officer View. When online, the Worker additionally signs each sealed hash with a neutral server timestamp (`server_receipt_at` + `server_receipt_sig`), and the exported PDF prints both the device capture time and the server receipt time for every entry.

## 8. UX, Visual Design & Screen-by-Screen Specification

### 8.0 Onboarding, Role Selection & Session Persistence (Zero-Re-Sign-In)

First-run flow (exact order):

1. **Language Cards (Screen 0):** 7 big tiles in native scripts (हिंदी / English / मराठी / தமிழ் / తెలుగు / ଓଡ଼ିଆ / भोजपुरी) — spoken prompts cannot play until a language exists, so this is deliberately the very first step.
2. **Voice Assistance Popup (modal):** *"Kya aapko awaaz ki madad chahiye?"* — **Continue** enables voice mode (every subsequent step is spoken Q&A; the backend parses and fills every field — zero typing); **Cancel** uses minimal manual forms with large touch targets. Voice mode can be re-enabled anytime in Settings.
3. **Role Cards:** Two large tappable cards — **Worker (Mazdoor)** / **Contractor (Thekedar)** — icons + spoken labels; role is stored on the profile.
4. **Profile Capture (Minimal Now + BOCW Kit Later):** Required at onboarding: **Name, Trade, (Phone optional)**. The **BOCW Kit** profile section (DOB/age, gender, home district & state, bank a/c + IFSC, photo) is fillable anytime later — also by voice — and auto-fills BOCW dossiers and Form XVI wage slips. Aadhaar is deliberately **not** collected (DPDP data minimization; BOCW e-KYC happens on the government portal).
   * **Voice path:** spoken Q&A wizard (*"Aapka naam kya hai?"* → capture → parse → field fill → final full spoken readback with Green Check / Red Cross). Every field keeps a large **tap-to-correct** fallback; confidence < 0.65 triggers the standard retry prompt.
   * **Contractor voice path:** same wizard; the site GPS anchor is captured with one big **"Pin site here"** tap (coordinates cannot be spoken).
5. **Dashboard Opens** — Worker or Contractor per [DASHBOARD_SPEC.md](./DASHBOARD_SPEC.md): worker 4-element home + 3 tabs (Home / My Days / Claim & BOCW Packet); contractor headcount / approvals / payout home + 3 tabs (Site Today / Crew Roster / Compliance Exports); asymmetric privacy matrix enforced (contractor never sees raw GPS, other sites, or claim packets).

**Session Persistence (never sign in twice):**

* Profile + session token live in `expo-secure-store` (Android Keystore) + SQLite; **no server session ever expires** — the only things that can sign a user out are explicit sign-out or clearing app data.
* On every launch the app goes straight to the dashboard. If local state is missing (reinstall, data wipe, new phone), the **Restore screen** shows one-tap **"Continue as Ramesh (Worker)"** from any surviving local profile.
* **Recovery code:** a 12-character code is shown once at onboarding; an encrypted profile blob is backed up to the Worker/D1 keyed by that code. Entering the code on a new device restores the full profile + BOCW Kit.
* **Demo Role Switcher** (Settings — per DASHBOARD_SPEC §5.5): Worker Mode ⇄ Contractor Mode on one phone; both dashboards share 100% of the same SQLite repository, voice parser, and ledger math.

### 8.1 Anti-Slop Utilitarian Design System (Built for Bright Indian Sunlight)

Workers use this app outdoors in harsh noon glare with dusty thumbs. The UI rejects generic dark-mode/neon SaaS patterns in favor of **high-contrast industrial clarity**:

* **Color Palette (WCAG AAA Contrast):** Warm Off-White Canvas (`#F8F7F4`), Deep Charcoal Ink (`#14171A`), Construction Safety Amber (`#D97706`) for primary Push-to-Talk affordance, Signal Green (`#15803D`) exclusively for "Confirm / Verified", and Alert Crimson (`#B91C1C`) exclusively for "Cancel / Reject / Mismatch".
* **Touch Ergonomics:** Primary Push-to-Talk mic button is **112px × 112px** centered in the lower thumb zone; Confirm (Green Check) and Retry (Red Cross) buttons are **72px tall** full-width split bars.
* **Zero-Reading Comprehension:** Every screen speaks its state aloud on demand and uses large bold numerals (`₹8,450`, `42 / 90`) paired with unmistakable iconography.

### 8.2 The 5 Core Screens

1. **Home (Voice Hub & Live Meters):** Displays two oversized glanceable cards (**Unpaid Balance ₹** + **BOCW 90-Day Progress Ring**), current shift status pill (`Not Checked In` / `On Site since 9:05 AM`), and the giant **Hold to Speak (Push-to-Talk)** button with a live audio waveform and a 1-tap **"Speak My Balance"** speaker icon.
2. **Spoken Readback & Confirm Sheet (Modal Overlay):** Appears immediately after every voice capture. Plays a <6-second spoken readback in the worker's language while showing large icon+number pills (`8 hrs`, `+2 OT`, `₹300 Kharchi`, `Geofence Verified`) and only two bottom actions: **Green Check (Save)** or **Red Cross (Retry)**. After saving, shows a visible **10-minute Undo** banner.
3. **Day-1 Oral Deal Setup:** Triggered either by voice (*"Naya kaam shuru"*) or a simple `+ New Site` button. Captures contractor name, site name, GPS anchor pin, daily rate, and overtime rate via one spoken sentence + spoken confirmation.
4. **Work Timeline & Verification Tiers:** Chronological list of daily entries with color-coded Verification Tier badges (**Green: Peer-Confirmed**, **Teal: Geofence-Verified**, **Amber: Hour Mismatch Flagged**, **Slate: Self-Logged**), plus a button to attach a 2-second co-worker voice witness or log a partial cash/UPI settlement.
5. **Labour Officer View & BSA 63(4) PDF Export:** A clean bilingual (Hindi + English) audit screen showing the itemized wage ledger, hash-chain verification status (`INTACT — 0 Tampered Entries`), 90-day BOCW summary, and a **1-Tap Generate & Share PDF to WhatsApp** button (which embeds the pre-filled **BSA Section 63(4) Electronic Evidence Certificate** with device info and SHA-256 hashes).

## 9. Flaw Hunt & Automated Core Logic Stress-Test Results

Before writing a single line of mobile app code, we audited **8 high-risk failure modes** and executed an automated Python verification suite (`verify_shramsakshi_core.py`) against all core algorithms.

### 9.1 The 8 Critical Flaws Identified & Engineered Out

| # | Real-World Flaw / Attack Vector | Why Naive Apps Break | ShramSakshi Engineered Fix |
| :--- | :--- | :--- | :--- |
| **1** | **Budget Android OEMs kill background geofencing** | [Expo Location docs](https://docs.expo.dev/versions/latest/sdk/location/) confirm terminated Android apps do not auto-restart on geofence events; MIUI/Realme kill background services | **Foreground Dual-Anchor GPS Snapshots** captured synchronously on Push-to-Talk Check-In and Check-Out using fused GNSS + Cell-Tower coordinates |
| **2** | **Worker lies about hours ("6 ghante" vs. 5h actual)** | Blind voice diaries rubber-stamp fake claims, destroying legal credibility | **Dual-Anchor Geofence Duration Check**: compares spoken hours against actual on-site minutes (20-min grace buffer) and transparently saves both values with an amber `MISMATCH_FLAGGED` badge |
| **3** | **Accidental logging from noisy site chatter** | Always-on wake words fire when workers casually say *"kaam khatam hua"* and drain battery | **Strict Push-to-Talk Only** (mic 100% off in pocket) + **Spoken Readback Two-Step Confirm** + **Mid-Shift Sanity Check** (flags <3 hr check-out inside site) + **10-min Undo** |
| **4** | **Urban canyon / basement GPS drift (50–120m)** | Tight 20m geofences falsely reject honest workers inside concrete buildings | **150m default site radius** + `getLastKnownPositionAsync` fallback if indoor satellite lock times out |
| **5** | **Heavy machinery noise (drills/concrete mixers)** | Low-confidence ASR hallucinates wrong rupee amounts | Confidence threshold `< 0.65` blocks saving and speaks: *"Awaaz saaf nahi aayi, thoda side jaakar phir bolein"* |
| **6** | **Code-switched regional numbers & missing fields** | *"Saat sau"*, *"aadha din"*, or omitted *kharchi* breaks naive parsers | LLM strict JSON parser + deterministic offline Hinglish number normalizer; missing *kharchi* triggers a 1-question spoken follow-up rather than assuming zero |
| **7** | **Contractor retaliation if worker records on site** | Shoving a phone at a *thekedar* gets the worker fired on Day 1 | **Private Mode by default** (15s check-in outside the gate); optional **Weekly WhatsApp Receipt Mode** only if worker chooses bilateral tracking |
| **8** | **Zero-internet sites & shared family phones** | Cloud-only apps fail in basements/rural outskirts | **100% offline-first SQLite** + local audio SHA-256 hashing + offline sync queue; supports multiple worker profiles on one shared phone |

### 9.2 Automated Core Logic Stress-Test Verification Results

All 6 automated verification test suites executed cleanly in Python with **100% pass rate (`all_tests_passed: true`)**:

| Test Suite | Scenarios Verified | Outcome |
| :--- | :--- | :--- |
| **1. Hash-Chain Tamper Detection** | 5-day chained ledger passes intact; altering Day 2 *kharchi* by ₹100 immediately caught at index `1` | **PASS** |
| **2. Geofence & Hour-Inflation Engine** | Honest worker w/ 95m GPS drift → `GEOFENCE_VERIFIED`; worker claiming 6h vs. 5h02m → `HOUR_MISMATCH_FLAGGED`; 2h10m inside site → `PROMPT_HALF_DAY_OR_ACCIDENT`; checkout 4km away → `SELF_LOGGED`; co-worker tag → `PEER_CONFIRMED` | **PASS** |
| **3. Hinglish / Code-Switched Parser** | *"do ghanta overtime, teen sau rupaye kharchi"* → `OT=2.0, kharchi=300`; *"aadha din, kharchi kuch nahi"* → `4.0h, 0`; missing *kharchi* → `needs_followup=True`; confidence `0.42` → `LOW_AUDIO_CONFIDENCE` | **PASS** |
| **4. 10-Min Undo & Immutability Lock** | Edit allowed at `t + 4 min`; edit strictly blocked at `t + 11 min` | **PASS** |
| **5. Wage & 90-Day BOCW Math** | 90 mixed full/half/overtime days + ₹13,500 *kharchi* + ₹20,000 settlement → exact `net_unpaid = ₹22,750`, `bocw_eligible = True` | **PASS** |
| **6. Free-Tier Capacity Model** | 26 workdays/mo vs. Groq / Workers / D1 / R2 free quotas → **₹0.00/worker/month** with every quota green at pilot scale | **PASS** |

## 10. Windows-First Phased Build & Execution Roadmap

### 10.1 Windows PowerShell Environment Setup (Pre-Build)

```powershell
# 1. Verify Node.js (LTS 20+), npm and JDK 17 (required by Gradle/AGP for local APK builds)
node -v
npm -v
java -version

# 2. Scaffold Expo TypeScript native Android app
npx create-expo-app@latest shramsakshi-app --template tabs
cd shramsakshi-app

# 3. Install core native modules
npx expo install expo-sqlite expo-audio expo-location expo-crypto expo-speech expo-print expo-sharing expo-file-system

# 4. Build a directly installable APK locally on Windows (free & unlimited — no EAS account needed)
npx expo prebuild --platform android
cd android
.\gradlew assembleRelease     # signed APK → android/app/build/outputs/apk/release/

# 5. Deploy the backend with the Cloudflare CLI (wrangler)
cd ..\..\worker
wrangler deploy               # Worker (voice proxy + receipts + sync) with D1/R2 bindings
wrangler pages deploy ..\landing   # Download site + officer verification dashboard + privacy policy
```

**Build & Distribution (all ₹0):** A one-time release keystore is generated with `keytool` and reused for every build. On tag push, `.github/workflows/release.yml` builds the signed APK on a free GitHub Actions runner (public repo = unlimited minutes) and uploads it to **R2** (Pages caps static files at 25 MB, which an Expo APK exceeds — R2 has no file limit and zero egress fees). The **Pages** landing page links the APK + QR code and hosts the privacy policy; distribution is sideload-first (include a one-screen install guide — Play Protect shows a warning for non-Play installs). Play Store is excluded from the plan (US$25 one-time fee violates the ₹0 constraint). EAS CLI (`npm install -g eas-cli`) remains an optional convenience, not a dependency.

### 10.2 Phased Implementation Schedule (48-Hour Hackathon Build)

| Phase | Deliverables | Exit Verification Criteria |
| :--- | :--- | :--- |
| **Phase 1: Core Engine & SQLite (Hours 0–8)** | Port verified `hashChain.ts`, `geofenceVerifier.ts`, `ledgerMath.ts`, `utteranceParser.ts`, and `expo-sqlite` schema (incl. server receipt columns) into TypeScript | Unit tests pass in Jest matching all 6 Python stress-test assertions |
| **Phase 2: Voice PTT, Onboarding & 3-Tier Pipeline (Hours 8–20)** | Build Home PTT screen, `expo-audio` capture, Worker-routed Groq Whisper STT + BHASHINI TTS + local Hinglish parser (optional LLM enhancer), offline Android fallback & Spoken Readback Confirm sheet, and the full onboarding flow (language cards → voice opt-in popup → role cards → voice/manual profile capture with BOCW Kit) with persistent SecureStore session + recovery code | End-to-end Hindi/Hinglish spoken check-in parses, hashes audio, speaks back in <4s, and saves only after Green Check; first-run onboarding completes without a single typed character in voice mode |
| **Phase 3: Dashboards, Verification Tiers, Undo & Demo Mode (Hours 20–32)** | Build both dashboards per DASHBOARD_SPEC (Worker 4-element home + 3 tabs; Contractor headcount/approvals/payout + 3 tabs) with 48h uncontested rule, dual-entry *kharchi* confirmation, foreground GPS snapshots, 150m geofence mismatch detector, 2-second co-worker witness capture, 10-minute undo countdown, Settings **Role Switcher**, and an in-app **Judge Demo Simulator** (to trigger 95m drift, 6h-vs-5h lie detection, and noisy audio live on stage) | Live demo reliably triggers both `GEOFENCE_VERIFIED` and amber `MISMATCH_FLAGGED` cards on demand; Worker ⇄ Contractor switch shows the amber mismatch flowing into the contractor queue on one phone |
| **Phase 4: Officer View, PDF, Worker Deployment & APK (Hours 32–44)** | Build bilingual Hindi + English HTML→PDF generator with embedded **BSA Section 63(4) SHA-256 Certificate** + signed server receipts, 1-tap WhatsApp share; deploy Worker + Pages via `wrangler`, upload APK to R2 | Installable `.apk` (Gradle / GitHub Actions) tested on a real Android phone offline and online; exported PDF opens cleanly in WhatsApp; landing page + QR live |
| **Phase 5: Polish & Finale Demo Script (Hours 44–48)** | Test under real fan/traffic noise, verify high-contrast readability outdoors, rehearse 3-minute live voice demo | Zero crashes, zero unverified claims, 3-minute demo shows Day-1 Deal → Honest Check-Out → Caught Lie Mismatch → Tamper-Proof BSA 63(4) PDF on WhatsApp |
