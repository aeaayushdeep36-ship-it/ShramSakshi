# ShramSakshi Mobile App: Worker vs. Contractor Dashboard Specification & Statutory Audit

**Platform:** Native Android App (React Native + Expo)
**Design Principle:** Zero bloat, sunlight-readable utilitarian UI, and strict legal alignment with India's **Code on Wages (Central) Rules, 2026**, **OSHWC (Central) Rules, 2026**, **BOCW Act, 1996**, **BSA 2023 Section 63**, and **DPDP Rules, 2025**.

## 1. Statutory & UX Foundation (Why Every Widget Must Earn Its Place)

Every element on both dashboards is audited against four hard Indian legal and usability rules—anything that does not directly serve one of these four pillars is cut:

1. **Indian Labour Codes (In Force Nov 2025; Central Rules Notified 8 May 2026):**
   * **Code on Wages, 2019 & Central Rules, 2026:** Section 50(1) mandates maintaining a register of persons employed, an Attendance Register-cum-Muster Roll (**Form IX**), and a Wage Register (**Form IV**, permitted in electronic format) ([LexComply, Oct 2026](https://lexcomply.com/feeds/employer-registers-returns-matrix); [Kredily, Nov 2026](https://kredily.com/salary-register/); [Legal 500, May 2026](https://www.legal500.com/intelligence/india/employment-and-hr/notified-code-on-wages-central-rules-2026-what-employers-need-to-know)). A normal working day is **8 hours**, making 8 hours + overtime the statutory baseline ([Taxmann, Nov 2026](https://www.taxmann.com/post/blog/overtime-rules-code-on-wages-working-hours)).
   * **OSHWC Code, 2020 & Central Rules, 2026:** Section 33 requires records of hours worked, rest days, wages paid, overtime, attendance, and wage slips ([LexComply, Oct 2026](https://lexcomply.com/feeds/employer-registers-returns-matrix)). **Form XVI (Rule 72(2))** prescribes the statutory **Wage Slip** containing employee identity, wage period, earnings, deductions (*kharchi*/advances), and net pay—noting that a slip supports, but does not by itself prove, actual payment ([Sankhla Consultants Gazette Library, Oct 2026](https://sankhlaco.com/library/oshwc-rules-2026-form-xvi/)).
2. **BOCW 90-Day Welfare Threshold:** Construction workers must prove **at least 90 days of construction work in the previous 12 months** to obtain or renew a state BOCW Labour Card ([myScheme](https://www.myscheme.gov.in/schemes/lcrlc)).
3. **DPDP Act, 2023 & DPDP Rules, 2025 (Notified Nov 2025):** Enforces **data minimization**, **purpose limitation**, and **consent/security safeguards** for employee payroll and attendance records ([India Briefing, Nov 2025](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html/); [Mynd Solutions, Nov 2026](https://www.myndsolution.com/dpdp-act-compliance-hr-guide/)). This legally requires an **asymmetric privacy firewall**: a contractor can see active logs for *their own site*, never the worker's private dispute vault or work done for other contractors.
4. **Low-Literacy Mobile UX Research (IIIT-Delhi SARAL Framework):** Synthesized from 77 HCI4D studies (23/31 Asian studies conducted in India), low-literate smartphone interfaces must minimize text density, avoid nested menus or abstract charts, pair every numeric metric with color + icon + voice readback, and cap primary home-screen elements to prevent cognitive overload ([Srivastava et al., IIIT-Delhi / ACM CSCW](https://anupriyatuli.github.io/publications/2021_CSCW.pdf)).

## 2. Worker Dashboard (Mazdoor / Mason / Helper)

**User Reality:** Used outdoors in bright sunlight with dusty/cement-covered hands after 10–12 hour shifts on ₹6,000–₹12,000 Android phones. The worker needs **3 things in 5 seconds**: log today's shift by voice, know how much money is owed, and track progress toward 90 BOCW days.

### 2.1 Above-the-Fold Home Screen (Strictly 4 Core Elements)

| # | Dashboard Element | Exact Data Shown | Why It Is Strictly Necessary (Fact / Guideline Basis) | Voice / Zero-Reading Support |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Unpaid Balance Card (*Baki Hisaab*)** | Large bold `₹` figure (Earned − *Kharchi* − Settled) + active site & *thekedar* name | Directly prevents payday underpayment and *kharchi* disputes; mirrors **OSHWC Form XVI** core math (`Earnings − Deductions = Net Pay`) ([Sankhla Consultants, Oct 2026](https://sankhlaco.com/library/oshwc-rules-2026-form-xvi/)) | 1-tap speaker icon reads aloud: *"Aapke ₹8,450 baki hain"* |
| **2** | **90-Day BOCW Progress Ring** | `Verified Days / 90` (rolling 365-day count across all sites) + green ready badge at 90 | Tracks the exact statutory threshold required for state BOCW Labour Card registration/renewal ([myScheme](https://www.myscheme.gov.in/schemes/lcrlc)) | Speaks: *"Aapke 64 din poore hue hain, 26 din baki hain"* |
| **3** | **Today's Shift Status Pill** | Single state chip: `Not Checked In` / `On Site since 9:05 AM` / `Day Sealed ✓` (+ 10-min Undo banner right after save) | Enforces **Dual-Anchor GPS Check-In & Check-Out** without background-killed Android geofences ([Expo Location Docs](https://docs.expo.dev/versions/latest/sdk/location/)) and prevents double-logging | Color + icon state (Amber / Green / Grey) |
| **4** | **Giant Push-to-Talk Mic Button (112px)** | Fixed lower-thumb button with simple label (*Hold to Speak / Dabakar Bolein*) | Strict Push-to-Talk eliminates accidental site-chatter logs and follows low-literacy single-primary-action design ([IIIT-Delhi SARAL](https://anupriyatuli.github.io/publications/2021_CSCW.pdf)) | Handles Deal Lock, Arrival, Exit + *Kharchi*, Balance Query, and Report Trigger |

### 2.2 Secondary One-Tap Actions (Bottom Bar — Max 3 Tabs)

* **Tab 1 — Home:** The 4 elements above.
* **Tab 2 — My Days (*Mera Record*):** Simple chronological list of logged shifts showing Date, Hours + OT, *Kharchi*, and a single **Verification Tier Badge** (`Peer Confirmed`, `Geofence Verified`, `Mismatch Flagged`, or `Self Logged`), plus a 1-tap **Add Co-Worker 2-Sec Voice Witness** button and **Log Cash/UPI Payment Received** button.
* **Tab 3 — Claim & BOCW Packet (*Report*):** One-tap generator for (a) **Bilingual Wage Claim Packet** with embedded **BSA Section 63(4) SHA-256 Electronic Evidence Certificate** ([Advocate Junction, Nov 2026](https://www.advocatejunction.com/legal-essentials/whatsapp-chats-as-evidence-in-court/)), and (b) **90-Day BOCW Work Dossier**—shareable directly to WhatsApp or a Labour Helpline.

### 2.3 Explicitly Excluded from Worker Dashboard (Anti-Bloat Audit)

* **No bar charts, pie graphs, or analytics dashboards:** Low-literacy HCI studies show abstract graphs increase confusion without helping decision-making ([IIIT-Delhi SARAL](https://anupriyatuli.github.io/publications/2021_CSCW.pdf)).
* **No government scheme directory or job board:** Already covered by [UMANG](https://www.pib.gov.in/FactsheetDetails.aspx?Id=149256&reg=3&lang=2) and [Haqdarshak](https://www.haqdarshak.com/); bloats the app and dilutes daily check-in habit.
* **No manual form-heavy settings or multi-level menus:** Every setup (new site/deal, language switch) works via a single spoken sentence or 1-tap icon.

## 3. Contractor (*Thekedar*) Dashboard

**User Reality & Adoption Incentive:** Why would a *thekedar* use ShramSakshi? Two practical reasons: (1) Principal builders and real-estate developers increasingly require clean **Form IX Muster Rolls** and **Form XVI Wage Slips** under the **May 2026 Labour Code Rules** before releasing contractor running bills ([Shiftelio, Aug 2026](https://www.shiftelio.com/blog/statutory-registers-wage-slips-labour-codes-india); [LexComply, Oct 2026](https://lexcomply.com/feeds/employer-registers-returns-matrix)); and (2) Honest *thekedars* lose time and money arguing over messy paper diaries at month-end.

**Critical Architectural Rule:** The Contractor Dashboard is **optional**. ShramSakshi still works 100% for the worker in **Private Mode** even if the contractor never installs the app. When a contractor *does* join (Shared Mode), they get a fast, clean site-payout and compliance dashboard.

### 3.1 Above-the-Fold Home Screen (Strictly 4 Core Elements)

| # | Dashboard Element | Exact Data Shown | Why It Is Strictly Necessary (Fact / Guideline Basis) | Voice / Fast-Action Support |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Today's Site Headcount Card** | Active site selector + `Checked In Today (e.g., 14 / 16)` + `Pending Check-Out` count | Mirrors statutory daily attendance tracking required under **Form IX (Attendance Register-cum-Muster Roll)** ([Kaizen Consultancy](https://hrpayrollindia.in/new-wage-code-forms/)) | Voice command: *"Aaj site pe kitne log aaye?"* |
| **2** | **Pending Approvals & Mismatch Queue** | Actionable cards for (a) Overtime claims, (b) *Kharchi* cash handed out, and (c) **Amber GPS Hour-Mismatch Alerts** (e.g., *Ramesh claimed 6h; site GPS shows 5h 02m*) | Solves the "worker lying" problem bilaterally: contractor taps **Approve** or **Flag Dispute** within 48 hours—turning verified entries into **Mutual Proof** | 1-tap `Approve ✓` / `Flag !` (cannot silently edit or delete) |
| **3** | **Weekly Payout & *Kharchi* Liability Card** | Total gross wages accrued this cycle, total *kharchi* disbursed, and **Net Cash/UPI Due on Payday** | Gives the *thekedar* instant cash-flow visibility across their crew and matches **Form IV Wage Register** totals ([Kredily, Nov 2026](https://kredily.com/salary-register/)) | Voice log for bulk *kharchi*: *"Ramesh ko 400, Sunil ko 300 kharchi diya"* |
| **4** | **1-Tap Statutory Export & Settlement Button** | Quick actions: **Record Settlement (Cash/UPI)** + **Export Muster Roll (Form IX) & Wage Slips (Form XVI)** | Directly aligns with **OSHWC Form XVI** (which explicitly requires separate proof of actual payment beyond issuing a slip) ([Sankhla Consultants, Oct 2026](https://sankhlaco.com/library/oshwc-rules-2026-form-xvi/)) | Generates builder-ready PDF/CSV in 1 tap |

### 3.2 Secondary One-Tap Actions (Bottom Bar — Max 3 Tabs)

* **Tab 1 — Site Today:** The 4 elements above.
* **Tab 2 — Crew Roster (*Toli*):** List of workers currently linked to the contractor's site with their agreed daily rate, overtime rate, total days on *this site*, and net payable—plus a 1-tap **Issue 90-Day Work Certificate** button for workers who have completed days on their site.
* **Tab 3 — Compliance Exports (*Register*):** Download/share **Form IX Muster Roll**, **Form IV Wage Register**, and **Form XVI Worker Wage Slips** for the principal builder or labour inspector.

### 3.3 Explicitly Excluded from Contractor Dashboard (Anti-Bloat & Anti-Abuse Audit)

* **No silent edit/delete button on worker logs:** Allowing a contractor to silently overwrite a worker's logged hours or *kharchi* would destroy the app's tamper-evident integrity. Contractors can only **Approve** or **Flag Dispute** (preserving both sides' timestamps).
* **No material procurement, cement inventory, or project Gantt charts:** Already saturated by [Powerplay](https://www.getpowerplay.in/) and [Yojo](https://yojoapp.com/en/construction-app-hindi/). ShramSakshi stays laser-focused on **labor, wages, and statutory proof**.
* **No live GPS tracking map of workers:** Continuous tracking violates **DPDP Rules 2025** data minimization and turns a worker-trust app into an employer surveillance tool ([Mynd Solutions, Nov 2026](https://www.myndsolution.com/dpdp-act-compliance-hr-guide/)). Contractors only see a binary `Checked In Inside Site ✓` or `Out-of-Geofence Flag` badge.

## 4. Asymmetric Visibility & Privacy Matrix (DPDP 2025 Aligned)

To protect workers from retaliation while giving contractors everything they need for legal payroll compliance, access is strictly asymmetric:

| Data Point | Worker Dashboard | Contractor Dashboard | Legal / Product Rationale |
| :--- | :--- | :--- | :--- |
| **Agreed Daily & Overtime Rate (This Site)** | Read + Voice Lock | Read + Confirm / Counter | Bilateral clarity prevents month-end rate cuts |
| **Today's Check-In / Check-Out Status (This Site)** | Read + Voice Write | Read + Approve / Flag | Fulfills **Form IX Muster Roll** without live surveillance |
| ***Kharchi* (Cash Advances) & Settlements** | Read + Voice Write | Read + Voice Write (Requires Other Party Confirm) | Dual-entry confirmation eliminates pocket-diary disputes |
| **GPS Hour-Mismatch Alert** | Visible (Amber Badge) | Visible (Only in Shared Mode) | Builds mutual trust and deters hour inflation |
| **Raw GPS Coordinates & Off-Site Location** | Private (Encrypted in SQLite) | **HIDDEN** | **DPDP Rules 2025** data minimization & worker safety |
| **Worker's Other Sites / Total 90-Day BOCW Count** | Full Visibility | **HIDDEN** (Sees only days on *own* site) | Prevents contractor lock-in or interference |
| **Private Audio Diary & Co-Worker Witness Clips** | Full Ownership + SHA-256 Hash | **HIDDEN** | Protects worker privacy and witnesses from retaliation |
| **BSA Section 63(4) Claim Packet / Helpline Export** | Full Control | **HIDDEN** (Unless formally served) | Ensures zero retaliation while preparing a wage claim |

## 5. Flaw Audit of Dashboard Design Choices

Before implementing these two dashboards in Expo, five potential failure modes were audited and resolved:

1. **Flaw Check — "What if the contractor refuses to download the app?"**
   * **Fix:** Zero dependency. The Worker Dashboard works 100% standalone in **Private Mode** using Dual-Anchor GPS + optional 2-second co-worker witness + SHA-256 hash chain. If the worker wants contractor confirmation without forcing an app install, the app can send a 1-line **WhatsApp Weekly Summary** the contractor replies "OK" to.
2. **Flaw Check — "What if the contractor ignores pending approvals forever?"**
   * **Fix:** Pending items in the Contractor's Queue carry a **48-hour review window**. Uncontested entries are marked `Logged — Uncontested by Contractor (48h+)` rather than staying stuck in limbo forever.
3. **Flaw Check — "What if a worker works under two different *thekedars* in the same month?"**
   * **Fix:** The Worker's **Unpaid Balance** groups dues per *thekedar* (switchable via one swipe/voice query), while the **90-Day BOCW Progress Ring** automatically sums verified days across **all** contractors over the rolling 365-day window, matching how BOCW eligibility works legally ([myScheme](https://www.myscheme.gov.in/schemes/lcrlc)).
4. **Flaw Check — "What if a contractor logs fake *kharchi* to reduce payday payout?"**
   * **Fix:** Any *kharchi* entered from the Contractor Dashboard triggers an instant spoken notification on the Worker's app (*"Rajeev thekedar ne ₹500 kharchi darj kiya hai. Kya aapko mila? Hara ya Laal dabayein"*). Unconfirmed contractor deductions are separated from confirmed deductions on the ledger.
5. **Flaw Check — "Is the app too complex to build cleanly for the hackathon?"**
   * **Fix:** Both dashboards share **100% of the same SQLite repository, voice parser, and ledger math**. In the hackathon Android `.apk`, a clean **Role Switcher** (`Worker Mode` / `Contractor Mode`) lets you demonstrate both sides live on one phone in under 60 seconds—showing a worker speaking a check-out, an amber mismatch appearing on the contractor's queue, and a Form XVI Wage Slip + BSA Section 63(4) PDF generating cleanly.
