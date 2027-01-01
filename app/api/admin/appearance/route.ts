import { NextResponse } from "next/server"
import {
  AppearanceStoreError,
  getAppearanceDocument,
  updateAppearance,
} from "@/lib/server/appearance-store"
import { readPlatformJson, withPlatformAdmin } from "@/lib/server/platform-routes"

export const runtime = "nodejs"

export async function GET(request: Request) {
  return withPlatformAdmin(request, "manage_appearance", async () => {
    try {
      return NextResponse.json(await getAppearanceDocument(), {
        headers: { "Cache-Control": "no-store" },
      })
    } catch (error) {
      if (error instanceof AppearanceStoreError) {
        return NextResponse.json({ error: error.message }, { status: error.status })
      }
      throw error
    }
  })
}

export async function POST(request: Request) {
  return withPlatformAdmin(request, "manage_appearance", async () => {
    try {
      return NextResponse.json(await updateAppearance(await readPlatformJson(request)), {
        headers: { "Cache-Control": "no-store" },
      })
    } catch (error) {
      if (error instanceof AppearanceStoreError) {
        return NextResponse.json({ error: error.message }, { status: error.status })
      }
      throw error
    }
  })
}
