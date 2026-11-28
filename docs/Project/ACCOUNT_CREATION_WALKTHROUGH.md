# KUDI Wallet — New User Account Creation Walkthrough

This walkthrough documents the complete end-to-end **account creation and onboarding journey** on the latest KUDI Wallet build (featuring the **Concept 01 Flowing Arcs** brand identity, `SpaceMono_400Regular` typography, Privy passwordless Email OTP, instant multi-chain embedded wallet provisioning, BVN/NIN & hosted KYC with dedicated NUBAN issuance, and 4-digit PIN security).

All screenshots were captured directly from the live latest build in `390×844` mobile viewport (`2x` Retina) and saved in [`screenshots/account-creation-walkthrough/`](../../screenshots/account-creation-walkthrough/).

---

## Flow Overview

```mermaid
flowchart LR
  A["1. Welcome Screen\n(Email + Referral)"] --> B["2. 6-Digit Email OTP\n(Privy Auth)"]
  B --> C["3. New Dashboard\n(Solana + Monad Ready)"]
  C --> D["4. Fund Wallet\n(Deposit QR Sheet)"]
  C --> E["5. Verify Identity\n(BVN/NIN or Selfie)"]
  E --> F["6. Tier 2 Verified\n(Dedicated NUBAN)"]
  C --> G["7. Create 4-Digit PIN\n(Device Security)"]
  G --> H["8. PIN Lock Screen\n(Returning Access)"]
```

---

## Step-by-Step User Journey

### Step 1 — Launch & Welcome Screen (`app/(auth)/welcome.tsx`)
When a new user opens KUDI, the **Concept 01 Flowing Arcs** logo assembles alongside the `KUDI` wordmark, `"The Money, is yours"`, and floating virtual Visa cards. There are no passwords or seed phrases to memorize — onboarding starts with an email address.

- **Screen**: [`01-welcome-email-empty.png`](../../screenshots/account-creation-walkthrough/01-welcome-email-empty.png) *(also synced to [`screenshots/01-welcome-onboarding.png`](../../screenshots/01-welcome-onboarding.png))*

![Step 1 — Welcome Screen](../../screenshots/account-creation-walkthrough/01-welcome-email-empty.png)

---

### Step 2 — Enter Email & Optional Referral Code (`app/(auth)/welcome.tsx`)
The user enters their email address (e.g., `ahmadou@kudi.io`) and optionally applies a friend's referral code (e.g., `KUDI2026`). Once a valid email is detected, the **"Send Verification Code →"** button activates at full contrast.

- **Screen**: [`02-welcome-email-filled.png`](../../screenshots/account-creation-walkthrough/02-welcome-email-filled.png)

![Step 2 — Email & Referral Entry](../../screenshots/account-creation-walkthrough/02-welcome-email-filled.png)

---

### Step 3 — Verify 6-Digit Email OTP (`app/(auth)/welcome.tsx`)
Tapping **"Send Verification Code"** triggers Privy's passwordless email OTP delivery and transitions smoothly to the **segmented 6-digit OTP input**:
- Auto-focuses and advances box-by-box as digits are entered.
- Automatically submits on the 6th digit (or via **"Verify & Sign In"**).
- Includes a `30s` resend countdown timer and a **"Change email"** shortcut.

- **Screen**: [`03-email-otp-verification.png`](../../screenshots/account-creation-walkthrough/03-email-otp-verification.png)

![Step 3 — 6-Digit Email OTP](../../screenshots/account-creation-walkthrough/03-email-otp-verification.png)

---

### Step 3b–3e — 4-Step Profile Onboarding Modal (`src/components/ProfileOnboardingModal.tsx` & `DobDatePickerModal.tsx`)
Immediately after first-time OTP verification, KUDI presents the guided 4-step **Profile Onboarding Bottom Sheet** (`1/4` through `4/4`) to personalize the user's account and satisfy 18+ compliance:
1. **1/4 · What's your name?** — First Name and Last Name ([`03b-onboarding-step1-name.png`](../../screenshots/account-creation-walkthrough/03b-onboarding-step1-name.png)).
2. **2/4 · Choose your Username** — Unique `@handle` with instant smart suggestions ([`03c-onboarding-step2-username.png`](../../screenshots/account-creation-walkthrough/03c-onboarding-step2-username.png)).
3. **3/4 · Date of Birth** — Native Day / Month / Year wheel picker enforcing the 18+ age limit ([`03d-onboarding-step3-dob-picker.png`](../../screenshots/account-creation-walkthrough/03d-onboarding-step3-dob-picker.png)).
4. **4/4 · Choose an Avatar** — Pick from 6 generated Blobatar characters or upload a custom photo, then tap **Complete Setup & Get Started ✨** ([`03e-onboarding-step4-avatar.png`](../../screenshots/account-creation-walkthrough/03e-onboarding-step4-avatar.png)).

![Step 3b — Name](../../screenshots/account-creation-walkthrough/03b-onboarding-step1-name.png)
![Step 3c — Username](../../screenshots/account-creation-walkthrough/03c-onboarding-step2-username.png)
![Step 3d — Date of Birth Picker](../../screenshots/account-creation-walkthrough/03d-onboarding-step3-dob-picker.png)
![Step 3e — Avatar Selection](../../screenshots/account-creation-walkthrough/03e-onboarding-step4-avatar.png)

---

### Step 4 — Instant Account Ready & New User Dashboard (`app/(tabs)/index.tsx`)
Upon OTP verification, KUDI automatically provisions the user's **Privy-secured embedded wallets** (Solana + Monad) in the background and lands them directly on the Home Dashboard:
- Displays `$0.00 USDC` / `₦0.00 NGN` with the live market conversion rate (`1 USDC = ₦1585.50`).
- Highlights primary actions (**Deposit** and **Spend**).
- Surfaces the **"Secure your wallet — Set up PIN"** prompt card right below the balance card so new users can lock their wallet in seconds.

