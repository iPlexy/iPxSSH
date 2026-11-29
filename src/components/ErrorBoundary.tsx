import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  label: string;
  onClose?: () => void;
}

// damit nicht gleich die ganze App mit allen Sessions abschmiert
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[${this.props.label}]`, error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="overlay-state">
        <div className="state-card">
          <h3>{this.props.label} ist abgestürzt</h3>
          <p>{error.message}</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn primary" onClick={() => this.setState({ error: null })}>
              Erneut versuchen
            </button>
            {this.props.onClose && (
              <button className="btn" onClick={this.props.onClose}>
                Schließen
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
