import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AppError, reportAppError } from '../lib/errors';

interface Props {
  children: ReactNode;
}

interface State {
  err: AppError | null;
}

/** กัน render crash ไม่ให้หน้าขาว: แสดง SYS-009 + เลขอ้างอิงแทน และส่ง log (สเปก §3.6) */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { err: null };

  static getDerivedStateFromError(error: unknown): State {
    const message = error instanceof Error ? error.message : String(error);
    return { err: new AppError('SYS-009', { raw: { source: 'client', rawMessage: message }, scope: 'render', cause: error }) };
  }

  componentDidCatch(error: unknown, _info: ErrorInfo): void {
    const e = this.state.err ?? new AppError('SYS-009', { raw: { source: 'client' }, scope: 'render', cause: error });
    reportAppError(e);
  }

  render(): ReactNode {
    const e = this.state.err;
    if (!e) return this.props.children;
    return (
      <div className="content" role="alert" style={{ padding: 24, textAlign: 'center' }}>
        <p style={{ marginBottom: 8 }}>
          {e.userMessage} (SYS-009 · อ้างอิง {e.requestId})
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          รีเฟรชหน้า
        </button>
      </div>
    );
  }
}
