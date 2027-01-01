import { NextResponse } from 'next/server'

type MusicTrack = {
  id: string
  title: string
  artist: string
  category: 'bollywood' | 'bhojpuri' | 'punjabi'
  url: string
  duration: number | null
  coverImage?: string
}

const FALLBACK_LIBRARY_KEY = '__black_diamond_music_library__'
const AUDIO_LIBRARY = [
  {
    id: 'track-aurora',
    title: 'Aurora Drive',
    artist: 'Night Signal',
    category: 'bollywood',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
    duration: 214,
    coverImage: 'https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'track-sunset',
    title: 'Sunset Echo',
    artist: 'Metro Bloom',
    category: 'punjabi',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
    duration: 198,
    coverImage: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=800&q=80',
  },
  {
    id: 'track-midnight',
    title: 'Midnight Circuit',
    artist: 'Silver Echo',
    category: 'bhojpuri',
    url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
    duration: 232,
    coverImage: 'https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=800&q=80',
  },
] satisfies MusicTrack[]

function getFallbackLibrary(): MusicTrack[] {
  const globalScope = globalThis as typeof globalThis & {
    [FALLBACK_LIBRARY_KEY]?: MusicTrack[]
  }
  if (!Array.isArray(globalScope[FALLBACK_LIBRARY_KEY])) {
    globalScope[FALLBACK_LIBRARY_KEY] = [...AUDIO_LIBRARY]
  }
  return globalScope[FALLBACK_LIBRARY_KEY]
}

export async function GET() {
  const musicServerUrl = process.env.MUSIC_SERVER_URL
  if (!musicServerUrl) {
    return NextResponse.json(getFallbackLibrary())
  }

  try {
    const response = await fetch(`${musicServerUrl}/api/music/all`)
    if (!response.ok) {
      return NextResponse.json(
        { error: 'Configured audio library returned an error' },
        { status: 502 }
      )
    }
    const music = await response.json()
    if (!Array.isArray(music)) {
      return NextResponse.json(
        { error: 'Configured audio library returned an invalid response' },
        { status: 502 }
      )
    }
    return NextResponse.json(music)
  } catch (error) {
    console.error('[Music API] Error:', error)
    return NextResponse.json(
      { error: 'Failed to fetch music' },
      { status: 500 }
    )
  }
}

export async function POST() {
  return NextResponse.json(
    { error: 'This legacy music-management endpoint is no longer available.' },
    { status: 410 },
  )
}

export async function DELETE() {
  return NextResponse.json(
    { error: 'This legacy music-management endpoint is no longer available.' },
    { status: 410 },
  )
}
