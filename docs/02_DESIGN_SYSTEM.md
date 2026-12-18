# Exit_Pass — Design System Specification

**Status:** APPROVED  
**Design Ethos:** Calm, high-legibility academic utility designed for 360px low-end Android screens in bright classrooms and dim dorm rooms. Strictly non-gamified during timed exams.

---

## 1. Anti-Generic & Brand Integrity Rules

Exit_Pass explicitly prohibits generic SaaS visual tropes and competitor imitation:
1. **No purple/blue gradients** or glowing SaaS hero blobs.
2. **No stock illustrations**, decorative 3D mascots, or decorative emoji anywhere in the UI.
3. **No confetti**, streak counters, XP bars, or celebratory pop-ups.
4. **No unverified statistics or testimonials** (e.g., never invent pass rates or student quotes).
5. **No AI sparkle effects** (the AI Tutor uses a clear, utilitarian text icon + "Explain step-by-step" label).
6. **Interaction patterns, not competitor identity:** Borrow functional UX concepts (separate Tutor Mode vs Timed CBT Mode, per-blueprint-module progress bars, question flagging, mark-out/strike-through options) while maintaining an original, crisp Ethiopian academic palette.
7. **Real CBT Fidelity:** In `TIMED` exam mode, there are zero streaks, zero pop-ups, zero hints, zero animations, and zero AI Tutor controls.

---

## 2. Color Palette & Verified WCAG 2.2 Contrast

### 2.1 Light & Dark Theme Hex Values

| Token Role | Light Hex | Dark Hex | Usage |
| --- | --- | --- | --- |
| `--ep-color-bg` | `#E8EFF5` | `#0B0F14` | App canvas background |
| `--ep-color-surface` | `#F8FAFC` | `#131A22` | Cards, question pane, sheets, top/bottom bars |
| `--ep-color-surface-alt` | `#EDF3F8` | `#1B2430` | Selected option tint, table headers, subtle containers |
| `--ep-color-text` | `#111827` | `#F3F4F6` | Primary body text, stems, headings |
| `--ep-color-text-muted` | `#4B5563` | `#9CA3AF` | Metadata, secondary labels, timestamps |
| `--ep-color-border` | `#CBD5E1` | `#2D3748` | 1px flat hairlines, option borders, dividers |
| `--ep-color-primary` | `#0F5C4D` | `#34D399` | Primary CTAs, active nav indicator, focus ring |
| `--ep-color-primary-hover` | `#0A4237` | `#10B981` | Hover/active state for primary button |
| `--ep-color-on-primary` | `#FFFFFF` | `#052E16` | Text/icon on primary fill |
| `--ep-color-accent` | `#B45309` | `#FBBF24` | Flag-for-review indicator, Borderline band |
| `--ep-color-success` | `#166534` | `#4ADE80` | Verified paid, On track band, correct answer |
| `--ep-color-success-bg` | `#ECFDF5` | `#052E16` | Success banner/badge background |
| `--ep-color-warning` | `#92400E` | `#FBBF24` | Pending payment, offline/syncing notice |
| `--ep-color-warning-bg` | `#FFFBEB` | `#451A03` | Warning banner/badge background |
| `--ep-color-danger` | `#B91C1C` | `#F87171` | Timer < 5 min alert, Not yet band, sync failed, error |
| `--ep-color-danger-bg` | `#FEF2F2` | `#450A0A` | Error banner/badge background |
| `--ep-color-info` | `#1E40AF` | `#60A5FA` | Neutral system guidance, offline lease info |
| `--ep-color-info-bg` | `#EFF6FF` | `#172554` | Info banner/badge background |

### 2.2 WCAG 2.2 Contrast Audit (Minimum 4.5:1 for Normal Text)