- **Screen**: [`04-new-account-dashboard.png`](../../screenshots/account-creation-walkthrough/04-new-account-dashboard.png)

![Step 4 — New Account Dashboard](../../screenshots/account-creation-walkthrough/04-new-account-dashboard.png)

---

### Step 5 — Fund Account via Stablecoin Deposit Sheet (`app/(tabs)/index.tsx`)
Tapping **Deposit** opens the native **Deposit Address Bottom Sheet** directly over the dashboard:
- Displays the user's scannable **Solana QR code** and deposit address with one-tap **Copy** and **Share** actions.
- Network selector pill in the top-left lets the user switch chains (Solana / Monad).
- Clearly explains that USDC deposits can be spent instantly as Naira at the live rate.

- **Screen**: [`05-deposit-address-sheet.png`](../../screenshots/account-creation-walkthrough/05-deposit-address-sheet.png)

![Step 5 — Stablecoin Deposit Sheet](../../screenshots/account-creation-walkthrough/05-deposit-address-sheet.png)

---

### Step 6 — Identity Verification / KYC Intro (`app/kyc.tsx`)
To unlock higher daily NGN payout limits and receive a **dedicated Nigerian NUBAN virtual bank account**, the user navigates to **Verification**:
1. **Check your BVN or NIN** — matched against the national identity database.
2. **Take a quick selfie** — confirms identity for Tier 2 limits.
3. **Get your result** — typically completed in ~2 minutes.

Users tick the consent checkbox and choose either **Verify with BVN / NIN (Tier 1 · ₦100,000/day)** or **Full Verification (Tier 2 — Hosted Selfie · ₦5,000,000/day)**.

- **Screen**: [`06-kyc-verification-intro.png`](../../screenshots/account-creation-walkthrough/06-kyc-verification-intro.png)

![Step 6 — Identity Verification Intro](../../screenshots/account-creation-walkthrough/06-kyc-verification-intro.png)

---

### Step 7 — Verified Account & Active Dedicated NUBAN (`app/kyc.tsx`)
Once approved, the screen updates automatically to **Identity Verified**:
- Shows **Current Tier: Tier 2 · ₦5,000,000 daily limit**.
- Activates the user's **dedicated NUBAN virtual bank account card** (e.g., GTBank `0829410523`, beneficiary `KUDI / AHMADOU LASISI`) with one-tap account number copy for instant NGN deposits and transfers.

- **Screen**: [`07-kyc-verified-nuban.png`](../../screenshots/account-creation-walkthrough/07-kyc-verified-nuban.png)

![Step 7 — Verified KYC & Dedicated NUBAN](../../screenshots/account-creation-walkthrough/07-kyc-verified-nuban.png)

---

### Step 8 — Create 4-Digit Security PIN (`app/settings/set-pin.tsx`)
From the dashboard's **"Set up PIN"** card (or Settings → Security), the user creates and confirms a **4-digit security PIN** using KUDI's custom numeric keypad to protect app access and authorize payouts.

- **Screen**: [`08-create-security-pin.png`](../../screenshots/account-creation-walkthrough/08-create-security-pin.png)

![Step 8 — Create 4-Digit PIN](../../screenshots/account-creation-walkthrough/08-create-security-pin.png)

---

### Step 9 — Protected Returning Access (`app/auth-lock.tsx`)
On every subsequent app launch, KUDI opens directly to the **Welcome Back PIN Lock** screen featuring the **Concept 01 Flowing Arcs** logo at top-center, the user's avatar, 4-digit PIN dots (with optional Face ID / Touch ID biometrics), and quick **Log out** / **Help** controls.

- **Screen**: [`09-auth-lock-welcome-back.png`](../../screenshots/account-creation-walkthrough/09-auth-lock-welcome-back.png)

![Step 9 — Returning User PIN Lock](../../screenshots/account-creation-walkthrough/09-auth-lock-welcome-back.png)

---

### Step 10 — User Profile (`app/profile.tsx`)
Tapping the avatar in the top-left of the Home Dashboard opens the **User Profile** screen:
- Shows the user's avatar with the green verified badge, display name (`Ahmadou Lasisi`), handle (`ahmadou`), and live **KYC Tier 2 (Pro)** status pill.
- Provides quick access to **Edit Profile**, **Settings**, **Referrals**, and **Delete Account**.

- **Screen**: [`10-user-profile.png`](../../screenshots/account-creation-walkthrough/10-user-profile.png) *(also saved to [`screenshots/23-user-profile.png`](../../screenshots/23-user-profile.png))*

![Step 10 — User Profile](../../screenshots/account-creation-walkthrough/10-user-profile.png)

---

### Step 11 — Edit Profile (`app/settings/edit-profile.tsx`)
Tapping **Edit Profile** lets the user customize their identity details:
- Upload or change their **Profile Photo** via the camera badge.
- Update their **Full Name** and **Username** (`@ahmadou`).
- View verified, lock-protected **Email Address** and **Phone Number** under Contact, and tap **Save Profile** to persist changes.

- **Screen**: [`11-edit-profile.png`](../../screenshots/account-creation-walkthrough/11-edit-profile.png) *(also saved to [`screenshots/24-edit-profile.png`](../../screenshots/24-edit-profile.png))*

![Step 11 — Edit Profile](../../screenshots/account-creation-walkthrough/11-edit-profile.png)

