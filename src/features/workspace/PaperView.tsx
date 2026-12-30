import { Component, lazy, Suspense, type ComponentProps } from 'react'

const loadContent = () =>
  lazy(() => import('./PaperContent').then(({ PaperContent }) => ({ default: PaperContent })))
const Content = loadContent()

// Each PDF pane has its own boundary. A failed render must leave the other
// pane, navigation and the workspace save lifecycle mounted.
export class PaperView extends Component<ComponentProps<typeof Content>> {
  state = { failed: false, View: Content }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    const { failed, View } = this.state
    if (failed)
      return (
        <div className="empty" role="alert">
          暂时无法显示这篇文献。
          <button
            type="button"
            className="btn"
            onClick={() => this.setState({ failed: false, View: loadContent() })}
          >
            重新打开文献
          </button>
        </div>
      )
    return (
      <Suspense
        fallback={
          <div className="empty" role="status">
            正在打开文献…
          </div>
        }
      >
        <View {...this.props} />
      </Suspense>
    )
  }
}
