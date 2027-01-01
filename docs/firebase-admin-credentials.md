# Firebase Admin credentials

BLACK DIAMOND's Firebase client and Admin SDK must use Firebase project `rmx-247`.
The Admin SDK service-account JSON must also contain `project_id: "rmx-247"`.
The service-account JSON is private; never commit it, place it in a `NEXT_PUBLIC_`
variable, or paste it into chat, source code, or a support request.

## Local development

For `next dev`, put these server-only values in the ignored `.env.local` file:

```dotenv
FIREBASE_ADMIN_PROJECT_ID=rmx-247
FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON='REPLACE_WITH_THE_COMPACT_SERVICE_ACCOUNT_JSON'
```

Replace the placeholder locally with the one-line JSON from a service account
created for `rmx-247`. Do not put the JSON in `.env.example`.

For Wrangler's local Worker preview, copy `.dev.vars.example` to the ignored
`.dev.vars` file and replace the service-account placeholder there. Wrangler
uses `.dev.vars` for local Worker secrets; the copied example is not itself a
credential source.

`GOOGLE_APPLICATION_CREDENTIALS` is supported only in local Node.js development
when it points to a readable service-account JSON file. Its project ID is
validated just like the inline JSON. Do not rely on that filesystem path in
Cloudflare Workers. Production requires `FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`.

## Cloudflare production

`wrangler.jsonc` declares `FIREBASE_ADMIN_PROJECT_ID=rmx-247` as a non-secret
Worker variable and requires the secret name
`FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`. The value must be stored as an encrypted
secret on the `black-diamond` Worker, not in `vars` or this repository.

To configure it later, use **Workers & Pages → black-diamond → Settings →
Variables and Secrets** and add a secret named exactly
`FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`. Alternatively, an authorized operator
can use `npx wrangler secret put FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON`; that
command publishes a new Worker version, so do not run it without deployment
approval. If a separate Wrangler environment is introduced, configure its
project variable and required secret separately.

OpenNext's Worker initialization copies Cloudflare string bindings (including
secrets) into `process.env` before invoking the Next.js request handler. The
current Worker compatibility date also enables Node.js compatibility. This
confirms how configured values reach the app; it does not prove that every
Firebase Admin SDK operation works in the Worker runtime.

## Firebase IAM permissions

`verifyIdToken(token, true)` checks revocation by looking up the Firebase Auth
user. Google documents `firebaseauth.users.get` as included in the read-only
**Firebase Authentication Viewer** role (`roles/firebaseauth.viewer`); do not
grant Authentication Admin solely for token verification. The existing server
also uses the Admin SDK for Realtime Database operations, which require the
corresponding database access. Google documents the **Firebase Realtime
Database Admin** role (`roles/firebasedatabase.admin`) as full read/write access;
it also includes database-instance management permissions. Grant it only if
this service account must continue performing the existing server-side writes.
Do not grant service-agent roles to this service account.

## Safe checks

- Confirm the service-account project ID locally without printing the key:
  inspect only the `project_id` field in a trusted local tool.
- List configured Worker secret names without retrieving values:
  `npx wrangler secret list --name black-diamond`.
- Do not use the Firebase service-account key as a test token or expose it in
  logs. Authentication must continue to verify ID tokens and enforce the
  existing server-side admin role and permission checks.
