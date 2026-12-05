/**
 * Settings Panel — Editable Library Policy & Progressive-Disclosure Advanced Rules
 */
(function (root) {
  'use strict';

  function render(container) {
    const { state, ui, service } = root.ACLCLibrary;
    const { settings } = state.get();
    let draftDepartments = (service.getDepartments ? service.getDepartments() : ['BSIT', 'BSBA', 'BSED', 'Faculty']).slice();

    const renderDeptChipsMarkup = (depts) =>
      depts
        .map(
          (d) => `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F5F7F5] border border-[#DCE4DF] text-[12px] font-medium text-[#111827]">
            ${ui.escapeHtml(d)}
            <button type="button" data-remove-dept="${ui.escapeHtml(d)}" class="text-[#6B7280] hover:text-[#B91C1C] ml-0.5 leading-none" aria-label="Remove ${ui.escapeHtml(d)}">&times;</button>
          </span>`
        )
        .join('');

    container.innerHTML = `
      <div class="space-y-6 max-w-[600px]">
        <form id="settingsPolicyForm" class="bg-white border border-[#E5ECE7] rounded-[12px] p-6">
          <div class="flex items-center justify-between gap-4 pb-4 border-b border-[#EEF2EF]">
            <h2 class="text-[16px] font-semibold text-[#111827]">Library Policy</h2>
            <button type="submit" id="saveSettingsBtn" class="tactile-btn min-h-[44px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
              Save Policy
            </button>
          </div>

          <div class="divide-y divide-[#F1F5F2] text-[13px]">
            <div class="py-4 flex items-center justify-between gap-4">
              <div>
                <label for="settingLoanDays" class="font-medium text-[#111827] block">Standard Loan Period (days)</label>
                <div class="text-[12px] text-[#6B7280]">Default borrowing window for students</div>
              </div>
              <input id="settingLoanDays" type="number" min="1" max="90" value="${settings.loanPeriodDays}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-semibold text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
            </div>

            <div class="py-4 flex items-center justify-between gap-4">
              <div>
                <label for="settingFineRate" class="font-medium text-[#111827] block">Overdue Fine Rate (₱ / day)</label>
                <div class="text-[12px] text-[#6B7280]">Daily charge per overdue book</div>
              </div>
              <input id="settingFineRate" type="number" min="0" step="1" value="${settings.overdueFineRate}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-semibold text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
            </div>

            <div class="py-4 flex items-center justify-between gap-4">
              <div>
                <label for="settingExamPeriod" class="font-medium text-[#111827] block">Active Exam Period</label>
                <div class="text-[12px] text-[#6B7280]">Displayed on semester clearance checks &amp; triggers alert</div>
              </div>
              <select id="settingExamPeriod" class="h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] font-medium text-[#111827] bg-white focus:outline-none focus:border-[#14532D]">
                ${['Prelim', 'Midterm', 'Pre-Final', 'Final']
                  .map((p) => `<option value="${p}" ${(settings.activeExamPeriod || 'Midterm') === p ? 'selected' : ''}>${p}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <label for="newDeptInput" class="font-medium text-[#111827] block">Departments</label>
                <div class="text-[12px] text-[#6B7280]">Available in Register Member, Edit Member, and Reservations</div>
                <input id="settingDepartmentsValue" type="hidden" data-dirty-track value="${ui.escapeHtml(JSON.stringify(draftDepartments))}" />
                <div id="settingsDeptChips" class="mt-2 flex flex-wrap gap-1.5">
                  ${renderDeptChipsMarkup(draftDepartments)}
                </div>
              </div>
              <div class="flex items-center gap-2">
                <input id="newDeptInput" type="text" data-dirty-ignore placeholder="e.g. BSCS, BSHM" class="w-40 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] focus:outline-none focus:border-[#14532D]" />
                <button type="button" id="addDeptBtn" class="tactile-secondary h-[38px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                  Add
                </button>
              </div>
            </div>
            <div class="py-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <label for="settingSyncInterval" class="font-medium text-[#111827] block">Cloud Bulk Sync Interval</label>
                <div class="text-[12px] text-[#6B7280]">Coalesces edits in batches of 500 rows (<span id="pendingSyncCount" class="tabular-nums font-medium text-[#111827]">${root.ACLCLibrary.db?.getPendingSyncCount ? root.ACLCLibrary.db.getPendingSyncCount() : 0}</span> pending)</div>
              </div>
              <div class="flex items-center gap-2">
                <select id="settingSyncInterval" class="h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] font-medium text-[#111827] bg-white focus:outline-none focus:border-[#14532D]">
                  ${[
                    { val: 30, label: 'Every 30s' },
                    { val: 120, label: 'Every 2 min' },
                    { val: 300, label: 'Every 5 min' },
                    { val: 0, label: 'Manual only' },
                  ]
                    .map((opt) => `<option value="${opt.val}" ${Number(settings.syncIntervalSeconds ?? 120) === opt.val ? 'selected' : ''}>${opt.label}</option>`)
                    .join('')}
                </select>
                <button type="button" id="syncNowBtn" class="tactile-secondary h-[38px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                  Sync Now
                </button>
              </div>
            </div>
          </div>

          <details class="mt-4 pt-4 border-t border-[#EEF2EF] text-[13px]">
            <summary class="cursor-pointer font-medium text-[#14532D] select-none">Advanced Circulation Rules</summary>
            <div class="mt-4 space-y-4">
              <div class="flex items-center justify-between gap-4">
                <label for="settingMaxLoans" class="text-[#374151]">Maximum concurrent loans per student</label>
                <input id="settingMaxLoans" type="number" min="1" max="20" value="${settings.maxConcurrentLoans}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-medium text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
              </div>
              <div class="flex items-center justify-between gap-4">
                <label for="settingFacultyDays" class="text-[#374151]">Faculty extended loan window (days)</label>
                <input id="settingFacultyDays" type="number" min="1" max="180" value="${settings.facultyLoanDays}" class="w-24 h-[38px] border border-[#DCE4DF] rounded-[8px] px-3 text-right font-medium text-[#111827] tabular-nums focus:outline-none focus:border-[#14532D]" />
              </div>
              <div class="pt-3 border-t border-[#F1F5F2] flex items-center justify-between gap-4">
                <span class="text-[#6B7280]">Restore sample catalog and loan records</span>
                <button type="button" id="resetDemoDataBtn" class="tactile-secondary min-h-[40px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#B91C1C] hover:bg-[#FEF5F5]">
                  Reset Sample Data
                </button>
              </div>
            </div>
          </details>
        </form>

        <div class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 text-[13px] flex flex-wrap items-center justify-between gap-4">
          <div>
            <div class="font-semibold text-[#111827]">Simulate Notification</div>
            <div class="text-[12px] text-[#6B7280]">Trigger a test clearance alert on the notification bell</div>
          </div>
          <button type="button" id="simulateNotifBtn" class="tactile-secondary min-h-[42px] px-4 rounded-[8px] border border-[#DCE4DF] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
            Simulate Notification
          </button>
        </div>

        <details id="dangerZoneDetails" class="bg-white border border-[#F3D1D1] rounded-[12px] p-6 text-[13px]">
          <summary class="cursor-pointer font-semibold text-[#B91C1C] select-none">Danger Zone</summary>
          <form id="dangerZoneResetForm" class="mt-4 pt-4 border-t border-[#F9E4E4] space-y-3">
            <p class="text-[12.5px] text-[#374151]">Permanently clear all catalog books, members, loans, and reservations to start with a clean slate.</p>
            <div class="flex flex-wrap items-center gap-2.5">
              <input id="dangerZoneConfirmInput" type="text" placeholder="Type RESET to confirm" autocomplete="off" class="flex-1 min-w-[180px] h-[44px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] focus:outline-none focus:border-[#B91C1C]" />
              <button type="submit" id="dangerZoneResetBtn" disabled class="tactile-secondary min-h-[44px] px-4 rounded-[8px] border border-[#E5B4B4] text-[13px] font-semibold text-[#B91C1C] opacity-50 cursor-not-allowed hover:bg-[#FEF5F5]">
                Clear All Data
              </button>
            </div>
          </form>
        </details>
      </div>
    `;

    const policyForm = document.getElementById('settingsPolicyForm');
    const saveBtn = document.getElementById('saveSettingsBtn');
    const deptChipsEl = document.getElementById('settingsDeptChips');
    const deptHiddenInput = document.getElementById('settingDepartmentsValue');
    const dirtyHandle = ui.bindDirtySave(policyForm, saveBtn);

    const syncDraftDepartments = () => {
      if (deptChipsEl) {
        deptChipsEl.innerHTML = renderDeptChipsMarkup(draftDepartments);
      }
      if (deptHiddenInput) {
        deptHiddenInput.value = JSON.stringify(draftDepartments);
      }
      if (typeof dirtyHandle.sync === 'function') {
        dirtyHandle.sync();
      }
    };

    policyForm.addEventListener('submit', (e) => {
      e.preventDefault();
      service.updateSettings({
        loanPeriodDays: document.getElementById('settingLoanDays').value,
        overdueFineRate: document.getElementById('settingFineRate').value,
        maxConcurrentLoans: document.getElementById('settingMaxLoans').value,
        facultyLoanDays: document.getElementById('settingFacultyDays').value,
        activeExamPeriod: document.getElementById('settingExamPeriod').value,
        syncIntervalSeconds: document.getElementById('settingSyncInterval').value,
        departments: draftDepartments,
      });
      draftDepartments = (service.getDepartments ? service.getDepartments() : draftDepartments).slice();
      syncDraftDepartments();
      dirtyHandle.refresh();
      if (typeof root.ACLCLibrary.refreshDepartmentSelects === 'function') {
        root.ACLCLibrary.refreshDepartmentSelects();
      }
      if (typeof root.ACLCLibrary.renderNotifications === 'function') {
        root.ACLCLibrary.renderNotifications();
      }
      if (typeof root.ACLCLibrary.rescheduleBulkSync === 'function') {
        root.ACLCLibrary.rescheduleBulkSync();
      }
      ui.showToast('Library policy saved');
    });

    const addDeptBtn = document.getElementById('addDeptBtn');
    const newDeptInput = document.getElementById('newDeptInput');
    const handleAddDraftDept = () => {
      if (!newDeptInput) return;
      const clean = String(newDeptInput.value || '').trim();
      if (!clean) {
        ui.showToast('Department name is required.');
        return;
      }
      if (draftDepartments.some((d) => d.toLowerCase() === clean.toLowerCase())) {
        ui.showToast(`"${clean}" already exists.`);
        return;
      }
      draftDepartments.push(clean);
      newDeptInput.value = '';
      syncDraftDepartments();
    };

    if (addDeptBtn && newDeptInput) {
      addDeptBtn.addEventListener('click', handleAddDraftDept);
      newDeptInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleAddDraftDept();
        }
      });
    }

    if (deptChipsEl) {
      deptChipsEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-remove-dept]');
        if (!btn) return;
        const dept = btn.getAttribute('data-remove-dept');
        if (draftDepartments.length <= 1) {
          ui.showToast('At least one department must remain.');
          return;
        }
        const target = String(dept || '').trim().toLowerCase();
        draftDepartments = draftDepartments.filter((d) => d.toLowerCase() !== target);
        syncDraftDepartments();
      });
    }

    const syncNowBtn = document.getElementById('syncNowBtn');
    if (syncNowBtn) {
      syncNowBtn.addEventListener('click', async () => {
        const { db } = root.ACLCLibrary;
        if (!db || !db.isSupabaseConnected || !db.isSupabaseConnected()) {
          ui.showToast('Sign in with Supabase to sync cloud data.', 'error');
          return;
        }
        syncNowBtn.disabled = true;
        syncNowBtn.textContent = 'Syncing…';
        try {
          const flushRes = await db.flushSyncQueue(500);
          await db.syncFromSupabase();
          const countEl = document.getElementById('pendingSyncCount');
          if (countEl) countEl.textContent = String(db.getPendingSyncCount());
          ui.syncKpis();
          ui.showToast(`Cloud sync complete (${flushRes.flushed || 0} pushed)`);
        } finally {
          syncNowBtn.disabled = false;
          syncNowBtn.textContent = 'Sync Now';
        }
      });
    }

    document.getElementById('resetDemoDataBtn').addEventListener('click', () => {
      state.reset();
      ui.syncKpis();
      root.ACLCLibrary.panels.dashboard.render();
      render(container);
      ui.showToast('Sample data restored');
    });

    const simulateNotifBtn = document.getElementById('simulateNotifBtn');
    if (simulateNotifBtn) {
      simulateNotifBtn.addEventListener('click', () => {
        const s = state.get();
        const examPeriod = (s.settings && s.settings.activeExamPeriod) || 'Midterm';
        const overdueAccounts = (s.borrowedBooks || []).filter((b) => b.status === 'Overdue').length;
        s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
        s.notifications.unshift({
          id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: `${examPeriod} Clearance Alert`,
          detail:
            overdueAccounts > 0
              ? `${overdueAccounts} overdue loan(s) flagged for ${examPeriod} semester clearance.`
              : `Test notification triggered for ${examPeriod} semester clearance.`,
          time: 'Just now',
          read: false,
          type: 'clearance',
        });
        if (s.notifications.length > 30) {
          s.notifications.length = 30;
        }
        state.commit();
        if (typeof root.ACLCLibrary.renderNotifications === 'function') {
          root.ACLCLibrary.renderNotifications();
        }
        ui.showToast('Simulated notification triggered');
      });
    }

    const dzInput = document.getElementById('dangerZoneConfirmInput');
    const dzBtn = document.getElementById('dangerZoneResetBtn');
    const dzForm = document.getElementById('dangerZoneResetForm');
    if (dzInput && dzBtn && dzForm) {
      dzInput.addEventListener('input', () => {
        const ready = dzInput.value.trim() === 'RESET';
        dzBtn.disabled = !ready;
        dzBtn.classList.toggle('opacity-50', !ready);
        dzBtn.classList.toggle('cursor-not-allowed', !ready);
      });
      dzForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (dzInput.value.trim() !== 'RESET') return;
        state.wipeClean();
        const { db } = root.ACLCLibrary;
        if (db && db.isSupabaseConnected && db.isSupabaseConnected() && db.clearSupabaseAll) {
          await db.clearSupabaseAll();
        }
        try {
          const cfg = root.ACLCLibrary && root.ACLCLibrary.config;
          const hasBridge =
            Boolean(cfg && cfg.scannerBridgeUrl) ||
            /(?:^|;\s*)aclc_bridge=1(?:;|$)/.test(document.cookie || '');
          if (hasBridge) {
            const token = db && db.getAuthToken ? db.getAuthToken() : '';
            await fetch('/api/state/push', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify({ action: 'clearAll', data: {} }),
            }).catch(() => {});
          }
        } catch (_) {}
        ui.syncKpis();
        root.ACLCLibrary.panels.dashboard.render();
        render(container);
        ui.showToast('All library data cleared (local & cloud)');
      });
    }
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.settings = { render };
})(typeof window !== 'undefined' ? window : globalThis);
