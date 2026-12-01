import { axiosInstance } from './axios'

const fallbackIceServers = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
]

let iceServers = fallbackIceServers
let expiresAt = 0
let refreshRequest = null
let turnFallbackNoticeShown = false

export const getCachedIceServers = () => iceServers

export const prefetchIceServers = () => {
  if (expiresAt > Date.now() + 60_000) return Promise.resolve(iceServers)
  if (refreshRequest) return refreshRequest

  refreshRequest = axiosInstance.get('/calls/ice-servers')
    .then(({ data }) => {
      if (!Array.isArray(data?.iceServers) || data.iceServers.length === 0) {
        throw new Error('The server returned no ICE servers')
      }

      iceServers = data.iceServers.filter((server) => (
        server &&
        (typeof server.urls === 'string' || Array.isArray(server.urls)) &&
        (!Array.isArray(server.urls) || server.urls.length > 0)
      ))
      if (iceServers.length === 0) {
        throw new Error('The server returned invalid ICE server configuration')
      }

      expiresAt = Number.isFinite(data.expiresAt)
        ? data.expiresAt
        : Date.now() + 5 * 60_000
      if (data.turnConfigured === false && !turnFallbackNoticeShown) {
        console.warn('TURN is not configured; calls may not connect through restrictive networks.')
        turnFallbackNoticeShown = true
      }
      return iceServers
    })
    .finally(() => {
      refreshRequest = null
    })

  return refreshRequest
}
