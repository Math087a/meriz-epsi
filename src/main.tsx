import { ToastProvider } from './components/ui/ToastProvider'
import { DesktopUpdates } from './components/DesktopUpdates'
import { Component, StrictMode } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { StartupUpdate } from './components/StartupUpdate'
import { updateBeforeStartup } from './lib/desktopUpdate'
import { createRoot } from 'react-dom/client'
/*
 * La feuille de React Flow reste au premier chargement, et c'est voulu.
 * Servie avec le chunk de l'éditeur, elle arrivait après index.css et
 * reprenait la main, à spécificité égale, sur la règle qui rend le focus
 * clavier visible dans le schéma. Trois kilos ne valent pas ce défaut.
 */
import '@xyflow/react/dist/style.css'
import './index.css'
import { App } from './App.tsx'
import { SessionProvider } from './components/SessionProvider.tsx'

const root = createRoot(document.getElementById('root')!)

class RootErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; errorText: string }
> {
  state = { hasError: false, errorText: '' }

  static getDerivedStateFromError(error: Error): { hasError: boolean; errorText: string } {
    return { hasError: true, errorText: error.message }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (import.meta.env.DEV) {
      this.setState({
        errorText: `${error.stack ?? error.message}\n\nComponent stack:${info.componentStack ?? ''}`,
      })
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas p-6 text-center text-ink">
          <h1 className="text-lg font-semibold">Une erreur d’affichage est survenue</h1>
          <p className="max-w-md text-sm text-ink-soft">
            Une mise à jour vient probablement d’être publiée. Recharge la page pour récupérer la dernière version (tes documents enregistrés sur l’appareil sont conservés).
          </p>
          {import.meta.env.DEV && this.state.errorText && (
            <pre className="max-w-2xl max-h-64 overflow-auto rounded border border-line-strong bg-surface p-3 text-left text-xs text-danger whitespace-pre-wrap">
              {this.state.errorText}
            </pre>
          )}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-control bg-accent px-4 py-2 text-sm font-medium text-on-accent"
          >
            Recharger l’application
          </button>
        </main>
      )
    }
    return this.props.children
  }
}

function renderApplication() {
  root.render(
    <StrictMode>
      <RootErrorBoundary>
        <SessionProvider>
          <ToastProvider><DesktopUpdates><App /></DesktopUpdates></ToastProvider>
        </SessionProvider>
      </RootErrorBoundary>
    </StrictMode>,
  )
}

if (isTauri()) {
  // Avant React StrictMode : un seul contrôle et une seule installation.
  void (async () => {
    try {
      const [{ check }, { relaunch }] = await Promise.all([
        import('@tauri-apps/plugin-updater'), import('@tauri-apps/plugin-process'),
      ])
      await updateBeforeStartup(
        { check: () => check({ timeout: 10_000 }), relaunch },
        (state) => root.render(<StartupUpdate state={state} />),
      )
    } catch {
      // Le démarrage reste possible si le système de mise à jour est indisponible.
    } finally {
      renderApplication()
    }
  })()
} else {
  renderApplication()
}
