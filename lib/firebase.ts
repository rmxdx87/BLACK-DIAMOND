import { initializeApp, getApps } from 'firebase/app'
import { connectAuthEmulator, getAuth, Auth } from 'firebase/auth'
import {
  connectDatabaseEmulator,
  getDatabase,
  Database,
} from 'firebase/database'
import { DEFAULT_FIREBASE_PROJECT_ID } from './firebase-project'
import {
  LOCAL_FIREBASE_AUTH_EMULATOR_HOST,
  LOCAL_FIREBASE_DATABASE_EMULATOR_IP,
  LOCAL_FIREBASE_DATABASE_EMULATOR_PORT,
  LOCAL_FIREBASE_DATABASE_URL,
  LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  validateLocalFirebaseClientConfiguration,
} from './firebase-emulator-config'

// Trim env values to avoid stray whitespace/newlines breaking URL parsing
const clean = (v: string | undefined) => (v || '').trim()

// Normalize the Realtime Database URL. Accepts values like:
//   rmx-247-default-rtdb.firebaseio.com
//   https://rmx-247-default-rtdb.firebaseio.com/
//   rmx-247-default-rtdb.asia-southeast1.firebasedatabase.app
// and always returns a clean https URL without a trailing slash.
function normalizeDatabaseUrl(raw: string, projectId: string): string {
  let url = clean(raw)
  // Fall back to the conventional default RTDB URL if none was provided
  if (!url && projectId) {
    url = `https://${projectId}-default-rtdb.firebaseio.com`
  }
  if (!url) return ''
  // Strip any accidental surrounding quotes
  url = url.replace(/^['"]|['"]$/g, '')
  // Ensure scheme is present
  if (!/^https?:\/\//i.test(url)) {
    url = `https://${url}`
  }
  // Remove trailing slash
  url = url.replace(/\/+$/, '')
  return url
}

// Default Firebase project config (rmx-247). These are public client-side
// values (safe to ship in the bundle). Environment variables, when present,
// always take precedence so the project can be swapped without a code change.
const DEFAULTS = {
  apiKey: 'AIzaSyArMEOZOQiMB0-Z6awk5xIXMSgULCsFvtM',
  authDomain: 'rmx-247.firebaseapp.com',
  databaseURL: 'https://rmx-247-default-rtdb.firebaseio.com',
  projectId: DEFAULT_FIREBASE_PROJECT_ID,
  storageBucket: 'rmx-247.firebasestorage.app',
  messagingSenderId: '313616419459',
  appId: '1:313616419459:web:13c9e76ce6b442d63229b6',
  measurementId: 'G-25QTSK3V4L',
}

const emulatorMode =
  process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE === 'true'

// Prefer the env var if set, otherwise fall back to the default value
const pick = (envValue: string | undefined, fallback: string) => clean(envValue) || fallback

const emulatorConfig = {
  apiKey: 'demo-api-key',
  authDomain: `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.firebaseapp.com`,
  databaseURL: LOCAL_FIREBASE_DATABASE_URL,
  projectId: LOCAL_FIREBASE_EMULATOR_PROJECT_ID,
  storageBucket: `${LOCAL_FIREBASE_EMULATOR_PROJECT_ID}.appspot.com`,
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:demo-local-emulator',
}

const projectId = emulatorMode
  ? clean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID)
  : pick(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, DEFAULTS.projectId)
const firebaseConfig = emulatorMode
  ? emulatorConfig
  : {
  apiKey: pick(process.env.NEXT_PUBLIC_FIREBASE_API_KEY, DEFAULTS.apiKey),
  authDomain: pick(process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN, DEFAULTS.authDomain),
  databaseURL: normalizeDatabaseUrl(
    pick(process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL, DEFAULTS.databaseURL),
    projectId,
  ),
  projectId,
  storageBucket: pick(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, DEFAULTS.storageBucket),
  messagingSenderId: pick(process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID, DEFAULTS.messagingSenderId),
  appId: pick(process.env.NEXT_PUBLIC_FIREBASE_APP_ID, DEFAULTS.appId),
  measurementId: pick(process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID, DEFAULTS.measurementId),
}

if (emulatorMode) {
  const configError = validateLocalFirebaseClientConfiguration({
    projectId,
    authDomain: firebaseConfig.authDomain,
    databaseURL: firebaseConfig.databaseURL,
  })
  if (configError) {
    throw new Error(`Firebase emulator configuration error: ${configError}`)
  }
}

// Initialize Firebase only on client side
let app
let database: Database | undefined
let auth: Auth | undefined
let adminAuth: Auth | undefined

if (typeof window !== 'undefined') {
  try {
    const existingApp = getApps()[0]
    if (
      emulatorMode &&
      existingApp &&
      (
        existingApp.options.projectId !== LOCAL_FIREBASE_EMULATOR_PROJECT_ID ||
        existingApp.options.databaseURL !== LOCAL_FIREBASE_DATABASE_URL ||
        existingApp.options.authDomain !== emulatorConfig.authDomain
      )
    ) {
      throw new Error('An existing Firebase app is initialized for a different project.')
    }
    app = existingApp ?? initializeApp(firebaseConfig)
    if (emulatorMode) {
      console.info('[Firebase] Using local Auth and Database emulators.')
    } else {
      console.log('[v0] Firebase app initialized. databaseURL:', firebaseConfig.databaseURL || '(none)')
    }
  } catch (error) {
    console.error('[v0] Firebase app initialization error:', error)
    if (emulatorMode) throw error
  }

  // Initialize the Realtime Database separately so a bad URL doesn't block auth
  if (app) {
    try {
      if (firebaseConfig.databaseURL) {
        database = getDatabase(app)
        if (emulatorMode) {
          connectDatabaseEmulator(
            database,
            LOCAL_FIREBASE_DATABASE_EMULATOR_IP,
            LOCAL_FIREBASE_DATABASE_EMULATOR_PORT,
          )
        } else {
          console.log('[v0] Firebase Realtime Database initialized')
        }
      } else {
        console.warn('[v0] NEXT_PUBLIC_FIREBASE_DATABASE_URL is missing - realtime sync disabled')
      }
    } catch (error) {
      console.error('[v0] Firebase Realtime Database error (check NEXT_PUBLIC_FIREBASE_DATABASE_URL):', error)
      if (emulatorMode) throw error
    }

    try {
      auth = getAuth(app)
      if (emulatorMode) {
        connectAuthEmulator(auth, `http://${LOCAL_FIREBASE_AUTH_EMULATOR_HOST}`, {
          disableWarnings: true,
        })
      }
    } catch (error) {
      console.error('[v0] Firebase Auth error:', error)
      if (emulatorMode) throw error
    }

    try {
      const adminAuthAppName = 'black-diamond-admin-auth'
      const existingAdminAuthApp = getApps().find(
        (firebaseApp) => firebaseApp.name === adminAuthAppName,
      )
      if (
        existingAdminAuthApp &&
        (
          existingAdminAuthApp.options.projectId !== firebaseConfig.projectId ||
          existingAdminAuthApp.options.apiKey !== firebaseConfig.apiKey ||
          existingAdminAuthApp.options.authDomain !== firebaseConfig.authDomain
        )
      ) {
        throw new Error('The initialized admin Auth app uses a different Firebase project.')
      }
      const adminAuthApp =
        existingAdminAuthApp ?? initializeApp(firebaseConfig, adminAuthAppName)
      adminAuth = getAuth(adminAuthApp)
      if (emulatorMode) {
        connectAuthEmulator(adminAuth, `http://${LOCAL_FIREBASE_AUTH_EMULATOR_HOST}`, {
          disableWarnings: true,
        })
      }
    } catch (error) {
      console.error('[v0] Admin Firebase Auth initialization failed.')
      if (emulatorMode) throw error
    }
  }
}

export { database, auth, adminAuth, app }
