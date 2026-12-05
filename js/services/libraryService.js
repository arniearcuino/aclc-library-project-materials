/**
 * Library Domain & CRUD Service
 * Centralizes Create, Read, Update, Delete operations for Books, Members, Loans, Reservations, Settings, and Notifications.
 */
(function (root) {
  'use strict';

  function getStateApi() {
    return root.ACLCLibrary.state;
  }

  function getUi() {
    return root.ACLCLibrary.ui;
  }

  function genId(prefix) {
    return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  }

  function findCatalogBookByTitle(state, title) {
    const t = String(title || '').trim().toLowerCase();
    return state.catalogTitles.find((b) => b.title.trim().toLowerCase() === t);
  }

  function findMemberByName(state, name) {
    const n = String(name || '').trim().toLowerCase();
    return state.memberList.find((m) => m.name.trim().toLowerCase() === n);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function queueSync(table, key, row) {
    const db = root.ACLCLibrary && root.ACLCLibrary.db;
    if (db && typeof db.enqueueSync === 'function') {
      db.enqueueSync(table, key, row);
    }
  }

  function pushLocalBackend(action, data) {
    try {
      if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return;
      const cfg = root.ACLCLibrary && root.ACLCLibrary.config;
      const hasBridge =
        Boolean(cfg && cfg.scannerBridgeUrl) ||
        (typeof document !== 'undefined' && /(?:^|;\s*)aclc_bridge=1(?:;|$)/.test(document.cookie || ''));
      if (!hasBridge) return;
      const db = root.ACLCLibrary && root.ACLCLibrary.db;
      const token = db && db.getAuthToken ? db.getAuthToken() : '';
      const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
      fetch('/api/state/push', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, data }),
      }).catch(() => {});
    } catch (_) {}
  }

  function bookToSyncRow(book) {
    return {
      external_id: book.id,
      title: book.title,
      author: book.author,
      isbn: book.isbn,
      category: book.category,
      copies: book.copies,
      available: book.available,
      cover_index: book.coverIndex || 1,
      cover_url: book.coverUrl || '',
      updated_at: book.updated_at || nowIso(),
    };
  }

  function memberToSyncRow(member) {
    return {
      external_id: member.id,
      student_id: member.studentId,
      name: member.name,
      dept: member.dept,
      active_loans: member.activeLoans || 0,
      status: member.status || 'Active',
      updated_at: member.updated_at || nowIso(),
    };
  }

  function loanToSyncRow(loan, extra = {}) {
    return {
      external_id: loan.id,
      receipt_no: loan.receiptNo || '',
      book_title: loan.title,
      borrower_name: loan.borrower,
      borrowed_date: loan.borrowed,
      due_date: loan.due,
      status: loan.status,
      cover_index: loan.coverIndex || 1,
      cover_url: loan.coverUrl || '',
      updated_at: loan.updated_at || nowIso(),
      ...extra,
    };
  }

  function extractTrailingInt(val) {
    const m = String(val || '').match(/(\d+)\s*$/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function syncSequenceCounters(state) {
    let maxMember = 0;
    (state.memberList || []).forEach((m) => {
      const n = extractTrailingInt(m.studentId);
      if (n > maxMember) maxMember = n;
    });
    state.nextMemberSeq = Math.max(Number(state.nextMemberSeq) || 1, maxMember + 1);

    let maxReceipt = 0;
    (state.borrowedBooks || []).forEach((l) => {
      const n = Math.max(extractTrailingInt(l.receiptNo), extractTrailingInt(l.id));
      if (n > maxReceipt) maxReceipt = n;
    });
    state.nextReceiptSeq = Math.max(Number(state.nextReceiptSeq) || 1, maxReceipt + 1);
  }

  function resolveBookCover(state, title, fallbackIndex = 1, explicitCoverUrl = '') {
    const cleanExplicit = String(explicitCoverUrl || '').trim();
    if (cleanExplicit) return { coverIndex: fallbackIndex, coverUrl: cleanExplicit };
    const match = findCatalogBookByTitle(state, title);
    if (match) {
      return { coverIndex: match.coverIndex || fallbackIndex, coverUrl: match.coverUrl || '' };
    }
    return { coverIndex: fallbackIndex, coverUrl: '' };
  }

  // ==================== BOOKS CRUD ====================
  function addBook({ title, author = '', isbn = '', category = 'General', copies = 1, coverIndex, coverUrl = '' }) {
    const s = getStateApi().get();
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return { ok: false, error: 'Book title is required.' };

    const count = Math.max(1, parseInt(copies, 10) || 1);
    const cleanIsbn = String(isbn || '').trim() || '978-0-00-000000-0';
    const normIsbn = cleanIsbn.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (normIsbn && cleanIsbn !== '978-0-00-000000-0') {
      const existing = s.catalogTitles.find(
        (b) => String(b.isbn || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() === normIsbn
      );
      if (existing) {
        existing.copies = (Number(existing.copies) || 0) + count;
        existing.available = (Number(existing.available) || 0) + count;
        if (author && String(author).trim()) existing.author = String(author).trim();
        if (coverUrl && String(coverUrl).trim()) existing.coverUrl = String(coverUrl).trim();
        existing.updated_at = nowIso();
        s.kpis.totalBooks += count;
        s.kpis.availableCount += count;
        queueSync('books', existing.id, bookToSyncRow(existing));
        pushLocalBackend('upsertBook', existing);
        getStateApi().commit();
        return { ok: true, data: existing };
      }
    }
    const nextCover = coverIndex ? Number(coverIndex) : ((s.catalogTitles.length % 10) + 1);
    const book = {
      id: genId('book'),
      title: cleanTitle,
      author: String(author || '').trim() || 'ACLC Library Collection',
      isbn: cleanIsbn,
      category: String(category || '').trim() || 'General',
      copies: count,
      available: count,
      coverIndex: nextCover,
      coverUrl: String(coverUrl || '').trim(),
      updated_at: nowIso(),
    };

    s.catalogTitles.unshift(book);
    s.kpis.totalBooks += count;
    s.kpis.availableCount += count;
    queueSync('books', book.id, bookToSyncRow(book));
    pushLocalBackend('addBook', book);
    getStateApi().commit();
    return { ok: true, data: book };
  }

  function updateBook(id, { title, author, isbn, category, copies, coverUrl }) {
    const s = getStateApi().get();
    const book = s.catalogTitles.find((b) => b.id === id);
    if (!book) return { ok: false, error: 'Book not found.' };

    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) return { ok: false, error: 'Book title is required.' };

    const nextCopies = Math.max(1, parseInt(copies, 10) || book.copies);
    const delta = nextCopies - book.copies;
    const prevAvailable = book.available;

    book.title = cleanTitle;
    if (author !== undefined) book.author = String(author).trim() || book.author;
    if (isbn !== undefined) book.isbn = String(isbn).trim() || book.isbn;
    if (category !== undefined) book.category = String(category).trim() || book.category;
    if (coverUrl !== undefined) book.coverUrl = String(coverUrl || '').trim();
    book.copies = nextCopies;
    book.available = Math.max(0, Math.min(nextCopies, book.available + delta));
    book.updated_at = nowIso();
    const availDelta = book.available - prevAvailable;

    s.kpis.totalBooks = Math.max(0, s.kpis.totalBooks + delta);
    s.kpis.availableCount = Math.max(0, s.kpis.availableCount + availDelta);
    queueSync('books', book.id, bookToSyncRow(book));
    pushLocalBackend('updateBook', book);
    getStateApi().commit();
    return { ok: true, data: book };
  }

  function deleteBook(id) {
    const s = getStateApi().get();
    const idx = s.catalogTitles.findIndex((b) => b.id === id);
    if (idx === -1) return { ok: false, error: 'Book not found.' };

    const [removed] = s.catalogTitles.splice(idx, 1);
    s.kpis.totalBooks = Math.max(0, s.kpis.totalBooks - (removed.copies || 0));
    s.kpis.availableCount = Math.max(0, s.kpis.availableCount - (removed.available || 0));
    pushLocalBackend('deleteBook', removed);
    if (root.ACLCLibrary?.db?.deleteFromSupabase) {
      root.ACLCLibrary.db.deleteFromSupabase('books', removed.id);
    }
    getStateApi().commit();
    return { ok: true, data: removed };
  }

  // ==================== MEMBERS CRUD ====================
  function addMember({ studentId = '', name, dept = 'BSIT', status = 'Active' }) {
    const s = getStateApi().get();
    const cleanName = String(name || '').trim();
    if (!cleanName) return { ok: false, error: 'Member name is required.' };

    syncSequenceCounters(s);
    const providedId = String(studentId || '').trim();
    let finalStudentId = providedId;
    if (!finalStudentId) {
      const seq = s.nextMemberSeq;
      s.nextMemberSeq = seq + 1;
      finalStudentId = `${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
    } else {
      const parsedSeq = extractTrailingInt(finalStudentId);
      if (parsedSeq >= s.nextMemberSeq) {
        s.nextMemberSeq = parsedSeq + 1;
      }
    }

    const member = {
      id: genId('mem'),
      studentId: finalStudentId,
      name: cleanName,
      dept: String(dept || 'BSIT').trim(),
      activeLoans: 0,
      status: status || 'Active',
      updated_at: nowIso(),
    };

    s.memberList.unshift(member);
    s.kpis.registeredMembers += 1;
    queueSync('members', member.id, memberToSyncRow(member));
    getStateApi().commit();
    return { ok: true, data: member };
  }

  function updateMember(id, { studentId, name, dept, status }) {
    const s = getStateApi().get();
    const member = s.memberList.find((m) => m.id === id);
    if (!member) return { ok: false, error: 'Member not found.' };

    const cleanName = String(name || '').trim();
    if (!cleanName) return { ok: false, error: 'Member name is required.' };

    member.name = cleanName;
    if (studentId !== undefined) {
      member.studentId = String(studentId).trim() || member.studentId;
      const parsedSeq = extractTrailingInt(member.studentId);
      if (parsedSeq >= (Number(s.nextMemberSeq) || 1)) {
        s.nextMemberSeq = parsedSeq + 1;
      }
    }
    if (dept !== undefined) member.dept = String(dept).trim() || member.dept;
    if (status !== undefined) member.status = String(status).trim() || member.status;
    member.updated_at = nowIso();
    queueSync('members', member.id, memberToSyncRow(member));

    getStateApi().commit();
    return { ok: true, data: member };
  }

  function deleteMember(id) {
    const s = getStateApi().get();
    const idx = s.memberList.findIndex((m) => m.id === id);
    if (idx === -1) return { ok: false, error: 'Member not found.' };

    const [removed] = s.memberList.splice(idx, 1);
    s.kpis.registeredMembers = Math.max(0, s.kpis.registeredMembers - 1);
    if (root.ACLCLibrary?.db?.deleteFromSupabase) {
      root.ACLCLibrary.db.deleteFromSupabase('members', removed.id);
    }
    getStateApi().commit();
    return { ok: true, data: removed };
  }

  // ==================== LOANS / CIRCULATION CRUD ====================
  function issueBook({ title, borrower, due }) {
    const s = getStateApi().get();
    const ui = getUi();
    const cleanTitle = String(title || '').trim();
    const cleanBorrower = String(borrower || '').trim();
    if (!cleanTitle || !cleanBorrower) {
      return { ok: false, error: 'Book title and borrower are required.' };
    }

    const catalogMatch = findCatalogBookByTitle(s, cleanTitle);
    if (!catalogMatch) {
      return { ok: false, error: 'Book not found in catalog. Add it in Books first.' };
    }
    if (catalogMatch.available <= 0) {
      return { ok: false, error: `No available copies of "${catalogMatch.title}".` };
    }

    const bLower = cleanBorrower.toLowerCase();
    const memberMatch = s.memberList.find(
      (m) =>
        m.name.trim().toLowerCase() === bLower ||
        (m.studentId && String(m.studentId).trim().toLowerCase() === bLower)
    );
    if (!memberMatch) {
      return { ok: false, error: 'Borrower not found in Members. Register the member first.' };
    }

    // Reservation queue priority guard: if copies are held for earlier reservers, block non-matching borrowers
    const bookReservations = (s.reservations || []).filter(
      (r) => String(r.title || '').trim().toLowerCase() === catalogMatch.title.trim().toLowerCase()
    );
    if (bookReservations.length > 0 && catalogMatch.available <= bookReservations.length) {
      // Earliest reservation is at the end of the array (since addReservation uses unshift)
      const queueOrder = bookReservations.slice().reverse();
      const allowedHolders = queueOrder.slice(0, Math.max(1, catalogMatch.available));
      const matchesHolder = allowedHolders.some((r) => {
        const reqLower = String(r.requester || '').trim().toLowerCase();
        return (
          reqLower === memberMatch.name.trim().toLowerCase() ||
          (memberMatch.studentId && reqLower === String(memberMatch.studentId).trim().toLowerCase())
        );
      });
      if (!matchesHolder) {
        const firstReserver = allowedHolders[0];
        return {
          ok: false,
          error: `Please reserve "${catalogMatch.title}" first — ${firstReserver.requester} is earlier than you.`,
        };
      }
    }

    syncSequenceCounters(s);
    const receiptSeq = s.nextReceiptSeq;
    s.nextReceiptSeq = receiptSeq + 1;
    const receiptNo = `REC-${new Date().getFullYear()}-${String(receiptSeq).padStart(5, '0')}`;

    const todayStr = ui
      ? ui.formatDisplayDate(new Date())
      : new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
    const dueStr = String(due || '').trim() || (ui ? ui.addDaysFormatted(s.settings.loanPeriodDays) : 'Jun 10, 2025');

    const loan = {
      id: genId('loan'),
      receiptNo,
      title: catalogMatch.title,
      borrower: memberMatch.name,
      borrowed: todayStr,
      due: dueStr,
      status: 'Borrowed',
      coverIndex: catalogMatch ? catalogMatch.coverIndex : ((s.borrowedBooks.length % 10) + 1),
      coverUrl: catalogMatch ? (catalogMatch.coverUrl || '') : '',
      updated_at: nowIso(),
    };

    s.borrowedBooks.unshift(loan);
    s.kpis.booksBorrowedCount += 1;
    s.kpis.availableCount = Math.max(0, s.kpis.availableCount - 1);

    if (catalogMatch) {
      catalogMatch.available = Math.max(0, catalogMatch.available - 1);
      catalogMatch.updated_at = nowIso();
      queueSync('books', catalogMatch.id, bookToSyncRow(catalogMatch));
    }
    if (memberMatch) {
      memberMatch.activeLoans = (memberMatch.activeLoans || 0) + 1;
      memberMatch.status = 'Active';
      memberMatch.lastBookActivityAt = nowIso();
      memberMatch.updated_at = memberMatch.lastBookActivityAt;
      queueSync('members', memberMatch.id, memberToSyncRow(memberMatch));
    }
    queueSync('loans', loan.id, loanToSyncRow(loan));
    pushLocalBackend('issueBook', loan);

    getStateApi().commit();
    return { ok: true, data: loan };
  }

  function computeLoanFine(loan, referenceDate) {
    const s = getStateApi().get();
    if (!loan || loan.status !== 'Overdue') {
      const fineRate = Number((s.settings && s.settings.overdueFineRate) ?? (root.ACLCLibrary.config?.defaults?.overdueFineRate ?? 10));
      return { isOverdue: false, daysOverdue: 0, fineRate, fineAmount: 0 };
    }
    const fineRate = Number((s.settings && s.settings.overdueFineRate) ?? (root.ACLCLibrary.config?.defaults?.overdueFineRate ?? 10));
    const daysOverdue = computeDaysOverdue(loan.due, referenceDate);
    return {
      isOverdue: true,
      daysOverdue,
      fineRate,
      fineAmount: daysOverdue * fineRate,
    };
  }

  function returnBook(idx, options = {}) {
    const s = getStateApi().get();
    const index = Number(idx);
    if (!Number.isInteger(index) || index < 0 || index >= s.borrowedBooks.length) {
      return { ok: false, error: 'Loan record not found.' };
    }

    const target = s.borrowedBooks[index];
    const fineInfo = computeLoanFine(target, options.referenceDate);
    const fineAmount = options.waiveFine ? 0 : fineInfo.fineAmount;
    let tendered = null;
    let change = 0;

    if (fineInfo.isOverdue && fineAmount > 0 && options.tendered !== undefined && options.tendered !== null && options.tendered !== '') {
      const tenderedNum = Number(options.tendered);
      if (Number.isNaN(tenderedNum) || tenderedNum < fineAmount) {
        return {
          ok: false,
          error: `Insufficient cash received. Fine due is ₱${fineAmount.toLocaleString()}.`,
        };
      }
      tendered = tenderedNum;
      change = Math.max(0, tenderedNum - fineAmount);
    }

    const [removed] = s.borrowedBooks.splice(index, 1);
    const returnedAt = nowIso();
    s.kpis.booksBorrowedCount = Math.max(0, s.kpis.booksBorrowedCount - 1);
    s.kpis.availableCount += 1;
    if (removed.status === 'Overdue') {
      s.kpis.overdueCount = Math.max(0, s.kpis.overdueCount - 1);
    }
    if (fineAmount > 0) {
      s.kpis.totalFineCollected = (Number(s.kpis.totalFineCollected) || 0) + fineAmount;
    }

    const returnedRecord = {
      ...removed,
      status: 'Returned',
      returnedAt,
      daysOverdue: fineInfo.daysOverdue,
      fineRate: fineInfo.fineRate,
      fineAmount,
      tendered: tendered !== null ? tendered : fineAmount,
      change,
    };
    s.returnedHistory = Array.isArray(s.returnedHistory) ? s.returnedHistory : [];
    s.returnedHistory.unshift(returnedRecord);
    if (s.returnedHistory.length > 500) {
      s.returnedHistory.length = 500;
    }

    const catalogMatch = findCatalogBookByTitle(s, removed.title);
    if (catalogMatch) {
      catalogMatch.available = Math.min(catalogMatch.copies, catalogMatch.available + 1);
      catalogMatch.updated_at = returnedAt;
      queueSync('books', catalogMatch.id, bookToSyncRow(catalogMatch));
    }
    const memberMatch = findMemberByName(s, removed.borrower);
    if (memberMatch) {
      memberMatch.activeLoans = Math.max(0, (memberMatch.activeLoans || 0) - 1);
      memberMatch.lastBookActivityAt = returnedAt;
      memberMatch.updated_at = returnedAt;
      queueSync('members', memberMatch.id, memberToSyncRow(memberMatch));
    }

    queueSync('loans', removed.id, loanToSyncRow(removed, { status: 'Returned', returned_at: returnedAt, updated_at: returnedAt }));
    pushLocalBackend('returnBook', removed);
    getStateApi().commit();
    return { ok: true, data: returnedRecord };
  }

  function renewLoan(idx, extraDays = 7) {
    const s = getStateApi().get();
    const ui = getUi();
    const loan = s.borrowedBooks[Number(idx)];
    if (!loan) return { ok: false, error: 'Loan record not found.' };

    const parsed = new Date(loan.due);
    const baseDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    baseDate.setDate(baseDate.getDate() + (Number(extraDays) || 7));
    loan.due = ui
      ? ui.formatDisplayDate(baseDate)
      : baseDate.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });

    if (loan.status === 'Overdue') {
      loan.status = 'Borrowed';
      s.kpis.overdueCount = Math.max(0, s.kpis.overdueCount - 1);
    }
    loan.updated_at = nowIso();
    queueSync('loans', loan.id, loanToSyncRow(loan));
    pushLocalBackend('issueBook', loan);

    getStateApi().commit();
    return { ok: true, data: loan };
  }

  function toggleLoanStatus(idx) {
    const s = getStateApi().get();
    const loan = s.borrowedBooks[Number(idx)];
    if (!loan) return { ok: false, error: 'Loan record not found.' };

    if (loan.status === 'Overdue') {
      loan.status = 'Borrowed';
      s.kpis.overdueCount = Math.max(0, s.kpis.overdueCount - 1);
    } else {
      loan.status = 'Overdue';
      s.kpis.overdueCount += 1;
    }
    loan.updated_at = nowIso();
    queueSync('loans', loan.id, loanToSyncRow(loan));
    pushLocalBackend('issueBook', loan);

    getStateApi().commit();
    return { ok: true, data: loan };
  }

  // ==================== RESERVATIONS CRUD ====================
  function addReservation({ title, requester, dept = 'BSIT' }) {
    const s = getStateApi().get();
    const ui = getUi();
    const cleanTitle = String(title || '').trim();
    const cleanRequester = String(requester || '').trim();
    if (!cleanTitle || !cleanRequester) {
      return { ok: false, error: 'Title and requester name are required.' };
    }

    const reservation = {
      id: genId('res'),
      title: cleanTitle,
      requester: cleanRequester,
      dept: String(dept || 'BSIT').trim(),
      requestedDate: ui ? ui.formatDisplayDate(new Date()) : 'May 22, 2025',
      status: 'Pending',
      updated_at: nowIso(),
    };

    s.reservations.unshift(reservation);
    s.kpis.reservedCount = (s.kpis.reservedCount || 0) + 1;
    if (!findMemberByName(s, cleanRequester)) {
      addMember({ name: cleanRequester, dept: reservation.dept, status: 'Active' });
    }
    queueSync('reservations', reservation.id, {
      external_id: reservation.id,
      book_title: reservation.title,
      requester_name: reservation.requester,
      dept: reservation.dept,
      requested_date: reservation.requestedDate,
      status: reservation.status,
      updated_at: reservation.updated_at,
    });
    getStateApi().commit();
    return { ok: true, data: reservation };
  }

  function fulfillReservation(id) {
    const s = getStateApi().get();
    const idx = s.reservations.findIndex((r) => r.id === id);
    if (idx === -1) return { ok: false, error: 'Reservation not found.' };

    const target = s.reservations[idx];
    const issued = issueBook({ title: target.title, borrower: target.requester });
    if (!issued.ok) {
      return issued;
    }

    const removeIdx = s.reservations.findIndex((r) => r.id === id);
    if (removeIdx !== -1) {
      s.reservations.splice(removeIdx, 1);
      s.kpis.reservedCount = Math.max(0, (s.kpis.reservedCount || 0) - 1);
      getStateApi().commit();
    }
    return issued;
  }

  function cancelReservation(id) {
    const s = getStateApi().get();
    const idx = s.reservations.findIndex((r) => r.id === id);
    if (idx === -1) return { ok: false, error: 'Reservation not found.' };

    const [removed] = s.reservations.splice(idx, 1);
    s.kpis.reservedCount = Math.max(0, (s.kpis.reservedCount || 0) - 1);
    if (root.ACLCLibrary?.db?.deleteFromSupabase) {
      root.ACLCLibrary.db.deleteFromSupabase('reservations', removed.id);
    }
    getStateApi().commit();
    return { ok: true, data: removed };
  }

  // ==================== NOTIFICATIONS & SETTINGS ====================
  function markAllNotificationsRead() {
    const s = getStateApi().get();
    s.notifications.forEach((n) => {
      n.read = true;
    });
    getStateApi().commit();
    return { ok: true };
  }

  const DEFAULT_DEPARTMENTS = ['BSIT', 'BSBA', 'BSED', 'Faculty'];

  function getDepartments() {
    const s = getStateApi().get();
    const list = Array.isArray(s.settings && s.settings.departments) && s.settings.departments.length > 0
      ? s.settings.departments
      : DEFAULT_DEPARTMENTS.slice();
    return list;
  }

  function addDepartment(name) {
    const s = getStateApi().get();
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'Department name is required.' };
    if (!Array.isArray(s.settings.departments) || s.settings.departments.length === 0) {
      s.settings.departments = DEFAULT_DEPARTMENTS.slice();
    }
    if (s.settings.departments.some((d) => d.toLowerCase() === clean.toLowerCase())) {
      return { ok: false, error: `"${clean}" already exists.` };
    }
    s.settings.departments.push(clean);
    s.settings.updated_at = nowIso();
    getStateApi().commit();
    return { ok: true, data: s.settings.departments };
  }

  function removeDepartment(name) {
    const s = getStateApi().get();
    if (!Array.isArray(s.settings.departments) || s.settings.departments.length === 0) {
      s.settings.departments = DEFAULT_DEPARTMENTS.slice();
    }
    if (s.settings.departments.length <= 1) {
      return { ok: false, error: 'At least one department must remain.' };
    }
    const target = String(name || '').trim().toLowerCase();
    s.settings.departments = s.settings.departments.filter((d) => d.toLowerCase() !== target);
    s.settings.updated_at = nowIso();
    getStateApi().commit();
    return { ok: true, data: s.settings.departments };
  }

  function updateSettings({ loanPeriodDays, overdueFineRate, maxConcurrentLoans, facultyLoanDays, activeExamPeriod, syncIntervalSeconds, departments }) {
    const s = getStateApi().get();
    const prevExamPeriod = s.settings.activeExamPeriod || 'Midterm';
    s.settings.loanPeriodDays = Math.max(1, parseInt(loanPeriodDays, 10) || 14);
    s.settings.overdueFineRate = Math.max(0, parseFloat(overdueFineRate) || 0);
    s.settings.maxConcurrentLoans = Math.max(1, parseInt(maxConcurrentLoans, 10) || 3);
    s.settings.facultyLoanDays = Math.max(1, parseInt(facultyLoanDays, 10) || 30);
    if (Array.isArray(departments)) {
      const seen = new Set();
      const cleaned = [];
      departments.forEach((d) => {
        const val = String(d || '').trim();
        if (!val) return;
        const key = val.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        cleaned.push(val);
      });
      if (cleaned.length > 0) {
        s.settings.departments = cleaned;
      }
    }
    if (syncIntervalSeconds !== undefined) {
      const parsedSync = parseInt(syncIntervalSeconds, 10);
      s.settings.syncIntervalSeconds = Number.isNaN(parsedSync) ? 120 : Math.max(0, parsedSync);
    } else if (s.settings.syncIntervalSeconds === undefined) {
      s.settings.syncIntervalSeconds = 120;
    }

    if (activeExamPeriod !== undefined && String(activeExamPeriod).trim()) {
      const nextPeriod = String(activeExamPeriod).trim();
      s.settings.activeExamPeriod = nextPeriod;
      if (nextPeriod !== prevExamPeriod) {
        const overdueAccounts = (s.borrowedBooks || []).filter((b) => b.status === 'Overdue').length;
        s.notifications = Array.isArray(s.notifications) ? s.notifications : [];
        s.notifications.unshift({
          id: genId('notif'),
          title: `${nextPeriod} Clearance Active`,
          detail:
            overdueAccounts > 0
              ? `${overdueAccounts} overdue loan(s) flagged for ${nextPeriod} semester clearance.`
              : `All accounts currently clear for ${nextPeriod} exams.`,
          time: 'Just now',
          read: false,
          type: 'clearance',
        });
        if (s.notifications.length > 30) {
          s.notifications.length = 30;
        }
      }
    }
    s.settings.updated_at = nowIso();
    getStateApi().commit();
    return { ok: true, data: s.settings };
  }

  // ==================== CLEARANCE, ISBN & OVERDUE NOTICES ====================
  function computeDaysOverdue(dueStr, referenceDate) {
    const ref = referenceDate ? new Date(referenceDate) : new Date();
    const due = new Date(dueStr);
    if (Number.isNaN(due.getTime()) || Number.isNaN(ref.getTime())) return 1;
    const diffDays = Math.floor((ref.getTime() - due.getTime()) / 86400000);
    return Math.max(1, diffDays);
  }

  function checkClearance(query, referenceDate) {
    const s = getStateApi().get();
    const q = String(query || '').trim();
    if (!q) {
      return { ok: false, error: 'Enter a Student ID or Member name.' };
    }

    const qLower = q.toLowerCase();
    const member = s.memberList.find(
      (m) =>
        String(m.studentId || '').trim().toLowerCase() === qLower ||
        m.name.trim().toLowerCase() === qLower ||
        m.name.trim().toLowerCase().includes(qLower)
    );

    const targetName = member ? member.name : q;
    const targetLower = targetName.toLowerCase();
    const activeLoans = s.borrowedBooks.filter(
      (loan) => loan.borrower.trim().toLowerCase() === targetLower || (!member && loan.borrower.toLowerCase().includes(qLower))
    );

    const fineRate = Number((s.settings && s.settings.overdueFineRate) ?? (root.ACLCLibrary.config?.defaults?.overdueFineRate ?? 10));
    const examPeriod = (s.settings && s.settings.activeExamPeriod) || 'Midterm';
    const overdueLoans = activeLoans
      .filter((loan) => loan.status === 'Overdue')
      .map((loan) => {
        const daysOverdue = computeDaysOverdue(loan.due, referenceDate);
        return {
          ...loan,
          daysOverdue,
          fine: daysOverdue * fineRate,
        };
      });

    const totalFine = overdueLoans.reduce((sum, l) => sum + l.fine, 0);
    const cleared = overdueLoans.length === 0;

    return {
      ok: true,
      data: {
        cleared,
        status: cleared ? 'Cleared' : 'Blocked',
        examPeriod,
        query: q,
        member: member || null,
        displayName: member ? member.name : targetName,
        studentId: member ? member.studentId : '',
        dept: member ? member.dept : '',
        activeLoansCount: activeLoans.length,
        overdueCount: overdueLoans.length,
        fineRate,
        totalFine,
        overdueLoans,
      },
    };
  }

  function settleClearance(query, { tendered, referenceDate } = {}) {
    const check = checkClearance(query, referenceDate);
    if (!check.ok) return check;
    const d = check.data;
    if (d.cleared || d.overdueLoans.length === 0) {
      return { ok: false, error: 'Account is already cleared.' };
    }
    const tenderedNum = Number(tendered);
    if (Number.isNaN(tenderedNum) || tenderedNum < d.totalFine) {
      return {
        ok: false,
        error: `Insufficient amount. Total fine due is ₱${d.totalFine.toLocaleString()}.`,
      };
    }

    const s = getStateApi().get();
    const settledLoans = [];
    const targetIds = new Set(d.overdueLoans.map((l) => l.id));
    for (let i = s.borrowedBooks.length - 1; i >= 0; i -= 1) {
      if (targetIds.has(s.borrowedBooks[i].id)) {
        const fineEntry = d.overdueLoans.find((o) => o.id === s.borrowedBooks[i].id);
        const res = returnBook(i, { referenceDate, tendered: fineEntry ? fineEntry.fine : 0 });
        if (res.ok) settledLoans.push(res.data);
      }
    }

    const change = Math.max(0, tenderedNum - d.totalFine);
    return {
      ok: true,
      data: {
        displayName: d.displayName,
        studentId: d.studentId,
        totalFine: d.totalFine,
        tendered: tenderedNum,
        change,
        settledAt: new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
        settledLoans,
      },
    };
  }

  const OFFLINE_ISBN_CATALOG = {
    '9780132350884': {
      title: 'Clean Code: A Handbook of Agile Software Craftsmanship',
      author: 'Robert C. Martin',
      category: 'Software Engineering',
      coverIndex: 3,
    },
    '9780134494166': {
      title: 'Clean Architecture',
      author: 'Robert C. Martin',
      category: 'Software Engineering',
      coverIndex: 5,
    },
    '9780262033848': {
      title: 'Introduction to Algorithms',
      author: 'Thomas H. Cormen',
      category: 'Computer Science',
      coverIndex: 7,
    },
    '9780131103627': {
      title: 'The C Programming Language',
      author: 'Brian W. Kernighan & Dennis M. Ritchie',
      category: 'Computer Science',
      coverIndex: 9,
    },
    '9780596007126': {
      title: 'Head First Design Patterns',
      author: 'Eric Freeman & Elisabeth Robson',
      category: 'Software Engineering',
      coverIndex: 10,
    },
  };

  function normalizeIsbn(isbn) {
    return String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  }

  async function lookupIsbn(isbn) {
    const clean = normalizeIsbn(isbn);
    if (!clean || (clean.length !== 10 && clean.length !== 13)) {
      return { ok: false, error: 'Enter a valid 10- or 13-digit ISBN.' };
    }

    const s = getStateApi().get();
    const localMatch = s.catalogTitles.find((b) => normalizeIsbn(b.isbn) === clean);
    if (localMatch) {
      return {
        ok: true,
        data: {
          isbn: localMatch.isbn,
          title: localMatch.title,
          author: localMatch.author || '',
          category: localMatch.category || 'General',
          coverIndex: localMatch.coverIndex || 1,
          coverUrl: localMatch.coverUrl || '',
          source: 'local-catalog',
        },
      };
    }

    if (OFFLINE_ISBN_CATALOG[clean]) {
      const entry = OFFLINE_ISBN_CATALOG[clean];
      return {
        ok: true,
        data: {
          isbn: String(isbn).trim(),
          title: entry.title,
          author: entry.author,
          category: entry.category,
          coverIndex: entry.coverIndex,
          coverUrl: '',
          source: 'offline-cache',
        },
      };
    }

    const baseUrl = root.ACLCLibrary?.config?.openLibraryApiUrl || '';
    if (baseUrl && typeof fetch === 'function') {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
      try {
        const res = await fetch(`${baseUrl}?bibkeys=ISBN:${encodeURIComponent(clean)}&format=json&jscmd=data`, {
          signal: controller ? controller.signal : undefined,
        });
        if (res.ok) {
          const json = await res.json();
          const entry = json[`ISBN:${clean}`];
          if (entry) {
            const authors = (entry.authors || []).map((a) => a.name).filter(Boolean).join(', ');
            const subjects = (entry.subjects || []).map((sub) => sub.name).filter(Boolean);
            const coverUrl = (entry.cover && (entry.cover.medium || entry.cover.small)) || '';
            return {
              ok: true,
              data: {
                isbn: String(isbn).trim(),
                title: entry.title || '',
                author: authors,
                category: subjects[0] || 'General',
                coverIndex: (s.catalogTitles.length % 10) + 1,
                coverUrl,
                source: 'openlibrary',
              },
            };
          }
        }
      } catch (_) {
        // Offline or timeout — fall through to not-found message
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    return { ok: false, error: 'ISBN not found online or in local catalog. Enter details manually.' };
  }

  function generateOverdueNotices(referenceDate) {
    const s = getStateApi().get();
    const fineRate = Number((s.settings && s.settings.overdueFineRate) ?? (root.ACLCLibrary.config?.defaults?.overdueFineRate ?? 10));
    const overdueItems = s.borrowedBooks.filter((b) => b.status === 'Overdue');
    const appName = root.ACLCLibrary?.config?.appName || 'ACLC College Ormoc City Library';

    const records = overdueItems.map((loan) => {
      const daysOverdue = computeDaysOverdue(loan.due, referenceDate);
      const fine = daysOverdue * fineRate;
      const member = findMemberByName(s, loan.borrower);
      return {
        studentId: member ? member.studentId : '',
        borrower: loan.borrower,
        title: loan.title,
        borrowed: loan.borrowed,
        due: loan.due,
        daysOverdue,
        fine,
      };
    });

    const text = records
      .map(
        (r) =>
          `[${appName} — Overdue Notice]\n` +
          `Borrower: ${r.borrower}${r.studentId ? ` (${r.studentId})` : ''}\n` +
          `Book: ${r.title}\n` +
          `Due Date: ${r.due} (${r.daysOverdue} day${r.daysOverdue === 1 ? '' : 's'} overdue)\n` +
          `Estimated Fine: ₱${r.fine.toLocaleString()} (₱${fineRate}/day)\n` +
          `Please return the book to the library counter to clear your semester account.`
      )
      .join('\n\n---\n\n');

    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csvRows = [
      ['Student ID', 'Borrower', 'Book Title', 'Borrowed', 'Due Date', 'Days Overdue', 'Fine (PHP)'].join(','),
      ...records.map((r) =>
        [r.studentId, r.borrower, r.title, r.borrowed, r.due, r.daysOverdue, r.fine].map(csvEscape).join(',')
      ),
    ];

    return {
      ok: true,
      count: records.length,
      fineRate,
      records,
      text,
      csv: csvRows.join('\n'),
    };
  }

  function captureLoanSnapshot() {
    const s = getStateApi().get();
    return JSON.parse(
      JSON.stringify({
        borrowedBooks: s.borrowedBooks || [],
        returnedHistory: s.returnedHistory || [],
        catalogTitles: s.catalogTitles || [],
        memberList: s.memberList || [],
        kpis: s.kpis || {},
      })
    );
  }

  function restoreLoanSnapshot(snapshot) {
    if (!snapshot) return { ok: false, error: 'Nothing to undo.' };
    const s = getStateApi().get();
    s.borrowedBooks = snapshot.borrowedBooks || [];
    s.returnedHistory = snapshot.returnedHistory || [];
    s.catalogTitles = snapshot.catalogTitles || [];
    s.memberList = snapshot.memberList || [];
    s.kpis = snapshot.kpis || s.kpis;
    getStateApi().commit();
    return { ok: true };
  }

  function syncOverdueStatuses(referenceDate) {
    const s = getStateApi().get();
    const ref = referenceDate ? new Date(referenceDate) : new Date();
    if (Number.isNaN(ref.getTime())) return 0;
    const todayStart = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate()).getTime();
    let changed = 0;

    (s.borrowedBooks || []).forEach((loan) => {
      if (loan.status !== 'Borrowed') return;
      if (/^loan-[1-5]$/.test(String(loan.id || ''))) return;
      const due = new Date(loan.due);
      if (Number.isNaN(due.getTime())) return;
      const dueStart = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
      if (todayStart > dueStart) {
        loan.status = 'Overdue';
        loan.updated_at = nowIso();
        s.kpis.overdueCount = (Number(s.kpis.overdueCount) || 0) + 1;
        queueSync('loans', loan.id, loanToSyncRow(loan));
        changed += 1;
      }
    });

    if (changed > 0) {
      getStateApi().commit();
    }
    return changed;
  }

  function syncMemberActivityStatuses(referenceDate) {
    const s = getStateApi().get();
    const nowMs = (referenceDate ? new Date(referenceDate) : new Date()).getTime();
    if (Number.isNaN(nowMs)) return 0;
    const sevenDaysMs = 7 * 86400000;
    let changed = 0;

    (s.memberList || []).forEach((m) => {
      const mName = String(m.name || '').trim().toLowerCase();
      const hasActiveLoan =
        (Number(m.activeLoans) || 0) > 0 ||
        (s.borrowedBooks || []).some((l) => String(l.borrower || '').trim().toLowerCase() === mName);

      if (hasActiveLoan) {
        if (m.status !== 'Active') {
          m.status = 'Active';
          m.updated_at = nowIso();
          changed += 1;
        }
        return;
      }

      const timestamps = [];
      if (m.lastBookActivityAt) {
        const t = new Date(m.lastBookActivityAt).getTime();
        if (!Number.isNaN(t)) timestamps.push(t);
      }
      (s.returnedHistory || []).forEach((r) => {
        if (String(r.borrower || '').trim().toLowerCase() === mName) {
          const t = new Date(r.returnedAt || r.borrowed || r.updated_at || '').getTime();
          if (!Number.isNaN(t)) timestamps.push(t);
        }
      });

      if (timestamps.length > 0) {
        const latestMs = Math.max(...timestamps);
        const nextStatus = nowMs - latestMs > sevenDaysMs ? 'Inactive' : 'Active';
        if (m.status !== nextStatus) {
          m.status = nextStatus;
          m.updated_at = nowIso();
          changed += 1;
        }
      }
    });

    if (changed > 0) {
      getStateApi().commit();
    }
    return changed;
  }

  const service = {
    addBook,
    updateBook,
    deleteBook,
    addMember,
    updateMember,
    deleteMember,
    issueBook,
    returnBook,
    renewLoan,
    toggleLoanStatus,
    addReservation,
    fulfillReservation,
    cancelReservation,
    markAllNotificationsRead,
    getDepartments,
    addDepartment,
    removeDepartment,
    updateSettings,
    checkClearance,
    settleClearance,
    computeLoanFine,
    captureLoanSnapshot,
    restoreLoanSnapshot,
    syncOverdueStatuses,
    syncMemberActivityStatuses,
    lookupIsbn,
    generateOverdueNotices,
    syncSequenceCounters,
    resolveBookCover,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.service = service;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = service;
  }
})(typeof window !== 'undefined' ? window : globalThis);
