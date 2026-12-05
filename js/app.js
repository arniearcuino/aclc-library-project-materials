/**
 * Application Bootstrapper — Wires Navigation, Search, Popovers, Modals, and Panels
 */
(function (root) {
  'use strict';

  function renderNotificationsPopover() {
    const { state, ui, panels } = root.ACLCLibrary;
    const s = state.get();
    const listEl = document.getElementById('notifList');
    const dotEl = document.getElementById('notifDot');
    if (!listEl || !dotEl) return;

    const unreadCount = s.notifications.filter((n) => !n.read).length;
    dotEl.classList.toggle('hidden', unreadCount === 0);

    const notifBtn = document.getElementById('notifBtn');
    if (notifBtn) {
      notifBtn.classList.toggle('bell-sway', unreadCount > 0);
      notifBtn.classList.toggle('bg-[#FEF2F2]', unreadCount > 0);
      notifBtn.classList.toggle('border-[#FECACA]', unreadCount > 0);
      notifBtn.classList.toggle('text-[#DC2626]', unreadCount > 0);
      notifBtn.classList.toggle('bg-white', unreadCount === 0);
      notifBtn.classList.toggle('border-[#DCE4DF]', unreadCount === 0);
      notifBtn.classList.toggle('text-[#374151]', unreadCount === 0);
    }

    if (s.notifications.length === 0) {
      listEl.innerHTML = `<div class="px-4 py-4 text-[12.5px] text-[#6B7280]">No notifications.</div>`;
      return;
    }

    listEl.innerHTML = s.notifications
      .map(
        (n, idx) => `
      <button type="button" data-notif-idx="${idx}" class="w-full text-left px-4 py-3 hover:bg-[#F9FBFA] transition-colors ${n.read ? 'opacity-60' : ''}">
        <p class="font-medium text-[#111827]">${ui.escapeHtml(n.title)}</p>
        <p class="text-[12px] text-[#6B7280] mt-0.5">${ui.escapeHtml(n.detail)}</p>
      </button>
    `
      )
      .join('');

    listEl.querySelectorAll('[data-notif-idx]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = Number(btn.getAttribute('data-notif-idx'));
        const notif = s.notifications[idx];
        if (!notif) return;
        notif.read = true;
        state.commit();
        renderNotificationsPopover();
        const notifDropdown = document.getElementById('notifDropdown');
        if (notifDropdown) notifDropdown.classList.add('hidden');

        const nav = notif.nav || 'Dashboard';
        switchNav(nav);

        if (notif.recordId) {
          if (nav === 'Circulation') {
            const loanIdx = s.borrowedBooks.findIndex((l) => l.id === notif.recordId);
            if (loanIdx >= 0) panels.dashboard.openLoanDetail(loanIdx);
            else ui.showToast('Record no longer exists');
          } else if (nav === 'Books') {
            const book = s.catalogTitles.find((b) => b.id === notif.recordId);
            if (book) panels.books.openEditBookModal(book.id);
            else ui.showToast('Record no longer exists');
          } else if (nav === 'Members') {
            const mem = s.memberList.find((m) => m.id === notif.recordId);
            if (mem) panels.members.openEditMemberModal(mem.id);
            else ui.showToast('Record no longer exists');
          } else if (nav === 'Reservations') {
            const res = s.reservations.find((r) => r.id === notif.recordId);
            if (!res) ui.showToast('Record no longer exists');
          }
        }
      });
    });
  }

  function refreshDatalists() {
    const { state, ui } = root.ACLCLibrary;
    const s = state.get();
    const bookList = document.getElementById('catalogTitleSuggestions');
    const memberList = document.getElementById('memberNameSuggestions');
    if (bookList) {
      bookList.innerHTML = s.catalogTitles
        .map((b) => `<option value="${ui.escapeHtml(b.title)}"></option>`)
        .join('');
    }
    if (memberList) {
      memberList.innerHTML = s.memberList
        .map((m) => `<option value="${ui.escapeHtml(m.name)}"></option>`)
        .join('');
    }
  }

  function renderActivePanel() {
    const { state, panels } = root.ACLCLibrary;
    const { activeView } = state.getUi();
    const secContainer = document.getElementById('secondaryContent');

    if (activeView === 'Dashboard') {
      panels.dashboard.render();
      return;
    }

    const map = {
      Books: panels.books,
      Members: panels.members,
      Circulation: panels.circulation,
      Reservations: panels.reservations,
      Reports: panels.reports,
      Settings: panels.settings,
    };

    if (map[activeView] && secContainer) {
      map[activeView].render(secContainer);
    }
  }

  function switchNav(navName) {
    const { state, animate } = root.ACLCLibrary;
    state.setUi({ activeView: navName });

    document.querySelectorAll('.nav-item').forEach((b) => {
      const isTarget = b.getAttribute('data-nav') === navName;
      b.classList.toggle('bg-[#3B612E]', isTarget);
      b.classList.toggle('text-white', isTarget);
      b.classList.toggle('text-[#D1E3D6]', !isTarget);
      b.classList.toggle('hover:bg-white/[0.08]', !isTarget);
      b.classList.toggle('hover:text-white', !isTarget);
    });

    document.getElementById('pageTitle').textContent = navName;

    const dashView = document.getElementById('view-Dashboard');
    const secView = document.getElementById('view-Secondary');
    const topHeader = document.getElementById('topHeader');
    const topUtilityRow = document.getElementById('topUtilityRow');
    const searchWrap = document.getElementById('searchWrap');
    const mainWorkspace = document.getElementById('mainWorkspace');
    const headerActions = document.getElementById('headerActions');

    if (headerActions) {
      headerActions.classList.toggle('hidden', navName !== 'Dashboard');
    }

    if (navName === 'Dashboard') {
      topHeader.className =
        'relative z-20 w-full min-h-[188px] sm:min-h-[212px] bg-[#DCEBD4] bg-no-repeat bg-cover bg-left-bottom shrink-0';
      topHeader.style.backgroundImage = "url('./topbar-banner.webp')";
      topUtilityRow.className = 'relative z-20 px-5 sm:px-8 pt-3.5 flex items-center justify-between gap-4';
      searchWrap.className = 'flex-1 flex justify-end lg:justify-center lg:pl-[220px]';
      mainWorkspace.className =
        'relative z-10 -mt-3 flex-1 px-5 sm:px-8 pt-6 pb-8 max-w-[1380px] w-full mx-auto';
      dashView.classList.remove('hidden');
      secView.classList.add('hidden');
      renderActivePanel();
      animate.animateViewEnter(dashView);
    } else {
      topHeader.className =
        'relative z-20 h-[64px] px-5 sm:px-8 border-b border-[#E5ECE7] bg-white flex items-center justify-between gap-4 shrink-0';
      topHeader.style.backgroundImage = '';
      topUtilityRow.className = 'w-full flex items-center justify-between gap-4';
      searchWrap.className = 'flex-1 flex justify-start';
      mainWorkspace.className = 'relative z-10 flex-1 px-5 sm:px-8 py-6 max-w-[1380px] w-full mx-auto';
      dashView.classList.add('hidden');
      secView.classList.remove('hidden');
      renderActivePanel();
      animate.animateViewEnter(secView);
    }
  }

  function renderAcademicCalendar() {
    const { state, ui } = root.ACLCLibrary;
    const body = document.getElementById('calendarDrawerBody');
    if (!body) return;
    const events = state.get().academicCalendar || [];
    if (events.length === 0) {
      body.innerHTML = `<p class="py-4 text-[12.5px] text-[#6B7280]">No calendar events scheduled.</p>`;
      return;
    }
    body.innerHTML = events
      .map(
        (ev, idx) => `
      <div class="py-3 ${idx === 0 ? 'first:pt-0' : ''} ${idx === events.length - 1 ? 'last:pb-0' : ''} flex items-center justify-between gap-3">
        <div>
          <div class="font-semibold text-[#111827]">${ui.escapeHtml(ev.title)}</div>
          <div class="text-[12px] text-[#6B7280]">${ui.escapeHtml(ev.detail || '')}</div>
        </div>
        <span class="text-[12.5px] font-medium text-[#14532D] tabular-nums shrink-0">${ui.escapeHtml(ev.dateRange)}</span>
      </div>
    `
      )
      .join('');
  }

  function init() {
    const { state, ui, service, panels, animate, db } = root.ACLCLibrary;
    state.init();
    ui.syncKpis();
    panels.dashboard.render();
    renderNotificationsPopover();
    refreshDatalists();
    renderAcademicCalendar();

    const searchInput = document.getElementById('globalSearch');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const searchDropdown = document.getElementById('globalSearchDropdown');
    const topUtilityRow = document.getElementById('topUtilityRow');
    if (searchInput && topUtilityRow) {
      searchInput.addEventListener('focus', () => {
        topUtilityRow.classList.add('mobile-search-active');
      });
      searchInput.addEventListener('blur', () => {
        setTimeout(() => {
          if (document.activeElement !== searchInput) {
            topUtilityRow.classList.remove('mobile-search-active');
          }
        }, 120);
      });
    }

    function renderGlobalSearchDropdown(rawQuery) {
      if (!searchDropdown) return;
      const q = String(rawQuery || '').trim().toLowerCase();
      if (!q) {
        searchDropdown.classList.add('hidden');
        searchDropdown.innerHTML = '';
        return;
      }
      const s = state.get();
      const hits = [];

      (s.catalogTitles || []).forEach((b) => {
        if (b.title.toLowerCase().includes(q) || (b.author || '').toLowerCase().includes(q) || (b.isbn || '').toLowerCase().includes(q)) {
          hits.push({ type: 'Book', nav: 'Books', id: b.id, title: b.title, sub: b.isbn || b.author || '' });
        }
      });
      (s.memberList || []).forEach((m) => {
        if (m.name.toLowerCase().includes(q) || (m.studentId || '').toLowerCase().includes(q) || (m.dept || '').toLowerCase().includes(q)) {
          hits.push({ type: 'Member', nav: 'Members', id: m.id, title: m.name, sub: [m.studentId, m.dept].filter(Boolean).join(' · ') });
        }
      });
      (s.borrowedBooks || []).forEach((l, idx) => {
        if (l.title.toLowerCase().includes(q) || l.borrower.toLowerCase().includes(q) || l.status.toLowerCase().includes(q)) {
          hits.push({ type: 'Loan', nav: 'Circulation', idx, title: l.title, sub: `${l.borrower} · ${l.status}` });
        }
      });
      (s.reservations || []).forEach((r) => {
        if (r.title.toLowerCase().includes(q) || r.requester.toLowerCase().includes(q)) {
          hits.push({ type: 'Reservation', nav: 'Reservations', id: r.id, title: r.title, sub: `${r.requester} · ${r.status}` });
        }
      });

      const limited = hits.slice(0, 8);
      if (limited.length === 0) {
        searchDropdown.innerHTML = `<div class="px-3.5 py-3 text-[12.5px] text-[#6B7280]">No matching records across panels</div>`;
        searchDropdown.classList.remove('hidden');
        return;
      }

      searchDropdown.innerHTML = limited
        .map(
          (h, i) => `
        <button type="button" data-gs-hit="${i}" class="w-full text-left px-3.5 py-2.5 hover:bg-[#F9FBFA] flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="font-medium text-[#111827] truncate">${ui.escapeHtml(h.title)}</div>
            <div class="text-[12px] text-[#6B7280] truncate">${ui.escapeHtml(h.sub)}</div>
          </div>
          <span class="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-[#EEF2EF] text-[#14532D] shrink-0">${ui.escapeHtml(h.type)}</span>
        </button>
      `
        )
        .join('');
      searchDropdown.classList.remove('hidden');

      searchDropdown.querySelectorAll('[data-gs-hit]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const hit = limited[Number(btn.getAttribute('data-gs-hit'))];
          if (!hit) return;
          searchDropdown.classList.add('hidden');
          switchNav(hit.nav);
          if (hit.type === 'Book') panels.books.openEditBookModal(hit.id);
          else if (hit.type === 'Member') panels.members.openEditMemberModal(hit.id);
          else if (hit.type === 'Loan') panels.dashboard.openLoanDetail(hit.idx);
        });
      });
    }

    searchInput.addEventListener('input', (e) => {
      const val = e.target.value;
      clearSearchBtn.classList.toggle('hidden', val.length === 0);
      state.setUi({ searchQuery: val });
      if (state.getUi().activeView === 'Dashboard') panels.dashboard.render();
      renderGlobalSearchDropdown(val);
    });

    clearSearchBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearSearchBtn.classList.add('hidden');
      if (searchDropdown) searchDropdown.classList.add('hidden');
      state.setUi({ searchQuery: '' });
      panels.dashboard.render();
      searchInput.focus();
    });

    const resetDashboardFilters = () => {
      searchInput.value = '';
      clearSearchBtn.classList.add('hidden');
      if (searchDropdown) searchDropdown.classList.add('hidden');
      state.setUi({ showOverdueOnly: false, searchQuery: '' });
      panels.dashboard.render();
    };

    document.getElementById('tabAllLoans').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: false });
      panels.dashboard.render();
    });

    document.getElementById('tabOverdueLoans').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: true });
      panels.dashboard.render();
    });

    document.getElementById('kpiOverdueBtn').addEventListener('click', () => {
      state.setUi({ showOverdueOnly: true });
      panels.dashboard.render();
    });

    document.querySelectorAll('[data-kpi-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchNav(btn.getAttribute('data-kpi-nav')));
    });

    document.getElementById('viewAllBorrowedBtn').addEventListener('click', resetDashboardFilters);
    document.getElementById('emptyClearFilterBtn').addEventListener('click', resetDashboardFilters);
    const emptyImportBtn = document.getElementById('emptyImportExcelBtn');
    if (emptyImportBtn) {
      emptyImportBtn.addEventListener('click', () => openExcelModal());
    }

    // Drawer Return Action
    document.getElementById('drawerReturnBtn').addEventListener('click', () => {
      const idx = state.getUi().selectedLoanIdx;
      if (idx === null || idx === undefined) return;
      const snap = service.captureLoanSnapshot ? service.captureLoanSnapshot() : null;
      const cashInput = document.getElementById('drawerCashTendered');
      const res = service.returnBook(idx, cashInput ? { tendered: cashInput.value } : {});
      if (!res.ok) {
        ui.showToast(res.error || 'Unable to process return.', 'error');
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      panels.dashboard.render();
      const toastMsg =
        res.data.fineAmount > 0
          ? `Returned "${res.data.title}" · Fine ₱${Number(res.data.fineAmount).toLocaleString()} · Change ₱${Number(res.data.change || 0).toLocaleString()}`
          : `Returned "${res.data.title}"`;
      ui.showToast(toastMsg, snap ? {
        actionLabel: 'Undo',
        onAction: () => {
          service.restoreLoanSnapshot(snap);
          ui.syncKpis();
          renderActivePanel();
          panels.dashboard.render();
          ui.showToast(`Undid return of "${res.data.title}"`);
        },
      } : undefined);
      state.setUi({ selectedLoanIdx: null });
      ui.closeModal('loanDetailDrawer');
    });

    // Sidebar Navigation & Mobile Drawer
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('mobileBackdrop');
    const closeMobileSidebar = () => {
      sidebar.classList.add('-translate-x-full');
      backdrop.classList.add('hidden');
    };

    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchNav(btn.getAttribute('data-nav'));
        closeMobileSidebar();
      });
    });

    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      sidebar.classList.remove('-translate-x-full');
      backdrop.classList.remove('hidden');
    });
    backdrop.addEventListener('click', closeMobileSidebar);

    // Popovers (Notifications & Profile)
    const notifBtn = document.getElementById('notifBtn');
    const notifDropdown = document.getElementById('notifDropdown');
    const profileBtn = document.getElementById('profileBtn');
    const profileDropdown = document.getElementById('profileDropdown');

    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      profileDropdown.classList.add('hidden');
      const willOpen = notifDropdown.classList.contains('hidden');
      notifDropdown.classList.toggle('hidden');
      if (willOpen) animate.animatePopover(notifDropdown);
    });

    profileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      notifDropdown.classList.add('hidden');
      const willOpen = profileDropdown.classList.contains('hidden');
      profileDropdown.classList.toggle('hidden');
      if (willOpen) animate.animatePopover(profileDropdown);
    });

    document.getElementById('markReadBtn').addEventListener('click', () => {
      service.markAllNotificationsRead();
      renderNotificationsPopover();
      notifDropdown.classList.add('hidden');
      ui.showToast('Notifications marked as read');
    });

    document.querySelectorAll('[data-jump-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        profileDropdown.classList.add('hidden');
        switchNav(el.getAttribute('data-jump-nav'));
      });
    });

    const openCalProfile = document.getElementById('openCalendarFromProfile');
    if (openCalProfile) {
      openCalProfile.addEventListener('click', () => {
        profileDropdown.classList.add('hidden');
        ui.openModal('calendarDrawer');
      });
    }

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        profileDropdown.classList.add('hidden');
        const cfg = root.ACLCLibrary && root.ACLCLibrary.config;
        const token = db && db.getAuthToken ? db.getAuthToken() : '';
        if (cfg && typeof cfg.hasSupabaseAuth === 'function' && cfg.hasSupabaseAuth() && token) {
          try {
            await fetch(`${cfg.supabaseUrl.replace(/\/$/, '')}/auth/v1/logout`, {
              method: 'POST',
              headers: {
                apikey: cfg.supabaseAnonKey,
                Authorization: `Bearer ${token}`,
              },
            });
          } catch (_) {
            // Ignore offline Supabase logout error
          }
        }
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          });
        } catch (_) {
          // Ignore offline logout error
        }
        if (db && db.setAuthToken) db.setAuthToken('');
        if (root.ACLCLibrary.scannerBridge && typeof root.ACLCLibrary.scannerBridge.disconnect === 'function') {
          root.ACLCLibrary.scannerBridge.disconnect();
        }
        const appShellEl = document.getElementById('appShell');
        if (appShellEl) appShellEl.classList.add('hidden');
        const errEl = document.getElementById('authGateError');
        if (errEl) errEl.classList.add('hidden');
        ui.openModal('authGateModal');
        ui.showToast('Signed out');
      });
    }

    document.addEventListener('click', () => {
      notifDropdown.classList.add('hidden');
      profileDropdown.classList.add('hidden');
      if (searchDropdown) searchDropdown.classList.add('hidden');
    });

    // Global Modals & Drawers Triggers
    document.getElementById('openIssueBookBtn').addEventListener('click', () => {
      const s = state.get();
      const dueInput = document.getElementById('issueDue');
      if (dueInput && !dueInput.value) {
        dueInput.value = ui.addDaysFormatted(s.settings.loanPeriodDays);
      }
      refreshDatalists();
      ui.openModal('issueBookModal');
    });

    document.getElementById('openCalendarBtn').addEventListener('click', () => ui.openModal('calendarDrawer'));

    document.getElementById('openReturnBookBtn').addEventListener('click', () => {
      const s = state.get();
      const select = document.getElementById('returnSelect');
      if (s.borrowedBooks.length === 0) {
        ui.showToast('No active borrowed books to return');
        return;
      }
      select.disabled = false;
      select.classList.remove('bg-[#F5F7F5]', 'cursor-not-allowed', 'text-[#374151]');
      select.innerHTML = s.borrowedBooks
        .map((b, idx) => `<option value="${idx}">${ui.escapeHtml(b.title)} — ${ui.escapeHtml(b.borrower)}</option>`)
        .join('');
      const verifyRow = document.getElementById('returnVerifyRow');
      const verifyInput = document.getElementById('returnVerifyId');
      if (verifyRow && verifyInput) {
        verifyRow.classList.add('hidden');
        verifyInput.required = false;
        verifyInput.value = '';
      }
      ui.openModal('returnBookModal');
    });

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => ui.closeModal(btn.getAttribute('data-close-modal')));
    });

    document.querySelectorAll('.modal-backdrop').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay && !overlay.hasAttribute('data-lock-modal')) {
          ui.closeModal(overlay.id);
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const authModal = document.getElementById('authGateModal');
        if (!authModal || !authModal.classList.contains('is-open')) {
          ui.closeAllModals();
        }
        notifDropdown.classList.add('hidden');
        profileDropdown.classList.add('hidden');
        if (searchDropdown) searchDropdown.classList.add('hidden');
      }
    });

    // ==================== FORM SUBMISSIONS (ALL CRUD) ====================
    // 1. Issue Book
    document.getElementById('issueBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.issueBook({
        title: document.getElementById('issueTitle').value,
        borrower: document.getElementById('issueBorrower').value,
        due: document.getElementById('issueDue').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      panels.dashboard.render();
      refreshDatalists();
      e.target.reset();
      document.getElementById('issueDue').value = ui.addDaysFormatted(state.get().settings.loanPeriodDays);
      ui.closeModal('issueBookModal');
      ui.showToast(`Issued "${res.data.title}" to ${res.data.borrower}`);
    });

    // 2. Return Book
    const modalScanReturnBtn = document.getElementById('modalScanReturnBtn');
    if (modalScanReturnBtn) {
      modalScanReturnBtn.addEventListener('click', () => {
        const baseUrl = root.ACLCLibrary.scannerBridge
          ? root.ACLCLibrary.scannerBridge.getScannerPageUrl()
          : '/scan';
        const sep = baseUrl.includes('?') ? '&' : '?';
        window.open(`${baseUrl}${sep}action=return`, '_blank', 'noopener');
      });
    }

    document.getElementById('returnBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const idx = Number(document.getElementById('returnSelect').value);
      const verifyRow = document.getElementById('returnVerifyRow');
      const verifyInput = document.getElementById('returnVerifyId');
      if (verifyRow && !verifyRow.classList.contains('hidden') && verifyInput) {
        const raw = verifyInput.value.trim();
        const s = state.get();
        const loan = s.borrowedBooks[idx];
        if (!loan || !raw) {
          ui.showToast('Enter borrower Student ID to confirm return');
          return;
        }
        const parsed = root.ACLCLibrary.idParser ? root.ACLCLibrary.idParser.parseIdLocal(raw) : null;
        const candidateId = parsed && parsed.ok && parsed.student_id ? parsed.student_id : raw;
        const candidateName = parsed && parsed.ok && parsed.full_name ? parsed.full_name : raw;
        const memberMatch = s.memberList.find(
          (m) => m.name.toLowerCase() === loan.borrower.toLowerCase()
        );
        const matchesBorrower =
          loan.borrower.toLowerCase() === candidateName.toLowerCase() ||
          loan.borrower.toLowerCase().includes(raw.toLowerCase()) ||
          (memberMatch && memberMatch.studentId && memberMatch.studentId.toLowerCase() === candidateId.toLowerCase());
        if (!matchesBorrower) {
          ui.showToast('ID does not match borrower on this loan');
          return;
        }
      }
      const snap = service.captureLoanSnapshot ? service.captureLoanSnapshot() : null;
      const res = service.returnBook(idx);
      if (res.ok) {
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        ui.showToast(`Returned "${res.data.title}"`, snap ? {
          actionLabel: 'Undo',
          onAction: () => {
            service.restoreLoanSnapshot(snap);
            ui.syncKpis();
            renderActivePanel();
            panels.dashboard.render();
            ui.showToast(`Undid return of "${res.data.title}"`);
          },
        } : undefined);
      }
      ui.closeModal('returnBookModal');
    });

    // 3. Add Book
    let pendingCoverIndex = null;
    let pendingCoverUrl = '';

    document.getElementById('addBookForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.addBook({
        title: document.getElementById('newBookTitle').value,
        author: document.getElementById('newBookAuthor').value,
        isbn: document.getElementById('newBookIsbn').value,
        category: document.getElementById('newBookCategory').value,
        copies: document.getElementById('newBookCopies').value,
        coverIndex: pendingCoverIndex,
        coverUrl: pendingCoverUrl,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      pendingCoverIndex = null;
      pendingCoverUrl = '';
      const coverRow = document.getElementById('newBookCoverRow');
      if (coverRow) coverRow.classList.add('hidden');
      ui.syncKpis();
      renderActivePanel();
      refreshDatalists();
      e.target.reset();
      ui.closeModal('addBookModal');
      ui.showToast(`Added ${res.data.copies} ${res.data.copies === 1 ? 'copy' : 'copies'} of "${res.data.title}"`);
    });

    const newBookCoverInput = document.getElementById('newBookCoverInput');
    if (newBookCoverInput) {
      newBookCoverInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const dataUrl = await ui.compressImageToDataUrl(file);
          pendingCoverUrl = dataUrl;
          const coverRow = document.getElementById('newBookCoverRow');
          const coverImg = document.getElementById('newBookCoverPreview');
          const sourceEl = document.getElementById('newBookLookupSource');
          if (coverRow && coverImg && sourceEl) {
            coverImg.src = dataUrl;
            sourceEl.textContent = 'Custom cover photo';
            coverRow.classList.remove('hidden');
          }
          ui.showToast('Book cover photo attached');
        } catch (_) {
          ui.showToast('Could not read cover image');
        }
        e.target.value = '';
      });
    }

    // 4. Edit Book (with bindDirtySave & cover photo)
    const editBookForm = document.getElementById('editBookForm');
    const saveEditBookBtn = document.getElementById('saveEditBookBtn');
    const editBookDirty = ui.bindDirtySave(editBookForm, saveEditBookBtn);
    root.ACLCLibrary.refreshEditBookDirty = () => editBookDirty.refresh();

    const editBookCoverInput = document.getElementById('editBookCoverInput');
    const editBookCoverUrl = document.getElementById('editBookCoverUrl');
    const editBookCoverPreview = document.getElementById('editBookCoverPreview');
    const removeEditBookCoverBtn = document.getElementById('removeEditBookCoverBtn');

    if (editBookCoverUrl && editBookCoverPreview) {
      editBookCoverUrl.addEventListener('input', () => {
        const safe = ui.sanitizeImageUrl(editBookCoverUrl.value);
        if (safe) editBookCoverPreview.src = safe;
        if (removeEditBookCoverBtn) removeEditBookCoverBtn.classList.toggle('hidden', !safe);
      });
    }

    if (editBookCoverInput) {
      editBookCoverInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const dataUrl = await ui.compressImageToDataUrl(file);
          if (editBookCoverUrl) {
            editBookCoverUrl.value = dataUrl;
            editBookCoverUrl.dispatchEvent(new Event('input', { bubbles: true }));
          }
          ui.showToast('Book cover photo updated');
        } catch (_) {
          ui.showToast('Could not read cover image');
        }
        e.target.value = '';
      });
    }

    if (removeEditBookCoverBtn && editBookCoverUrl) {
      removeEditBookCoverBtn.addEventListener('click', () => {
        editBookCoverUrl.value = '';
        if (editBookCoverPreview) editBookCoverPreview.src = './covers/cover-1.webp';
        removeEditBookCoverBtn.classList.add('hidden');
        editBookCoverUrl.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    editBookForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = state.getUi().editingBookId;
      const res = service.updateBook(id, {
        title: document.getElementById('editBookTitle').value,
        author: document.getElementById('editBookAuthor').value,
        isbn: document.getElementById('editBookIsbn').value,
        category: document.getElementById('editBookCategory').value,
        copies: document.getElementById('editBookCopies').value,
        coverUrl: editBookCoverUrl ? editBookCoverUrl.value : undefined,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      panels.dashboard.render();
      refreshDatalists();
      editBookDirty.refresh();
      ui.closeModal('editBookModal');
      ui.showToast(`Updated "${res.data.title}"`);
    });

    // 5. Add Member
    document.getElementById('addMemberForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const studentId = document.getElementById('newMemberStudentId').value.trim();
      const name = document.getElementById('newMemberName').value.trim();
      const dept = document.getElementById('newMemberDept').value.trim();
      if (!studentId || !name || !dept) {
        ui.showToast('Student / Employee ID, Full Name, and Department are all required.');
        return;
      }
      const res = service.addMember({ studentId, name, dept });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      refreshDatalists();
      e.target.reset();
      ui.closeModal('addMemberModal');
      ui.showToast(`Registered ${res.data.name}`);
    });

    // 6. Edit Member (with bindDirtySave)
    const editMemberForm = document.getElementById('editMemberForm');
    const saveEditMemberBtn = document.getElementById('saveEditMemberBtn');
    const editMemberDirty = ui.bindDirtySave(editMemberForm, saveEditMemberBtn);
    root.ACLCLibrary.refreshEditMemberDirty = () => editMemberDirty.refresh();

    editMemberForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = state.getUi().editingMemberId;
      const res = service.updateMember(id, {
        studentId: document.getElementById('editMemberStudentId').value,
        name: document.getElementById('editMemberName').value,
        dept: document.getElementById('editMemberDept').value,
        status: document.getElementById('editMemberStatus').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      renderActivePanel();
      refreshDatalists();
      editMemberDirty.refresh();
      ui.closeModal('editMemberModal');
      ui.showToast(`Updated ${res.data.name}`);
    });

    // 7. Add Reservation
    document.getElementById('addReservationForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const res = service.addReservation({
        title: document.getElementById('newResTitle').value,
        requester: document.getElementById('newResRequester').value,
        dept: document.getElementById('newResDept').value,
      });
      if (!res.ok) {
        ui.showToast(res.error);
        return;
      }
      ui.syncKpis();
      renderActivePanel();
      e.target.reset();
      ui.closeModal('addReservationModal');
      ui.showToast(`Reserved "${res.data.title}"`);
    });

    // 8. Confirm Delete (Book or Member)
    document.getElementById('confirmDeleteBtn').addEventListener('click', () => {
      const target = state.getUi().deletingTarget;
      if (!target) return;

      let res = { ok: false };
      if (target.type === 'book') {
        res = service.deleteBook(target.id);
      } else if (target.type === 'member') {
        res = service.deleteMember(target.id);
      }

      if (res.ok) {
        ui.syncKpis();
        renderActivePanel();
        refreshDatalists();
        ui.showToast(`Removed "${target.label}"`);
      }
      state.setUi({ deletingTarget: null });
      ui.closeModal('confirmDeleteModal');
    });

    // ==================== 5 PRODUCTIVITY FEATURES ====================
    // A. ISBN Auto-Fill (Add Book)
    async function handleIsbnAutofill(rawIsbn) {
      const isbnVal = (rawIsbn ?? document.getElementById('newBookIsbn').value).trim();
      if (!isbnVal) {
        ui.showToast('Enter an ISBN first');
        return;
      }
      const btn = document.getElementById('lookupIsbnBtn');
      const prevText = btn ? btn.textContent : 'Auto-Fill';
      if (btn) btn.textContent = 'Looking up...';
      const res = await service.lookupIsbn(isbnVal);
      if (btn) btn.textContent = prevText;

      const coverRow = document.getElementById('newBookCoverRow');
      const coverImg = document.getElementById('newBookCoverPreview');
      const sourceEl = document.getElementById('newBookLookupSource');

      if (!res.ok) {
        if (coverRow && !pendingCoverUrl) coverRow.classList.add('hidden');
        ui.showToast(res.error);
        return;
      }

      const d = res.data;
      if (d.title) document.getElementById('newBookTitle').value = d.title;
      if (d.author) document.getElementById('newBookAuthor').value = d.author;
      if (d.category) document.getElementById('newBookCategory').value = d.category;
      pendingCoverIndex = d.coverIndex || null;
      if (d.coverUrl && !pendingCoverUrl) {
        pendingCoverUrl = d.coverUrl;
      }

      if (coverRow && coverImg && sourceEl) {
        const fallbackCover = `./covers/cover-${(((Number(d.coverIndex) || 1) - 1) % 10) + 1}.webp`;
        coverImg.src = pendingCoverUrl || d.coverUrl || fallbackCover;
        sourceEl.textContent = `Auto-filled (${d.source})`;
        coverRow.classList.remove('hidden');
      }
      ui.showToast(`Loaded "${d.title}"`);
    }

    const lookupIsbnBtn = document.getElementById('lookupIsbnBtn');
    if (lookupIsbnBtn) {
      lookupIsbnBtn.addEventListener('click', () => handleIsbnAutofill());
    }
    const newBookIsbnInput = document.getElementById('newBookIsbn');
    if (newBookIsbnInput) {
      newBookIsbnInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleIsbnAutofill();
        }
      });
    }

    function refreshDepartmentSelects() {
      const depts = service.getDepartments ? service.getDepartments() : ['BSIT', 'BSBA', 'BSED', 'Faculty'];
      ['newMemberDept', 'editMemberDept'].forEach((id) => {
        const sel = document.getElementById(id);
        if (!sel) return;
        const cur = sel.value;
        sel.innerHTML = depts.map((d) => `<option value="${ui.escapeHtml(d)}">${ui.escapeHtml(d)}</option>`).join('');
        if (cur && depts.includes(cur)) sel.value = cur;
      });
      const resDeptDl = document.getElementById('resDeptSuggestions');
      if (resDeptDl) {
        resDeptDl.innerHTML = depts.map((d) => `<option value="${ui.escapeHtml(d)}"></option>`).join('');
      }
    }
    root.ACLCLibrary.refreshDepartmentSelects = refreshDepartmentSelects;
    refreshDepartmentSelects();

    // B. Smart ID Scanner (Register Member & Issue Book)
    const parseMemberIdBtn = document.getElementById('parseMemberIdBtn');
    if (parseMemberIdBtn && root.ACLCLibrary.idParser) {
      parseMemberIdBtn.addEventListener('click', async () => {
        const raw = document.getElementById('memberIdRawText').value;
        const res = await root.ACLCLibrary.idParser.parseId({ text: raw });
        if (!res.ok) {
          ui.showToast(res.error || 'Could not parse ID text');
          return;
        }
        if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
        if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
        if (res.department) document.getElementById('newMemberDept').value = res.department;
        ui.showToast(`Parsed ID${res.full_name ? `: ${res.full_name}` : ''}`);
      });
    }

    async function runBrowserIdOcrAndFill(imageSource) {
      if (!root.ACLCLibrary.idParser) return;
      ui.showToast('Reading ID card text...');
      try {
        if (!window.Tesseract) {
          await new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
            s.onload = resolve;
            s.onerror = reject;
            document.head.appendChild(s);
          });
        }
        const ocrRes = await window.Tesseract.recognize(imageSource, 'eng');
        const rawText = (ocrRes && ocrRes.data && ocrRes.data.text ? ocrRes.data.text : '').trim();
        if (!rawText) {
          ui.showToast('Could not read text from ID photo — try clearer lighting');
          return;
        }
        const res = await root.ACLCLibrary.idParser.parseId({ text: rawText });
        if (!res.ok) {
          ui.showToast(res.error || 'Could not detect Student No. and Name from ID');
          return;
        }
        if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
        if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
        if (res.department) {
          const deptSel = document.getElementById('newMemberDept');
          if (deptSel && Array.from(deptSel.options).some((o) => o.value === res.department)) {
            deptSel.value = res.department;
          }
        }
        ui.showToast(`Scanned ID: ${res.full_name || res.student_id}`);
      } catch (_) {
        ui.showToast('ID OCR failed — please enter Student ID & Name');
      }
    }

    const memberIdImageInput = document.getElementById('memberIdImageInput');
    if (memberIdImageInput && root.ACLCLibrary.idParser) {
      memberIdImageInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        await runBrowserIdOcrAndFill(file);
        e.target.value = '';
      });
    }

    // Live Camera ID Scanner inside Register Member modal
    let memberCamStream = null;
    let memberCamLoopId = null;
    function stopMemberCam() {
      if (memberCamLoopId) {
        cancelAnimationFrame(memberCamLoopId);
        memberCamLoopId = null;
      }
      if (memberCamStream) {
        memberCamStream.getTracks().forEach((t) => t.stop());
        memberCamStream = null;
      }
      const video = document.getElementById('memberCamVideo');
      if (video) video.srcObject = null;
      document.getElementById('memberCamPreviewBox')?.classList.add('hidden');
    }

    const openMemberCamBtn = document.getElementById('openMemberCamBtn');
    const stopMemberCamBtn = document.getElementById('stopMemberCamBtn');
    const captureMemberCamBtn = document.getElementById('captureMemberCamBtn');
    if (openMemberCamBtn) {
      openMemberCamBtn.addEventListener('click', async () => {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          ui.showToast('Camera not available in this browser — use /scan or Upload Photo');
          return;
        }
        try {
          memberCamStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          const video = document.getElementById('memberCamVideo');
          video.srcObject = memberCamStream;
          await video.play();
          document.getElementById('memberCamPreviewBox')?.classList.remove('hidden');

          if ('BarcodeDetector' in window) {
            const detector = new window.BarcodeDetector();
            const tick = async () => {
              if (!memberCamStream) return;
              try {
                const codes = await detector.detect(video);
                if (codes && codes.length > 0 && codes[0].rawValue) {
                  const val = codes[0].rawValue.trim();
                  const parsed = root.ACLCLibrary.idParser
                    ? await root.ACLCLibrary.idParser.parseId({ text: val })
                    : { ok: true, student_id: val };
                  if (parsed.student_id) document.getElementById('newMemberStudentId').value = parsed.student_id;
                  else document.getElementById('newMemberStudentId').value = val;
                  if (parsed.full_name) document.getElementById('newMemberName').value = parsed.full_name;
                  if (parsed.department) document.getElementById('newMemberDept').value = parsed.department;
                  stopMemberCam();
                  ui.showToast(`Scanned ID barcode: ${parsed.student_id || val}`);
                  return;
                }
              } catch (_) {}
              memberCamLoopId = requestAnimationFrame(tick);
            };
            memberCamLoopId = requestAnimationFrame(tick);
          }
        } catch (_) {
          ui.showToast('Camera permission denied or unavailable');
        }
      });
    }
    if (stopMemberCamBtn) stopMemberCamBtn.addEventListener('click', stopMemberCam);
    if (captureMemberCamBtn && root.ACLCLibrary.idParser) {
      captureMemberCamBtn.addEventListener('click', async () => {
        const video = document.getElementById('memberCamVideo');
        if (!video || !video.videoWidth) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        stopMemberCam();
        await runBrowserIdOcrAndFill(dataUrl);
      });
    }
    document.querySelectorAll('[data-close-modal="addMemberModal"]').forEach((btn) => {
      btn.addEventListener('click', stopMemberCam);
    });

    const toggleIssueIdBtn = document.getElementById('toggleIssueIdScannerBtn');
    const issueIdBox = document.getElementById('issueIdScannerBox');
    if (toggleIssueIdBtn && issueIdBox) {
      toggleIssueIdBtn.addEventListener('click', () => {
        issueIdBox.classList.toggle('hidden');
        if (!issueIdBox.classList.contains('hidden')) {
          document.getElementById('issueIdRawText').focus();
        }
      });
    }

    const parseIssueIdBtn = document.getElementById('parseIssueIdBtn');
    if (parseIssueIdBtn && root.ACLCLibrary.idParser) {
      parseIssueIdBtn.addEventListener('click', async () => {
        const raw = document.getElementById('issueIdRawText').value;
        const res = await root.ACLCLibrary.idParser.parseId({ text: raw });
        if (!res.ok) {
          ui.showToast(res.error || 'Could not parse ID text');
          return;
        }
        const s = state.get();
        let matchedMember = null;
        if (res.student_id) {
          matchedMember = s.memberList.find(
            (m) => String(m.studentId || '').toLowerCase() === res.student_id.toLowerCase()
          );
        }
        const borrowerName = matchedMember ? matchedMember.name : res.full_name || res.student_id;
        if (borrowerName) {
          document.getElementById('issueBorrower').value = borrowerName;
          issueIdBox.classList.add('hidden');
          ui.showToast(`Borrower set to ${borrowerName}`);
        }
      });
    }

    // C. 1-Click Semester Clearance Check
    function renderClearanceResult(query) {
      const resultEl = document.getElementById('clearanceResultBody');
      if (!resultEl) return;
      if (!String(query || '').trim()) {
        resultEl.innerHTML = `<p class="text-[12.5px] text-[#6B7280]">Enter a Student ID or Member name to verify semester clearance.</p>`;
        return;
      }
      const res = service.checkClearance(query);
      if (!res.ok) {
        resultEl.innerHTML = `<p class="text-[12.5px] text-[#B91C1C]">${ui.escapeHtml(res.error)}</p>`;
        return;
      }
      const d = res.data;
      const badgeClass = d.cleared ? 'bg-[#E6F4EA] text-[#166534]' : 'bg-[#FDE8E8] text-[#B91C1C]';
      const loansHtml = d.overdueLoans.length
        ? `<div class="mt-3 pt-3 border-t border-[#EEF2EF] space-y-2">
             <div class="text-[11.5px] font-semibold uppercase tracking-wide text-[#991B1B]">Overdue Books</div>
             ${d.overdueLoans
               .map(
                 (l) => `
               <div class="flex items-center justify-between gap-3 text-[12.5px]">
                 <div class="min-w-0">
                   <div class="text-[#111827] truncate">${ui.escapeHtml(l.title)}</div>
                   <div class="text-[11.5px] text-[#6B7280] tabular-nums">Due: ${ui.escapeHtml(l.due)}</div>
                 </div>
                 <span class="text-[#B91C1C] font-medium tabular-nums shrink-0">${l.daysOverdue}d · ₱${l.fine.toLocaleString()}</span>
               </div>`
               )
               .join('')}
           </div>`
        : '';

      const todayLabel = new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
      const settleHtml =
        !d.cleared && d.totalFine > 0
          ? `<div class="mt-3 pt-3 border-t border-[#FECACA] bg-[#FEF2F2] -mx-4 px-4 py-3 space-y-2.5">
               <div class="flex items-center justify-between text-[12px] text-[#7F1D1D]">
                 <span class="font-semibold">Settle Fine &amp; Clear Account</span>
                 <span class="tabular-nums">Date: ${ui.escapeHtml(todayLabel)}</span>
               </div>
               <div class="grid grid-cols-2 gap-2.5 items-end">
                 <div>
                   <label for="clearanceCashInput" class="block text-[11.5px] font-medium text-[#7F1D1D] mb-1">Amount Paid (₱)</label>
                   <input id="clearanceCashInput" type="number" min="0" step="1" value="${d.totalFine}" class="w-full h-[38px] border border-[#FCA5A5] rounded-[8px] px-2.5 bg-white font-semibold text-[#111827] tabular-nums focus:outline-none focus:border-[#B91C1C]" />
                 </div>
                 <div class="flex flex-col justify-end pb-1.5 text-right tabular-nums">
                   <span class="text-[11.5px] text-[#7F1D1D]">Change</span>
                   <strong id="clearanceChangeDisplay" class="text-[14px] text-[#166534]">₱0.00</strong>
                 </div>
               </div>
               <button type="button" id="clearanceSettleBtn" class="tactile-btn w-full min-h-[40px] rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
                 Pay ₱${d.totalFine.toLocaleString()} &amp; Clear Account
               </button>
             </div>`
          : '';

      resultEl.innerHTML = `
        <div class="border border-[#E5ECE7] rounded-[10px] p-4 bg-[#FAFBF9] overflow-hidden">
          <div class="flex items-center justify-between gap-3">
            <div>
              <div class="font-semibold text-[#111827]">${ui.escapeHtml(d.displayName)}</div>
              <div class="text-[12px] text-[#6B7280] tabular-nums">${ui.escapeHtml([d.studentId, d.dept, `${d.examPeriod || 'Midterm'} Exam`].filter(Boolean).join(' · '))}</div>
            </div>
            <span id="clearanceStatusBadge" class="rounded-full px-3 py-1 text-[12px] font-semibold ${badgeClass}">${ui.escapeHtml(d.status)}</span>
          </div>
          <div class="mt-3 pt-3 border-t border-[#EEF2EF] grid grid-cols-3 gap-2 text-center tabular-nums">
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Active Loans</div>
              <div class="font-semibold text-[#111827]">${d.activeLoansCount}</div>
            </div>
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Overdue</div>
              <div id="clearanceOverdueCount" class="font-semibold ${d.overdueCount > 0 ? 'text-[#B91C1C]' : 'text-[#166534]'}">${d.overdueCount}</div>
            </div>
            <div>
              <div class="text-[11.5px] text-[#6B7280]">Fine (₱${d.fineRate}/d)</div>
              <div id="clearanceTotalFine" class="font-semibold ${d.totalFine > 0 ? 'text-[#B91C1C]' : 'text-[#166534]'}">₱${d.totalFine.toLocaleString()}</div>
            </div>
          </div>
          ${loansHtml}
          ${settleHtml}
          <div class="mt-3 pt-3 border-t border-[#EEF2EF] flex justify-end">
            <button type="button" id="printClearanceSlipBtn" class="tactile-secondary min-h-[38px] px-3.5 rounded-[8px] border border-[#DCE4DF] bg-white text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
              Print Clearance Slip
            </button>
          </div>
        </div>
      `;

      const cashInput = document.getElementById('clearanceCashInput');
      const changeDisplay = document.getElementById('clearanceChangeDisplay');
      if (cashInput && changeDisplay) {
        cashInput.addEventListener('input', () => {
          const val = parseFloat(cashInput.value);
          if (Number.isNaN(val) || val < d.totalFine) {
            const short = Number.isNaN(val) ? d.totalFine : d.totalFine - val;
            changeDisplay.textContent = `Short ₱${short.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            changeDisplay.className = 'text-[14px] font-bold text-[#B91C1C]';
          } else {
            changeDisplay.textContent = `₱${(val - d.totalFine).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            changeDisplay.className = 'text-[14px] font-bold text-[#166534]';
          }
        });
      }

      const settleBtn = document.getElementById('clearanceSettleBtn');
      if (settleBtn && cashInput) {
        settleBtn.addEventListener('click', () => {
          const settled = service.settleClearance(query, { tendered: cashInput.value });
          if (!settled.ok) {
            ui.showToast(settled.error || 'Unable to settle fine', 'error');
            return;
          }
          ui.syncKpis();
          renderActivePanel();
          panels.dashboard.render();
          renderClearanceResult(query);
          ui.showToast(
            `Cleared ${settled.data.displayName} · Paid ₱${settled.data.totalFine.toLocaleString()} · Change ₱${settled.data.change.toLocaleString()} (${settled.data.settledAt})`
          );
        });
      }

      const printSlipBtn = document.getElementById('printClearanceSlipBtn');
      if (printSlipBtn && root.ACLCLibrary.documents) {
        printSlipBtn.addEventListener('click', () => {
          const docs = root.ACLCLibrary.documents;
          docs.printDocument(docs.generateClearanceSlipHtml(d));
        });
      }
    }

    function openClearanceModal(initialQuery = '') {
      refreshDatalists();
      const input = document.getElementById('clearanceQueryInput');
      if (input) input.value = initialQuery;
      renderClearanceResult(initialQuery);
      ui.openModal('clearanceModal');
    }

    const clearanceForm = document.getElementById('clearanceCheckForm');
    if (clearanceForm) {
      clearanceForm.addEventListener('submit', (e) => {
        e.preventDefault();
        renderClearanceResult(document.getElementById('clearanceQueryInput').value);
      });
    }

    // D. One-Click Overdue Notice Export
    let lastOverdueExport = null;
    function openOverdueNoticesModal() {
      const res = service.generateOverdueNotices();
      lastOverdueExport = res;
      const preview = document.getElementById('overdueNoticesPreview');
      if (preview) {
        preview.value = res.count > 0 ? res.text : 'No overdue loans found.';
      }
      ui.openModal('overdueNoticesModal');
    }

    const dashExportBtn = document.getElementById('exportOverdueNoticesBtn');
    if (dashExportBtn) {
      dashExportBtn.addEventListener('click', openOverdueNoticesModal);
    }

    const copyOverdueBtn = document.getElementById('copyOverdueNoticesBtn');
    if (copyOverdueBtn) {
      copyOverdueBtn.addEventListener('click', async () => {
        const text = document.getElementById('overdueNoticesPreview').value;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
          }
          ui.showToast('Overdue notices copied to clipboard');
        } catch (_) {
          document.getElementById('overdueNoticesPreview').select();
          document.execCommand('copy');
          ui.showToast('Overdue notices copied');
        }
      });
    }

    const downloadOverdueCsvBtn = document.getElementById('downloadOverdueCsvBtn');
    if (downloadOverdueCsvBtn) {
      downloadOverdueCsvBtn.addEventListener('click', () => {
        const exportData = lastOverdueExport || service.generateOverdueNotices();
        const blob = new Blob([exportData.csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'aclc-overdue-notices.csv';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        ui.showToast('Exported aclc-overdue-notices.csv');
      });
    }

    const printOverdueStatementBtn = document.getElementById('printOverdueStatementBtn');
    if (printOverdueStatementBtn) {
      printOverdueStatementBtn.addEventListener('click', () => {
        const docs = root.ACLCLibrary.documents;
        if (!docs) return;
        const exportData = lastOverdueExport || service.generateOverdueNotices();
        docs.printDocument(docs.generateOverdueStatementHtml(exportData));
      });
    }

    // E. Phone-as-Wireless-Scanner Bridge
    function resolveTarget(explicitTarget) {
      if (explicitTarget && explicitTarget !== 'auto') return explicitTarget;
      if (document.getElementById('addBookModal')?.classList.contains('is-open')) return 'addBook';
      if (document.getElementById('addMemberModal')?.classList.contains('is-open')) return 'addMember';
      if (document.getElementById('issueBookModal')?.classList.contains('is-open')) return 'issueBook';
      if (document.getElementById('returnBookModal')?.classList.contains('is-open')) return 'returnBook';
      if (document.getElementById('clearanceModal')?.classList.contains('is-open')) return 'clearance';
      return 'search';
    }

    async function syncFromBackend(deletedIsbn = '') {
      if (!/^https?:$/.test(window.location.protocol)) return;
      const cfg = root.ACLCLibrary && root.ACLCLibrary.config;
      const hasBridge = Boolean(cfg && cfg.scannerBridgeUrl) || /(?:^|;\s*)aclc_bridge=1(?:;|$)/.test(document.cookie || '');
      if (!hasBridge) return;
      try {
        const token = db && db.getAuthToken ? db.getAuthToken() : '';
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch('/api/state/sync', { headers });
        if (!res.ok) return;
        const snap = await res.json();
        if (!snap || !snap.ok) return;

        const cur = state.get();
        let copiesDelta = 0;
        let availDelta = 0;
        if (deletedIsbn) {
          const normDel = deletedIsbn.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          cur.catalogTitles = cur.catalogTitles.filter((b) => {
            const match = String(b.isbn || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() === normDel;
            if (match) {
              copiesDelta -= Number(b.copies || 0);
              availDelta -= Number(b.available || 0);
            }
            return !match;
          });
        }

        cur.catalogTitles.forEach((b, i) => {
          if (!b.id || Number.isNaN(b.id) || String(b.id) === 'NaN') {
            b.id = `book-healed-${Date.now()}-${i}`;
          }
        });
        cur.memberList.forEach((m, i) => {
          if (!m.id || Number.isNaN(m.id) || String(m.id) === 'NaN') {
            m.id = `mem-healed-${Date.now()}-${i}`;
          }
        });

        const existingByIsbn = new Map(
          cur.catalogTitles.map((b) => [String(b.isbn || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(), b])
        );
        (snap.books || []).forEach((b) => {
          const key = String(b.isbn || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
          const prev = existingByIsbn.get(key);
          if (prev) {
            const nextCopies = Number(b.copies || prev.copies || 1);
            const nextAvail = Number(b.available ?? prev.available ?? 1);
            copiesDelta += nextCopies - Number(prev.copies || 0);
            availDelta += nextAvail - Number(prev.available || 0);
            prev.title = b.title;
            prev.author = b.author || prev.author;
            prev.copies = nextCopies;
            prev.available = nextAvail;
            if (b.cover_url) prev.coverUrl = b.cover_url;
          } else {
            const nextCopies = Number(b.copies || 1);
            const nextAvail = Number(b.available ?? 1);
            copiesDelta += nextCopies;
            availDelta += nextAvail;
            cur.catalogTitles.unshift({
              id: b.external_id || (b.id ? `scan-book-${b.id}` : `book-${Date.now()}-${Math.floor(Math.random() * 1000)}`),
              title: b.title,
              author: b.author || '',
              isbn: b.isbn,
              category: b.category || 'General',
              copies: nextCopies,
              available: nextAvail,
              coverIndex: Number(b.cover_index || 1),
              coverUrl: b.cover_url || '',
            });
          }
        });

        const existingMembers = new Set(
          cur.memberList.map((m) => (m.studentId || m.name || '').toLowerCase())
        );
        (snap.members || []).forEach((m) => {
          const key = (m.student_id || m.name || '').toLowerCase();
          if (key && !existingMembers.has(key)) {
            existingMembers.add(key);
            cur.memberList.unshift({
              id: m.external_id || (m.id ? `scan-mem-${m.id}` : `mem-${Date.now()}-${Math.floor(Math.random() * 1000)}`),
              studentId: m.student_id || '',
              name: m.name,
              dept: m.dept || 'BSIT',
              activeLoans: 0,
              status: m.status || 'Active',
            });
          }
        });

        if (Array.isArray(snap.loans)) {
          const serverLoans = snap.loans.map((l, idx) => {
            const matchedBook = cur.catalogTitles.find((b) => b.title.toLowerCase() === String(l.book_title || '').toLowerCase());
            return {
              id: Number(l.id || idx + 1),
              receiptNo: `OR-SCAN-${l.id || idx + 1}`,
              title: l.book_title,
              borrower: l.borrower_name,
              borrowed: l.borrowed_date,
              due: l.due_date,
              status: l.status || 'Borrowed',
              coverIndex: matchedBook ? matchedBook.coverIndex : Number(l.cover_index || 1),
              coverUrl: matchedBook ? (matchedBook.coverUrl || '') : '',
            };
          });
          // Merge server active loans with any local-only loans
          const serverKeys = new Set(serverLoans.map((l) => `${l.title.toLowerCase()}::${l.borrower.toLowerCase()}`));
          const localOnly = cur.borrowedBooks.filter(
            (l) => !String(l.receiptNo || '').startsWith('OR-SCAN-') && !serverKeys.has(`${l.title.toLowerCase()}::${l.borrower.toLowerCase()}`)
          );
          cur.borrowedBooks = [...serverLoans, ...localOnly];
        }

        cur.kpis.totalBooks = Math.max(0, Number(cur.kpis.totalBooks || 0) + copiesDelta);
        cur.kpis.availableCount = Math.max(0, Number(cur.kpis.availableCount || 0) + availDelta);
        cur.kpis.registeredMembers = cur.memberList.length;
        cur.kpis.booksBorrowedCount = cur.borrowedBooks.length;
        cur.kpis.overdueCount = cur.borrowedBooks.filter((l) => l.status === 'Overdue').length;

        state.commit();
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        refreshDatalists();
      } catch (_) {}
    }

    function routeIncomingScan(ev) {
      const code = String(ev.code || '').trim();
      if (!code) return;

      if (ev.target === 'syncClearAll') {
        state.wipeClean();
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        ui.showToast('Library cleared from another device');
        return;
      }

      if (ev.target === 'syncAddBook' || ev.target === 'syncBorrow' || ev.target === 'syncReturn' || ev.target === 'syncDeleteBook') {
        syncFromBackend(ev.target === 'syncDeleteBook' ? code : '');
        const msgMap = {
          syncAddBook: `Synced new book (${code})`,
          syncBorrow: 'Synced borrowed book from scanner',
          syncReturn: 'Synced returned book from scanner',
          syncDeleteBook: `Removed barcode (${code})`,
        };
        ui.showToast(msgMap[ev.target] || 'Synced from scanner');
        return;
      }

      const lastEl = document.getElementById('scannerLastReceived');
      if (lastEl) lastEl.textContent = `Last scan: ${code} (${ev.source || 'scanner'})`;

      const target = resolveTarget(ev.target);
      if (target === 'addBook') {
        if (ev.coverUrl) {
          const safeCover = ui.sanitizeImageUrl(ev.coverUrl);
          if (safeCover) {
            pendingCoverUrl = safeCover;
            const coverRow = document.getElementById('newBookCoverRow');
            const coverImg = document.getElementById('newBookCoverPreview');
            const sourceEl = document.getElementById('newBookLookupSource');
            if (coverRow && coverImg && sourceEl) {
              coverImg.src = safeCover;
              sourceEl.textContent = 'Scanned cover photo';
              coverRow.classList.remove('hidden');
            }
          }
        }
        ui.openModal('addBookModal');
        document.getElementById('newBookIsbn').value = code;
        handleIsbnAutofill(code);
        return;
      }

      if (target === 'addMember') {
        ui.openModal('addMemberModal');
        if (root.ACLCLibrary.idParser) {
          root.ACLCLibrary.idParser.parseId({ text: code }).then((res) => {
            if (res && res.ok) {
              if (res.student_id) document.getElementById('newMemberStudentId').value = res.student_id;
              if (res.full_name) document.getElementById('newMemberName').value = res.full_name;
              if (res.department) document.getElementById('newMemberDept').value = res.department;
            } else {
              document.getElementById('newMemberStudentId').value = code;
            }
          });
        } else {
          document.getElementById('newMemberStudentId').value = code;
        }
        ui.showToast(`Scanned ID: ${code}`);
        return;
      }

      if (target === 'issueBook') {
        ui.openModal('issueBookModal');
        const s = state.get();
        const cleanDigits = code.replace(/[^0-9Xx]/g, '');
        const bookMatch = s.catalogTitles.find(
          (b) => b.isbn.replace(/[^0-9Xx]/g, '') === cleanDigits || b.title.toLowerCase() === code.toLowerCase()
        );
        if (bookMatch || /^(978|979)\d{10}$/.test(cleanDigits)) {
          document.getElementById('issueTitle').value = bookMatch ? bookMatch.title : code;
          ui.showToast(`Scanned book: ${bookMatch ? bookMatch.title : code}`);
        } else {
          const memberMatch = s.memberList.find(
            (m) => String(m.studentId || '').toLowerCase() === code.toLowerCase() || m.name.toLowerCase() === code.toLowerCase()
          );
          document.getElementById('issueBorrower').value = memberMatch ? memberMatch.name : code;
          ui.showToast(`Scanned borrower: ${memberMatch ? memberMatch.name : code}`);
        }
        return;
      }

      if (target === 'returnBook') {
        const s = state.get();
        const cleanDigits = code.replace(/[^0-9Xx]/g, '');
        const bookByIsbn = cleanDigits
          ? s.catalogTitles.find((b) => b.isbn.replace(/[^0-9Xx]/g, '') === cleanDigits)
          : null;
        const memberById = s.memberList.find(
          (m) => String(m.studentId || '').toLowerCase() === code.toLowerCase()
        );
        const searchLower = code.toLowerCase();
        const idx = s.borrowedBooks.findIndex(
          (l) =>
            l.title.toLowerCase().includes(searchLower) ||
            l.borrower.toLowerCase().includes(searchLower) ||
            (bookByIsbn && l.title.toLowerCase() === bookByIsbn.title.toLowerCase()) ||
            (memberById && l.borrower.toLowerCase() === memberById.name.toLowerCase())
        );
        document.getElementById('openReturnBookBtn').click();
        if (idx >= 0) {
          document.getElementById('returnSelect').value = String(idx);
          ui.showToast(`Matched loan for "${s.borrowedBooks[idx].title}"`);
        } else {
          ui.showToast(`No active loan matched "${code}"`);
        }
        return;
      }

      if (target === 'clearance') {
        openClearanceModal(code);
        return;
      }

      // Default: Dashboard Search
      searchInput.value = code;
      clearSearchBtn.classList.remove('hidden');
      state.setUi({ searchQuery: code });
      if (state.getUi().activeView !== 'Dashboard') switchNav('Dashboard');
      else panels.dashboard.render();
      ui.showToast(`Filtered by scan: ${code}`);
    }

    let bulkSyncTimer = null;
    function rescheduleBulkSync() {
      if (bulkSyncTimer) {
        clearInterval(bulkSyncTimer);
        bulkSyncTimer = null;
      }
      const intervalSec = Number(state.get().settings?.syncIntervalSeconds ?? 120);
      if (intervalSec > 0 && db && db.isSupabaseConnected && db.isSupabaseConnected()) {
        bulkSyncTimer = setInterval(() => {
          db.flushSyncQueue(500);
        }, intervalSec * 1000);
      }
    }
    root.ACLCLibrary.rescheduleBulkSync = rescheduleBulkSync;
    root.ACLCLibrary.renderNotifications = renderNotificationsPopover;

    function connectScannerAndSync() {
      if (root.ACLCLibrary.scannerBridge) {
        root.ACLCLibrary.scannerBridge.connect({
          onScan: routeIncomingScan,
          onStatus: (statusText) => {
            const badge = document.getElementById('scannerBridgeStatus');
            if (badge) badge.textContent = statusText;
          },
        });
      }
      syncFromBackend();
      if (service && typeof service.syncOverdueStatuses === 'function') {
        if (service.syncOverdueStatuses() > 0) {
          ui.syncKpis();
          renderActivePanel();
          panels.dashboard.render();
        }
      }
      if (db && db.isSupabaseConnected && db.isSupabaseConnected()) {
        db.syncFromSupabase().then((ok) => {
          if (ok) {
            ui.syncKpis();
            renderActivePanel();
            panels.dashboard.render();
          }
        });
        rescheduleBulkSync();
      }
    }

    const needsAuth = Boolean(db && db.isAuthRequired && db.isAuthRequired() && !db.getAuthToken());
    if (!needsAuth) {
      connectScannerAndSync();
    }

    const openScannerBtn = document.getElementById('openScannerBridgeBtn');
    if (openScannerBtn) {
      openScannerBtn.addEventListener('click', () => {
        const url = root.ACLCLibrary.scannerBridge
          ? root.ACLCLibrary.scannerBridge.getScannerPageUrl()
          : '/scan';
        window.open(url, '_blank', 'noopener');
      });
    }

    const copyScannerUrlBtn = document.getElementById('copyScannerUrlBtn');
    if (copyScannerUrlBtn) {
      copyScannerUrlBtn.addEventListener('click', async () => {
        const val = document.getElementById('scannerUrlText').value;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(val);
          }
          ui.showToast('Scanner link copied');
        } catch (_) {
          document.getElementById('scannerUrlText').select();
          document.execCommand('copy');
          ui.showToast('Scanner link copied');
        }
      });
    }

    const simScanForm = document.getElementById('simulateScanForm');
    if (simScanForm && root.ACLCLibrary.scannerBridge) {
      simScanForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const code = document.getElementById('simScanCode').value;
        const target = document.getElementById('simScanTarget').value;
        ui.closeModal('scannerBridgeModal');
        root.ACLCLibrary.scannerBridge.simulateScan(code, target);
      });
    }

    document.querySelectorAll('[data-sim-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('simScanCode').value = btn.getAttribute('data-sim-preset');
        document.getElementById('simScanTarget').value = btn.getAttribute('data-sim-target');
      });
    });

    // F. Excel (.xls) Import / Export
    let pendingExcelXml = '';
    function syncRevertButton() {
      const revertBtn = document.getElementById('revertExcelImportBtn');
      if (!revertBtn || !root.ACLCLibrary.excel) return;
      revertBtn.classList.toggle('hidden', !root.ACLCLibrary.excel.canRevertImport());
    }

    function openExcelModal() {
      pendingExcelXml = '';
      const previewBox = document.getElementById('excelImportPreviewBox');
      const commitBtn = document.getElementById('commitExcelImportBtn');
      const fileLabel = document.getElementById('importExcelFileName');
      if (previewBox) previewBox.classList.add('hidden');
      if (fileLabel) fileLabel.textContent = 'New vs. duplicate records are previewed before saving';
      if (commitBtn) {
        commitBtn.disabled = true;
        commitBtn.classList.add('opacity-50', 'cursor-not-allowed');
      }
      syncRevertButton();
      ui.openModal('excelImportExportModal');
    }

    const downloadSampleXlsBtn = document.getElementById('downloadSampleXlsBtn');
    if (downloadSampleXlsBtn) {
      downloadSampleXlsBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const resp = await fetch('./ACLC_Ormoc_Library_Test_Workbook.xls');
          if (!resp.ok) throw new Error('Failed');
          const buf = await resp.arrayBuffer();
          const blob = new Blob([buf], { type: 'application/octet-stream' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'ACLC_Ormoc_Library_Test_Workbook.xls';
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
          ui.showToast('Downloaded sample workbook');
        } catch (_) {
          ui.showToast('Could not download sample workbook');
        }
      });
    }

    const chooseExcelBtn = document.getElementById('chooseExcelFileBtn');
    const importExcelInput = document.getElementById('importExcelFileInput');
    if (chooseExcelBtn && importExcelInput) {
      chooseExcelBtn.addEventListener('click', () => importExcelInput.click());
    }
    if (importExcelInput && root.ACLCLibrary.excel) {
      importExcelInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const fileLabel = document.getElementById('importExcelFileName');
        if (fileLabel) fileLabel.textContent = file.name;

        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || '');
          const preview = root.ACLCLibrary.excel.previewImport(text);
          const previewBox = document.getElementById('excelImportPreviewBox');
          const commitBtn = document.getElementById('commitExcelImportBtn');
          if (!preview.ok) {
            pendingExcelXml = '';
            if (previewBox) {
              previewBox.innerHTML = `<p class="text-[#B91C1C]">${ui.escapeHtml(preview.error)}</p>`;
              previewBox.classList.remove('hidden');
            }
            if (commitBtn) {
              commitBtn.disabled = true;
              commitBtn.classList.add('opacity-50', 'cursor-not-allowed');
            }
            return;
          }
          pendingExcelXml = text;
          const sm = preview.summary;
          if (previewBox) {
            previewBox.innerHTML = `
              <div class="font-medium text-[#111827] mb-1">Import Preview (${preview.totalNew} new · ${preview.totalDuplicates} duplicates skipped)</div>
              <div class="grid grid-cols-2 gap-1.5 text-[#374151] tabular-nums">
                <div>Books: <strong>${sm.books.newCount}</strong> new / ${sm.books.duplicateCount} dup</div>
                <div>Members: <strong>${sm.members.newCount}</strong> new / ${sm.members.duplicateCount} dup</div>
                <div>Loans: <strong>${sm.loans.newCount}</strong> new / ${sm.loans.duplicateCount} dup</div>
                <div>Calendar: <strong>${sm.calendar.newCount}</strong> new / ${sm.calendar.duplicateCount} dup</div>
              </div>
            `;
            previewBox.classList.remove('hidden');
          }
          if (commitBtn) {
            const canCommit = preview.totalNew > 0;
            commitBtn.disabled = !canCommit;
            commitBtn.classList.toggle('opacity-50', !canCommit);
            commitBtn.classList.toggle('cursor-not-allowed', !canCommit);
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });
    }

    const commitExcelBtn = document.getElementById('commitExcelImportBtn');
    if (commitExcelBtn && root.ACLCLibrary.excel) {
      commitExcelBtn.addEventListener('click', () => {
        if (!pendingExcelXml) return;
        const res = root.ACLCLibrary.excel.commitImport(pendingExcelXml);
        if (!res.ok) {
          ui.showToast(res.error || 'Import failed');
          return;
        }
        pendingExcelXml = '';
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        refreshDatalists();
        renderAcademicCalendar();
        syncRevertButton();
        ui.closeModal('excelImportExportModal');
        if (db && db.isSupabaseConnected && db.isSupabaseConnected()) {
          db.flushSyncQueue(500).then((syncRes) => {
            ui.showToast(`Imported ${res.imported} records to Supabase (${syncRes.flushed || 0} synced)`);
          });
        } else {
          ui.showToast(`Imported ${res.imported} records (${res.skippedDuplicates} duplicates skipped)`);
        }
      });
    }

    const revertExcelBtn = document.getElementById('revertExcelImportBtn');
    if (revertExcelBtn && root.ACLCLibrary.excel) {
      revertExcelBtn.addEventListener('click', () => {
        const res = root.ACLCLibrary.excel.revertLastImport();
        if (!res.ok) {
          ui.showToast(res.error);
          return;
        }
        ui.syncKpis();
        renderActivePanel();
        panels.dashboard.render();
        refreshDatalists();
        renderAcademicCalendar();
        syncRevertButton();
        ui.closeModal('excelImportExportModal');
        ui.showToast('Reverted last Excel import');
      });
    }

    // G. Full-Screen Auth Gate (when AUTH_REQUIRED=true)
    function formatNameFromEmail(email) {
      const clean = String(email || '').trim();
      if (!clean) return 'Librarian Admin';
      const local = clean.split('@')[0] || clean;
      const words = local
        .replace(/[._-]+/g, ' ')
        .replace(/\d+$/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (words.length === 0) return local;
      return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    }

    function extractEmailFromJwt(token) {
      const parts = String(token || '').split('.');
      if (parts.length !== 3) return '';
      try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(b64));
        return String(payload.email || '').trim();
      } catch (_) {
        return '';
      }
    }

    function applyProfileFromEmail(email) {
      if (!email) return;
      const displayName = formatNameFromEmail(email);
      const nameLabel = document.getElementById('profileNameLabel');
      if (nameLabel) nameLabel.textContent = displayName;
      const dropName = document.getElementById('profileDropdownName');
      if (dropName) dropName.textContent = displayName;
      const roleEl = document.getElementById('profileDropdownRole');
      if (roleEl) roleEl.textContent = email;
      const avatarImg = document.getElementById('profileAvatarImg');
      if (avatarImg) {
        let hash = 0;
        for (let i = 0; i < email.length; i += 1) hash = (hash * 31 + email.charCodeAt(i)) >>> 0;
        avatarImg.src = `./assets/avatars/avatar-${(hash % 5) + 1}.png`;
        avatarImg.alt = displayName;
      }
    }

    const existingToken = db && db.getAuthToken ? db.getAuthToken() : '';
    if (existingToken) {
      applyProfileFromEmail(extractEmailFromJwt(existingToken));
    }

    const appShell = document.getElementById('appShell');
    if (db && db.isAuthRequired && db.isAuthRequired() && !db.getAuthToken()) {
      if (appShell) appShell.classList.add('hidden');
      ui.openModal('authGateModal');
    }
    const authGateForm = document.getElementById('authGateForm');
    if (authGateForm) {
      authGateForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('authGateEmail').value.trim();
        const password = document.getElementById('authGatePassword').value;
        const errEl = document.getElementById('authGateError');
        if (errEl) errEl.classList.add('hidden');
        try {
          const cfg = root.ACLCLibrary && root.ACLCLibrary.config;
          const useSupabase = cfg && typeof cfg.hasSupabaseAuth === 'function' && cfg.hasSupabaseAuth();
          const resp = useSupabase
            ? await fetch(`${cfg.supabaseUrl.replace(/\/$/, '')}/auth/v1/token?grant_type=password`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  apikey: cfg.supabaseAnonKey,
                },
                body: JSON.stringify({ email, password }),
              })
            : await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password }),
              });
          const data = await resp.json().catch(() => ({}));
          const token = useSupabase ? data.access_token : data.token;
          if (!resp.ok || (useSupabase ? !token : !data.ok)) {
            if (errEl) {
              errEl.textContent = data.error_description || data.msg || data.error || 'Sign-in failed';
              errEl.classList.remove('hidden');
            }
            return;
          }
          if (db && token) db.setAuthToken(token);
          applyProfileFromEmail(email || extractEmailFromJwt(token));

          ui.closeModal('authGateModal');
          const splash = document.getElementById('authLoadingSplash');
          const rimLayer = document.getElementById('authGateRimLayer');
          if (splash) {
            splash.classList.remove('hidden');
            splash.setAttribute('aria-hidden', 'false');
          }
          if (rimLayer) {
            rimLayer.classList.remove('is-revealing');
            void rimLayer.offsetWidth;
            rimLayer.classList.add('is-revealing');
          }
          const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          await new Promise((resolve) => setTimeout(resolve, reducedMotion ? 50 : 1050));

          if (splash) {
            splash.classList.add('hidden');
            splash.setAttribute('aria-hidden', 'true');
          }
          if (rimLayer) rimLayer.classList.remove('is-revealing');
          if (appShell) appShell.classList.remove('hidden');
          ui.syncKpis();
          renderActivePanel();
          panels.dashboard.render();
          connectScannerAndSync();
          ui.showToast('Signed in');
        } catch (_) {
          if (errEl) {
            errEl.textContent = 'Authentication server unreachable';
            errEl.classList.remove('hidden');
          }
        }
      });
    }

    root.ACLCLibrary.openClearanceModal = openClearanceModal;
    root.ACLCLibrary.openOverdueNoticesModal = openOverdueNoticesModal;
    root.ACLCLibrary.openExcelModal = openExcelModal;
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.switchNav = switchNav;
  root.ACLCLibrary.init = init;

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', init);
  }
})(typeof window !== 'undefined' ? window : globalThis);
