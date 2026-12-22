import { useEffect, useRef, useState } from 'react'
import { ApiError, api, documentPath, errorMessage, keepalivePost } from '../api/client'
import type { DocumentLock, LockHolder, ProjectEvent } from '../api/types'

// Keep editing locks alive while a reviewer leaves the document open.
const heartbeatMs = 60_000

export function useDocumentLock(project: string, doc: string | null, userId: string, canEdit: boolean) {
  const [locks, setLocks] = useState<ReadonlyMap<string, LockHolder>>(new Map())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const locksRef = useRef(locks)
  const operations = useRef<Promise<void>>(Promise.resolve())
  const lastSync = useRef<AbortController | null>(null)
  const changes = useRef(new Map<string, LockHolder | null>())

  function update(id: string, holder: LockHolder | null) {
    const next = new Map(locksRef.current)
    if (holder) next.set(id, holder)
    else next.delete(id)
    if (lastSync.current) changes.current.set(id, holder)
    locksRef.current = next
    setLocks(next)
  }

  function enqueue(operation: () => Promise<void>) {
    const next = operations.current.then(operation)
    operations.current = next.catch(() => {})
    return next
  }

  async function sync() {
    lastSync.current?.abort()
    const controller = new AbortController()
    lastSync.current = controller
    changes.current.clear()
    try {
      const current = await api<DocumentLock[]>(project + '/locks', { signal: controller.signal })
      if (controller.signal.aborted) return
      const next = new Map<string, LockHolder>(current.map(lock => [lock.doc_id_external, lock]))
      for (const [id, holder] of changes.current) {
        if (holder) next.set(id, holder)
        else next.delete(id)
      }
      locksRef.current = next
      setLocks(next)
    } catch { /* Retain the last lock state while the connection recovers. */ }
    finally { if (lastSync.current === controller) lastSync.current = null }
  }

  function acceptEvent(event: ProjectEvent) {
    if (event.type === 'lock') update(event.doc_id_external, event)
    if (event.type === 'unlock') update(event.doc_id_external, null)
  }

  async function acquire(id: string) {
    const lock = await api<DocumentLock>(documentPath(project, id) + '/lock', { method: 'POST' })
    update(id, lock)
  }

  async function release(id: string) {
    await api(documentPath(project, id) + '/unlock', { method: 'POST' })
    update(id, null)
  }

  useEffect(() => () => lastSync.current?.abort(), [])

  useEffect(() => {
    setError('')
    if (!doc || !canEdit) return
    let active = true
    void enqueue(async () => {
      if (!active) return
      try { await acquire(doc) }
      catch (reason) {
        if (active) {
          if (reason instanceof ApiError && reason.status === 409) void sync()
          else setError(errorMessage(reason))
        }
      }
    })

    const heartbeat = window.setInterval(() => {
      void enqueue(async () => {
        if (active && locksRef.current.get(doc)?.locked_by === userId) {
          try { await acquire(doc) }
          catch { update(doc, null); void sync() }
        }
      })
    }, heartbeatMs)
    const unload = () => {
      if (locksRef.current.get(doc)?.locked_by === userId) keepalivePost(documentPath(project, doc) + '/unlock')
    }
    window.addEventListener('pagehide', unload)
    return () => {
      active = false
      window.clearInterval(heartbeat)
      window.removeEventListener('pagehide', unload)
      void enqueue(async () => {
        if (locksRef.current.get(doc)?.locked_by === userId) {
          try { await release(doc) } catch { /* The server will expire the lock. */ }
        }
      })
    }
  // Lock operations are scoped to this project and document for the life of the effect.
  }, [project, doc, canEdit, userId])

  async function changeLock(unlock: boolean) {
    if (!doc || !canEdit || busy) return
    setBusy(true)
    setError('')
    try { await enqueue(() => unlock ? release(doc) : acquire(doc)) }
    catch (reason) { setError(errorMessage(reason)); void sync() }
    finally { setBusy(false) }
  }

  // Wait for any in-flight acquisition before logging out or going to the dashboard.
  async function releaseCurrent() {
    if (!doc || !canEdit) return
    try {
      await enqueue(async () => {
        if (locksRef.current.get(doc)?.locked_by === userId) await release(doc)
      })
    } catch { /* The server will expire the lock. */ }
  }

  return { locks, error, busy, sync, acceptEvent, changeLock, releaseCurrent }
}
