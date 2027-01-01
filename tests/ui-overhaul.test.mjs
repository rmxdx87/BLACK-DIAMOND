import assert from "node:assert/strict"
import test from "node:test"
import { readFile } from "node:fs/promises"
import { AVAILABLE_THEMES, THEME_MAP } from "../lib/themes.ts"

test("overhaul exposes at least 100 independently named themes", () => {
  assert.ok(AVAILABLE_THEMES.length >= 100)
  assert.equal(THEME_MAP.size, undefined)
  assert.equal(new Set(AVAILABLE_THEMES.map((theme) => theme.id)).size, AVAILABLE_THEMES.length)
})

test("overhaul CSS contains 50+ motion utilities and 70+ effect utilities", async () => {
  const css = await readFile(new URL("../app/ui-overhaul.css", import.meta.url), "utf8")
  const keyframes = [...css.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)].map((match) => match[1])
  const effects = [...css.matchAll(/^\.(rgb-[a-z0-9-]+)\b/gm)].map((match) => match[1])

  assert.ok(keyframes.length >= 50, `found ${keyframes.length} keyframe animations`)
  assert.ok(effects.length >= 70, `found ${effects.length} RGB/effect utilities`)
})
