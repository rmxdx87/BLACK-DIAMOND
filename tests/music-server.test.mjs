import assert from "node:assert/strict"
import test from "node:test"
import { io } from "socket.io-client"
import { MusicServer } from "../server/music-server.ts"

function waitForServer(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Socket did not connect")), 3000)
    socket.on("connect", () => {
      clearTimeout(timer)
      resolve()
    })
    socket.on("connect_error", (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

test("music server serves its catalog without the removed password login flow", async () => {
  const server = new MusicServer(3311)
  server.start()

  const socket = io("http://localhost:3311", {
    transports: ["websocket"],
    timeout: 3000,
  })

  try {
    await waitForServer(socket)
    let authenticated = false
    socket.once("admin:authenticated", () => {
      authenticated = true
    })
    socket.emit("admin:auth", { adminId: "admin-1", password: "any-value" })
    socket.emit("player:play", { musicId: "track-aurora" })
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(authenticated, false)

    const stateResponse = await fetch("http://localhost:3311/api/player/state")
    assert.equal(stateResponse.status, 200)
    assert.equal((await stateResponse.json()).currentMusic, null)

    const response = await fetch("http://localhost:3311/api/music/all")
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.ok(Array.isArray(payload) && payload.length > 0)
    assert.equal(payload[0].title.length > 0, true)

    const mutationResponse = await fetch("http://localhost:3311/api/music", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Not saved" }),
    })
    assert.equal(mutationResponse.status, 404)
  } finally {
    socket.close()
    await new Promise((resolve) => server["httpServer"].close(resolve))
  }
})
