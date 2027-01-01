"use client"

import { useState, type FormEvent } from "react"
import { Fingerprint, Gem, KeyRound, LoaderCircle, ShieldCheck } from "lucide-react"
import type { AdminSession } from "@/lib/admin-auth"

interface AdminLoginProps {
  onSignInWithPasskey: () => Promise<AdminSession>
  onSignInWithPin: (pin: string) => Promise<AdminSession>
  initialError?: string
}

export function AdminLogin({
  onSignInWithPasskey,
  onSignInWithPin,
  initialError = "",
}: AdminLoginProps) {
  const [error, setError] = useState(initialError)
  const [isLoading, setIsLoading] = useState(false)
  const [pin, setPin] = useState("")

  const signInWithPasskey = async () => {
    if (isLoading) return
    setIsLoading(true)
    setError("")
    try {
      await onSignInWithPasskey()
    } catch (signInError) {
      setError(
        signInError instanceof Error
          ? signInError.message
          : "Passkey sign-in couldn't be completed. Try again.",
      )
    } finally {
      setIsLoading(false)
    }
  }

  const signInWithPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isLoading || !/^\d{6}$/.test(pin)) return
    setIsLoading(true)
    setError("")
    try {
      await onSignInWithPin(pin)
    } catch (signInError) {
      setError(
        signInError instanceof Error
          ? signInError.message
          : "PIN sign-in couldn't be completed. Try again.",
      )
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="access-gate admin-passkey-gate rgb-grid">
      <div className="access-gate__aurora" aria-hidden="true" />
      <div className="access-gate__grain" aria-hidden="true" />
      <div className="access-gate__grid" aria-hidden="true" />
      <header className="access-gate__header">
        <div className="access-gate__identity">
          <div className="access-gate__mark" aria-hidden="true">
            <Gem size={19} strokeWidth={1.4} />
          </div>
          <div>
            <p className="access-gate__wordmark">BLACK DIAMOND</p>
            <p className="access-gate__descriptor">ADMINISTRATOR ACCESS</p>
          </div>
        </div>
        <div className="access-gate__status"><span /> PASSKEY / PIN</div>
      </header>

      <section className="access-gate__content" aria-label="Administrator sign-in">
        <div className="access-gate__showcase">
          <div className="access-gate__eyebrow"><span>BD / ADMIN</span><i /> INVITE ONLY</div>
          <h1 className="access-gate__title">Your access.<br /><em>Your control.</em></h1>
          <p className="access-gate__intro-copy">
            PIN access is limited to the enrolled first Super Admin account.
          </p>
          <div className="access-gate__trust">
            <div><Fingerprint /><span>DEVICE PASSKEY</span></div>
            <i />
            <div><ShieldCheck /><span>SERVER VERIFIED</span></div>
            <i />
            <div><KeyRound /><span>6-DIGIT ADMIN PIN</span></div>
          </div>
        </div>

        <div className="access-gate__portal">
          <div className="access-gate__panel-wrap">
            <div className="access-gate__panel">
              <div className="access-gate__crown" aria-hidden="true">
                <Fingerprint size={28} strokeWidth={1.4} />
              </div>
              <div className="access-gate__panel-top">
                <span className="access-gate__panel-kicker">ADMIN SIGN IN<i /></span>
                <ShieldCheck size={16} />
              </div>
              <h2>SIGN IN SECURELY</h2>
              <p className="access-gate__panel-copy">
                Use your registered passkey or the configured six-digit admin PIN.
              </p>

              {error && (
                <p className="access-gate__error" role="alert">{error}</p>
              )}

              <button
                className="access-gate__submit"
                type="button"
                onClick={() => void signInWithPasskey()}
                disabled={isLoading}
              >
                {isLoading
                  ? <><LoaderCircle className="access-gate__spinner" size={16} /> VERIFYING PASSKEY</>
                  : <>CONTINUE WITH PASSKEY <Fingerprint size={17} /></>}
              </button>

              <div className="my-5 flex items-center gap-3 text-[10px] tracking-[0.2em] text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> OR USE ADMIN PIN <span className="h-px flex-1 bg-border" />
              </div>
              <form onSubmit={(event) => void signInWithPin(event)} className="space-y-3">
                <label htmlFor="admin-pin" className="sr-only">Six-digit administrator PIN</label>
                <input
                  id="admin-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6 DIGITS"
                  aria-label="Six-digit administrator PIN"
                  className="w-full rounded-md border border-border bg-background px-4 py-3 text-center font-mono text-xl tracking-[0.5em] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  required
                />
                <button
                  className="access-gate__submit"
                  type="submit"
                  disabled={isLoading || !/^\d{6}$/.test(pin)}
                >
                  {isLoading
                    ? <><LoaderCircle className="access-gate__spinner" size={16} /> VERIFYING PIN</>
                    : <>CONTINUE WITH PIN <KeyRound size={17} /></>}
                </button>
              </form>

              <div className="access-gate__panel-footer">
                <ShieldCheck size={13} /> ENROLLED SUPER ADMIN ONLY <span /> SESSION EXPIRES IN 8 HOURS
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="access-gate__footer">
        <div className="access-gate__footer-brand"><Gem size={14} /> <strong>BLACK DIAMOND</strong></div>
        <div className="access-gate__footer-powered"><i /> SECURE ADMIN ACCESS <i /></div>
        <div className="access-gate__version">AUTH <span>PIN / PASSKEY</span></div>
      </footer>
    </main>
  )
}
