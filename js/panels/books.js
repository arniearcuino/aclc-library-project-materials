/**
 * Books Catalog Panel — Full CRUD (Create, Read/Search, Update, Delete, Quick Issue)
 */
(function (root) {
  'use strict';

  function openEditBookModal(bookId) {
    const { state, ui } = root.ACLCLibrary;
    const book = state.get().catalogTitles.find((b) => b.id === bookId);
    if (!book) return;

    state.setUi({ editingBookId: bookId });
    document.getElementById('editBookTitle').value = book.title;
    document.getElementById('editBookAuthor').value = book.author || '';
    document.getElementById('editBookIsbn').value = book.isbn || '';
    document.getElementById('editBookCategory').value = book.category || 'General';
    document.getElementById('editBookCopies').value = book.copies;

    const coverUrlInput = document.getElementById('editBookCoverUrl');
    const coverPreview = document.getElementById('editBookCoverPreview');
    const removeCoverBtn = document.getElementById('removeEditBookCoverBtn');
    const safeUrl = ui.sanitizeImageUrl ? ui.sanitizeImageUrl(book.coverUrl || '') : (book.coverUrl || '');
    if (coverUrlInput) coverUrlInput.value = safeUrl;
    if (coverPreview) {
      const n = (((Number(book.coverIndex) || 1) - 1) % 10) + 1;
      coverPreview.src = safeUrl || `./covers/cover-${n}.webp`;
    }
    if (removeCoverBtn) removeCoverBtn.classList.toggle('hidden', !safeUrl);

    if (root.ACLCLibrary.refreshEditBookDirty) {
      root.ACLCLibrary.refreshEditBookDirty();
    }
    ui.openModal('editBookModal');
  }

  function openQuickIssueForBook(bookTitle) {
    const { state, ui } = root.ACLCLibrary;
    const issueTitle = document.getElementById('issueTitle');
    const issueDue = document.getElementById('issueDue');
    if (issueTitle) issueTitle.value = bookTitle;
    if (issueDue) issueDue.value = ui.addDaysFormatted(state.get().settings.loanPeriodDays);
    ui.openModal('issueBookModal');
  }

  function render(container) {
    const { state, ui, animate, documents } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();
    const q = (uiState.booksQuery || '').trim().toLowerCase();
    const sortState = uiState.booksSort || { key: '', step: 0 };

    const filtered = s.catalogTitles.filter((b) => {
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.isbn || '').toLowerCase().includes(q) ||
        (b.category || '').toLowerCase().includes(q)
      );
    });

    const bookGetters = {
      title: (b) => b.title || '',
      isbn: (b) => b.isbn || '',
      category: (b) => b.category || 'General',
      copies: (b) => Number(b.copies) || 0,
      available: (b) => Number(b.available) || 0,
    };
    const sorted = ui.sortRows(filtered, sortState, bookGetters);

    const thBtn = (key, label, alignRight = false) => {
      const ind = ui.sortIndicator(sortState, key);
      return `<button type="button" data-books-sort="${key}" class="inline-flex items-center gap-1 font-medium hover:text-[#111827] ${alignRight ? 'ml-auto' : ''}">${label}<span class="text-[#14532D]">${ind}</span></button>`;
    };

    container.innerHTML = `
      <div class="bg-white border border-[#E5ECE7] rounded-[12px] overflow-hidden">
        <div class="px-6 py-4 border-b border-[#EEF2EF] flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3 flex-1 min-w-[220px]">
            <h2 class="text-[16px] font-semibold text-[#111827]">Book Catalog</h2>
            <input
              id="booksSearchInput"
              type="text"
              value="${ui.escapeHtml(uiState.booksQuery || '')}"
              placeholder="Filter title, author, or ISBN..."
              class="h-[38px] w-full max-w-[260px] border border-[#DCE4DF] rounded-[8px] px-3 text-[13px] focus:outline-none focus:border-[#14532D]"
            />
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="openExcelModalBtn" class="tactile-secondary min-h-[42px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#374151] hover:bg-[#F5F7F5]">
              Import / Export .xls
            </button>
            <button type="button" id="printBarcodeSheetBtn" class="tactile-secondary min-h-[42px] px-3.5 rounded-[8px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
              Barcode Sheet
            </button>
            <button type="button" id="panelAddBookBtn" class="tactile-btn min-h-[42px] px-4 rounded-[8px] bg-[#0E4623] text-white text-[13px] font-semibold">
              Add Book
            </button>
          </div>
        </div>
        ${
          sorted.length === 0
            ? `<div class="py-12 px-6 text-center">
                 <p class="text-[14px] font-medium text-[#111827]">${s.catalogTitles.length === 0 ? 'Sorry, nothing added yet' : 'No matching books'}</p>
                 <p class="text-[13px] text-[#6B7280] mt-1">${s.catalogTitles.length === 0 ? 'Import an Excel workbook or add your first book to the catalog.' : 'Clear your filter or add a new book to the catalog.'}</p>
                 <div class="mt-4 flex flex-wrap justify-center gap-2.5">
                   ${
                     s.catalogTitles.length === 0
                       ? `<button type="button" id="booksEmptyImportBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">Import Excel</button>`
                       : `<button type="button" id="booksResetFilterBtn" class="tactile-secondary min-h-[40px] px-4 rounded-[8px] border border-[#DCE4DF] text-[13px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">Show all books</button>`
                   }
                 </div>
               </div>`
            : `<div class="overflow-x-auto">
                 <table class="w-full text-[13px] border-collapse min-w-[700px]">
                   <thead>
                     <tr class="border-b border-[#EEF2EF] text-[12px] font-medium text-[#6B7280] bg-[#FAFBF9]">
                       <th class="text-left py-2.5 pl-6 pr-3">${thBtn('title', 'Title')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('isbn', 'ISBN')}</th>
                       <th class="text-left py-2.5 px-3">${thBtn('category', 'Category')}</th>
                       <th class="text-right py-2.5 px-3">${thBtn('copies', 'Total', true)}</th>
                       <th class="text-right py-2.5 px-3">${thBtn('available', 'Available', true)}</th>
                       <th class="text-right py-2.5 pl-3 pr-6">Actions</th>
                     </tr>
                   </thead>
                   <tbody id="booksTableBody" class="divide-y divide-[#F1F5F2]">
                     ${sorted
                       .map(
                         (b) => `
                       <tr class="stagger-target hover:bg-[#F9FBFA] transition-colors">
                         <td class="py-3 pl-6 pr-3">
                           <div class="flex items-center gap-3">
                             ${ui.createBookCover(b.coverIndex, b.coverUrl)}
                             <div>
                               <div class="font-medium text-[#111827]">${ui.escapeHtml(b.title)}</div>
                               <div class="text-[12px] text-[#6B7280]">${ui.escapeHtml(b.author || '')}</div>
                             </div>
                           </div>
                         </td>
                         <td class="py-3 px-3 text-[#6B7280] tabular-nums whitespace-nowrap">${ui.escapeHtml(b.isbn)}</td>
                         <td class="py-3 px-3 text-[#374151] whitespace-nowrap">${ui.escapeHtml(b.category || 'General')}</td>
                         <td class="py-3 px-3 text-right tabular-nums">${Number(b.copies) || 0}</td>
                         <td class="py-3 px-3 text-right font-medium ${b.available > 0 ? 'text-[#166534]' : 'text-[#B91C1C]'} tabular-nums">${Number(b.available) || 0}</td>
                         <td class="py-3 pl-3 pr-6 text-right whitespace-nowrap space-x-3">
                           <button type="button" data-issue-book="${ui.escapeHtml(b.title)}" class="text-[12.5px] font-medium text-[#14532D] hover:underline ${b.available <= 0 ? 'opacity-40 pointer-events-none' : ''}">Issue</button>
                           <button type="button" data-barcode-book="${ui.escapeHtml(b.id)}" class="text-[12.5px] font-medium text-[#374151] hover:underline">Barcode</button>
                           <button type="button" data-edit-book="${ui.escapeHtml(b.id)}" class="text-[12.5px] font-medium text-[#374151] hover:underline">Edit</button>
                           <button type="button" data-delete-book="${ui.escapeHtml(b.id)}" class="text-[12.5px] font-medium text-[#B91C1C] hover:underline">Delete</button>
                         </td>
                       </tr>
                     `
                       )
                       .join('')}
                   </tbody>
                 </table>
               </div>`
        }
      </div>
    `;

    document.getElementById('panelAddBookBtn').addEventListener('click', () => ui.openModal('addBookModal'));

    const excelBtn = document.getElementById('openExcelModalBtn');
    if (excelBtn && root.ACLCLibrary.openExcelModal) {
      excelBtn.addEventListener('click', () => root.ACLCLibrary.openExcelModal());
    }

    const sheetBtn = document.getElementById('printBarcodeSheetBtn');
    if (sheetBtn && documents) {
      sheetBtn.addEventListener('click', () => {
        if (sorted.length === 0) {
          ui.showToast('No books to print');
          return;
        }
        documents.printDocument(documents.generateBarcodeSheetHtml(sorted));
      });
    }

    container.querySelectorAll('[data-books-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-books-sort');
        const groupVals = key === 'category' ? ui.getDistinctValues(filtered, bookGetters.category) : null;
        state.setUi({ booksSort: ui.cycleSort(uiState.booksSort, key, groupVals) });
        render(container);
      });
    });

    const searchEl = document.getElementById('booksSearchInput');
    if (searchEl) {
      searchEl.addEventListener('input', (e) => {
        state.setUi({ booksQuery: e.target.value });
        render(container);
        const nextInput = document.getElementById('booksSearchInput');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
        }
      });
    }

    const emptyImportBtn = document.getElementById('booksEmptyImportBtn');
    if (emptyImportBtn && root.ACLCLibrary.openExcelModal) {
      emptyImportBtn.addEventListener('click', () => root.ACLCLibrary.openExcelModal());
    }

    const resetBtn = document.getElementById('booksResetFilterBtn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        state.setUi({ booksQuery: '', booksSort: { key: '', step: 0 } });
        render(container);
      });
    }

    container.querySelectorAll('[data-issue-book]').forEach((btn) => {
      btn.addEventListener('click', () => openQuickIssueForBook(btn.getAttribute('data-issue-book')));
    });

    container.querySelectorAll('[data-barcode-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-barcode-book');
        const book = s.catalogTitles.find((b) => b.id === id);
        if (book && documents) {
          documents.printDocument(documents.generateBarcodeLabelHtml(book));
        }
      });
    });

    container.querySelectorAll('[data-edit-book]').forEach((btn) => {
      btn.addEventListener('click', () => openEditBookModal(btn.getAttribute('data-edit-book')));
    });

    container.querySelectorAll('[data-delete-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-book');
        const target = s.catalogTitles.find((b) => b.id === id);
        if (!target) return;
        state.setUi({ deletingTarget: { type: 'book', id, label: target.title } });
        document.getElementById('confirmDeleteText').textContent = `Remove "${target.title}" from the catalog?`;
        ui.openModal('confirmDeleteModal');
      });
    });

    animate.animateStagger(container.querySelector('#booksTableBody'), 'tr');
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.books = { render, openEditBookModal };
})(typeof window !== 'undefined' ? window : globalThis);
