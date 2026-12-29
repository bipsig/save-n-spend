// Where the API lives. Pure constants, so the stores can read them without importing the client.
import Constants from 'expo-constants'

/** The standalone snw-api server's dev port (design 12.1). */
const DEV_PORT = 7020

// An explicit URL wins (.env.production, or a dev run against another port); otherwise the
// host Metro serves from, as Save n Spend does.
export const resolveBaseUrl = (fromEnv: string | undefined, hostUri: string | undefined): string => {
  if (fromEnv) return fromEnv.replace(/\/+$/, '')
  const host = hostUri?.split(':')[0] || 'localhost'
  return `http://${host}:${DEV_PORT}/snw/api/v1`
}

/** The installed version and build, sent with every request and shown on the crash screen. */
export const APP_VERSION = Constants.expoConfig?.version ?? 'unknown'
export const APP_BUILD = Constants.expoConfig?.ios?.buildNumber ?? null
export const versionLabel = (version: string, build: string | null): string => (build ? `${version} (${build})` : version)

export const BASE_URL = resolveBaseUrl(process.env.EXPO_PUBLIC_API_URL, Constants.expoConfig?.hostUri)

/** Liveness, outside the envelope: `/snw/health`. The wake gate and the offline recheck use it. */
export const HEALTH_URL = `${BASE_URL.replace(/\/api\/v1$/, '')}/health`