| Foreground / Background Pair | Light Contrast | Dark Contrast | WCAG 2.2 AA Pass |
| --- | --- | --- | --- |
| `--ep-color-text` on `--ep-color-bg` | **15.29 : 1** | **17.46 : 1** | PASS |
| `--ep-color-text` on `--ep-color-surface` | **16.96 : 1** | **15.92 : 1** | PASS |
| `--ep-color-text` on `--ep-color-surface-alt` | **15.86 : 1** | **14.22 : 1** | PASS |
| `--ep-color-text-muted` on `--ep-color-bg` | **6.51 : 1** | **7.57 : 1** | PASS |
| `--ep-color-text-muted` on `--ep-color-surface` | **7.22 : 1** | **6.90 : 1** | PASS |
| `--ep-color-text-muted` on `--ep-color-surface-alt` | **6.76 : 1** | **6.17 : 1** | PASS |
| `--ep-color-primary` on `--ep-color-surface` | **7.55 : 1** | **9.11 : 1** | PASS |
| `--ep-color-on-primary` on `--ep-color-primary` | **7.90 : 1** | **7.75 : 1** | PASS |
| `--ep-color-on-primary` on `--ep-color-primary-hover` | **11.37 : 1** | **5.88 : 1** | PASS |
| `--ep-color-accent` on `--ep-color-surface` | **4.80 : 1** | **10.50 : 1** | PASS |
| `--ep-color-success` on `--ep-color-surface` | **6.81 : 1** | **10.06 : 1** | PASS |
| `--ep-color-success` on `--ep-color-success-bg` | **6.77 : 1** | **8.55 : 1** | PASS |
| `--ep-color-warning` on `--ep-color-surface` | **6.78 : 1** | **10.50 : 1** | PASS |
| `--ep-color-warning` on `--ep-color-warning-bg` | **6.84 : 1** | **8.97 : 1** | PASS |
| `--ep-color-danger` on `--ep-color-surface` | **6.18 : 1** | **6.33 : 1** | PASS |
| `--ep-color-danger` on `--ep-color-danger-bg` | **5.91 : 1** | **5.84 : 1** | PASS |
| `--ep-color-info` on `--ep-color-surface` | **8.72 : 1** | **6.89 : 1** | PASS |
| `--ep-color-info` on `--ep-color-info-bg` | **8.01 : 1** | **5.78 : 1** | PASS |

---

## 3. Typography & Ethiopic Script Support

- **Font Family Stack:**
  - `--ep-font-sans`: `'Inter', 'Noto Sans Ethiopic', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`
  - `--ep-font-ethiopic`: `'Noto Sans Ethiopic', 'Nyala', 'Abyssinica SIL', sans-serif`
  - `--ep-font-mono`: `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace` (for timers, seat codes, order IDs, `tx_ref`).
- **Ethiopic Glyph Coverage Rule:** Self-host subsetted WOFF2 for Latin and `Noto Sans Ethiopic` (covering Unicode block `U+1200–U+137F`, `U+1380–U+139F`, `U+2D80–U+2DDF`). Do not rely on unverified Android OEM system fonts for Amharic diacritics.
- **Type Scale (`rem`, root `16px`):**
  - Body default: **`1rem` (`16px`)** — never below `16px` for question stems or primary reading prose.
  - Minimum UI text size (captions, badges, metadata): **`0.875rem` (`14px`)** — **nothing below `14px`**.
  - `h1` (Page title): `1.5rem` (`24px`), weight `700`, line-height `1.3`.
  - `h2` (Section heading): `1.25rem` (`20px`), weight `600`, line-height `1.35`.
  - `h3` (Module / card heading): `1.125rem` (`18px`), weight `600`, line-height `1.4`.
- **Separate Amharic Line Height:**
  - Latin body line height (`--ep-leading-latin`): `1.5`
  - Amharic / Ethiopic body line height (`--ep-leading-amharic`): **`1.75`** (applied automatically on `[lang="am"]` blocks to prevent vertical clipping of Ethiopic vocalic marks).

---

## 4. Spacing, Radii, Elevation, Iconography & Motion

- **Spacing Scale (4px / `0.25rem` base):** `0.25rem` (`xs`), `0.5rem` (`sm`), `0.75rem` (`md`), `1rem` (`base`), `1.5rem` (`lg`), `2rem` (`xl`), `3rem` (`2xl`).
- **Radii:**
  - `--ep-radius-sm`: `0.25rem` (4px — badges, inline tags)
  - `--ep-radius-md`: `0.5rem` (8px — buttons, option cards, inputs)
  - `--ep-radius-lg`: `0.75rem` (12px — cards, bottom sheets)
- **Elevation (Flat by Default):**
  - Default cards/options use `box-shadow: none` and `1px solid var(--ep-color-border)`.
  - Only transient overlay sheets (mobile question navigator sheet, modal dialog) use `--ep-shadow-sheet: 0 -4px 16px rgba(0, 0, 0, 0.12)`.
- **Iconography:**
  - Single-weight (`1.75px` stroke) monochrome SVG icon set (e.g., Lucide) sized `20px` (`1.25rem`) for UI actions and `16px` (`1rem`) for inline badges. **Zero emoji in UI.**
