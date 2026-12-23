import axios from 'axios'

export const api = axios.create({
  baseURL: (import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:5000' : '')).replace(/\/+$/, '') + '/api',
  timeout: 8000
})

export function errorMessage(error) {
  if (error.response?.status === 503) return 'Feed temporarily unavailable.'
  if (import.meta.env.DEV && error.code === 'ERR_NETWORK') {
    return 'Cannot reach the API at ' + api.defaults.baseURL + '. Check that Express is running.'
  }
  if ([401, 403].includes(error.response?.status)) return 'This feed requires account access.'
  if (error.code === 'ECONNABORTED') return 'The request timed out.'
  if (error.response?.status === 429) return 'Too many requests. Please try again shortly.'
  return 'Unable to reach the feed. Please try again.'
}
