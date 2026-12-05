/**
 * Centralized Reactive Application State
 */
(function (root) {
  'use strict';

  let state = null;
  let uiState = {
    activeView: 'Dashboard',
    showOverdueOnly: false,
    searchQuery: '',
    circulationFilter: 'All',
    booksQuery: '',
    membersQuery: '',
    membersDept: 'All',
    selectedLoanIdx: null,
    editingBookId: null,
    editingMemberId: null,
    deletingTarget: null, // { type: 'book'|'member'|'loan'|'reservation', id: string, label: string }
    reportsPeriod: 'thisMonth',
  };

  const listeners = new Set();

  function getDb() {
    return root.ACLCLibrary && root.ACLCLibrary.db;
  }

  function init() {
    const db = getDb();
    state = db ? db.loadState() : {};
    return state;
  }

  function get() {
    if (!state) init();
    return state;
  }

  function getUi() {
    return uiState;
  }

  function setUi(patch) {
    Object.assign(uiState, patch);
  }

  function commit() {
    const db = getDb();
    if (db && state) {
      db.saveState(state);
    }
    listeners.forEach((fn) => {
      try {
        fn(state, uiState);
      } catch (_) {
        // Keep listener loop resilient
      }
    });
  }

  function reset() {
    const db = getDb();
    state = db ? db.resetState() : {};
    uiState.showOverdueOnly = false;
    uiState.searchQuery = '';
    uiState.selectedLoanIdx = null;
    commit();
    return state;
  }

  function wipeClean() {
    const db = getDb();
    state = db && db.wipeToCleanSlate ? db.wipeToCleanSlate() : {};
    uiState.showOverdueOnly = false;
    uiState.searchQuery = '';
    uiState.selectedLoanIdx = null;
    commit();
    return state;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.state = { init, get, getUi, setUi, commit, reset, wipeClean, subscribe };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.ACLCLibrary.state;
  }
})(typeof window !== 'undefined' ? window : globalThis);
