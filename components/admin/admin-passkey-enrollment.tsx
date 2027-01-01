"use client"

import { useEffect, useState } from "react"
import { Fingerprint, Gem, LoaderCircle, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { adminApiFetch } from "@/lib/admin-api-client"

interface AdminPasskeyEnrollmentProps {
  invitationToken: string
}

interface RegistrationOptionsResponse {
  challengeId: string
  options: Parameters<
    typeof import("@simplewebauthn/browser").startRegistration
  >[0]["optionsJSON"]
}

interface RegistrationResponse {
  adminId: string
  status: "pending" | "active"
}

export function AdminPasskeyEnrollment({
  invitationToken,
}: AdminPasskeyEnrollmentProps) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [status, setStatus] = useState<"pending" | "active" | null>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname)
  }, [])

  const registerPasskey = async () => {
    if (!/^[A-Za-z0-9_-]{43}$/.test(invitationToken) || isSubmitting) {
      setError("This invitation link is invalid or expired. Ask your Super Admin for a new invitation.")
      return
    }
    setIsSubmitting(true)
    setError("")
    try {
      const options = await adminApiFetch<RegistrationOptionsResponse>(
        "/api/admin/invitations/passkey/options",
        {
          method: "POST",
          body: JSON.stringify({ invitationToken }),
        },
      )
      const { startRegistration } = await import("@simplewebauthn/browser")
      const response = await startRegistration({ optionsJSON: options.options })
      const result = await adminApiFetch<RegistrationResponse>(
        "/api/admin/invitations/passkey/verify",
        {
          method: "POST",
          body: JSON.stringify({
            invitationToken,
            challengeId: options.challengeId,
            response,
          }),
        },
      )
      setStatus(result.status)
      if (result.status === "active") {
        window.setTimeout(() => window.location.assign("/admin"), 900)
      }
    } catch (registrationError) {
      setError(
        registrationError instanceof Error
          ? registrationError.message
          : "Passkey setup couldn't be completed. Ask your Super Admin for help.",
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="black-diamond-surface rgb-grid grid min-h-screen place-items-center p-4">
      <Card className="dashboard-card w-full max-w-lg border-primary/20 shadow-2xl shadow-black/30">
        <CardHeader className="text-center">
          <div className="mb-3 flex justify-center">
            <div className="rounded-2xl border border-primary/20 bg-primary/10 p-3">
              <Gem className="h-8 w-8 text-primary" />
            </div>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
            BLACK DIAMOND · INVITE ONLY
          </p>
          <CardTitle className="mt-2 text-2xl">Register your admin passkey</CardTitle>
          <CardDescription>
            Use Face ID, fingerprint, your device PIN, or a FIDO security key. No password or OTP can sign in to the admin panel.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === "pending" && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm" role="status">
              Passkey registered. Your assignment remains pending until a Super Admin approves it.
            </div>
          )}
          {status === "active" && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 text-sm" role="status">
              Passkey registered and administrator access activated. Opening the admin panel…
            </div>
          )}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          {!status && (
            <Button
              type="button"
              className="w-full"
              disabled={isSubmitting}
              onClick={() => void registerPasskey()}
            >
              {isSubmitting
                ? <><LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> Registering securely…</>
                : <><Fingerprint className="mr-2 h-4 w-4" /> Create device passkey</>}
            </Button>
          )}
          <p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4" /> Invitation is one-time and expires after seven days.
          </p>
        </CardContent>
      </Card>
    </main>
  )
}
