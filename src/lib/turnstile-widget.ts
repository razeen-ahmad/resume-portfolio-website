// Turnstile's widget in the browser, for the pages that send something to be answered (/ask and /resume): one token a
// request, since each works only once. The Worker checks it (turnstile.ts).
interface Turnstile {
  render(el: string, opts: Record<string, unknown>): string;
  reset(id: string): void;
}
const w = window as unknown as { turnstile?: Turnstile; onTurnstileLoad?: () => void };

export interface TokenSource {
  /** The next token, waiting for the widget if it has none yet. */
  take(): Promise<string>;
  /** Asks for another, once one has been sent. */
  next(): void;
}

/** Loads the widget into `el` (a selector). Call once a page. `action` names the page in Turnstile's own figures. */
export function loadTurnstile(o: { el: string; siteKey: string; action: string; onError: () => void }): TokenSource {
  let token: string | null = null;
  let waiting: ((t: string) => void) | null = null;
  let widget: string | undefined;
  w.onTurnstileLoad = () => {
    widget = w.turnstile!.render(o.el, {
      sitekey: o.siteKey,
      action: o.action,
      appearance: 'interaction-only',
      callback: (t: string) => {
        if (!waiting) return void (token = t);
        const give = waiting;
        waiting = null;
        give(t);
      },
      'expired-callback': () => (token = null),
      'error-callback': o.onError,
    });
  };
  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=onTurnstileLoad';
  script.async = true;
  document.head.appendChild(script);
  return {
    take() {
      const t = token;
      token = null;
      return t ? Promise.resolve(t) : new Promise((resolve) => (waiting = resolve));
    },
    next() {
      if (widget) w.turnstile!.reset(widget);
    },
  };
}
