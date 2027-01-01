import express from 'express'
import type { Express } from 'express'
import { createServer } from 'http'
import { Server } from 'socket.io'
import type { Socket } from 'socket.io'
import cors from 'cors'

interface Music {
  id: string
  title: string
  artist: string
  category: 'bollywood' | 'bhojpuri' | 'punjabi'
  url: string
  duration: number
  coverImage?: string
}

interface PlayerState {
  currentMusic: Music | null
  isPlaying: boolean
  currentTime: number
  volume: number
  queue: Music[]
  timestamp: number
}

const defaultMusicDatabase: Music[] = [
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
]

const musicDatabase: Music[] = [...defaultMusicDatabase]

// Global player state
let globalPlayerState: PlayerState = {
  currentMusic: null,
  isPlaying: false,
  currentTime: 0,
  volume: 100,
  queue: [],
  timestamp: Date.now(),
}

export class MusicServer {
  private app: Express
  private httpServer: ReturnType<typeof createServer>
  private io: Server
  private port: number

  constructor(port: number = 3001) {
    this.port = port
    this.app = express()
    this.httpServer = createServer(this.app)
    this.io = new Server(this.httpServer, {
      cors: {
        origin: '*',
        methods: ['GET', 'POST'],
      },
    })

    this.setupMiddleware()
    this.setupRoutes()
    this.setupSockets()
  }

  private setupMiddleware() {
    this.app.use(cors())
    this.app.use(express.json())
  }

  private setupRoutes() {
    // Get current player state
    this.app.get('/api/player/state', (req, res) => {
      res.json({
        ...globalPlayerState,
        serverTime: Date.now(),
      })
    })

    // Get music by category
    this.app.get('/api/music/category/:category', (req, res) => {
      const { category } = req.params
      const filtered = musicDatabase.filter(m => m.category === category)
      res.json(filtered)
    })

    // Get all music
    this.app.get('/api/music/all', (req, res) => {
      res.json(musicDatabase)
    })

    // Health check
    this.app.get('/api/health', (req, res) => {
      res.json({
        status: 'ok',
        currentlyPlaying: globalPlayerState.currentMusic?.title || 'None',
        connectedClients: this.io.engine.clientsCount,
      })
    })
  }

  private setupSockets() {
    this.io.on('connection', (socket: Socket) => {
      console.log(`[MusicServer] Client connected: ${socket.id}`)

      // Send current state to new client
      socket.emit('player:state', {
        ...globalPlayerState,
        serverTime: Date.now(),
      })

      // Disconnect
      socket.on('disconnect', () => {
        console.log(`[MusicServer] Client disconnected: ${socket.id}`)
      })
    })
  }

  public start() {
    this.httpServer.listen(this.port, () => {
      console.log(`[MusicServer] Running on port ${this.port}`)
    })
  }

  public getIO() {
    return this.io
  }

  public getPlayerState() {
    return globalPlayerState
  }

  public setPlayerState(state: Partial<PlayerState>) {
    globalPlayerState = { ...globalPlayerState, ...state }
  }
}

// Export for API routes
export { musicDatabase, globalPlayerState }
export type { Music, PlayerState }
