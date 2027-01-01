"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import { Check, Copy, Fingerprint, ShieldCheck } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { adminApiFetch } from "@/lib/admin-api-client"
import {
  ADMIN_PERMISSIONS,
  ADMIN_ROLE_PERMISSIONS,
  VIEWER_PERMISSIONS,
  getDefaultAdminPermissions,
  type AdminPermission,
  type AdminRole,
} from "@/lib/platform/admin-permissions"
import { AdminAuthSessionManagement } from "./admin-auth-session-management"

interface AdminPasskeySummary {
  createdAt: number
  lastUsedAt: number | null
  deviceType: "singleDevice" | "multiDevice"
  backedUp: boolean
}

interface AdminAccount {
  adminId: string
  uid: string
  email: string
  displayName: string
  role: AdminRole
  permissions: AdminPermission[]
  status: "pending" | "active" | "suspended" | "revoked"
  passkeyCount: number
  passkeys: AdminPasskeySummary[]
  createdBy: string
  createdAt: number
  approvedBy: string | null
  approvedAt: number | null
}

interface AdminAccountListResponse {
  accounts: AdminAccount[]
  nextPageToken: string | null
}

interface AdminAccountDraft {
  role: AdminRole
  permissions: AdminPermission[]
}

interface InvitationResult {
  account: AdminAccount
  inviteUrl: string
  expiresAt: number
}

const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [...ADMIN_PERMISSIONS],
  admin: [...ADMIN_ROLE_PERMISSIONS],
  viewer: [...VIEWER_PERMISSIONS],
}

function formatDate(timestamp: number | null): string {
  return timestamp ? new Date(timestamp).toLocaleString() : "Not yet"
}

function statusVariant(
  status: AdminAccount["status"],
): "default" | "secondary" | "outline" | "destructive" {
  if (status === "active") return "default"
  if (status === "pending") return "secondary"
  if (status === "revoked") return "destructive"
  return "outline"
}

