"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Eye, LoaderCircle, Palette, RotateCcw, Save, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useTheme } from "@/contexts/theme-context"
import {
  AppearanceDocumentSchema,
  THEME_COLOR_KEYS,
  type AppearanceAction,
  type AppearanceConfiguration,
  type AppearanceDocument,
} from "@/lib/appearance-model"
import { adminApiFetch } from "@/lib/admin-api-client"
import { AVAILABLE_THEMES, THEME_MAP } from "@/lib/themes"
import type { Theme, ThemeColors } from "@/lib/themes"

const FONT_SIZES = ["0.68rem", "0.72rem", "0.75rem", "0.8rem", "0.84rem", "0.88rem", "0.92rem", "0.96rem", "1rem", "1.04rem", "1.08rem", "1.12rem", "1.16rem", "1.2rem", "1.28rem", "1.38rem", "1.5rem", "1.62rem", "1.7rem", "1.8rem", "2rem"]
const DURATIONS = ["0.1s", "0.12s", "0.16s", "0.2s", "0.24s", "0.3s", "0.36s", "0.45s", "0.6s"]
const EASING_OPTIONS = [
  "cubic-bezier(0.2, 0.65, 0.3, 1)",
  "cubic-bezier(0.16, 1, 0.3, 1)",
  "cubic-bezier(0.25, 0.1, 0.25, 1)",
  "cubic-bezier(0.1, 0.7, 0.2, 1)",
  "ease-in-out",
  "ease-out",
  "linear",
]
const RADII = ["0.35rem", "0.45rem", "0.55rem", "0.65rem", "0.8rem", "1rem", "1.25rem", "1.5rem", "2rem"]

