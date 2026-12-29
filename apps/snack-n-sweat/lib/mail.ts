// A mail to the data-request address. With no mail app to open it (the simulator, or an
// iPhone with Mail removed), a toast names the address instead of nothing happening.
// shortcut: no copy action, as the app has no clipboard module; add one with expo-clipboard.
import { Linking } from 'react-native'
import { DATA_REQUEST_EMAIL } from '@/lib/notice'
import { toast } from '@/store/toast'

export const mailUs = (subject: string, open: (url: string) => Promise<unknown> = (url) => Linking.openURL(url)): Promise<void> =>
  open(`mailto:${DATA_REQUEST_EMAIL}?subject=${encodeURIComponent(subject)}`).then(
    () => undefined,
    () => toast.error(`No mail app opened. Write to ${DATA_REQUEST_EMAIL}`),
  )
