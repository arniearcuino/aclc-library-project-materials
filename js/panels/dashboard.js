/**
 * Dashboard Panel — Recently Borrowed Table & Loan Detail Drawer
 */
(function (root) {
  'use strict';

  function render() {
    const { state, ui, animate } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();

    const tbody = document.getElementById('borrowedTableBody');
    const empty = document.getElementById('emptyBorrowedState');
    const resetBtn = document.getElementById('viewAllBorrowedBtn');
    const exportOverdueBtn = document.getElementById('exportOverdueNoticesBtn');
    const tabAll = document.getElementById('tabAllLoans');
    const tabOverdue = document.getElementById('tabOverdueLoans');
    if (!tbody) return;

    const q = (uiState.searchQuery || '').trim().toLowerCase();
    resetBtn.classList.toggle('hidden', q.length === 0 && !uiState.showOverdueOnly);
    if (exportOverdueBtn) {
      const hasOverdue = s.borrowedBooks.some((b) => b.status === 'Overdue');
      exportOverdueBtn.classList.toggle('hidden', !(uiState.showOverdueOnly && hasOverdue));
    }

    if (uiState.showOverdueOnly) {
      tabAll.className = 'px-3 py-1 rounded-[6px] text-[12.5px] font-medium text-[#6B7280] hover:text-[#111827] transition-colors';
      tabOverdue.className = 'px-3 py-1 rounded-[6px] text-[12.5px] font-medium bg-white text-[#B91C1C] shadow-sm transition-colors';
      tabAll.setAttribute('aria-selected', 'false');
      tabOverdue.setAttribute('aria-selected', 'true');
    } else {
      tabAll.className = 'px-3 py-1 rounded-[6px] text-[12.5px] font-medium bg-white text-[#111827] shadow-sm transition-colors';
      tabOverdue.className = 'px-3 py-1 rounded-[6px] text-[12.5px] font-medium text-[#6B7280] hover:text-[#111827] transition-colors';
      tabAll.setAttribute('aria-selected', 'true');
      tabOverdue.setAttribute('aria-selected', 'false');
    }

    const filtered = s.borrowedBooks
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (uiState.showOverdueOnly && item.status !== 'Overdue') return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.borrower.toLowerCase().includes(q) ||
          item.status.toLowerCase().includes(q)
        );
      });

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      const emptyTitle = document.getElementById('emptyBorrowedTitle');
      const emptySub = document.getElementById('emptyBorrowedSubtitle');
      const emptyImport = document.getElementById('emptyImportExcelBtn');
      const emptyClear = document.getElementById('emptyClearFilterBtn');
      const isCleanSlate = s.borrowedBooks.length === 0 && !q && !uiState.showOverdueOnly;
      if (emptyTitle) emptyTitle.textContent = isCleanSlate ? 'Sorry, nothing added yet' : 'No matching borrowed books';
      if (emptySub) emptySub.textContent = isCleanSlate ? 'Import an Excel workbook or issue your first book.' : 'Adjust your search or switch back to all loans.';
      if (emptyImport) emptyImport.classList.toggle('hidden', !isCleanSlate);
      if (emptyClear) emptyClear.classList.toggle('hidden', isCleanSlate);
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    const svc = root.ACLCLibrary.service;
    tbody.innerHTML = filtered
      .map(({ item, idx }) => {
        const pillClass =
          item.status === 'Overdue'
            ? 'bg-[#FDE8E8] text-[#B91C1C]'
            : 'bg-[#E6F4EA] text-[#166534]';
        const cover = svc && svc.resolveBookCover
          ? svc.resolveBookCover(s, item.title, item.coverIndex, item.coverUrl)
          : { coverIndex: item.coverIndex, coverUrl: item.coverUrl };

        return `
          <tr data-loan-idx="${idx}" class="stagger-target hover:bg-[#F9FBFA] transition-colors cursor-pointer">
            <td class="py-3 pl-5 pr-3">
              <div class="flex items-center gap-3">
                ${ui.createBookCover(cover.coverIndex, cover.coverUrl)}
                <span class="font-medium text-[#111827] leading-snug">${ui.escapeHtml(item.title)}</span>
              </div>
            </td>
            <td class="py-3 px-3 text-[#374151] whitespace-nowrap">${ui.escapeHtml(item.borrower)}</td>
            <td class="py-3 px-3 text-[#6B7280] whitespace-nowrap tabular-nums">${ui.escapeHtml(item.borrowed)}</td>
            <td class="py-3 px-3 text-[#6B7280] whitespace-nowrap tabular-nums">${ui.escapeHtml(item.due)}</td>
            <td class="py-3 pl-3 pr-5 text-right whitespace-nowrap">
              <span class="inline-block min-w-[72px] text-center rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${pillClass}">
                ${ui.escapeHtml(item.status)}
              </span>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('tr[data-loan-idx]').forEach((row) => {
      row.addEventListener('click', () => openLoanDetail(Number(row.getAttribute('data-loan-idx'))));
    });

    animate.animateStagger(tbody, 'tr');
  }

  function openLoanDetail(idx) {
    const { state, ui, service, documents } = root.ACLCLibrary;
    const s = state.get();
    const item = s.borrowedBooks[idx];
    if (!item) return;

    state.setUi({ selectedLoanIdx: idx });
    const pillClass =
      item.status === 'Overdue' ? 'bg-[#FDE8E8] text-[#B91C1C]' : 'bg-[#E6F4EA] text-[#166534]';

    const toggleLabel = item.status === 'Overdue' ? 'Mark On-Time' : 'Mark Overdue';
    const cover = service && service.resolveBookCover
      ? service.resolveBookCover(s, item.title, item.coverIndex, item.coverUrl)
      : { coverIndex: item.coverIndex, coverUrl: item.coverUrl };
    const fineInfo = service && service.computeLoanFine
      ? service.computeLoanFine(item)
      : { isOverdue: item.status === 'Overdue', daysOverdue: 0, fineRate: 10, fineAmount: 0 };

    const fineSectionHtml =
      fineInfo.isOverdue && fineInfo.fineAmount > 0
        ? `
      <div class="rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] p-3.5 space-y-2.5">
        <div class="flex items-center justify-between text-[12.5px]">
          <span class="font-semibold text-[#991B1B]">Overdue Fine Settlement</span>
          <span class="text-[#B91C1C] tabular-nums">${fineInfo.daysOverdue} day${fineInfo.daysOverdue === 1 ? '' : 's'} × ₱${fineInfo.fineRate}/day</span>
        </div>
        <div class="flex items-center justify-between text-[13px]">
          <span class="text-[#7F1D1D]">Fine Due</span>
          <span class="font-bold text-[#991B1B] tabular-nums">₱${fineInfo.fineAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        </div>
        <div class="flex items-center justify-between gap-3 pt-1">
          <label for="drawerCashTendered" class="text-[12.5px] font-medium text-[#7F1D1D]">Money Received (₱)</label>
          <input id="drawerCashTendered" type="number" min="0" step="1" value="${fineInfo.fineAmount}" class="w-28 h-[36px] border border-[#FCA5A5] rounded-[8px] px-2.5 text-right font-semibold text-[#111827] bg-white tabular-nums focus:outline-none focus:border-[#B91C1C]" />
        </div>
        <div class="flex items-center justify-between text-[13px] pt-1 border-t border-[#FECACA]">
          <span class="font-medium text-[#7F1D1D]">Change</span>
          <span id="drawerChangeDisplay" class="font-bold text-[#166534] tabular-nums">₱0.00</span>
        </div>
        <div class="pt-1 flex justify-end">
          <button type="button" id="drawerPrintPaymentSlipBtn" class="tactile-secondary min-h-[34px] px-3 rounded-[7px] border border-[#FCA5A5] bg-white text-[12px] font-medium text-[#991B1B] hover:bg-[#FEE2E2]">
            Print Payment Slip
          </button>
        </div>
      </div>`
        : '';

    const drawerReturnBtn = document.getElementById('drawerReturnBtn');
    if (drawerReturnBtn) {
      drawerReturnBtn.textContent = fineInfo.isOverdue && fineInfo.fineAmount > 0 ? 'Pay Fine & Return' : 'Return Book';
    }

    document.getElementById('loanDetailBody').innerHTML = `
      <div class="flex items-start gap-3.5 pb-4 border-b border-[#EEF2EF]">
        ${ui.createBookCover(cover.coverIndex, cover.coverUrl)}
        <div>
          <div class="text-[15px] font-semibold text-[#111827] leading-snug">${ui.escapeHtml(item.title)}</div>
          <span class="inline-block mt-2 rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${pillClass}">${ui.escapeHtml(item.status)}</span>
        </div>
      </div>
      <div class="divide-y divide-[#F1F5F2]">
        <div class="py-3 flex justify-between gap-4">
          <span class="text-[#6B7280]">Receipt No.</span>
          <span class="font-medium text-[#111827] tabular-nums">${ui.escapeHtml(item.receiptNo || item.id || '—')}</span>
        </div>
        <div class="py-3 flex justify-between gap-4">
          <span class="text-[#6B7280]">Borrower</span>
          <span class="font-medium text-[#111827] text-right">${ui.escapeHtml(item.borrower)}</span>
        </div>
        <div class="py-3 flex justify-between gap-4">
          <span class="text-[#6B7280]">Date Borrowed</span>
          <span class="font-medium text-[#111827] tabular-nums">${ui.escapeHtml(item.borrowed)}</span>
        </div>
        <div class="py-3 flex justify-between gap-4">
          <span class="text-[#6B7280]">Due Date</span>
          <span class="font-medium text-[#111827] tabular-nums">${ui.escapeHtml(item.due)}</span>
        </div>
      </div>
      ${fineSectionHtml}
      <div class="pt-2 flex flex-wrap gap-2">
        <button type="button" id="drawerPrintReceiptBtn" class="tactile-secondary min-h-[38px] px-3 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#374151] hover:bg-[#F5F7F5]">
          Print Receipt
        </button>
        <button type="button" id="drawerScanReturnBtn" class="tactile-secondary min-h-[38px] px-3 rounded-[8px] border border-[#0284C7]/40 bg-[#F0F9FF] text-[12.5px] font-medium text-[#0369A1] hover:bg-[#E0F2FE]">
          Scan to Return (/scan)
        </button>
      </div>
      <details id="drawerAdjustLoanDetails" class="pt-2 border-t border-[#F1F5F2]">
        <summary class="cursor-pointer text-[12.5px] font-medium text-[#6B7280] hover:text-[#111827] select-none py-1">
          Adjust Loan / Status
        </summary>
        <div class="pt-2 flex flex-wrap gap-2">
          <button type="button" id="drawerRenewBtn" class="tactile-secondary min-h-[38px] px-3 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
            Renew (+7 days)
          </button>
          <button type="button" id="drawerToggleOverdueBtn" class="tactile-secondary min-h-[38px] px-3 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#B91C1C] hover:bg-[#FEF5F5]">
            ${toggleLabel}
          </button>
        </div>
      </details>
    `;

    const cashInput = document.getElementById('drawerCashTendered');
    const changeDisplay = document.getElementById('drawerChangeDisplay');
    if (cashInput && changeDisplay) {
      const updateChange = () => {
        const tendered = parseFloat(cashInput.value);
        if (Number.isNaN(tendered)) {
          changeDisplay.textContent = `Short ₱${fineInfo.fineAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          changeDisplay.className = 'font-bold text-[#B91C1C] tabular-nums';
          return;
        }
        const diff = tendered - fineInfo.fineAmount;
        if (diff < 0) {
          changeDisplay.textContent = `Short ₱${Math.abs(diff).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          changeDisplay.className = 'font-bold text-[#B91C1C] tabular-nums';
        } else {
          changeDisplay.textContent = `₱${diff.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          changeDisplay.className = 'font-bold text-[#166534] tabular-nums';
        }
      };
      cashInput.addEventListener('input', updateChange);
    }

    const printPaymentBtn = document.getElementById('drawerPrintPaymentSlipBtn');
    if (printPaymentBtn && documents && documents.generatePaymentReceiptHtml) {
      printPaymentBtn.addEventListener('click', () => {
        const tendered = cashInput ? parseFloat(cashInput.value) || fineInfo.fineAmount : fineInfo.fineAmount;
        documents.printDocument(
          documents.generatePaymentReceiptHtml({
            ...item,
            daysOverdue: fineInfo.daysOverdue,
            fineRate: fineInfo.fineRate,
            fineAmount: fineInfo.fineAmount,
            tendered,
            change: Math.max(0, tendered - fineInfo.fineAmount),
          })
        );
      });
    }

    document.getElementById('drawerRenewBtn').addEventListener('click', () => {
      const snap = root.ACLCLibrary.service.captureLoanSnapshot ? root.ACLCLibrary.service.captureLoanSnapshot() : null;
      const res = root.ACLCLibrary.service.renewLoan(idx, 7);
      if (res.ok) {
        ui.syncKpis();
        render();
        if (state.getUi().activeView === 'Circulation') {
          root.ACLCLibrary.panels.circulation.render(document.getElementById('secondaryContent'));
        }
        openLoanDetail(idx);
        ui.showToast(`Extended due date to ${res.data.due}`, snap ? {
          actionLabel: 'Undo',
          onAction: () => {
            root.ACLCLibrary.service.restoreLoanSnapshot(snap);
            ui.syncKpis();
            render();
            if (state.getUi().activeView === 'Circulation') {
              root.ACLCLibrary.panels.circulation.render(document.getElementById('secondaryContent'));
            }
            openLoanDetail(idx);
            ui.showToast('Undid renewal');
          },
        } : undefined);
      }
    });

    document.getElementById('drawerToggleOverdueBtn').addEventListener('click', () => {
      const snap = root.ACLCLibrary.service.captureLoanSnapshot ? root.ACLCLibrary.service.captureLoanSnapshot() : null;
      const res = root.ACLCLibrary.service.toggleLoanStatus(idx);
      if (res.ok) {
        ui.syncKpis();
        render();
        if (state.getUi().activeView === 'Circulation') {
          root.ACLCLibrary.panels.circulation.render(document.getElementById('secondaryContent'));
        }
        openLoanDetail(idx);
        ui.showToast(`Marked as ${res.data.status}`, snap ? {
          actionLabel: 'Undo',
          onAction: () => {
            root.ACLCLibrary.service.restoreLoanSnapshot(snap);
            ui.syncKpis();
            render();
            if (state.getUi().activeView === 'Circulation') {
              root.ACLCLibrary.panels.circulation.render(document.getElementById('secondaryContent'));
            }
            openLoanDetail(idx);
            ui.showToast('Undid status change');
          },
        } : undefined);
      }
    });

    const printReceiptBtn = document.getElementById('drawerPrintReceiptBtn');
    if (printReceiptBtn && documents) {
      printReceiptBtn.addEventListener('click', () => {
        documents.printDocument(documents.generateBorrowingReceiptHtml(item));
      });
    }

    const scanReturnBtn = document.getElementById('drawerScanReturnBtn');
    if (scanReturnBtn) {
      scanReturnBtn.addEventListener('click', () => {
        const matchBook = (s.catalogTitles || []).find(
          (b) => b.title.trim().toLowerCase() === item.title.trim().toLowerCase()
        );
        const baseUrl = root.ACLCLibrary.scannerBridge
          ? root.ACLCLibrary.scannerBridge.getScannerPageUrl()
          : '/scan';
        const sep = baseUrl.includes('?') ? '&' : '?';
        const codeParam = matchBook && matchBook.isbn ? `&code=${encodeURIComponent(matchBook.isbn)}` : '';
        window.open(`${baseUrl}${sep}action=return${codeParam}`, '_blank', 'noopener');
      });
    }

    ui.openModal('loanDetailDrawer');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.dashboard = { render, openLoanDetail };
})(typeof window !== 'undefined' ? window : globalThis);
