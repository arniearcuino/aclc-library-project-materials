/**
 * Circulation Panel — Active Loans Filter, Inspect, Renew, and Return
 */
(function (root) {
  'use strict';

  function render(container) {
    const { state, ui, service, animate } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();
    const filter = uiState.circulationFilter || 'All';
    const sortState = uiState.circulationSort || { key: '', step: 0 };

    const items = s.borrowedBooks
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => filter === 'All' || item.status === filter);

    const circGetters = {
      title: ({ item }) => item.title || '',
      borrower: ({ item }) => item.borrower || '',
      due: ({ item }) => item.due || '',
      status: ({ item }) => item.status || '',
    };
    const sorted = ui.sortRows(items, sortState, circGetters);

    const thBtn = (key, label) => {
      const ind = ui.sortIndicator(sortState, key);
      return `<button type="button" data-circ-sort="${key}" class="inline-flex items-center gap-1 font-medium hover:text-[#111827]">${label}<span class="text-[#14532D]">${ind}</span></button>`;
    };

    container.innerHTML = `
      <div class="bg-white border border-[#E5ECE7] rounded-[12px] overflow-hidden">
        <div class="px-6 py-4 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-4">
            <h2 class="text-[16px] font-semibold text-[#111827]">Active Circulation (${s.borrowedBooks.length})</h2>
            <div class="inline-flex gap-1 bg-[#F5F7F5] p-1 rounded-[8px]" role="tablist" aria-label="Circulation filter">
              ${['All', 'Borrowed', 'Overdue']
                .map((tab) => {
                  const active = filter === tab;
                  return `<button type="button" data-circ-tab="${tab}" class="px-3 py-1 rounded-[6px] text-[12.5px] font-medium transition-colors ${
                    active ? 'bg-white text-[#111827] shadow-sm' : 'text-[#6B7280] hover:text-[#111827]'
                  }">${tab}</button>`;
                })
                .join('')}
            </div>
          </div>
          <div class="flex items-center gap-2.5">
            ${
              filter === 'Overdue'
                ? `<button type="button" id="circExportOverdueBtn" class="tactile-secondary min-h-[42px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#B91C1C] hover:bg-[#FEF5F5]">Export Overdue Notices</button>`
                : ''
            }
            <button type="button" id="circIssueBtn" class="tactile-btn min-h-[42px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
              Issue Book
            </button>
          </div>
        </div>

        ${
          sorted.length === 0
            ? `<div class="py-12 px-6 text-center">
                 <p class="text-[14px] font-medium text-[#111827]">${s.borrowedBooks.length === 0 ? 'Sorry, nothing added yet' : `No ${filter.toLowerCase()} loans`}</p>
                 <p class="text-[13px] text-[#6B7280] mt-1">${s.borrowedBooks.length === 0 ? 'Import an Excel workbook or issue a book to start circulation.' : 'Issue a book or switch filter to view other loans.'}</p>
                 <div class="mt-4 flex flex-wrap justify-center gap-2.5">
                   ${
                     s.borrowedBooks.length === 0
                       ? `<button type="button" id="circEmptyImportBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">Import Excel</button>`
                       : `<button type="button" id="circResetBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">View all loans</button>`
                   }
                 </div>
               </div>`
            : `<div class="overflow-x-auto">
                 <table class="w-full text-[13px] border-collapse min-w-[640px]">
                   <thead>
                     <tr class="border-b border-[#EEF2EF] text-[12px] font-medium text-[#6B7280] bg-[#FAFBF9]">
                       <th class="text-left py-2.5 pl-6 pr-3">${thBtn('title', 'Book')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('borrower', 'Borrower')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('due', 'Due Date')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('status', 'Status')}</th>
                       <th class="text-right py-2.5 pl-3 pr-6">Actions</th>
                     </tr>
                   </thead>
                   <tbody id="circListBody" class="divide-y divide-[#F1F5F2]">
                     ${sorted
                       .map(({ item, idx }) => {
                         const pillClass =
                           item.status === 'Overdue'
                             ? 'bg-[#FDE8E8] text-[#B91C1C]'
                             : 'bg-[#E6F4EA] text-[#166534]';
                         const cover = service.resolveBookCover
                           ? service.resolveBookCover(s, item.title, item.coverIndex, item.coverUrl)
                           : { coverIndex: item.coverIndex, coverUrl: item.coverUrl };
                         return `
                           <tr class="stagger-target hover:bg-[#F9FBFA] transition-colors">
                             <td class="py-3 pl-6 pr-3">
                               <div class="flex items-center gap-3 min-w-0">
                                 ${ui.createBookCover(cover.coverIndex, cover.coverUrl)}
                                 <span class="font-medium text-[#111827] truncate">${ui.escapeHtml(item.title)}</span>
                               </div>
                             </td>
                             <td class="py-3 px-3 text-[#374151] whitespace-nowrap">${ui.escapeHtml(item.borrower)}</td>
                             <td class="py-3 px-3 text-[#6B7280] tabular-nums whitespace-nowrap">${ui.escapeHtml(item.due)}</td>
                             <td class="py-3 px-3 whitespace-nowrap">
                               <span class="inline-block rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${pillClass}">${ui.escapeHtml(item.status)}</span>
                             </td>
                             <td class="py-3 pl-3 pr-6 text-right whitespace-nowrap space-x-3">
                               <button type="button" data-circ-inspect="${idx}" class="text-[12.5px] font-medium text-[#374151] hover:underline">Inspect</button>
                               <button type="button" data-circ-renew="${idx}" class="text-[12.5px] font-medium text-[#14532D] hover:underline">Renew</button>
                               <button type="button" data-circ-return="${idx}" class="text-[12.5px] font-medium text-[#B91C1C] hover:underline">Return</button>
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

    document.getElementById('circIssueBtn').addEventListener('click', () => ui.openModal('issueBookModal'));

    container.querySelectorAll('[data-circ-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-circ-sort');
        const groupVals = key === 'status' ? ui.getDistinctValues(items, circGetters.status) : null;
        state.setUi({ circulationSort: ui.cycleSort(uiState.circulationSort, key, groupVals) });
        render(container);
      });
    });

    const exportOverdueBtn = document.getElementById('circExportOverdueBtn');
    if (exportOverdueBtn && root.ACLCLibrary.openOverdueNoticesModal) {
      exportOverdueBtn.addEventListener('click', () => root.ACLCLibrary.openOverdueNoticesModal());
    }

    const circEmptyImportBtn = document.getElementById('circEmptyImportBtn');
    if (circEmptyImportBtn && root.ACLCLibrary.openExcelModal) {
      circEmptyImportBtn.addEventListener('click', () => root.ACLCLibrary.openExcelModal());
    }

    const resetBtn = document.getElementById('circResetBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.setUi({ circulationFilter: 'All', circulationSort: { key: '', step: 0 } });
        render(container);
      });
    }

    container.querySelectorAll('[data-circ-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.setUi({ circulationFilter: btn.getAttribute('data-circ-tab') });
        render(container);
      });
    });

    container.querySelectorAll('[data-circ-inspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        root.ACLCLibrary.panels.dashboard.openLoanDetail(Number(btn.getAttribute('data-circ-inspect')));
      });
    });

    container.querySelectorAll('[data-circ-renew]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = service.renewLoan(Number(btn.getAttribute('data-circ-renew')), 7);
        if (res.ok) {
          ui.syncKpis();
          root.ACLCLibrary.panels.dashboard.render();
          render(container);
          ui.showToast(`Extended due date to ${res.data.due}`);
        }
      });
    });

    container.querySelectorAll('[data-circ-return]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-circ-return'));
        const select = document.getElementById('returnSelect');
        const verifyRow = document.getElementById('returnVerifyRow');
        const verifyInput = document.getElementById('returnVerifyId');
        if (select) {
          select.innerHTML = s.borrowedBooks
            .map((b, i) => `<option value="${i}">${ui.escapeHtml(b.title)} — ${ui.escapeHtml(b.borrower)}</option>`)
            .join('');
          select.value = String(idx);
          select.disabled = true;
          select.classList.add('bg-[#F5F7F5]', 'cursor-not-allowed', 'text-[#374151]');
        }
        if (verifyRow && verifyInput) {
          verifyRow.classList.remove('hidden');
          verifyInput.required = true;
          verifyInput.value = '';
        }
        ui.openModal('returnBookModal');
      });
    });

    animate.animateStagger(container.querySelector('#circListBody'), '.stagger-target');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.circulation = { render };
})(typeof window !== 'undefined' ? window : globalThis);
