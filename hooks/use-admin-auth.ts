"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { AdminRole, AdminSession } from "@/lib/admin-auth"
import {
  AdminSessionError,
  restoreAdminSession,
  revokeAdminSession,
  signInWithAdminPin,
  signInWithAdminPasskey,
} from "@/lib/admin-session-client"

function getErrorMessage(error: unknown): string {
  return error instanceof AdminSessionError
    ? error.message
    : "We couldn't complete administrator sign-in. Please try again."
}

export function useAdminAuth() {
  const [session, setSession] = useState<AdminSession | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [authError, setAuthError] = useState("")
  const mounted = useRef(false)
  const generation = useRef(0)

  useEffect(() => {
    let active = true
    const restoreVersion = ++generation.current
    mounted.current = true
    const handleLogout = () => {
      generation.current += 1
      setSession(null)
      setAuthError("")
      setIsLoading(false)
    }
    window.addEventListener("bd-admin-logout", handleLogout)

    void restoreAdminSession()
      .then((result) => {
        if (!active || restoreVersion !== generation.current) return
        setSession(result.status === "authenticated" ? result.session : null)
        setAuthError("")
      })
      .catch((error: unknown) => {
        if (!active || restoreVersion !== generation.current) return
        setSession(null)
        setAuthError(getErrorMessage(error))
      })
      .finally(() => {
        if (active && restoreVersion === generation.current) setIsLoading(false)
      })

    return () => {
      active = false
      mounted.current = false
      generation.current += 1
      window.removeEventListener("bd-admin-logout", handleLogout)
    }
  }, [])

  const logout = useCallback(async (): Promise<void> => {
    ++generation.current
    await revokeAdminSession()
    if (!mounted.current) return
    window.dispatchEvent(new Event("bd-admin-logout"))
  }, [])

  const hasRole = (role: AdminRole): boolean => {
    if (!session) return false
    const roleRank: Record<AdminRole, number> = {
      viewer: 0,
      admin: 1,
      super_admin: 2,
    }
    return roleRank[session.user.role] >= roleRank[role]
  }

  const loginWithPasskey = useCallback(async (): Promise<AdminSession> => {
    const version = ++generation.current
    setAuthError("")
    try {
      await signInWithAdminPasskey()
      const verifiedSession = await restoreAdminSession()
      if (verifiedSession.status !== "authenticated") {
        throw new AdminSessionError(
          "Your passkey session could not be confirmed. Try signing in again.",
          401,
          "unauthenticated",
        )
      }
      if (mounted.current && version === generation.current) {
        setSession(verifiedSession.session)
        setAuthError("")
      }
      return verifiedSession.session
    } catch (error) {
      if (!mounted.current || version !== generation.current) throw error
      setSession(null)
      const message = getErrorMessage(error)
      setAuthError(message)
      throw error
    }
  }, [])

  const loginWithPin = useCallback(async (pin: string): Promise<AdminSession> => {
    const version = ++generation.current
    setAuthError("")
    try {
      await signInWithAdminPin(pin)
      const verifiedSession = await restoreAdminSession()
      if (verifiedSession.status !== "authenticated") {
        throw new AdminSessionError(
          "Your PIN session could not be confirmed. Try signing in again.",
          401,
          "unauthenticated",
        )
      }
      if (mounted.current && version === generation.current) {
        setSession(verifiedSession.session)
        setAuthError("")
      }
      return verifiedSession.session
    } catch (error) {
      if (!mounted.current || version !== generation.current) throw error
      setSession(null)
      const message = getErrorMessage(error)
      setAuthError(message)
      throw error
    }
  }, [])

  return {
    session,
    authError,
    isAuthenticated: !!session,
    isLoading,
    loginWithPasskey,
    loginWithPin,
    logout,
    hasRole,
  }
}
