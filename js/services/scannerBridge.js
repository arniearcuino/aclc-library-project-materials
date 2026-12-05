/**
 * Wireless Scanner Bridge
 * Connects desktop UI to mobile scanner.html via SSE (/api/scan/stream) + BroadcastChannel/localStorage fallback.
 */
(function (root) {
  'use strict';

  const CHANNEL_NAME = 'aclc_library_scanner';
  const STORAGE_EVENT_KEY = 'aclc_library_scan_event';

  let eventSource = null;
  let channel = null;
  let lastSeq = 0;
  let lastLocalKey = '';
  let lastLocalAt = 0;
  let onScanCallback = null;
  let onStatusCallback = null;

  function getBridgeBase() {
    const cfgUrl = root.ACLCLibrary?.config?.scannerBridgeUrl || '';
    if (cfgUrl) return cfgUrl.replace(/\/$/, '');
    if (typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
      return window.location.origin;
    }
    return '';
  }

  function getScannerPageUrl() {
    const base = getBridgeBase();
    if (base) return `${base}/scan`;
    if (typeof window !== 'undefined') {
      return new URL('./scanner.html', window.location.href).href;
    }
    return './scanner.html';
  }

  function emitStatus(status) {
    if (typeof onStatusCallback === 'function') onStatusCallback(status);
  }

  function handleIncoming(ev, fromServer = false) {
    if (!ev || !ev.code) return;
    if (fromServer && typeof ev.seq === 'number') {
      if (ev.seq <= lastSeq) return;
      lastSeq = ev.seq;
    }
    const key = `${ev.code}|${ev.target || 'auto'}`;
    const now = Date.now();
    if (key === lastLocalKey && now - lastLocalAt < 1200) {
      return;
    }
    lastLocalKey = key;
    lastLocalAt = now;
    if (typeof onScanCallback === 'function') {
      onScanCallback(ev);
    }
  }

  function isBackendBridgeAvailable() {
    const cfgUrl = root.ACLCLibrary?.config?.scannerBridgeUrl || '';
    if (cfgUrl) return true;
    if (typeof document !== 'undefined' && /(?:^|;\s*)aclc_bridge=1(?:;|$)/.test(document.cookie || '')) {
      return true;
    }
    return false;
  }

  function getAuthToken() {
    const db = root.ACLCLibrary && root.ACLCLibrary.db;
    if (db && typeof db.getAuthToken === 'function') return db.getAuthToken() || '';
    try {
      return sessionStorage.getItem('aclc_library_auth_token') || localStorage.getItem('aclc_library_auth_token') || '';
    } catch (_) {
      return '';
    }
  }

  function disconnect() {
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
      eventSource = null;
    }
  }

  function connect({ onScan, onStatus } = {}) {
    onScanCallback = onScan;
    onStatusCallback = onStatus;
    disconnect();

    if (!channel && typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(CHANNEL_NAME);
        channel.onmessage = (e) => handleIncoming(e.data, false);
      } catch (_) {
        // Ignore in restricted contexts
      }
    }

    if (typeof window !== 'undefined' && !window.__aclcScannerStorageBound) {
      window.__aclcScannerStorageBound = true;
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_EVENT_KEY && e.newValue) {
          try {
            handleIncoming(JSON.parse(e.newValue), false);
          } catch (_) {
            // Ignore malformed payload
          }
        }
      });
    }

    const base = getBridgeBase();
    if (base && isBackendBridgeAvailable() && typeof EventSource !== 'undefined') {
      try {
        const tok = getAuthToken();
        const tokParam = tok ? `&token=${encodeURIComponent(tok)}` : '';
        eventSource = new EventSource(`${base}/api/scan/stream?since=${lastSeq}${tokParam}`);
        eventSource.addEventListener('open', () => emitStatus('Connected'));
        eventSource.addEventListener('scan', (e) => {
          try {
            handleIncoming(JSON.parse(e.data), true);
          } catch (_) {
            // Ignore malformed event
          }
        });
        eventSource.addEventListener('error', () => emitStatus('Local Mode'));
      } catch (_) {
        emitStatus('Local Mode');
      }
    } else {
      emitStatus('Local Mode');
    }
  }

  async function simulateScan(code, target = 'auto') {
    const clean = String(code || '').trim();
    if (!clean) return { ok: false, error: 'Enter a barcode or ID to simulate.' };

    const base = getBridgeBase();
    if (base && isBackendBridgeAvailable() && typeof fetch === 'function') {
      try {
        const tok = getAuthToken();
        const headers = { 'Content-Type': 'application/json' };
        if (tok) headers.Authorization = `Bearer ${tok}`;
        const res = await fetch(`${base}/api/scan/push`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ code: clean, target, source: 'desktop-sim' }),
        });
        if (res.ok) {
          const data = await res.json();
          handleIncoming(data.event, true);
          return { ok: true, event: data.event };
        }
      } catch (_) {
        // Fallback to local dispatch
      }
    }

    const localEv = { localId: Date.now(), code: clean, target, source: 'desktop-sim' };
    handleIncoming(localEv, false);
    return { ok: true, event: localEv };
  }

  const bridge = {
    connect,
    disconnect,
    simulateScan,
    getScannerPageUrl,
    getBridgeBase,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.scannerBridge = bridge;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = bridge;
  }
})(typeof window !== 'undefined' ? window : globalThis);
