# Passkey and PIN administrator access

Administrator access requires an active server-side assignment in Firebase Realtime Database. Sign-in supports a registered WebAuthn passkey or a six-digit PIN. PIN sign-in is limited to the single active bootstrap-owner assignment after its passkey has been enrolled; it does not create an admin assignment or grant a role. Firebase Auth custom claims, user subscription status, passwords, OTPs, and access codes do not grant administrator access.

## Server configuration

Configure these values in the trusted server/deployment secret store:

- `FIREBASE_ADMIN_PROJECT_ID`
- `FIREBASE_ADMIN_DATABASE_URL`
- `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`, or supported Application Default Credentials
- `ADMIN_WEBAUTHN_RP_ID`: the production hostname, without a scheme or port
- `ADMIN_WEBAUTHN_ORIGINS`: comma-separated exact HTTPS origins allowed to sign in
- `ADMIN_WEBAUTHN_RP_NAME` (optional; defaults to `BLACK DIAMOND`)
- `ADMIN_LOGIN_PIN`: the six-digit server-side PIN for the enrolled bootstrap Super Admin

The RP ID must be the origin's hostname or a parent domain of every configured origin. For local development, loopback origins are allowed without production WebAuthn settings. Never put service-account data or PIN values in `NEXT_PUBLIC_*`, source control, chat, or browser storage. A six-digit PIN is weaker than a passkey; login attempts are rate-limited by client IP, but PIN access should be enabled only when necessary.

## Provision the first Super Admin

The first assignment must be seeded by an authorized Firebase operator. The script is restricted to Firebase project `rmx-247`, requires an explicit `--confirm-write`, and accepts no UID argument. It verifies a fresh (15 minutes or newer), non-anonymous, email-verified Firebase ID token against the independently configured owner email. It does not set Firebase custom claims or generate a password, OTP, or access code.

Set the following in a protected PowerShell process. Obtain the ID token through an approved sign-in to the pre-authorized owner account; do not paste it into chat, source code, or logs.

```powershell
$env:FIREBASE_ADMIN_PROJECT_ID = "rmx-247"
$env:FIREBASE_ADMIN_DATABASE_URL = "<verified production Realtime Database URL>"
$env:FIREBASE_FIRST_SUPER_ADMIN_EMAIL = "<independently verified owner email>"
$env:FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN = "<fresh owner Firebase ID token>"
$env:ADMIN_WEBAUTHN_RP_ID = "<production hostname>"
$env:ADMIN_WEBAUTHN_ORIGINS = "https://<production hostname>"
```

Use an authorized service-account secret in `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`, or configure Application Default Credentials. Review the target project and approval before running:

```powershell
npm run admin-super-admin:bootstrap -- --confirm-write
```

The script atomically creates one pending, bootstrap-owner assignment and prints its enrollment URL once. Open it on the device that will hold the owner's passkey. The invitation expires after seven days. Completing enrollment activates the first Super Admin and starts that passkey-backed session. The script refuses to seed another owner if a seed marker or Super Admin assignment already exists; do not manually edit Firebase records or retry an ambiguous result.

After the owner has completed passkey enrollment, configure `ADMIN_LOGIN_PIN` in the trusted server secret store. For Cloudflare, use `npx wrangler secret put ADMIN_LOGIN_PIN` and enter the PIN only at the hidden prompt; do not put it in `wrangler.jsonc` or a tracked file. The PIN endpoint will remain unavailable until exactly one active bootstrap-owner assignment with a registered passkey exists.

## Local Emulator first-owner enrollment

Local development uses the isolated project `demo-black-diamond-local`; the production bootstrap command above must never be used for emulator data. Start the local app and emulators in one terminal:

```powershell
npm run dev:emulator -- --port 3001
```

The configured Firebase CLI requires JDK 25 or newer to start its emulators.

Open `http://localhost:3001`. The local RP ID is `localhost` and the exact allowed origin includes the selected port (`http://localhost:3001` by default). Do not use a different hostname for the enrollment ceremony.

Realtime Database client rules deny all reads and writes by design. In emulator mode, legacy admin settings, access users, payment configuration, and subscriptions therefore remain in this browser's local storage and do not synchronize across devices. Keep the deny-all rules; cross-device persistence must use authenticated server routes.

Only an existing, pre-authorized, email-verified, non-anonymous account in the Firebase Auth Emulator can seed the first local Super Admin. Obtain a fresh ID token through that account's approved sign-in to the Auth Emulator; do not create a synthetic owner, paste the token into chat, or put it in a file. In a separate protected PowerShell terminal, set the configured owner email and fresh token, then run:

```powershell
$env:FIREBASE_FIRST_SUPER_ADMIN_EMAIL = "<pre-authorized owner email>"
$env:FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN = "<fresh local Auth Emulator ID token>"
npm run admin-super-admin:bootstrap:emulator -- --confirm-write
Remove-Item Env:\FIREBASE_FIRST_SUPER_ADMIN_ID_TOKEN
```

This emulator-only command verifies the token with Firebase Auth Emulator, confirms the matching account is enabled and email-verified, and atomically refuses to seed if any Super Admin or bootstrap marker already exists. It stores only a hash of the one-time enrollment token and creates a pending bootstrap-owner assignment. Registering the passkey at the printed local URL activates that first owner. The command refuses production project IDs, non-loopback origins, and real service-account credentials.

## Invite and manage administrators

After first-owner setup, use **Admin Accounts** in the panel to invite a person by email and assign `admin`, `viewer`, or `super_admin` plus role-allowed permissions. The invitee registers a passkey from the one-time enrollment link. Their account remains pending until a Super Admin approves it. Suspended and revoked assignments are denied on every protected request; permission, role, and status changes revoke existing sessions.

The browser receives only an `HttpOnly`, `SameSite=Strict` session cookie. The database stores a hash of the random session token and the passkey credential data, including the authentication factor used. Realtime Database client rules must deny reads and writes to both `adminManagement` and `adminAccessCodes`; server routes use Firebase Admin.

Existing Firebase custom-claim administrators are not automatically imported. They must be explicitly invited/seeded through the trusted setup process and enroll a passkey. Do not restore old OTP, password, or access-code login routes as a fallback.

## Verification

Run focused checks before release:

```powershell
npm test -- tests/admin-auth.test.mjs tests/platform-admin-permissions.test.mjs
npx tsc --noEmit
```

Production WebAuthn settings and Firebase rules must be validated in an approved non-production environment before deployment. This setup guide does not authorize changing production secrets, deploying rules, or publishing the application.