function colorToHex(value: string): string {
  const hex = value.match(/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i)
  if (hex) {
    const raw = hex[1].slice(0, 6)
    if (raw.length === 3) return `#${[...raw].map((channel) => `${channel}${channel}`).join("")}`
    return `#${raw}`
  }
  const rgb = value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i)
  if (rgb) {
    return `#${rgb.slice(1, 4).map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, "0")).join("")}`
  }
  const hsl = value.match(/^hsla?\(\s*(-?[\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/i)
  if (hsl) {
    const hue = ((Number(hsl[1]) % 360) + 360) % 360 / 360
    const saturation = Math.min(100, Number(hsl[2])) / 100
    const lightness = Math.min(100, Number(hsl[3])) / 100
    const channel = (offset: number) => {
      const valueAt = (hue + offset + 1) % 1
      const value = lightness < 0.5
        ? lightness * (1 + saturation)
        : lightness + saturation - lightness * saturation
      const minimum = 2 * lightness - value
      const result = valueAt < 1 / 6
        ? minimum + (value - minimum) * 6 * valueAt
        : valueAt < 1 / 2
          ? value
          : valueAt < 2 / 3
            ? minimum + (value - minimum) * (2 / 3 - valueAt) * 6
            : minimum
      return Math.round(result * 255).toString(16).padStart(2, "0")
    }
    return `#${channel(1 / 3)}${channel(0)}${channel(-1 / 3)}`
  }
  return "#000000"
}

function titleCase(value: string): string {
  return value.replace(/([A-Z])/g, " $1").replace(/^./, (character) => character.toUpperCase())
}

function formatTime(value: number): string {
  if (!value) return "Not published yet"
  return new Date(value).toLocaleString()
}

function isAppearanceDocument(value: unknown) {
  return AppearanceDocumentSchema.safeParse(value)
}

export function ThemeManager() {
  const { appearanceError, refreshAppearance, setPreviewAppearance } = useTheme()
  const [document, setDocument] = useState<AppearanceDocument | null>(null)
  const [draft, setDraft] = useState<AppearanceConfiguration | null>(null)
  const [rollbackRevisionId, setRollbackRevisionId] = useState("")
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    let active = true
    void adminApiFetch<unknown>("/api/admin/appearance")
      .then((payload) => {
        const parsed = isAppearanceDocument(payload)
        if (!parsed.success) throw new Error("We couldn't validate the appearance settings.")
        if (active) {
          setDocument(parsed.data)
          setDraft(parsed.data.draft)
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "We couldn't load the appearance studio.")
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (draft) setPreviewAppearance(draft)
  }, [draft, setPreviewAppearance])

  useEffect(() => () => setPreviewAppearance(null), [setPreviewAppearance])

  const hasUnsavedChanges = useMemo(
    () => Boolean(document && draft && JSON.stringify(document.draft) !== JSON.stringify(draft)),
    [document, draft],
  )

  const sendAction = async (action: AppearanceAction) => {
    const payload = await adminApiFetch<unknown>("/api/admin/appearance", {
      method: "POST",
      body: JSON.stringify(action),
    })
    const parsed = isAppearanceDocument(payload)
    if (!parsed.success) throw new Error("The appearance service returned settings that could not be validated.")
    setDocument(parsed.data)
    setDraft(parsed.data.draft)
    return parsed.data
  }

  const handleSaveDraft = async () => {
    if (!draft) return
    setIsSaving(true)
    setError("")
    setNotice("")
    try {
      await sendAction({ action: "save-draft", appearance: draft })
      setNotice("Draft saved. It is not visible to users until you publish it.")
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "We couldn't save the draft.")
    } finally {
      setIsSaving(false)
    }
  }

  const handlePublish = async () => {
    if (!draft || hasUnsavedChanges) return
    setIsSaving(true)
    setError("")
    setNotice("")
    try {
      await sendAction({ action: "publish" })
      setPreviewAppearance(null)
      try {
        await refreshAppearance()
        setNotice("Published. The new appearance is now live for everyone.")
      } catch {
        setNotice("Published successfully. The live preview will refresh when the connection is restored.")
      }
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : "We couldn't publish the appearance.")
    } finally {
      setIsSaving(false)
    }
  }

  const handleRollback = async () => {
    if (!rollbackRevisionId) return
    setIsSaving(true)
    setError("")
    setNotice("")
    try {
      await sendAction({ action: "rollback", revisionId: rollbackRevisionId })
      setPreviewAppearance(null)
      setRollbackRevisionId("")
      try {
        await refreshAppearance()
        setNotice("The selected revision is live again.")
      } catch {
        setNotice("The selected revision was restored. The live preview will refresh when the connection is restored.")
      }
    } catch (rollbackError) {
      setError(rollbackError instanceof Error ? rollbackError.message : "We couldn't restore that revision.")
    } finally {
      setIsSaving(false)
    }
  }

  const chooseTheme = (themeId: string) => {
    const selected = THEME_MAP[themeId]
    if (selected) setDraft((current) => current ? { ...current, theme: selected } : current)
  }

  const changeColor = (mode: "light" | "dark", key: keyof ThemeColors, value: string) => {
    setDraft((current) => current ? {
      ...current,
      theme: {
        ...current.theme,
        [mode]: { ...current.theme[mode], [key]: value },
      },
    } : current)
  }

  const changeTheme = (update: (theme: Theme) => Theme) => {
    setDraft((current) => current ? { ...current, theme: update(current.theme) } : current)
  }

  const controlCount = THEME_COLOR_KEYS.length * 2 + 6 + 3 + 1 + 1

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <Card className="overflow-hidden border-primary/20 bg-gradient-to-br from-primary/15 via-card to-accent/10 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
              <Palette className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">Admin-only appearance</p>
              <h1 className="mt-1 text-2xl font-semibold">Appearance Studio</h1>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                Tune the published experience with {controlCount} validated controls. Changes stay private as a draft until published.
              </p>
            </div>
          </div>
          <div className="rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
            {document?.published.appearance.theme.name ?? "Loading published theme"}
          </div>
        </div>
        {document && (
          <div className="mt-5 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
            <p>Live since: <span className="text-foreground">{formatTime(document.published.publishedAt)}</span></p>
            <p>Saved revisions: <span className="text-foreground">{document.history.length}</span></p>
          </div>
        )}
      </Card>

      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
      {appearanceError && <p role="status" className="rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">{appearanceError} The saved settings remain unchanged.</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">{notice}</p>}

      {isLoading ? (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-border/70 bg-card/70 p-5 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" /> Loading secure appearance settings…
        </div>
      ) : draft && document ? (
        <>
          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Theme collection</h2>
                <p className="mt-1 text-xs text-muted-foreground">50 complete themes · preview affects this admin session only.</p>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.isDark}
                  onChange={(event) => setDraft((current) => current ? { ...current, isDark: event.target.checked } : current)}
                  className="accent-primary"
                />
                Dark mode
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
              {AVAILABLE_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => chooseTheme(theme.id)}
                  aria-pressed={draft.theme.id === theme.id}
                  className={`min-w-0 rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:border-primary/60 ${draft.theme.id === theme.id ? "border-primary bg-primary/10 shadow-[0_0_24px_rgba(145,78,255,.12)]" : "border-border/70 bg-background/35"}`}
                >
                  <span className="mb-2 flex h-7 overflow-hidden rounded-md border border-white/10">
                    {[theme.dark.background, theme.dark.card, theme.dark.primary, theme.dark.accent].map((color, index) => (
                      <span key={index} className="flex-1" style={{ backgroundColor: color }} />
                    ))}
                  </span>
                  <span className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="truncate">{theme.name}</span>
                    {draft.theme.id === theme.id && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </span>
                  <span className="mt-1 block truncate text-[10px] text-muted-foreground">{theme.description}</span>
                </button>
              ))}
            </div>
          </Card>

          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Fine-tune every token</h2>
                <p className="mt-1 text-xs text-muted-foreground">30 light colors, 30 dark colors, six type sizes, motion timing, easing, and radius.</p>
              </div>
              <span className="rounded-full border border-border/70 px-3 py-1 text-xs font-mono">{controlCount} controls</span>
            </div>

            {(["dark", "light"] as const).map((mode) => (
              <details key={mode} open className="rounded-xl border border-border/70 bg-background/25">
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
                  {mode === "dark" ? "Dark palette" : "Light palette"} · {THEME_COLOR_KEYS.length} controls
                </summary>
                <div className="grid gap-2 border-t border-border/60 p-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  {THEME_COLOR_KEYS.map((key) => (
                    <label key={`${mode}-${key}`} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-card/70 p-2">
                      <input
                        type="color"
                        aria-label={`${mode} ${titleCase(key)}`}
                        value={colorToHex(draft.theme[mode][key])}
                        onChange={(event) => changeColor(mode, key, event.target.value)}
                        className="h-9 w-10 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-[11px] font-medium">{titleCase(key)}</span>
                        <span className="block truncate font-mono text-[9px] text-muted-foreground">{draft.theme[mode][key]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </details>
            ))}

            <div className="grid gap-4 rounded-xl border border-border/70 bg-background/25 p-4 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 text-sm font-semibold">Typography scale</h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(Object.keys(draft.theme.fontSize) as (keyof Theme["fontSize"])[]).map((size) => (
                    <label key={size} className="space-y-1 text-[10px] text-muted-foreground">
                      {size.toUpperCase()}
                      <select
                        value={draft.theme.fontSize[size]}
                        onChange={(event) => changeTheme((theme) => ({
                          ...theme,
                          fontSize: { ...theme.fontSize, [size]: event.target.value },
                        }))}
                        className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        {!FONT_SIZES.includes(draft.theme.fontSize[size]) && <option value={draft.theme.fontSize[size]}>{draft.theme.fontSize[size]}</option>}
                        {FONT_SIZES.map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-3 text-sm font-semibold">Motion &amp; shape</h3>
                <div className="grid grid-cols-2 gap-2">
                  {(["primaryDuration", "secondaryDuration"] as const).map((key) => (
                    <label key={key} className="space-y-1 text-[10px] text-muted-foreground">
                      {titleCase(key)}
                      <select
                        value={draft.theme.animations[key]}
                        onChange={(event) => changeTheme((theme) => ({
                          ...theme,
                          animations: { ...theme.animations, [key]: event.target.value },
                        }))}
                        className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                      >
                        {!DURATIONS.includes(draft.theme.animations[key]) && <option value={draft.theme.animations[key]}>{draft.theme.animations[key]}</option>}
                        {DURATIONS.map((value) => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </label>
                  ))}
                  <label className="space-y-1 text-[10px] text-muted-foreground">
                    Easing
                    <select
                      value={draft.theme.animations.easingFunction}
                      onChange={(event) => changeTheme((theme) => ({
                        ...theme,
                        animations: { ...theme.animations, easingFunction: event.target.value },
                      }))}
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      {!EASING_OPTIONS.includes(draft.theme.animations.easingFunction) && <option value={draft.theme.animations.easingFunction}>{draft.theme.animations.easingFunction}</option>}
                      {EASING_OPTIONS.map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-[10px] text-muted-foreground">
                    Corner radius
                    <select
                      value={draft.theme.borderRadius}
                      onChange={(event) => changeTheme((theme) => ({ ...theme, borderRadius: event.target.value }))}
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground"
                    >
                      {!RADII.includes(draft.theme.borderRadius) && <option value={draft.theme.borderRadius}>{draft.theme.borderRadius}</option>}
                      {RADII.map((value) => <option key={value} value={value}>{value}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            </div>
          </Card>

          <Card className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={() => void handleSaveDraft()} disabled={isSaving || !hasUnsavedChanges} className="gap-2">
                {isSaving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save draft
              </Button>
              <Button type="button" variant="default" onClick={() => void handlePublish()} disabled={isSaving || hasUnsavedChanges} className="gap-2">
                <Send className="h-4 w-4" /> Publish
              </Button>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Eye className="h-3.5 w-3.5" /> Preview is private until published
              </span>
            </div>
            {document.history.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select appearance revision to restore"
                  value={rollbackRevisionId}
                  onChange={(event) => setRollbackRevisionId(event.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs sm:min-w-48"
                >
                  <option value="">Choose a prior revision</option>
                  {document.history.map((revision) => (
                    <option key={revision.revisionId} value={revision.revisionId}>
                      {revision.appearance.theme.name} · {formatTime(revision.publishedAt)}
                    </option>
                  ))}
                </select>
                <Button type="button" variant="outline" onClick={() => void handleRollback()} disabled={isSaving || !rollbackRevisionId} className="gap-2">
                  <RotateCcw className="h-4 w-4" /> Roll back
                </Button>
              </div>
            )}
          </Card>
        </>
      ) : (
        <p role="status" className="rounded-xl border border-border/70 bg-card/70 p-5 text-sm text-muted-foreground">
          Appearance settings are unavailable. Check your administrator access and try again.
        </p>
      )}
    </div>
  )
}
