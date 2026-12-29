// Secure, on-device storage for the JWT access token and the refresh token (gaps row 249).
// expo-secure-store keeps them in the iOS Keychain / Android Keystore — never in
// AsyncStorage (plaintext) and never in JS memory alone (lost on reload).
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'sns.accessToken';
const REFRESH_KEY = 'sns.refreshToken';

// All async — SecureStore has no synchronous API.
export const getToken = (): Promise<string | null> => SecureStore.getItemAsync(TOKEN_KEY);
export const setToken = (token: string): Promise<void> => SecureStore.setItemAsync(TOKEN_KEY, token);
export const clearToken = (): Promise<void> => SecureStore.deleteItemAsync(TOKEN_KEY);

/** Null for a 7-day sign-in made by 2.9.0 or earlier, which has none. */
export const getRefreshToken = (): Promise<string | null> => SecureStore.getItemAsync(REFRESH_KEY);
export const setRefreshToken = (token: string): Promise<void> => SecureStore.setItemAsync(REFRESH_KEY, token);
export const clearRefreshToken = (): Promise<void> => SecureStore.deleteItemAsync(REFRESH_KEY);
