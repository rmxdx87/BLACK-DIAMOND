import { NextResponse } from "next/server"
import {
  AppearanceStoreError,
  getPublishedAppearance,
} from "@/lib/server/appearance-store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const appearance = await getPublishedAppearance()
    return NextResponse.json({ appearance }, {
      headers: { "Cache-Control": "no-store" },
    })
  } catch (error) {
    if (error instanceof AppearanceStoreError) {
      return NextResponse.json({ error: error.message }, {
        status: error.status,
        headers: { "Cache-Control": "no-store" },
      })
    }
    return NextResponse.json(
      { error: "Published appearance settings are temporarily unavailable." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    )
  }
}