- **Motion:**
  - `--ep-motion-fast`: `150ms cubic-bezier(0.2, 0, 0, 1)` for non-exam UI drawers/toggles.
  - `@media (prefers-reduced-motion: reduce)` sets all transition durations to `0ms`.
  - **`[data-exam-mode="timed"]` Rule:** **All CSS transitions and animations are forced to `0ms` during a timed exam attempt** to preserve calm CBT focus and save battery on low-end Android devices.

---

## 5. Exam Player Layout (Mobile & Desktop)

### 5.1 Mobile Exam Player (`< 1024px`, 360px baseline)
1. **Fixed Top Bar (`--ep-topbar-height: 3.5rem` / `56px`):**
   - Left: Question counter (`Q 14 / 100`) + Navigator trigger button (`48x48px` hit area).
   - Center/Right: Tabular-nums countdown timer (`tabular-nums`, turns `--ep-color-danger` under 5 min remaining) + Flag for Review toggle (`48x48px` hit area, `--ep-color-accent` when flagged).
2. **Scrollable Main Content Pane:**
   - Top padding clears fixed top bar; bottom padding clears bottom action bar + `env(safe-area-inset-bottom)`.
   - Question Stem (`--ep-text-base: 1rem`, `--ep-stem-max-width: 65ch`) + Data-Saver-aware media frame (explicit `aspect-ratio` / dimensions so zero layout shift occurs).
   - Answer Options Stack: vertical list (`gap: 0.75rem`), each option row minimum height **`--ep-touch-min: 3rem` (`48px`)**, clear letter badge (`A`, `B`, `C`, `D`), full-row clickable `<label>` with `2px` `--ep-color-primary` focus/selected ring.
3. **Question Navigator Sheet:**
   - Opens as a bottom/side drawer listing numbered tiles (`44x44px` inside `48px` grid spacing) color-coded by state (`unvisited`, `answered`, `flagged`, `current`) with text/icon indicators so color is never the sole differentiator.
4. **Fixed Bottom Action Bar (`--ep-bottombar-height: 4rem` + `env(safe-area-inset-bottom)`):**
   - `Previous` button (min `48px` height), `Next` primary button (min `48px` height), and `Submit` action on final question or via navigator header.

### 5.2 Desktop Exam Layout (`>= 1024px`)
- Two-column CSS Grid:
  - Left column (`--ep-nav-width: 18rem` / `288px`): persistent Question Navigator panel + exam progress summary + Submit button.
  - Right column (`1fr`, centered stem container `--ep-stem-max-width: 68ch`): Fixed/sticky top bar (timer + flag), question stem, `48px+` option rows, and Previous/Next bar.

### 5.3 Layout Stability & Math/Table Containment
- **Zero Layout Shift (CLS = 0) on Math Render:** Content publishing (`P2`) pre-renders KaTeX to static HTML + inline CSS dimensions; where client-side KaTeX fallback runs, formulas render synchronously before paint inside reserved block containers.
- **Tables:** All content tables wrap in `.ep-table-scroll { overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch; }` so wide tables never expand the `360px` viewport.
- **Math Sizing:**
  - Inline math (`--ep-math-inline-size: 1em`): aligns vertically to baseline without clipping.
  - Display math (`--ep-math-display-size: 1.15em`): centered inside `.ep-math-block { overflow-x: auto; max-width: 100%; padding-block: 0.5rem; }`.

---

## 6. Required Screen States

Every primary screen implements explicit visual & interactive specifications for all 8 states:

| State Token | Visual Pattern | Behavior & Copy Guideline |
| --- | --- | --- |
| `loading` | Flat skeleton blocks matching exact card/stem geometry (static pulse disabled in reduced-motion / low-end data-saver). | Preserves layout height (`CLS = 0`). |
| `empty` | Monochrome stroke icon + clear 1-sentence explanation + single primary action button. | E.g., "No completed mock exams yet. Start your first free mock." |
| `error` | `--ep-color-danger-bg` bordered banner with concise cause + `Retry` action + support reference ID if API error. | Never raw stack traces or HTTP codes without user-friendly guidance. |
| `offline` | Persistent non-blocking top status pill (`--ep-color-info-bg` / `--ep-color-warning-bg`): "Offline — Dorm Mode active" or "Offline — answers queued locally". | Never interrupts an active exam attempt with a blocking modal. |
| `pending-payment` | `--ep-color-warning-bg` status card with spinner/static progress indicator and "Checking your payment..." + manual "Check Again" button. | Never shows "Success" until server confirms `Order.status === PAID`. |
| `syncing` | Compact inline bar: "Syncing offline attempts (X remaining)...". | Runs silently in background; non-blocking. |
| `sync-failed` | `--ep-color-danger-bg` alert bar: "Some offline responses could not sync yet. Saved safely on this device." + `Retry sync` button. | Preserves local Dexie outbox untouched. |
| `pass-expired` | `--ep-color-surface-alt` banner showing expired sitting date in `Africa/Addis_Ababa` + "Renew for upcoming sitting" CTA. | Allows reading past score summaries if online; blocks new paid mocks/offline packs. |

