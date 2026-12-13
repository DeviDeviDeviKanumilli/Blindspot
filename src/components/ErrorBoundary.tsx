import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Aquifer workspace error:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          maxWidth: 520,
          margin: "12vh auto",
          padding: 24,
          background: "#fff",
          border: "1px solid #d5dade",
          borderRadius: 10,
          fontFamily: "Manrope, -apple-system, sans-serif",
          color: "#161615",
        }}
      >
        <p
          style={{
            margin: "0 0 6px",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "#505960",
          }}
        >
          Aquifer recovery
        </p>
        <h1 style={{ margin: "0 0 10px", fontSize: 22, letterSpacing: "-0.02em" }}>
          This view encountered an unexpected error.
        </h1>
        <p style={{ margin: "0 0 16px", fontSize: 14, color: "#505960", lineHeight: 1.5 }}>
          Your saved browser records remain stored locally in IndexedDB. Return to the
          map or reload the workspace to continue.
        </p>
        <pre
          style={{
            margin: "0 0 16px",
            padding: 10,
            background: "#f4f6f8",
            borderRadius: 6,
            fontSize: 12,
            overflow: "auto",
            color: "#3b4046",
          }}
        >
          {this.state.error.message}
        </pre>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.hash = "#map";
            }}
            style={{
              padding: "9px 16px",
              borderRadius: 999,
              border: "1px solid #183e36",
              background: "#183e36",
              color: "#fff",
              fontWeight: 650,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Return to map
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "9px 16px",
              borderRadius: 999,
              border: "1px solid #cfd5db",
              background: "#fff",
              color: "#161615",
              fontWeight: 650,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Reload workspace
          </button>
        </div>
      </div>
    );
  }
}
