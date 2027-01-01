'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import { io } from 'socket.io-client'

export interface Music {
  id: string
  title: string
  artist: string
  category: 'bollywood' | 'bhojpuri' | 'punjabi'
  url: string
  duration: number
  coverImage?: string
}

export interface PlayerState {
  currentMusic: Music | null
  isPlaying: boolean
  currentTime: number
  volume: number
  queue: Music[]
}

export function useMusicPlayer(serverUrl: string = 'http://localhost:3001') {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [playerState, setPlayerState] = useState<PlayerState>({
    currentMusic: null,
    isPlaying: false,
    currentTime: 0,
    volume: 100,
    queue: [],
  })
  const [isConnected, setIsConnected] = useState(false)

  // Initialize socket connection
  useEffect(() => {
    const socket = io(serverUrl, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity,
    })

    socket.on('connect', () => {
      console.log('[MusicPlayer] Connected to server')
      setIsConnected(true)
    })

    socket.on('disconnect', () => {
      console.log('[MusicPlayer] Disconnected from server')
      setIsConnected(false)
    })

    socket.on('player:state', (state: PlayerState & { serverTime: number }) => {
      setPlayerState({
        currentMusic: state.currentMusic,
        isPlaying: state.isPlaying,
        currentTime: state.currentTime,
        volume: state.volume,
        queue: state.queue,
      })

      // Sync audio element
      if (audioRef.current && state.currentMusic) {
        if (state.isPlaying && audioRef.current.paused) {
          audioRef.current.play().catch(e => console.error('[MusicPlayer] Play error:', e))
        } else if (!state.isPlaying && !audioRef.current.paused) {
          audioRef.current.pause()
        }
        audioRef.current.currentTime = state.currentTime
        audioRef.current.volume = state.volume / 100
      }
    })

    return () => {
      socket.disconnect()
    }
  }, [serverUrl])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio) return

    const handleTimeUpdate = () => {
      setPlayerState(prev => ({
        ...prev,
        currentTime: audio.currentTime,
      }))
    }

    audio.addEventListener('timeupdate', handleTimeUpdate)

    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate)
    }
  }, [])

  const setVolume = useCallback((volume: number) => {
    const normalizedVolume = Math.max(0, Math.min(100, volume))
    setPlayerState(prev => ({ ...prev, volume: normalizedVolume }))
    if (audioRef.current) audioRef.current.volume = normalizedVolume / 100
  }, [])

  return {
    playerState,
    audioRef,
    isConnected,
    setVolume,
  }
}
