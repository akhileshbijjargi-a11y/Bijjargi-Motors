export interface AuthUser {
  id: string
  email: string
  name: string
  roleId: string
  roleName: string
  dealershipId: string | null
  permissions: string[]
}

export interface Paginated<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}
