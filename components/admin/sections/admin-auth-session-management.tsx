"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { adminApiFetch } from "@/lib/admin-api-client"
import { revokeAdminSession } from "@/lib/admin-session-client"
import type { AdminRole } from "@/lib/admin-auth"

interface AdminAccountOption {
  uid: string
  email: string
  role: AdminRole
}

interface AdminAuthSession {
  id: string
  authenticationFactor: string
  createdAt: number
  expiresAt: number
  current: boolean
}

export function AdminAuthSessionManagement({
  accounts,
}: {
  accounts: AdminAccountOption[]
}) {
  const [uid, setUid] = useState("")
  const [sessions, setSessions] = useState<AdminAuthSession[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  const loadSessions = async (accountUid: string) => {
    setUid(accountUid)
    if (!accountUid) {
      setSessions([])
      return
    }
    setIsLoading(true)
    setError("")
    setNotice("")
    try {
      const result = await adminApiFetch<{ sessions: AdminAuthSession[] }>(
        `/api/admin/sessions?uid=${encodeURIComponent(accountUid)}`,
      )
      setSessions(result.sessions)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load administrator sessions.")
    } finally {
      setIsLoading(false)
    }
  }

  const revokeOne = async (sessionId: string) => {
    setIsSaving(true)
    setError("")
    setNotice("")
    try {
      const isCurrentSession = sessions.some(
        (session) => session.id === sessionId && session.current,
      )
      await adminApiFetch(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      })
      setSessions((current) => current.filter((session) => session.id !== sessionId))
      setNotice("The selected session was revoked.")
      if (isCurrentSession) {
        try {
          await revokeAdminSession()
        } catch {
          console.error("[Admin sessions] The revoked session cookie could not be cleared.")
        }
        window.dispatchEvent(new Event("bd-admin-logout"))
      }
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not revoke the session.")
    } finally {
      setIsSaving(false)
    }
  }

  const revokeAll = async () => {
    if (!uid) return
    setIsSaving(true)
    setError("")
    setNotice("")
    try {
      const currentSessionRevoked = sessions.some((session) => session.current)
      await adminApiFetch("/api/admin/sessions/revoke-all", {
        method: "POST",
        body: JSON.stringify({ uid }),
      })
      setSessions([])
      setNotice("All sessions for this administrator were revoked.")
      if (currentSessionRevoked) {
        try {
          await revokeAdminSession()
        } catch {
          console.error("[Admin sessions] The revoked session cookie could not be cleared.")
        }
        window.dispatchEvent(new Event("bd-admin-logout"))
      }
    } catch (revokeError) {
      setError(revokeError instanceof Error ? revokeError.message : "Could not revoke administrator sessions.")
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card className="dashboard-card">
      <CardHeader>
        <CardTitle className="text-base">Administrator sessions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="admin-session-account">Administrator account</Label>
          <select
            id="admin-session-account"
            value={uid}
            onChange={(event) => void loadSessions(event.target.value)}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Select an account</option>
            {accounts.map((account) => (
              <option key={account.uid} value={account.uid}>
                {account.email || account.uid} ({account.role.replace("_", " ")})
              </option>
            ))}
          </select>
        </div>
        {uid && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {isLoading ? "Loading sessions…" : `${sessions.length} active session${sessions.length === 1 ? "" : "s"}`}
            </p>
            <Button
              type="button"
              variant="destructive"
              disabled={isLoading || isSaving || sessions.length === 0}
              onClick={() => void revokeAll()}
            >
              Revoke all sessions
            </Button>
          </div>
        )}
        {sessions.map((session) => (
          <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 p-3">
            <div>
              <p className="text-sm font-medium">
                {session.authenticationFactor.replace("_", " ")}
                {session.current ? " · Current session" : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                Created {new Date(session.createdAt).toLocaleString()} · Expires{" "}
                {new Date(session.expiresAt).toLocaleString()}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              onClick={() => void revokeOne(session.id)}
            >
              Revoke
            </Button>
          </div>
        ))}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-emerald-500">{notice}</p>}
      </CardContent>
    </Card>
  )
}
