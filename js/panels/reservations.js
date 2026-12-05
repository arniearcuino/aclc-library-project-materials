/**
 * Reservations Panel — Create, Fulfill (Issue), and Cancel Reservations
 */
(function (root) {
  'use strict';

  function render(container) {
    const { state, ui, service, animate } = root.ACLCLibrary;
    const s = state.get();

    container.innerHTML = `
      <div class="bg-white border border-[#E5ECE7] rounded-[12px] overflow-hidden">
        <div class="px-6 py-4 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <h2 class="text-[16px] font-semibold text-[#111827]">Book Reservations (${s.reservations.length})</h2>
          <button type="button" id="panelAddReservationBtn" class="tactile-btn min-h-[42px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
            New Reservation
          </button>
        </div>

        ${
          s.reservations.length === 0
            ? `<div class="py-12 px-6 text-center">
                 <p class="text-[14px] font-medium text-[#111827]">Sorry, nothing added yet</p>
                 <p class="text-[13px] text-[#6B7280] mt-1">Create a reservation when a student requests an unavailable title.</p>
                 <button type="button" id="emptyAddReservationBtn" class="tactile-secondary mt-4 min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                   New Reservation
                 </button>
               </div>`
            : `<div id="reservationsListBody" class="divide-y divide-[#F1F5F2] text-[13px]">
                 ${s.reservations
                   .map((r) => {
                     const badgeClass =
                       r.status === 'Ready for Pickup'
                         ? 'bg-[#E6F4EA] text-[#166534]'
                         : 'bg-[#FEF3C7] text-[#B45309]';
                     const cover = service.resolveBookCover
                       ? service.resolveBookCover(s, r.title, 1, r.coverUrl)
                       : { coverIndex: 1, coverUrl: r.coverUrl };
                     return `
                       <div class="stagger-target px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#F9FBFA] transition-colors">
                         <div class="flex items-center gap-3 min-w-0">
                           ${ui.createBookCover(cover.coverIndex, cover.coverUrl)}
                           <div>
                             <div class="font-medium text-[#111827]">${ui.escapeHtml(r.title)}</div>
                             <div class="text-[12px] text-[#6B7280] tabular-nums">${ui.escapeHtml(r.requester)} (${ui.escapeHtml(r.dept)}) · Requested ${ui.escapeHtml(r.requestedDate)}</div>
                           </div>
                         </div>
                         <div class="flex items-center gap-3 shrink-0">
                           <span class="inline-block rounded-full px-2.5 py-1 text-[12px] font-medium leading-none ${badgeClass}">${ui.escapeHtml(r.status)}</span>
                           <button type="button" data-scan-issue-res="${ui.escapeHtml(r.id)}" class="text-[12.5px] font-medium text-[#0369A1] hover:underline">Scan to Issue</button>
                           <button type="button" data-fulfill-res="${ui.escapeHtml(r.id)}" class="text-[12.5px] font-medium text-[#14532D] hover:underline">Issue Now</button>
                           <button type="button" data-cancel-res="${ui.escapeHtml(r.id)}" class="text-[12.5px] font-medium text-[#B91C1C] hover:underline">Cancel</button>
                         </div>
                       </div>
                     `;
                   })
                   .join('')}
               </div>`
        }
      </div>
    `;

    const addBtn = document.getElementById('panelAddReservationBtn');
    if (addBtn) addBtn.addEventListener('click', () => ui.openModal('addReservationModal'));

    const emptyBtn = document.getElementById('emptyAddReservationBtn');
    if (emptyBtn) emptyBtn.addEventListener('click', () => ui.openModal('addReservationModal'));

    container.querySelectorAll('[data-scan-issue-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const resId = btn.getAttribute('data-scan-issue-res');
        const reservation = s.reservations.find((r) => String(r.id) === String(resId));
        if (!reservation) return;
        const matchBook = (s.catalogTitles || []).find(
          (b) => b.title.trim().toLowerCase() === reservation.title.trim().toLowerCase()
        );
        const baseUrl = root.ACLCLibrary.scannerBridge
          ? root.ACLCLibrary.scannerBridge.getScannerPageUrl()
          : '/scan';
        const sep = baseUrl.includes('?') ? '&' : '?';
        const codeParam = matchBook && matchBook.isbn ? `&code=${encodeURIComponent(matchBook.isbn)}` : '';
        const reqParam = reservation.requester ? `&requester=${encodeURIComponent(reservation.requester)}` : '';
        window.open(`${baseUrl}${sep}action=borrow${codeParam}${reqParam}`, '_blank', 'noopener');
      });
    });

    container.querySelectorAll('[data-fulfill-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = service.fulfillReservation(btn.getAttribute('data-fulfill-res'));
        if (res.ok) {
          ui.syncKpis();
          root.ACLCLibrary.panels.dashboard.render();
          render(container);
          ui.showToast(`Issued "${res.data.title}" to ${res.data.borrower}`);
        } else {
          ui.showToast(res.error || 'Could not fulfill reservation');
        }
      });
    });

    container.querySelectorAll('[data-cancel-res]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = service.cancelReservation(btn.getAttribute('data-cancel-res'));
        if (res.ok) {
          ui.syncKpis();
          render(container);
          ui.showToast(`Cancelled reservation for "${res.data.title}"`);
        }
      });
    });

    animate.animateStagger(container.querySelector('#reservationsListBody'), '.stagger-target');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.reservations = { render };
})(typeof window !== 'undefined' ? window : globalThis);
