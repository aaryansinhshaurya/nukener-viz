import { useEffect, useEffectEvent, useState } from 'react'
import { api, refreshSession, websocketUrl } from '../api/client'
import type { ProjectEvent } from '../api/types'

// Delay reconnects so a restarting API does not get a tight retry loop.
const reconnectDelayMs = 3000

export function useProjectSocket(project: string | null, onEvent: (event: ProjectEvent) => void, onOpen: () => void) {
  const [connected, setConnected] = useState(false)
  const handleEvent = useEffectEvent(onEvent)
  const handleOpen = useEffectEvent(onOpen)

  useEffect(() => {
    if (!project) return
    let socket: WebSocket | undefined
    let retry: number | undefined
    let stopped = false
    let refreshed = false

    function connect() {
      if (stopped) return
      const url = websocketUrl(project + '/ws')
      if (!url) return
      const current = new WebSocket(url)
      socket = current
      let opened = false
      current.onopen = () => {
        if (stopped) return
        opened = true
        refreshed = false
        setConnected(true)
        handleOpen()
      }
      current.onmessage = message => {
        if (stopped) return
        let event: ProjectEvent
        try { event = JSON.parse(String(message.data)) as ProjectEvent }
        catch { return }
        if (event?.type) handleEvent(event)
      }
      current.onclose = async event => {
        if (stopped) return
        setConnected(false)
        if (event.code === 4403) return
        // A rejected handshake can reach the browser as 1006 instead of 4401.
        if (event.code === 4401 && !refreshed) {
          try {
            if (!await refreshSession()) return
            refreshed = true
          } catch { /* Retry the connection after a temporary API failure. */ }
        } else if (!opened && event.code === 1006 && !refreshed) {
          // The HTTP client can distinguish an expired token from a network outage.
          try { await api('/auth/me'); refreshed = true } catch { /* Retry when the API is reachable. */ }
        }
        if (stopped) return
        retry = window.setTimeout(connect, reconnectDelayMs)
      }
    }

    connect()
    return () => {
      stopped = true
      window.clearTimeout(retry)
      socket?.close()
    }
  }, [project])

  return connected && project !== null
}
