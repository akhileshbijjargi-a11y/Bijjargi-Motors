import axios from 'axios'

export const api = axios.create({ baseURL: '/api' })

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

export interface ApiError {
  code: string
  message: string
}

export class ApiRequestError extends Error {
  code: string
  status?: number
  constructor(code: string, message: string, status?: number) {
    super(message)
    this.code = code
    this.status = status
  }
}

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      if (!location.pathname.startsWith('/login')) {
        location.href = '/login'
      }
    }
    const apiError: ApiError | undefined = err.response?.data?.error
    return Promise.reject(
      new ApiRequestError(apiError?.code ?? 'UNKNOWN', apiError?.message ?? err.message, err.response?.status),
    )
  },
)

// Unwraps the { success, data, message } envelope every backend route uses.
export function unwrap<T>(promise: Promise<{ data: { data: T; message?: string } }>): Promise<T> {
  return promise.then((res) => res.data.data)
}
