/**
 * Database & API Adapter
 * Uses localStorage in offline/local mode and routes to REST API when API_BASE_URL is configured.
 */
(function (root) {
  'use strict';

  const memoryFallback = {};
  const AUTH_TOKEN_KEY = 'aclc_library_auth_token';
  let memoryAuthToken = '';

  function getConfig() {
    return (root.ACLCLibrary && root.ACLCLibrary.config) || {
      apiBaseUrl: '',
      apiKey: '',
      apiTimeoutMs: 8000,
      authRequired: false,
      startCleanSlate: true,
      storageMode: 'local',
      storageKey: 'aclc_ormoc_library_state_v2',
      defaults: { loanPeriodDays: 14, overdueFineRate: 10, maxConcurrentLoans: 3, facultyLoanDays: 30 },
    };
  }

  function isRemoteMode() {
    const cfg = getConfig();
    return Boolean(cfg.apiBaseUrl) && cfg.storageMode === 'remote';
  }

  function isAuthRequired() {
    const cfg = getConfig();
    return Boolean(cfg.authRequired);
  }

  function isJwtExpired(token) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return false;
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const json = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('utf8');
      const payload = JSON.parse(json);
      return Number.isFinite(payload.exp) && payload.exp * 1000 <= Date.now();
    } catch (_) {
      return false;
    }
  }

  function getAuthToken() {
    let tok = '';
    try {
      if (typeof sessionStorage !== 'undefined') {
        tok = sessionStorage.getItem(AUTH_TOKEN_KEY) || '';
      }
      if (!tok && typeof localStorage !== 'undefined') {
        tok = localStorage.getItem(AUTH_TOKEN_KEY) || '';
      }
    } catch (_) {
      // Fallback to memory
    }
    if (!tok) tok = memoryAuthToken;
    if (tok && isJwtExpired(tok)) {
      clearAuthToken();
      return '';
    }
    return tok;
  }

  function setAuthToken(token) {
    const clean = String(token || '').trim();
    memoryAuthToken = clean;
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (clean) sessionStorage.setItem(AUTH_TOKEN_KEY, clean);
        else sessionStorage.removeItem(AUTH_TOKEN_KEY);
      }
      if (typeof localStorage !== 'undefined') {
        if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
        else localStorage.removeItem(AUTH_TOKEN_KEY);
      }
    } catch (_) {
      // Ignore
    }
  }

  function clearAuthToken() {
    setAuthToken('');
  }

  function readStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }
    } catch (_) {
      // Fallback to in-memory store if storage is restricted
    }
    return memoryFallback[key] ? JSON.parse(memoryFallback[key]) : null;
  }

  function writeStorage(key, value) {
    const serialized = JSON.stringify(value);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, serialized);
        return;
      }
    } catch (_) {
      // Fallback to in-memory store
    }
    memoryFallback[key] = serialized;
  }

  function clearStorage(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (_) {
      // Ignore
    }
    delete memoryFallback[key];
  }

  async function remoteRequest(path, options = {}) {
    const cfg = getConfig();
    const token = getAuthToken() || cfg.apiKey || '';
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    };
    const timeoutMs = Number(options.timeoutMs ?? cfg.apiTimeoutMs ?? 8000) || 8000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const response = await fetch(`${cfg.apiBaseUrl.replace(/\/$/, '')}${path}`, {
        ...options,
        headers,
        signal: options.signal || (controller ? controller.signal : undefined),
      });
      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }
      return response.status === 204 ? null : response.json();
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(`Request timed out after ${timeoutMs}ms`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function hydrateStateDefaults(saved, seedApi, cfg) {
    const base = seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {};
    if (!Array.isArray(saved.academicCalendar)) {
      saved.academicCalendar = base.academicCalendar || [];
    }
    if (!Number.isFinite(Number(saved.nextMemberSeq))) {
      saved.nextMemberSeq = base.nextMemberSeq || 1;
    }
    if (!Number.isFinite(Number(saved.nextReceiptSeq))) {
      saved.nextReceiptSeq = base.nextReceiptSeq || 1;
    }
    if (Array.isArray(saved.catalogTitles)) {
      saved.catalogTitles.forEach((b, i) => {
        if (!b.id || Number.isNaN(b.id) || String(b.id) === 'NaN') {
          b.id = `book-healed-${Date.now()}-${i}`;
        }
      });
    }
    if (Array.isArray(saved.memberList)) {
      saved.memberList.forEach((m, i) => {
        if (!m.id || Number.isNaN(m.id) || String(m.id) === 'NaN') {
          m.id = `mem-healed-${Date.now()}-${i}`;
        }
      });
    }
    return saved;
  }

  const pendingSyncMap = new Map();

  function isSupabaseConnected() {
    const cfg = getConfig();
    return Boolean(cfg.hasSupabaseAuth && cfg.hasSupabaseAuth() && getAuthToken());
  }

  async function supabaseRest(tablePath, options = {}) {
    const cfg = getConfig();
    if (!cfg.hasSupabaseAuth || !cfg.hasSupabaseAuth()) {
      return { ok: false, offline: true, status: 0, data: null };
    }
    const token = getAuthToken();
    if (!token) return { ok: false, offline: true, status: 0, data: null };
    const { headers: extraHeaders, ...restOptions } = options;
    const timeoutMs = Number(options.timeoutMs ?? cfg.apiTimeoutMs ?? 8000) || 8000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`${cfg.supabaseUrl.replace(/\/$/, '')}/rest/v1/${tablePath}`, {
        ...restOptions,
        headers: {
          'Content-Type': 'application/json',
          apikey: cfg.supabaseAnonKey,
          Authorization: `Bearer ${token}`,
          ...(extraHeaders || {}),
        },
        signal: options.signal || (controller ? controller.signal : undefined),
      });
      const data = res.status === 204 ? null : await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, offline: false, data };
    } catch (err) {
      return { ok: false, status: 0, offline: false, error: err && err.message ? err.message : 'Network error', data: null };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  let quickFlushTimer = null;

  function enqueueSync(table, key, row) {
    if (!table || !key || !row) return;
    pendingSyncMap.set(`${table}::${key}`, { table, key, row });
    if (isSupabaseConnected() && pendingSyncMap.size <= 20) {
      if (quickFlushTimer) clearTimeout(quickFlushTimer);
      quickFlushTimer = setTimeout(() => {
        quickFlushTimer = null;
        flushSyncQueue(500);
      }, 450);
    }
  }

  function getPendingSyncCount() {
    return pendingSyncMap.size;
  }

  async function flushSyncQueue(chunkSize = 500) {
    if (!isSupabaseConnected() || pendingSyncMap.size === 0) {
      return { ok: true, flushed: 0, pending: pendingSyncMap.size };
    }
    const entries = Array.from(pendingSyncMap.entries());
    const byTable = {};
    entries.forEach(([mapKey, item]) => {
      if (!byTable[item.table]) byTable[item.table] = [];
      byTable[item.table].push({ mapKey, row: item.row });
    });

    const conflictMap = {
      books: 'external_id',
      members: 'external_id',
      loans: 'external_id',
      reservations: 'external_id',
      calendar_events: 'title,date_range',
    };

    let flushed = 0;
    for (const [table, list] of Object.entries(byTable)) {
      const conflict = conflictMap[table] || 'external_id';
      for (let i = 0; i < list.length; i += chunkSize) {
        const slice = list.slice(i, i + chunkSize);
        const res = await supabaseRest(`${table}?on_conflict=${encodeURIComponent(conflict)}`, {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(slice.map((s) => s.row)),
        });
        if (res.ok) {
          slice.forEach((s) => {
            pendingSyncMap.delete(s.mapKey);
            flushed += 1;
          });
        }
      }
    }
    return { ok: pendingSyncMap.size === 0, flushed, pending: pendingSyncMap.size };
  }

  async function deleteFromSupabase(table, externalId) {
    if (!table || !externalId) return { ok: false };
    pendingSyncMap.delete(`${table}::${externalId}`);
    if (!isSupabaseConnected()) return { ok: false };
    return supabaseRest(`${table}?external_id=eq.${encodeURIComponent(String(externalId))}`, {
      method: 'DELETE',
    });
  }

  async function clearSupabaseAll() {
    pendingSyncMap.clear();
    if (!isSupabaseConnected()) return { ok: false };
    const tables = ['loans', 'reservations', 'books', 'members', 'calendar_events'];
    for (const t of tables) {
      await supabaseRest(`${t}?id=gt.0`, { method: 'DELETE' });
    }
    return { ok: true };
  }

  async function syncFromSupabase() {
    if (!isSupabaseConnected()) return false;
    const stateApi = root.ACLCLibrary && root.ACLCLibrary.state;
    if (!stateApi) return false;
    const tables = ['books', 'members', 'loans', 'reservations', 'calendar_events'];
    const results = await Promise.all(tables.map((t) => supabaseRest(`${t}?select=*`)));
    const s = stateApi.get();
    let changed = false;

    const [booksRes, membersRes, loansRes, resRes, calRes] = results;
    if (booksRes && booksRes.ok && Array.isArray(booksRes.data)) {
      s.catalogTitles = booksRes.data.map((r) => ({
        id: r.external_id || `supa-b-${r.id}`,
        title: r.title,
        author: r.author || '',
        isbn: r.isbn || '',
        category: r.category || 'General',
        copies: Number(r.copies || 1),
        available: Number(r.available ?? r.copies ?? 1),
        coverIndex: Number(r.cover_index || 1),
        coverUrl: r.cover_url || '',
        updatedAt: r.updated_at || new Date().toISOString(),
      }));
      changed = true;
    }
    if (membersRes && membersRes.ok && Array.isArray(membersRes.data)) {
      s.memberList = membersRes.data.map((r) => ({
        id: r.external_id || `supa-m-${r.id}`,
        studentId: r.student_id || '',
        name: r.name,
        dept: r.dept || 'BSIT',
        activeLoans: Number(r.active_loans || 0),
        status: r.status || 'Active',
        updatedAt: r.updated_at || new Date().toISOString(),
      }));
      changed = true;
    }
    if (loansRes && loansRes.ok && Array.isArray(loansRes.data)) {
      s.borrowedBooks = loansRes.data
        .filter((r) => !r.returned_at && r.status !== 'Returned')
        .map((r) => ({
          id: r.external_id || `supa-l-${r.id}`,
          receiptNo: r.receipt_no || `OR-${r.id}`,
          title: r.book_title,
          borrower: r.borrower_name,
          borrowed: r.borrowed_date,
          due: r.due_date,
          status: r.status || 'Borrowed',
          coverIndex: Number(r.cover_index || 1),
          coverUrl: r.cover_url || '',
          updatedAt: r.updated_at || new Date().toISOString(),
        }));
      changed = true;
    }
    if (resRes && resRes.ok && Array.isArray(resRes.data)) {
      s.reservations = resRes.data.map((r) => ({
        id: r.external_id || `supa-r-${r.id}`,
        title: r.book_title,
        requester: r.requester_name,
        dept: r.dept || 'BSIT',
        requestedDate: r.requested_date,
        status: r.status || 'Pending',
      }));
      changed = true;
    }
    if (calRes && calRes.ok && Array.isArray(calRes.data) && calRes.data.length > 0) {
      s.academicCalendar = calRes.data.map((r) => ({
        title: r.title,
        subtitle: r.subtitle || '',
        dateRange: r.date_range,
      }));
      changed = true;
    }

    if (changed) {
      s.kpis.totalBooks = s.catalogTitles.reduce((acc, b) => acc + Number(b.copies || 0), 0);
      s.kpis.availableCount = s.catalogTitles.reduce((acc, b) => acc + Number(b.available || 0), 0);
      s.kpis.registeredMembers = s.memberList.length;
      s.kpis.booksBorrowedCount = s.borrowedBooks.length;
      s.kpis.overdueCount = s.borrowedBooks.filter((l) => l.status === 'Overdue').length;
      s.kpis.reservedCount = s.reservations.length;
      stateApi.commit();
    }
    return changed;
  }

  const db = {
    isRemoteMode,
    isAuthRequired,
    isSupabaseConnected,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    supabaseRest,
    syncFromSupabase,
    enqueueSync,
    flushSyncQueue,
    getPendingSyncCount,
    loadState() {
      const cfg = getConfig();
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const saved = readStorage(cfg.storageKey);
      if (saved && saved.kpis && Array.isArray(saved.catalogTitles)) {
        return hydrateStateDefaults(saved, seedApi, cfg);
      }
      const initial = cfg.startCleanSlate
        ? (seedApi && seedApi.getEmptyData ? seedApi.getEmptyData(cfg.defaults) : {})
        : (seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {});
      writeStorage(cfg.storageKey, initial);
      return initial;
    },
    saveState(state) {
      const cfg = getConfig();
      writeStorage(cfg.storageKey, state);
    },
    resetState() {
      const cfg = getConfig();
      clearStorage(cfg.storageKey);
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const initial = seedApi && seedApi.getSeedData ? seedApi.getSeedData(cfg.defaults) : {};
      writeStorage(cfg.storageKey, initial);
      return initial;
    },
    wipeToCleanSlate() {
      const cfg = getConfig();
      clearStorage(cfg.storageKey);
      const seedApi = root.ACLCLibrary && root.ACLCLibrary.seed;
      const empty = seedApi && seedApi.getEmptyData ? seedApi.getEmptyData(cfg.defaults) : {};
      writeStorage(cfg.storageKey, empty);
      return empty;
    },
    clearSupabaseAll,
    deleteFromSupabase,
    remoteRequest,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.db = db;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = db;
  }
})(typeof window !== 'undefined' ? window : globalThis);
