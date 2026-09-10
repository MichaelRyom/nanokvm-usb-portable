// Lifeline to the portable backend. The frontend keeps a websocket open on
// /api/lifecycle; the backend exits — taking its browser child with it — once
// the last GUI window has been gone for a grace period. Together they make
// the GUI and the background process follow each other up and down.
//
// The socket reconnects on close, so a page reload or a host suspend/resume
// does not count as "GUI closed". Liveness probing is done with protocol-level
// pings from the server side, which browsers answer automatically even from
// hidden windows (JS timers would be throttled there).

const RECONNECT_DELAY_MS = 3000;

export function startLifecycleLink(): void {
  // The vite dev server has no backend lifecycle endpoint; skip so dev
  // consoles stay quiet.
  if (import.meta.env.DEV) return;

  const connect = () => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(`ws://${window.location.host}/api/lifecycle`);
    } catch {
      window.setTimeout(connect, RECONNECT_DELAY_MS);
      return;
    }
    // onclose fires for failed connects and abnormal closures too, so it is
    // the single reconnect path.
    ws.onclose = () => {
      window.setTimeout(connect, RECONNECT_DELAY_MS);
    };
  };

  connect();
}
