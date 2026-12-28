// The token pair in the keychain. Snack n Sweat's own keys and its own app sandbox, so nothing
// here is visible to Save n Spend (design 2.1).
import * as SecureStore from 'expo-secure-store'
import type { TokenPair } from '@snack-n-sweat/types'

const ACCESS = 'snw.accessToken'
const REFRESH = 'snw.refreshToken'

export const getTokens = async (): Promise<TokenPair | null> => {
  const [accessToken, refreshToken] = await Promise.all([SecureStore.getItemAsync(ACCESS), SecureStore.getItemAsync(REFRESH)])
  return accessToken && refreshToken ? { accessToken, refreshToken } : null
}

export const setTokens = async (pair: TokenPair): Promise<void> => {
  await Promise.all([SecureStore.setItemAsync(ACCESS, pair.accessToken), SecureStore.setItemAsync(REFRESH, pair.refreshToken)])
}

export const clearTokens = async (): Promise<void> => {
  await Promise.all([SecureStore.deleteItemAsync(ACCESS), SecureStore.deleteItemAsync(REFRESH)])
}