---

## 7. CSS Custom Properties Token Reference

```css
:root {
  /* Colors — Light */
  --ep-color-bg: #E8EFF5;
  --ep-color-surface: #F8FAFC;
  --ep-color-surface-alt: #EDF3F8;
  --ep-color-text: #111827;
  --ep-color-text-muted: #4B5563;
  --ep-color-border: #CBD5E1;
  --ep-color-primary: #0F5C4D;
  --ep-color-primary-hover: #0A4237;
  --ep-color-on-primary: #FFFFFF;
  --ep-color-accent: #B45309;
  --ep-color-success: #166534;
  --ep-color-success-bg: #ECFDF5;
  --ep-color-warning: #92400E;
  --ep-color-warning-bg: #FFFBEB;
  --ep-color-danger: #B91C1C;
  --ep-color-danger-bg: #FEF2F2;
  --ep-color-info: #1E40AF;
  --ep-color-info-bg: #EFF6FF;

  /* Typography */
  --ep-font-sans: 'Inter', 'Noto Sans Ethiopic', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --ep-font-ethiopic: 'Noto Sans Ethiopic', 'Nyala', 'Abyssinica SIL', sans-serif;
  --ep-font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  --ep-text-sm: 0.875rem;   /* 14px minimum */
  --ep-text-base: 1rem;     /* 16px body */
  --ep-text-lg: 1.125rem;   /* 18px */
  --ep-text-xl: 1.25rem;    /* 20px */
  --ep-text-2xl: 1.5rem;    /* 24px */
  --ep-leading-latin: 1.5;
  --ep-leading-amharic: 1.75;
  --ep-math-inline-size: 1em;
  --ep-math-display-size: 1.15em;

  /* Spacing & Radii */
  --ep-space-xs: 0.25rem;
  --ep-space-sm: 0.5rem;
  --ep-space-md: 0.75rem;
  --ep-space-base: 1rem;
  --ep-space-lg: 1.5rem;
  --ep-space-xl: 2rem;
  --ep-space-2xl: 3rem;
  --ep-radius-sm: 0.25rem;
  --ep-radius-md: 0.5rem;
  --ep-radius-lg: 0.75rem;

  /* Elevation & Motion */
  --ep-shadow-none: none;
  --ep-shadow-sheet: 0 -4px 16px rgba(0, 0, 0, 0.12);
  --ep-motion-fast: 150ms cubic-bezier(0.2, 0, 0, 1);

  /* Exam Player Layout Tokens */
  --ep-topbar-height: 3.5rem;
  --ep-bottombar-height: 4rem;
  --ep-touch-min: 3rem;     /* 48px minimum hit target */
  --ep-nav-width: 18rem;    /* 288px desktop navigator rail */
  --ep-stem-max-width: 68ch;
  --ep-safe-bottom: env(safe-area-inset-bottom, 0px);
}

[data-theme="dark"] {
  --ep-color-bg: #0B0F14;
  --ep-color-surface: #131A22;
  --ep-color-surface-alt: #1B2430;
  --ep-color-text: #F3F4F6;
  --ep-color-text-muted: #9CA3AF;
  --ep-color-border: #2D3748;
  --ep-color-primary: #34D399;
  --ep-color-primary-hover: #10B981;
  --ep-color-on-primary: #052E16;
  --ep-color-accent: #FBBF24;
  --ep-color-success: #4ADE80;
  --ep-color-success-bg: #052E16;
  --ep-color-warning: #FBBF24;
  --ep-color-warning-bg: #451A03;
  --ep-color-danger: #F87171;
  --ep-color-danger-bg: #450A0A;
  --ep-color-info: #60A5FA;
  --ep-color-info-bg: #172554;
  --ep-shadow-sheet: 0 -4px 20px rgba(0, 0, 0, 0.45);
}

[data-exam-mode="timed"],
[data-exam-mode="timed"] * {
  transition-duration: 0ms !important;
  animation-duration: 0ms !important;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --ep-motion-fast: 0ms;
  }
}
```

