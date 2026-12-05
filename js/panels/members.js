/**
 * Members Panel — Full CRUD (Create, Read/Filter, Update, Delete)
 */
(function (root) {
  'use strict';

  function openEditMemberModal(memberId) {
    const { state, ui } = root.ACLCLibrary;
    const member = state.get().memberList.find((m) => m.id === memberId);
    if (!member) return;

    state.setUi({ editingMemberId: memberId });
    document.getElementById('editMemberStudentId').value = member.studentId || '';
    document.getElementById('editMemberName').value = member.name;
    document.getElementById('editMemberDept').value = member.dept || 'BSIT';
    document.getElementById('editMemberStatus').value = member.status || 'Active';
    if (root.ACLCLibrary.refreshEditMemberDirty) {
      root.ACLCLibrary.refreshEditMemberDirty();
    }
    ui.openModal('editMemberModal');
  }

  function render(container) {
    const { state, ui, service, animate } = root.ACLCLibrary;
    if (service && typeof service.syncMemberActivityStatuses === 'function') {
      service.syncMemberActivityStatuses();
    }
    const s = state.get();
    const uiState = state.getUi();
    const q = (uiState.membersQuery || '').trim().toLowerCase();
    const deptFilter = uiState.membersDept || 'All';
    const sortState = uiState.membersSort || { key: '', step: 0 };

    const filtered = s.memberList.filter((m) => {
      if (deptFilter !== 'All' && m.dept !== deptFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.studentId || '').toLowerCase().includes(q) ||
        (m.dept || '').toLowerCase().includes(q)
      );
    });

    const memberGetters = {
      studentId: (m) => m.studentId || '',
      name: (m) => m.name || '',
      dept: (m) => m.dept || '',
      activeLoans: (m) => Number(m.activeLoans) || 0,
      status: (m) => m.status || 'Active',
    };
    const sorted = ui.sortRows(filtered, sortState, memberGetters);

    const thBtn = (key, label, alignRight = false) => {
      const ind = ui.sortIndicator(sortState, key);
      return `<button type="button" data-members-sort="${key}" class="inline-flex items-center gap-1 font-medium hover:text-[#111827] ${alignRight ? 'ml-auto' : ''}">${label}<span class="text-[#14532D]">${ind}</span></button>`;
    };

    container.innerHTML = `
      <div class="bg-white border border-[#E5ECE7] rounded-[12px] overflow-hidden">
        <div class="px-6 py-4 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
            <h2 class="text-[16px] font-semibold text-[#111827]">Library Members</h2>
            <input
              id="membersSearchInput"
              type="text"
              value="${ui.escapeHtml(uiState.membersQuery || '')}"
              placeholder="Search name or ID..."
              class="h-[38px] w-full max-w-[220px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] focus:outline-none focus:border-[#14532D]"
            />
            <select id="membersDeptSelect" class="h-[38px] border border-[#DCE4DF] rounded-[8px] px-2.5 text-[13px] bg-white focus:outline-none focus:border-[#14532D]">
              <option value="All" ${deptFilter === 'All' ? 'selected' : ''}>All Departments</option>
              ${(service.getDepartments ? service.getDepartments() : ['BSIT', 'BSBA', 'BSED', 'Faculty'])
                .map((d) => `<option value="${ui.escapeHtml(d)}" ${deptFilter === d ? 'selected' : ''}>${ui.escapeHtml(d)}</option>`)
                .join('')}
            </select>
          </div>
          <div class="flex items-center gap-2.5">
            <button type="button" id="openClearanceModalBtn" class="tactile-secondary min-h-[42px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
              Clearance Check
            </button>
            <button type="button" id="panelAddMemberBtn" class="tactile-btn min-h-[42px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
              Register Member
            </button>
          </div>
        </div>
        ${
          sorted.length === 0
            ? `<div class="py-12 px-6 text-center">
                 <p class="text-[14px] font-medium text-[#111827]">${s.memberList.length === 0 ? 'Sorry, nothing added yet' : 'No matching members'}</p>
                 <p class="text-[13px] text-[#6B7280] mt-1">${s.memberList.length === 0 ? 'Import an Excel workbook or register your first member.' : 'Adjust the filter or register a new library member.'}</p>
                 <div class="mt-4 flex flex-wrap justify-center gap-2.5">
                   ${
                     s.memberList.length === 0
                       ? `<button type="button" id="membersEmptyImportBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">Import Excel</button>`
                       : `<button type="button" id="membersResetFilterBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">Show all members</button>`
                   }
                 </div>
               </div>`
            : `<div class="overflow-x-auto">
                 <table class="w-full text-[13px] border-collapse min-w-[600px]">
                   <thead>
                     <tr class="border-b border-[#EEF2EF] text-[12px] font-medium text-[#6B7280] bg-[#FAFBF9]">
                       <th class="text-left py-2.5 pl-6 pr-3">${thBtn('studentId', 'ID')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('name', 'Member Name')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('dept', 'Department')}</th>
                       <th class="text-right py-2.5 px-3">${thBtn('activeLoans', 'Active Loans', true)}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('status', 'Status')}</th>
                       <th class="text-right py-2.5 pl-3 pr-6">Actions</th>
                     </tr>
                   </thead>
                   <tbody id="membersTableBody" class="divide-y divide-[#F1F5F2]">
                     ${sorted
                       .map((m) => {
                         const statusClass =
                           m.status === 'Inactive'
                             ? 'bg-[#FDE8E8] text-[#B91C1C]'
                             : 'bg-[#E6F4EA] text-[#166534]';
                         return `
                       <tr class="stagger-target hover:bg-[#F9FBFA] transition-colors">
                         <td class="py-3 pl-6 pr-3 text-[#6B7280] tabular-nums whitespace-nowrap">${ui.escapeHtml(m.studentId || '—')}</td>
                         <td class="py-3 px-3 font-medium text-[#111827]">${ui.escapeHtml(m.name)}</td>
                         <td class="py-3 px-3 text-[#6B7280]">${ui.escapeHtml(m.dept)}</td>
                         <td class="py-3 px-3 text-right tabular-nums">${Number(m.activeLoans) || 0}</td>
                         <td class="py-3 px-3 whitespace-nowrap">
                           <span class="inline-block rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${statusClass}">${ui.escapeHtml(m.status || 'Active')}</span>
                         </td>
                         <td class="py-3 pl-3 pr-6 text-right whitespace-nowrap space-x-3">
                           <button type="button" data-clearance-member="${ui.escapeHtml(m.studentId || m.name)}" class="text-[12.5px] font-medium text-[#14532D] hover:underline">Clearance</button>
                           <button type="button" data-edit-member="${ui.escapeHtml(m.id)}" class="text-[12.5px] font-medium text-[#374151] hover:underline">Edit</button>
                           <button type="button" data-delete-member="${ui.escapeHtml(m.id)}" class="text-[12.5px] font-medium text-[#B91C1C] hover:underline">Remove</button>
                         </td>
                       </tr>
                     `;
                       })
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </div>
    `;

    document.getElementById('panelAddMemberBtn').addEventListener('click', () => ui.openModal('addMemberModal'));

    container.querySelectorAll('[data-members-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-members-sort');
        const groupVals = (key === 'dept' || key === 'status') ? ui.getDistinctValues(filtered, memberGetters[key]) : null;
        state.setUi({ membersSort: ui.cycleSort(uiState.membersSort, key, groupVals) });
        render(container);
      });
    });

    const openClearanceBtn = document.getElementById('openClearanceModalBtn');
    if (openClearanceBtn && root.ACLCLibrary.openClearanceModal) {
      openClearanceBtn.addEventListener('click', () => root.ACLCLibrary.openClearanceModal(''));
    }

    container.querySelectorAll('[data-clearance-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (root.ACLCLibrary.openClearanceModal) {
          root.ACLCLibrary.openClearanceModal(btn.getAttribute('data-clearance-member'));
        }
      });
    });

    const searchEl = document.getElementById('membersSearchInput');
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        state.setUi({ membersQuery: e.target.value });
        render(container);
        const next = document.getElementById('membersSearchInput');
        if (next) {
          next.focus();
          next.setSelectionRange(next.value.length, next.value.length);
        }
      });
    }

    const deptEl = document.getElementById('membersDeptSelect');
    if (deptEl) {
      deptEl.addEventListener('change', (e) => {
        state.setUi({ membersDept: e.target.value });
        render(container);
      });
    }

    const emptyImportBtn = document.getElementById('membersEmptyImportBtn');
    if (emptyImportBtn && root.ACLCLibrary.openExcelModal) {
      emptyImportBtn.addEventListener('click', () => root.ACLCLibrary.openExcelModal());
    }

    const resetBtn = document.getElementById('membersResetFilterBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.setUi({ membersQuery: '', membersDept: 'All' });
        render(container);
      });
    }

    container.querySelectorAll('[data-edit-member]').forEach((btn) => {
      btn.addEventListener('click', () => openEditMemberModal(btn.getAttribute('data-edit-member')));
    });

    container.querySelectorAll('[data-delete-member]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-member');
        const target = s.memberList.find((m) => m.id === id);
        if (!target) return;
        state.setUi({ deletingTarget: { type: 'member', id, label: target.name } });
        document.getElementById('confirmDeleteText').textContent = `Remove "${target.name}" from registered members?`;
        ui.openModal('confirmDeleteModal');
      });
    });

    animate.animateStagger(container.querySelector('#membersTableBody'), 'tr');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.members = { render, openEditMemberModal };
})(typeof window !== 'undefined' ? window : globalThis);