export function AdminAccounts() {
  const [accounts, setAccounts] = useState<AdminAccount[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [email, setEmail] = useState("")
  const [displayName, setDisplayName] = useState("")
  const [role, setRole] = useState<AdminRole>("admin")
  const [permissions, setPermissions] = useState<AdminPermission[]>(
    getDefaultAdminPermissions("admin"),
  )
  const [drafts, setDrafts] = useState<Record<string, AdminAccountDraft>>({})
  const [inviteUrl, setInviteUrl] = useState("")
  const [copied, setCopied] = useState(false)
  const [updatingAdminId, setUpdatingAdminId] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  const loadAccounts = useCallback(async () => {
    const result = await adminApiFetch<AdminAccountListResponse>("/api/admin/accounts")
    setAccounts(result.accounts)
    setDrafts(Object.fromEntries(result.accounts.map((account) => [
      account.adminId,
      { role: account.role, permissions: account.permissions },
    ])))
  }, [])

  useEffect(() => {
    let active = true
    void adminApiFetch<AdminAccountListResponse>("/api/admin/accounts")
      .then((result) => {
        if (!active) return
        setAccounts(result.accounts)
        setDrafts(Object.fromEntries(result.accounts.map((account) => [
          account.adminId,
          { role: account.role, permissions: account.permissions },
        ])))
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Could not load administrator assignments.")
        }
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setIsSubmitting(true)
    setError("")
    setNotice("")
    setInviteUrl("")
    setCopied(false)
    try {
      const result = await adminApiFetch<InvitationResult>("/api/admin/accounts", {
        method: "POST",
        body: JSON.stringify({ email, displayName, role, permissions }),
      })
      setInviteUrl(result.inviteUrl)
      setEmail("")
      setDisplayName("")
      setNotice(`Invitation created for ${result.account.email}. Share the one-time link securely; it expires ${formatDate(result.expiresAt)}.`)
      await loadAccounts()
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "Could not create the administrator invitation.")
    } finally {
      setIsSubmitting(false)
    }
  }

  const updateAccount = async (
    account: AdminAccount,
    update: {
      status?: AdminAccount["status"]
      role?: AdminRole
      permissions?: AdminPermission[]
    },
  ) => {
    setUpdatingAdminId(account.adminId)
    setError("")
    setNotice("")
    try {
      await adminApiFetch<{ account: AdminAccount }>(
        `/api/admin/accounts/${encodeURIComponent(account.adminId)}`,
        { method: "PATCH", body: JSON.stringify(update) },
      )
      await loadAccounts()
      setNotice(`Administrator assignment updated for ${account.email}.`)
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update this administrator assignment.")
    } finally {
      setUpdatingAdminId("")
    }
  }

  const copyInvitation = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
    } catch {
      setError("Clipboard access is unavailable. Select and copy the invitation link manually.")
    }
  }

  const changeRole = (adminId: string, nextRole: AdminRole) => {
    setDrafts((current) => ({
      ...current,
      [adminId]: {
        role: nextRole,
        permissions: getDefaultAdminPermissions(nextRole),
      },
    }))
  }

  const togglePermission = (
    adminId: string,
    permission: AdminPermission,
    checked: boolean,
  ) => {
    setDrafts((current) => {
      const draft = current[adminId]
      if (!draft) return current
      const next = new Set(draft.permissions)
      if (checked) next.add(permission)
      else next.delete(permission)
      return {
        ...current,
        [adminId]: { ...draft, permissions: [...next] },
      }
    })
  }

  const createPasskey = async () => {
    setUpdatingAdminId("self")
    setError("")
    setNotice("")
    try {
      const options = await adminApiFetch<{
        challengeId: string
        options: Parameters<
          typeof import("@simplewebauthn/browser").startRegistration
        >[0]["optionsJSON"]
      }>("/api/admin/passkeys/register/options", { method: "POST" })
      const { startRegistration } = await import("@simplewebauthn/browser")
      const response = await startRegistration({ optionsJSON: options.options })
      await adminApiFetch("/api/admin/passkeys/register/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: options.challengeId, response }),
      })
      setNotice("This device passkey was added to your administrator account.")
      await loadAccounts()
    } catch (passkeyError) {
      setError(passkeyError instanceof Error ? passkeyError.message : "Could not add this passkey.")
    } finally {
      setUpdatingAdminId("")
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Access control</p>
        <h2 className="mt-2 text-2xl font-semibold">Invite-only administrators</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Only explicit server-side assignments grant admin access. Every administrator must enroll a passkey and be approved before access is activated.
        </p>
      </div>

      <Card className="dashboard-card">
        <CardHeader>
          <CardTitle className="text-base">Invite an administrator</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleInvite} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="admin-invite-name">Display name</Label>
              <Input
                id="admin-invite-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={120}
                autoComplete="name"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="admin-invite-email">Email</Label>
              <Input
                id="admin-invite-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                maxLength={254}
                autoComplete="email"
                required
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="admin-invite-role">Explicit role</Label>
              <select
                id="admin-invite-role"
                value={role}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === "super_admin" || value === "admin" || value === "viewer") {
                    setRole(value)
                    setPermissions(getDefaultAdminPermissions(value))
                  }
                }}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="super_admin">Super admin</option>
                <option value="admin">Admin</option>
                <option value="viewer">Viewer (read-only)</option>
              </select>
            </div>
            <fieldset
              className="space-y-2 md:col-span-2"
              disabled={role === "super_admin"}
            >
              <legend className="text-sm font-medium">Explicit permissions</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {ROLE_PERMISSIONS[role].map((permission) => (
                  <label key={permission} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={permissions.includes(permission)}
                      onChange={(event) => {
                        const next = new Set(permissions)
                        if (event.target.checked) next.add(permission)
                        else next.delete(permission)
                        setPermissions([...next])
                      }}
                    />
                    {permission.replaceAll("_", " ")}
                  </label>
                ))}
              </div>
              {role === "super_admin" && (
                <p className="text-xs text-muted-foreground">
                  Super Admin roles always retain every permission.
                </p>
              )}
            </fieldset>

            {error && <p role="alert" className="text-sm text-destructive md:col-span-2">{error}</p>}
            {notice && <p role="status" className="text-sm text-emerald-500 md:col-span-2">{notice}</p>}
            {inviteUrl && (
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="admin-invite-url">One-time passkey enrollment link</Label>
                <div className="flex gap-2">
                  <Input
                    id="admin-invite-url"
                    value={inviteUrl}
                    readOnly
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button type="button" variant="outline" onClick={() => void copyInvitation()}>
                    {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                    {copied ? "Copied" : "Copy"}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  This link is shown once and expires after seven days. Anyone holding it can register the invited account&apos;s first passkey.
                </p>
              </div>
            )}
            <div className="md:col-span-2">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Creating invitation…" : "Create pending invitation"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="dashboard-card">
        <CardHeader>
          <CardTitle className="text-base">Admin assignments and authentication methods</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isLoading && <p className="text-sm text-muted-foreground">Loading assignments…</p>}
          {!isLoading && accounts.length === 0 && (
            <p className="text-sm text-muted-foreground">No administrator assignments have been created.</p>
          )}
          {accounts.map((account) => {
            const draft = drafts[account.adminId] ?? {
              role: account.role,
              permissions: account.permissions,
            }
            const changed = draft.role !== account.role ||
              draft.permissions.join("|") !== account.permissions.join("|")
            return (
              <div key={account.adminId} className="space-y-4 rounded-lg border border-border/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{account.displayName}</p>
                    <p className="truncate text-sm text-muted-foreground">{account.email}</p>
                    <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                      Admin ID: {account.adminId}
                    </p>
                  </div>
                  <Badge variant={statusVariant(account.status)}>{account.status.toUpperCase()}</Badge>
                </div>

                <div className="rounded-md bg-muted/30 p-3">
                  <p className="mb-2 flex items-center gap-2 text-sm font-medium">
                    <Fingerprint className="h-4 w-4" />
                    Registered passkeys: {account.passkeyCount}
                  </p>
                  {account.passkeys.length === 0
                    ? <p className="text-xs text-muted-foreground">No passkey enrolled.</p>
                    : <ul className="space-y-1 text-xs text-muted-foreground">
                      {account.passkeys.map((passkey, index) => (
                        <li key={`${passkey.createdAt}-${index}`}>
                          {passkey.deviceType === "multiDevice" ? "Synced passkey" : "Device-bound passkey"}
                          {passkey.backedUp ? " · backed up" : ""}
                          {" · registered "}{formatDate(passkey.createdAt)}
                          {" · last used "}{formatDate(passkey.lastUsedAt)}
                        </li>
                      ))}
                    </ul>}
                </div>

                {account.status !== "revoked" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor={`admin-role-${account.adminId}`}>Role</Label>
                      <select
                        id={`admin-role-${account.adminId}`}
                        value={draft.role}
                        onChange={(event) => {
                          const value = event.target.value
                          if (value === "super_admin" || value === "admin" || value === "viewer") {
                            changeRole(account.adminId, value)
                          }
                        }}
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="super_admin">Super admin</option>
                        <option value="admin">Admin</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </div>
                    <fieldset className="space-y-2" disabled={draft.role === "super_admin"}>
                      <legend className="text-sm font-medium">Permissions</legend>
                      <div className="grid gap-2">
                        {ROLE_PERMISSIONS[draft.role].map((permission) => (
                          <label key={permission} className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={draft.permissions.includes(permission)}
                              onChange={(event) => togglePermission(
                                account.adminId,
                                permission,
                                event.target.checked,
                              )}
                            />
                            {permission.replaceAll("_", " ")}
                          </label>
                        ))}
                      </div>
                      {draft.role === "super_admin" && (
                        <p className="text-xs text-muted-foreground">
                          Super Admin roles always retain every permission.
                        </p>
                      )}
                    </fieldset>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {changed && account.status !== "revoked" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={updatingAdminId === account.adminId}
                      onClick={() => void updateAccount(account, draft)}
                    >
                      Save role and permissions
                    </Button>
                  )}
                  {account.status === "pending" && account.passkeyCount > 0 && (
                    <Button
                      type="button"
                      disabled={updatingAdminId === account.adminId}
                      onClick={() => void updateAccount(account, { status: "active" })}
                    >
                      <ShieldCheck className="mr-2 h-4 w-4" /> Approve administrator
                    </Button>
                  )}
                  {account.status === "active" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={updatingAdminId === account.adminId}
                      onClick={() => void updateAccount(account, { status: "suspended" })}
                    >
                      Suspend
                    </Button>
                  )}
                  {account.status === "suspended" && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={updatingAdminId === account.adminId || account.passkeyCount === 0}
                      onClick={() => void updateAccount(account, { status: "active" })}
                    >
                      Reactivate
                    </Button>
                  )}
                  {account.status !== "revoked" && (
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={updatingAdminId === account.adminId}
                      onClick={() => {
                        if (window.confirm(`Permanently revoke admin access for ${account.email}?`)) {
                          void updateAccount(account, { status: "revoked" })
                        }
                      }}
                    >
                      Revoke access
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>

      <Card className="dashboard-card">
        <CardHeader>
          <CardTitle className="text-base">Your passkeys</CardTitle>
        </CardHeader>
        <CardContent>
          <Button
            type="button"
            variant="outline"
            disabled={updatingAdminId === "self"}
            onClick={() => void createPasskey()}
          >
            <Fingerprint className="mr-2 h-4 w-4" />
            {updatingAdminId === "self" ? "Registering…" : "Add another passkey to this device"}
          </Button>
        </CardContent>
      </Card>

      <AdminAuthSessionManagement accounts={accounts} />
    </div>
  )
}
