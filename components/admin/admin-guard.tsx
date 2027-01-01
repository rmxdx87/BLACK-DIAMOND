"use client"

import type React from "react"

import { useAdminAuth } from "@/hooks/use-admin-auth"
import type { AdminRole } from "@/lib/admin-auth"
import { AdminLogin } from "./admin-login"

interface AdminGuardProps {
  children: React.ReactNode
  requiredRole?: AdminRole
}

export function AdminGuard({ children, requiredRole = "viewer" }: AdminGuardProps) {
  const {
    isAuthenticated,
    isLoading,
    loginWithPasskey,
    loginWithPin,
    hasRole,
    authError,
  } = useAdminAuth()

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <div className="dashboard-card px-8 py-6 text-center text-sm text-muted-foreground">
          <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-primary/25 border-t-primary"></div>
          Verifying your secure access…
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <AdminLogin
        onSignInWithPasskey={loginWithPasskey}
        onSignInWithPin={loginWithPin}
        initialError={authError}
      />
    )
  }

  if (!hasRole(requiredRole)) {
    return (
      <div className="grid min-h-screen place-items-center bg-background p-4">
        <div className="dashboard-card max-w-md p-8 text-center">
          <h1 className="mb-3 text-2xl font-semibold text-destructive">You&apos;re not permitted as an admin</h1>
          <p className="text-sm text-muted-foreground">
            Your account doesn&apos;t have access to this area. Contact your administrator if you believe this is a mistake.
          </p>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
