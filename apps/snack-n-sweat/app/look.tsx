import { Redirect } from 'expo-router'
import LookPreview from '@/components/preview/LookPreview'

// The ported component library on one screen (SNW-35). Dev builds only.
export default function Look() {
  if (!__DEV__) return <Redirect href="/" />
  return <LookPreview />
}
