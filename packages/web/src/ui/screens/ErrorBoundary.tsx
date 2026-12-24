import { Component, type ReactNode } from 'react';

/** The error's words on the screen are cut at this length (FR-16). */
export const ERROR_TEXT_LIMIT = 500;

const errorText = (error: unknown): string => {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : String(error);
  return text.slice(0, ERROR_TEXT_LIMIT);
};

interface Props {
  children: ReactNode;
  /** "다시 읽기": read the opened folder again (P-41). */
  onReread: () => void;
}

interface State {
  error: { text: string } | null;
}

/**
 * The whole screen's error boundary (FR-16, P-41): an unforeseen error while
 * drawing shows "화면을 그리다 오류가 났습니다" and "다시 읽기", which clears the
 * boundary and reads the folder again.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: { text: errorText(error) } };
  }

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div className="state-screen" data-testid="screen-error" role="alert">
        <div className="card state-card">
          {/* The title alone is the screen title; the error's own words
              (up to 500 characters) are body text under it. */}
          <p className="state-error">
            <span className="state-title">화면을 그리다 오류가 났습니다:</span>{' '}
            <span className="state-error-text">{error.text}</span>
          </p>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReread();
            }}
          >
            다시 읽기
          </button>
        </div>
      </div>
    );
  }
}
