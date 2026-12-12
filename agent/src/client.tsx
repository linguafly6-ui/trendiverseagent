import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { AuthGate } from "./gate";
import App from "./app";
import { enhanceAudioLinks } from "./audio-enhancer";
import "./styles.css";
import "./brand.css";

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="brand-gate">
          <div className="brand-card">
            <h1 style={{ margin: 0, fontSize: 18 }}>Algo se rompio</h1>
            <p style={{ margin: 0, fontSize: 13, color: "var(--brand-muted)" }}>
              La interfaz fallo. El detalle esta abajo.
            </p>
            <pre
              style={{
                margin: 0,
                padding: 12,
                borderRadius: 10,
                background: "var(--brand-surface-2)",
                fontSize: 11,
                overflow: "auto",
                maxHeight: 200,
              }}
            >
              {this.state.error.message}
            </pre>
            <button className="brand-button" onClick={() => location.reload()}>
              Recargar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const root = createRoot(document.getElementById("root")!);
root.render(
  <ErrorBoundary>
    <AuthGate>
      <App />
    </AuthGate>
  </ErrorBoundary>
);

enhanceAudioLinks();
