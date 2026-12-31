import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  componentDidCatch(err: unknown) { console.error('Radha Study Hall crash', err); }
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center', background: '#0b3d2e', color: '#fff', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ fontSize: 22, fontWeight: 700 }}>Radha Study Hall</div>
        <p style={{ margin: 0, opacity: 0.85, maxWidth: 340 }}>Something went wrong while loading. Your data is safe — tap reload to open the latest version.</p>
        <button
          onClick={() => window.location.reload()}
          style={{ padding: '12px 28px', borderRadius: 999, border: 'none', background: '#f59e0b', color: '#1c1005', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}
        >
          Reload app
        </button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
