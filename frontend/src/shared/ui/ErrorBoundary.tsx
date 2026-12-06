import { Component, type ErrorInfo, type ReactNode } from 'react'

import { Button } from '@/shared/ui/button'

interface Props {
  label: string
  children: ReactNode
}

/** Contains a crash to one panel instead of blanking the whole workspace. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.label}]`, error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium">{this.props.label} hit an error</p>
        <p className="max-w-md text-[13px] leading-snug text-muted">{this.state.error.message}</p>
        <Button size="sm" variant="secondary" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </div>
    )
  }
}
