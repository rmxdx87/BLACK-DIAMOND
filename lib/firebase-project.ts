export const DEFAULT_FIREBASE_PROJECT_ID = "rmx-247"

export class FirebaseProjectMismatchError extends Error {
  constructor() {
    super("Firebase Admin and client project IDs must match.")
    this.name = "FirebaseProjectMismatchError"
  }
}

interface FirebaseProjectConfiguration {
  clientProjectId?: string
  adminProjectId?: string
  serviceAccountProjectId?: string
  googleCloudProjectId?: string
}

export function resolveFirebaseProjectId({
  clientProjectId,
  adminProjectId,
  serviceAccountProjectId,
  googleCloudProjectId,
}: FirebaseProjectConfiguration): string {
  const clientId = clientProjectId?.trim() || DEFAULT_FIREBASE_PROJECT_ID
  const serverProjectIds = [adminProjectId, serviceAccountProjectId, googleCloudProjectId]

  if (serverProjectIds.some((projectId) => projectId?.trim() && projectId.trim() !== clientId)) {
    throw new FirebaseProjectMismatchError()
  }

  return clientId
}
