export function isFirebaseClientDataSyncEnabled(): boolean {
  return process.env.NEXT_PUBLIC_FIREBASE_EMULATOR_MODE !== "true"
}
