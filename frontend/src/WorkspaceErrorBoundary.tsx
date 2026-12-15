import React from "react";

interface WorkspaceErrorBoundaryProps {
  children: React.ReactNode;
}

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class WorkspaceErrorBoundary extends React.Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  constructor(props: WorkspaceErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: unknown): WorkspaceErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error)
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error("[WorkspaceErrorBoundary] Uncaught render/chunk error:", error, info);
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: "" });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="h-full w-full flex items-center justify-center bg-slate-950 p-6 text-slate-100">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl space-y-4">
            <div className="text-sm font-extrabold text-rose-300">
              Arbetsytan kunde inte läsas in korrekt
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Ett oväntat fel uppstod (exempelvis vid laddning av en ny applikationsmodul efter driftsättning).
            </p>
            {this.state.errorMessage && (
              <pre className="rounded-lg bg-slate-950 border border-slate-800 p-2.5 text-[11px] font-mono text-rose-200 overflow-x-auto">
                {this.state.errorMessage}
              </pre>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors"
              >
                Försök igen
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors"
              >
                Ladda om sidan
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
