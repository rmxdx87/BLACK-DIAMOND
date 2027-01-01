"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import { usePathname } from "next/navigation"
import {
  AppearanceConfigurationSchema,
  DEFAULT_APPEARANCE,
  type AppearanceConfiguration,
} from "@/lib/appearance-model"
import { type Theme } from "@/lib/themes"

interface ThemeContextType {
  currentThemeId: string
  theme: Theme
  isDark: boolean
  isLoading: boolean
  appearanceError: string
  publishedAppearance: AppearanceConfiguration
  refreshAppearance: () => Promise<void>
  setPreviewAppearance: (appearance: AppearanceConfiguration | null) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

function applyAppearance(appearance: AppearanceConfiguration): void {
  const { theme, isDark } = appearance
  const colors = isDark ? theme.dark : theme.light
  Object.entries(colors).forEach(([key, value]) => {
    const cssKey = `--${key.replace(/([A-Z])/g, "-$1").toLowerCase().replace(/^chart(\d)$/, "chart-$1")}`
    document.documentElement.style.setProperty(cssKey, value)
  })
  Object.entries(theme.fontSize).forEach(([key, value]) => {
    document.documentElement.style.setProperty(`--text-${key}`, value)
  })
  document.documentElement.style.setProperty("--radius", theme.borderRadius)
  document.documentElement.style.setProperty("--animation-duration", theme.animations.primaryDuration)
  document.documentElement.style.setProperty("--animation-duration-secondary", theme.animations.secondaryDuration)
  document.documentElement.style.setProperty("--animation-easing", theme.animations.easingFunction)
  if (isDark) {
    document.documentElement.classList.add("dark")
  } else {
    document.documentElement.classList.remove("dark")
  }
  document.documentElement.style.colorScheme = isDark ? "dark" : "light"
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const isAdminRoute = pathname.startsWith("/admin")
  const [publishedAppearance, setPublishedAppearance] =
    useState<AppearanceConfiguration>(DEFAULT_APPEARANCE)
  const [previewAppearance, setPreviewAppearanceState] =
    useState<AppearanceConfiguration | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [appearanceError, setAppearanceError] = useState("")

  const refreshAppearance = useCallback(async () => {
    try {
      const response = await fetch("/api/appearance", { cache: "no-store" })
      if (!response.ok) throw new Error("Published appearance could not be loaded.")
      const payload: unknown = await response.json()
      if (!payload || typeof payload !== "object" || !("appearance" in payload)) {
        throw new Error("Published appearance could not be validated.")
      }
      const parsed = AppearanceConfigurationSchema.safeParse(payload.appearance)
      if (!parsed.success) throw new Error("Published appearance could not be validated.")
      setPublishedAppearance(parsed.data)
      setAppearanceError("")
    } catch (error) {
      setAppearanceError("The live appearance is temporarily unavailable.")
      console.warn(
        "[Appearance] Published settings could not be refreshed.",
        error instanceof Error ? error.message : "Unknown error",
      )
      throw new Error("The live appearance is temporarily unavailable.")
    } finally {
      setIsLoading(false)
    }
  }, [])

  const setPreviewAppearance = useCallback(
    (appearance: AppearanceConfiguration | null) => {
      if (appearance === null) {
        setPreviewAppearanceState(null)
        return
      }
      const parsed = AppearanceConfigurationSchema.safeParse(appearance)
      if (!parsed.success) {
        throw new Error("The appearance preview is invalid.")
      }
      setPreviewAppearanceState(parsed.data)
    },
    [],
  )

  useEffect(() => {
    const request = window.setTimeout(() => {
      void refreshAppearance().catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(request)
  }, [refreshAppearance])

  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshAppearance().catch(() => undefined)
      }
    }
    const interval = window.setInterval(refreshWhenVisible, 60_000)
    window.addEventListener("focus", refreshWhenVisible)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener("focus", refreshWhenVisible)
    }
  }, [refreshAppearance])

  const activeAppearance =
    isAdminRoute && previewAppearance ? previewAppearance : publishedAppearance

  useEffect(() => {
    if (!isLoading) applyAppearance(activeAppearance)
  }, [activeAppearance, isLoading])

  const value = useMemo<ThemeContextType>(() => ({
    currentThemeId: activeAppearance.theme.id,
    theme: activeAppearance.theme,
    isDark: activeAppearance.isDark,
    isLoading,
    appearanceError,
    publishedAppearance,
    refreshAppearance,
    setPreviewAppearance,
  }), [
    activeAppearance,
    appearanceError,
    isLoading,
    publishedAppearance,
    refreshAppearance,
    setPreviewAppearance,
  ])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextType {
  const context = useContext(ThemeContext)
  if (!context) throw new Error("useTheme must be used within ThemeProvider")
  return context
}
