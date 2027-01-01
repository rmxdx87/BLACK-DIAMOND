import { z } from "zod"
import {
  ADMIN_PERMISSIONS,
  getDefaultAdminPermissions,
} from "./admin-permissions.ts"

const AdminPermissionSchema = z.enum(
  ADMIN_PERMISSIONS as [typeof ADMIN_PERMISSIONS[number], ...typeof ADMIN_PERMISSIONS[number][]],
)
const AdminPermissionListSchema = z.array(AdminPermissionSchema)
  .max(ADMIN_PERMISSIONS.length)
  .refine((permissions) => new Set(permissions).size === permissions.length)

export const CreateAdminAccountSchema = z.object({
  email: z.string().trim().email().max(254),
  displayName: z.string().trim().min(1).max(120),
  role: z.enum(["super_admin", "admin", "viewer"]),
  permissions: AdminPermissionListSchema.optional(),
}).strict().superRefine((value, context) => {
  const allowed = getDefaultAdminPermissions(value.role)
  if (value.permissions?.some((permission) => !allowed.includes(permission))) {
    context.addIssue({
      code: "custom",
      path: ["permissions"],
      message: "Choose only permissions allowed for the selected role.",
    })
  }
  if (
    value.role === "super_admin" &&
    value.permissions &&
    value.permissions.length !== allowed.length
  ) {
    context.addIssue({
      code: "custom",
      path: ["permissions"],
      message: "Super Admin assignments must retain all permissions.",
    })
  }
})

export const UpdateAdminAccountSchema = z.object({
  status: z.enum(["active", "suspended", "revoked"]).optional(),
  role: z.enum(["super_admin", "admin", "viewer"]).optional(),
  permissions: AdminPermissionListSchema.optional(),
}).strict().refine((value) => Object.keys(value).length > 0)

export type CreateAdminAccountInput = z.infer<typeof CreateAdminAccountSchema>
export type UpdateAdminAccountInput = z.infer<typeof UpdateAdminAccountSchema>
