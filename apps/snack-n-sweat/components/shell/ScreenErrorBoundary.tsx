import { Component, type ReactNode } from 'react'
import { routeScreen } from '@/lib/errorReporting'
import CrashScreen from './CrashScreen'

type Props = {
  children: ReactNode
  /** Where the second button leads from this navigator: a tab switch, or back to the tabs. */
  onHome: () => void
  homeLabel?: string
  /** The navigator's route name for this screen. */
  routeName: string
}

type State = { error: Error | null }

// One per screen, attached through each navigator's `screenLayout`: a screen that throws while
// rendering is swapped for the crash screen in place, and the navigator above it, its history
// and the tab bar stay as they were, so back and the tabs still work.
export default class ScreenErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  reset = () => this.setState({ error: null })

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <CrashScreen
        error={error}
        screen={routeScreen(this.props.routeName)}
        onRetry={this.reset}
        homeLabel={this.props.homeLabel ?? 'Go to Today'}
        // No reset on leaving: a tab stays mounted, and drawing it again would throw and report
        // the same crash twice. It stays on this screen until Try again.
        onHome={this.props.onHome}
      />
    )
  }
}
