import type { ProductOSApi } from '@shared/ipc'

declare global {
  interface Window {
    productOS: ProductOSApi
  }
}
