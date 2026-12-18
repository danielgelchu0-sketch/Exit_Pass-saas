# Exit_Pass — Google Play Store TWA Companion Mode Guide

Exit_Pass uses a **Trusted Web Activity (TWA)** wrapper in **Companion Mode** (`FR-029`, `OQ-15`) so the app can be published on the Google Play Store without violating Google Play's Payments Policy:

- Inside the Play Store TWA (`?source=twa` or `android-app://` referrer), all in-app Chapa checkout buttons and external purchase links are hidden. Learners can try one timed mock and one full mock in Practice Mode for free, refresh pass status (`visibilitychange` auto-refresh + **Refresh Pass Status** button), and study passes activated on the web.
- On the standalone web app (`https://<your-domain>/checkout`), students can pay via Chapa—including via `checkoutOnly` password login so paying from a second browser never replaces their bound Android TWA device.
- Account deletion is supported both in-app and via `https://<your-domain>/delete-account` (`FR-028`).

---

## Step 1: Host the Web App on HTTPS with a Permanent Domain

Google Play TWA requires a permanent HTTPS domain (not a temporary `trycloudflare.com` tunnel).

1. Deploy `apps/web/dist` and `apps/api` behind HTTPS (for example `https://exitpass.et`).
2. Update `host`, `iconUrl`, `maskableIconUrl`, `webManifestUrl`, and `fullScopeUrl` in `infra/twa/twa-manifest.json` if your domain differs from `exitpass.et` (and `packageId` if you choose a different Android package ID).

---

## Step 2: Create Your Google Play Console Account & Generate Signing Key

1. Register a Google Play Console developer account ($25 one-time fee) and complete Play Console identity/business verification.
2. Install Bubblewrap CLI and Android SDK build tools (or let `bubblewrap init` install JDK + Android SDK):
   ```bash
   npm install -g @bubblewrap/cli
   cd infra/twa
   bubblewrap build
   ```
   _(Keep `android.keystore` and its password backed up safely outside Git—never commit `.keystore` or `.aab` files.)_

---

## Step 3: Configure `assetlinks.json` (Remove the Browser URL Bar)

1. Upload the generated `.aab` to Google Play Console (Internal Testing track first) so Google generates your **Play App Signing** certificate.
2. In Play Console → **Setup → App signing**, copy the **App signing key certificate SHA-256 fingerprint**.
3. Replace the placeholder fingerprint in `apps/web/public/.well-known/assetlinks.json` (and verify `package_name` matches `packageId` in `twa-manifest.json`).
4. Rebuild and redeploy `apps/web`:
   ```bash
   npm run build
   ```
   Verify `https://<your-domain>/.well-known/assetlinks.json` returns `200 OK` with `application/json` (Workbox SW ignores `/.well-known/*`).

---

## Step 4: Play Console Store Listing, Data Safety & Account Deletion

1. **Account Deletion URL (`FR-028`):** Enter `https://<your-domain>/delete-account` in Play Console → **App content → Data safety → Account deletion**.
2. **Data Safety Disclosures:** Declare collection of phone number (account management), optional display name, exam/practice activity, and payment reference metadata (anonymized order records retained for statutory tax compliance after deletion).
3. **Government Affiliation Disclaimer (`FR-029`):** The app already displays `"Exit_Pass is an independent exam preparation tool and is not affiliated with or endorsed by EAES or the Ethiopian Ministry of Education."` in the footer and login screen. Include the same statement in your Play Store description.
4. **Closed Testing (if using a personal Play account):** Opt in at least 12 testers for 14 continuous days on Closed Testing before applying for Production access.
