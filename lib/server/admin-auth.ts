import "server-only"

import { assertAdminRequestOrigin, getAdminForSession } from "./admin-access-codes"
import type { AdminPermission } from "../platform/admin-permissions"
import type { VerifiedAdmin } from "./admin-auth-core"
export {
  AdminAuthenticationServiceError,
  AdminAuthorizationError,
  type VerifiedAdmin,
} from "./admin-auth-core"
export type { AdminPermission } from "../platform/admin-permissions"

export async function requireAdmin(
  request: Request,
  permission?: AdminPermission,
): Promise<VerifiedAdmin> {
  if (["POST", "PATCH", "DELETE", "PUT"].includes(request.method.toUpperCase())) {
    assertAdminRequestOrigin(request)
  }
  return getAdminForSession(request, permission)
}