---

## 8. Plain-English Learner Copy, Exam Modes, Review & Help (`/help`)

### 8.1 Plain-English Terminology Rule (No Technical Jargon in UI)
Most learners speak English as an academic second language. Internal HTTP/API codes and architecture names must **never** appear in learner UI; map them to plain, clear 1-sentence English:

| Internal / API Term | Learner-Facing UI Wording |
| --- | --- |
| `403 ENTITLEMENT_REQUIRED` | `"This exam or practice needs paid access. If you still have a free try, use it. Otherwise, pay once to unlock all exams, Practice Mode, and offline study."` |
| `Dorm Mode` / `Offline Pack` | `"Study Offline"` / `"Download for Offline Use"` |
| `Entitlement ACTIVE / EXPIRED` | `"Pass Active (Valid until …)"` / `"Pass Ended"` |
| `PENDING / pending-payment` | `"Checking your payment…"` |
| `tx_ref` | `"Payment reference number"` |
| `Blueprint Module` | `"Topic"` |
| `Readiness: Not yet / Borderline / On track` | `"Needs More Practice"` / `"Close to Pass Mark"` / `"Above Pass Mark"` |
| `UNVERIFIED_OFFLINE` | `"Taken offline"` |
| `401 Unauthorized` | `"Please sign in again."` |
| `429 Rate Limit` | `"Too many tries. Please wait 1 minute and try again."` |
| `504 / Network Error` | `"Connection is slow. Please try again."` |

### 8.2 Exam Mode vs. Practice Mode & Post-Exam Review
- **Exam Mode (`TIMED`):** Countdown timer, zero hints/answers until submit or timeout.
- **Practice Mode (`TUTOR`):** One full mock can be practiced free for each account; other full mocks and extra practice questions need paid access. Practice is untimed; answers and explanations appear as the student works.
- **Full Access value message:** Explain that Exit_Pass serves students across 98 departments with past-year exit exam questions and model exams from different Ethiopian universities. Timed mock exams help students practice answering within the exam time limit; Practice Mode shows correct answers and explanations. Exam availability varies by department and grows as content is added; do not imply every department has the same exams or that a university endorses the service. Avoid fixed question totals because the database is updated regularly. A live count of available exams for the selected department may be shown before payment.
- **First-study action:** When a learner has a free eligible mock available and no attempt in progress, promote one clear action to start it from Home instead of requiring them to expand an exam list first. Offer the free Practice mock when that is the remaining trial.
- **Checkout decision:** Before payment, show the selected pass price, one-time/no-renewal terms, access start and end dates in `Africa/Addis_Ababa`, and the actual available exam titles for the selected department. Do not rely on a department-wide total or marketing summary alone.
- **Post-Exam Result Screen (after Submit or Timer `00:00` auto-submit):**
  - Top Summary Card: exact score out of total (e.g., `58 / 100 (58%)`) and clear badge: **`Passed`** (`>= 50%` / `passMarkPercent`, `--ep-color-success`) or **`Failed`** (`< 50%`, `--ep-color-danger`).
  - Filter tabs above the question list: **`All` | `Wrong Only` | `For review`**.
  - Below each question: clear **`Correct`** (green) or **`Wrong`** (red, showing `"Your answer"` and `"Right answer"`, or `"Not answered"` if blank) + the written **Explanation**.

### 8.3 Readiness & Topic Progress Bars
- Show simple horizontal progress bars per **Topic**, the top topics to practice with a **"Practice This Topic"** button, and the plain-English progress label (`Needs More Practice`, `Close to Pass Mark`, `Above Pass Mark`) with a short explanation.

### 8.4 Concise "How to Use / FAQ" Screen (`/help`)
- Static, offline-cached page linked from the login screen and app navigation/footer (never shown inside active `TIMED` exams).
- Keeps copy concise and scannable:
  1. **4-Step Quick Guide:** Create an account with a phone number and email → Verify the email with a code, then verify the phone by SMS → Choose a department and try one timed mock and one full mock in Practice Mode for free → Pay once with Telebirr, CBE Birr, or a bank card for other exams and practice → Download exams on Wi-Fi to study offline. Send password reset codes to the saved email after the student enters their phone number.
  2. **Exam Mode vs. Practice Mode** + **50% Pass Rule**.
  3. **Short FAQ (4–5 items):** Offline study, what to do if payment takes longer than 1–2 minutes (copy the payment reference number and message `@Exit_pass` on Telegram), and a direct **"Message @Exit_pass on Telegram"** button at the bottom.
