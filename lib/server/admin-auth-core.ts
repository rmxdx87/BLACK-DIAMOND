import type { AdminPermission, AdminRole } from "../platform/admin-permissions.ts"

export class FirebaseAdminConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "FirebaseAdminConfigurationError"
  }
}

export class AdminAuthorizationError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403,
  ) {
    super(message)
    this.name = "AdminAuthorizationError"
  }
}

export class AdminAuthenticationServiceError extends Error {
  readonly status = 503

  constructor(readonly diagnosticCode: string) {
    super("Admin authentication is temporarily unavailable.")
    this.name = "AdminAuthenticationServiceError"
  }
}

export interface VerifiedAdmin {
  uid: string
  email: string
  displayName: string
  role: AdminRole
  permissions: AdminPermission[]
}
