import type { Tokens } from './types'

export const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '')
const refreshKey = 'ner_refresh_token'

let accessToken: string | null = null
let refreshToken = localStorage.getItem(refreshKey)
let sessionGeneration = 0
let accessGeneration = 0
let refreshing: Promise<boolean> | null = null
const sessionEndListeners = new Set<() => void>()

export function onSessionEnd(listener: () => void) {
  sessionEndListeners.add(listener)
  return () => { sessionEndListeners.delete(listener) }
}

function storeTokens(tokens: Tokens) {
  if (typeof tokens?.access_token !== 'string' || !tokens.access_token ||
      typeof tokens.refresh_token !== 'string' || !tokens.refresh_token) {
    throw new Error('The API returned an invalid session response.')
  }
  accessToken = tokens.access_token
  refreshToken = tokens.refresh_token
  accessGeneration++
  localStorage.setItem(refreshKey, refreshToken)
}

export function startSession(tokens: Tokens) {
  sessionGeneration++
  refreshing = null
  storeTokens(tokens)
}

export function endSession() {
  sessionGeneration++
  refreshing = null
  accessToken = refreshToken = null
  localStorage.removeItem(refreshKey)
  for (const listener of sessionEndListeners) listener()
}

export function hasSavedSession() {
  return refreshToken !== null
}

export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing
  if (!refreshToken) return Promise.resolve(false)
  const generation = sessionGeneration
  refreshing = api<Tokens>('/auth/refresh', {
    method: 'POST', body: { refresh_token: refreshToken }, auth: false,
  }).then(tokens => {
    if (generation !== sessionGeneration) return false
    storeTokens(tokens)
    return true
  }).catch(error => {
    if (generation !== sessionGeneration) return false
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      endSession()
      return false
    }
    throw error
  }).finally(() => {
    if (generation === sessionGeneration) refreshing = null
  })
  return refreshing
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error)

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: object
  auth?: boolean
  signal?: AbortSignal
}

async function request(path: string, { method = 'GET', body, auth = true, signal }: RequestOptions = {}) {
  const generation = sessionGeneration
  const form = body instanceof FormData
  const send = (token: string | null) => fetch(apiBaseUrl + path, {
    method, signal,
    headers: {
      ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: form ? body : JSON.stringify(body),
  })
  const initialAccess = accessGeneration
  let response = await send(accessToken)
  if (auth && response.status === 401 && generation === sessionGeneration && !signal?.aborted) {
    const renewed = Boolean(accessToken && accessGeneration !== initialAccess) || await refreshSession()
    if (renewed && generation === sessionGeneration && !signal?.aborted) response = await send(accessToken)
  }

  if (auth && generation !== sessionGeneration && response.ok) {
    throw new DOMException('The session changed during this request', 'AbortError')
  }
  if (!response.ok) {
    const payload = await readBody(response)
    const detail = payload && typeof payload === 'object' && 'detail' in payload ? payload.detail : undefined
    const errors = detail && typeof detail === 'object' && 'errors' in detail ? detail.errors : undefined
    const message = (Array.isArray(errors) && errors.join('; ')) || detail || response.statusText
    throw new ApiError(response.status, typeof message === 'string' ? message : JSON.stringify(message))
  }
  return response
}

async function readBody(response: Response): Promise<unknown> {
  const value = await response.text()
  if (!value) return null
  try { return JSON.parse(value) as unknown }
  catch { return value }
}

export async function api<T = void>(path: string, options?: RequestOptions): Promise<T> {
  return await readBody(await request(path, options)) as T
}

export async function download(path: string, filename?: string) {
  const response = await request(path)
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const encodedName = /filename\*=UTF-8''([^;\s]+)/i.exec(disposition)?.[1]
  const plainName = /filename="([^"]+)"/i.exec(disposition)?.[1]
  const outputName = filename ?? (encodedName ? decodeURIComponent(encodedName) : plainName)
  const url = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = outputName ?? 'download'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const projectPath = (id: string) => '/projects/' + encodeURIComponent(id)
export const documentPath = (project: string, doc: string) => project + '/documents/' + encodeURIComponent(doc)

export function websocketUrl(path: string) {
  if (!accessToken) return null
  const url = new URL(apiBaseUrl + path)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('token', accessToken)
  return url
}

export function keepalivePost(path: string) {
  if (accessToken) {
    void fetch(apiBaseUrl + path, {
      method: 'POST', headers: { Authorization: 'Bearer ' + accessToken }, keepalive: true,
    }).catch(() => {})
  }
}
