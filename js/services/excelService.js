/**
 * Zero-Dependency SpreadsheetML 2003 (.xls) Export & Import Service
 * Supports sparse ss:Index cells, status normalization, New vs Duplicate preview,
 * Set-based non-destructive merge, Calendar worksheet, and Revert Import snapshot.
 */
(function (root) {
  'use strict';

  let lastImportSnapshot = null;

  function getStateApi() {
    return root.ACLCLibrary.state;
  }

  function getService() {
    return root.ACLCLibrary.service;
  }

  function xmlEscape(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function xmlUnescape(val) {
    return String(val ?? '')
      .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
  }

  function buildCell(val, forceType) {
    const isNum = forceType === 'Number' || (forceType !== 'String' && typeof val === 'number' && Number.isFinite(val));
    const type = isNum ? 'Number' : 'String';
    return `<Cell><Data ss:Type="${type}">${xmlEscape(val ?? '')}</Data></Cell>`;
  }

  function buildRow(cells) {
    return `<Row>${cells.join('')}</Row>`;
  }

  function buildWorksheet(name, headers, rows) {
    const headerRow = buildRow(headers.map((h) => buildCell(h, 'String')));
    const dataRows = rows.map((row) => buildRow(row.map((cell) => buildCell(cell))));
    return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${headerRow}${dataRows.join('')}</Table></Worksheet>`;
  }

  function exportWorkbookXml() {
    const s = getStateApi().get();
    const booksRows = (s.catalogTitles || []).map((b) => [
      b.title || '',
      b.author || '',
      b.isbn || '',
      b.category || 'General',
      Number(b.copies) || 1,
      Number(b.available) || 0,
      b.updated_at || '',
    ]);

    const membersRows = (s.memberList || []).map((m) => [
      m.studentId || '',
      m.name || '',
      m.dept || 'BSIT',
      Number(m.activeLoans) || 0,
      m.status || 'Active',
      m.updated_at || '',
    ]);

    const loansRows = (s.borrowedBooks || []).map((l) => [
      l.receiptNo || l.id || '',
      l.title || '',
      l.borrower || '',
      l.borrowed || '',
      l.due || '',
      l.status || 'Borrowed',
      l.updated_at || '',
    ]);

    const calendarRows = (s.academicCalendar || []).map((c) => [
      c.title || '',
      c.detail || '',
      c.dateRange || '',
    ]);

    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<?mso-application progid="Excel.Sheet"?>\n' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"\n' +
      ' xmlns:o="urn:schemas-microsoft-com:office:office"\n' +
      ' xmlns:x="urn:schemas-microsoft-com:office:excel"\n' +
      ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">\n' +
      buildWorksheet('Books', ['Title', 'Author', 'ISBN', 'Category', 'Copies', 'Available', 'Updated At'], booksRows) +
      '\n' +
      buildWorksheet('Members', ['Student ID', 'Name', 'Department', 'Active Loans', 'Status', 'Updated At'], membersRows) +
      '\n' +
      buildWorksheet('Loans', ['Receipt No', 'Title', 'Borrower', 'Borrowed', 'Due', 'Status', 'Updated At'], loansRows) +
      '\n' +
      buildWorksheet('Calendar', ['Title', 'Detail', 'Date Range'], calendarRows) +
      '\n</Workbook>'
    );
  }

  function getAttr(attrStr, attrName) {
    const re = new RegExp(`(?:ss:)?${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const m = String(attrStr || '').match(re);
    return m ? xmlUnescape(m[1] ?? m[2] ?? '') : '';
  }

  function parseSpreadsheetML(xmlText) {
    const text = String(xmlText || '').trim();
    if (!text || !/<(?:[a-z0-9_-]+:)?Workbook\b/i.test(text)) {
      return { ok: false, error: 'Invalid SpreadsheetML 2003 (.xls) XML file.' };
    }

    const sheets = {};
    const wsRe = /<(?:[a-z0-9_-]+:)?Worksheet\b([^>]*)>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?Worksheet>/gi;
    let wsMatch;

    while ((wsMatch = wsRe.exec(text)) !== null) {
      const sheetName = getAttr(wsMatch[1], 'Name').trim() || `Sheet${Object.keys(sheets).length + 1}`;
      const wsBody = wsMatch[2];
      const matrix = [];

      const rowRe = /<(?:[a-z0-9_-]+:)?Row\b([^>]*)>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?Row>/gi;
      let rowMatch;
      let currentRowIdx = 0;

      while ((rowMatch = rowRe.exec(wsBody)) !== null) {
        const rowIndexAttr = parseInt(getAttr(rowMatch[1], 'Index'), 10);
        if (Number.isFinite(rowIndexAttr) && rowIndexAttr > 0) {
          currentRowIdx = rowIndexAttr - 1;
        }
        const rowBody = rowMatch[2];
        const rowArr = [];
        const cellRe = /<(?:[a-z0-9_-]+:)?Cell\b([^>]*)(?:\/>|>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?Cell>)/gi;
        let cellMatch;
        let currentColIdx = 0;

        while ((cellMatch = cellRe.exec(rowBody)) !== null) {
          const cellIndexAttr = parseInt(getAttr(cellMatch[1], 'Index'), 10);
          if (Number.isFinite(cellIndexAttr) && cellIndexAttr > 0) {
            currentColIdx = cellIndexAttr - 1;
          }
          const cellBody = cellMatch[2] || '';
          const dataMatch = cellBody.match(/<(?:[a-z0-9_-]+:)?Data\b[^>]*>([\s\S]*?)<\/(?:[a-z0-9_-]+:)?Data>/i);
          const rawVal = dataMatch ? xmlUnescape(dataMatch[1].replace(/<[^>]+>/g, '')) : '';
          while (rowArr.length < currentColIdx) rowArr.push('');
          rowArr[currentColIdx] = rawVal.trim();
          currentColIdx += 1;
        }

        matrix[currentRowIdx] = rowArr;
        currentRowIdx += 1;
      }

      const compactRows = matrix.filter((r) => Array.isArray(r) && r.some((c) => c !== ''));
      if (compactRows.length === 0) {
        sheets[sheetName] = [];
        continue;
      }
      const headers = compactRows[0].map((h) => String(h || '').trim());
      const records = compactRows.slice(1).map((r) => {
        const obj = {};
        headers.forEach((h, i) => {
          if (h) obj[h] = r[i] !== undefined ? r[i] : '';
        });
        return obj;
      });
      sheets[sheetName] = records;
    }

    return { ok: true, sheets };
  }

  function normalizeMemberStatus(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'inactive') return 'Inactive';
    return 'Active';
  }

  function normalizeLoanStatus(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'overdue') return 'Overdue';
    if (s === 'returned') return 'Returned';
    return 'Borrowed';
  }

  function normalizeIsbnKey(isbn) {
    const digits = String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
    if (!digits || digits === '9780000000000') return '';
    return digits;
  }

  function buildExistingSets(state) {
    const bookIsbnSet = new Set();
    const bookTitleAuthorSet = new Set();
    (state.catalogTitles || []).forEach((b) => {
      const isbnKey = normalizeIsbnKey(b.isbn);
      if (isbnKey) bookIsbnSet.add(isbnKey);
      bookTitleAuthorSet.add(`${String(b.title || '').trim().toLowerCase()}::${String(b.author || '').trim().toLowerCase()}`);
    });

    const memberIdSet = new Set();
    const memberNameSet = new Set();
    (state.memberList || []).forEach((m) => {
      const sid = String(m.studentId || '').trim().toLowerCase();
      if (sid) memberIdSet.add(sid);
      memberNameSet.add(String(m.name || '').trim().toLowerCase());
    });

    const loanReceiptSet = new Set();
    const loanTupleSet = new Set();
    (state.borrowedBooks || []).forEach((l) => {
      const rno = String(l.receiptNo || l.id || '').trim().toLowerCase();
      if (rno) loanReceiptSet.add(rno);
      loanTupleSet.add(
        `${String(l.title || '').trim().toLowerCase()}::${String(l.borrower || '').trim().toLowerCase()}::${String(l.borrowed || '').trim().toLowerCase()}`
      );
    });

    const calendarSet = new Set();
    (state.academicCalendar || []).forEach((c) => {
      calendarSet.add(`${String(c.title || '').trim().toLowerCase()}::${String(c.dateRange || '').trim().toLowerCase()}`);
    });

    return { bookIsbnSet, bookTitleAuthorSet, memberIdSet, memberNameSet, loanReceiptSet, loanTupleSet, calendarSet };
  }

  function findSheet(sheets, target) {
    const lower = target.toLowerCase();
    const key = Object.keys(sheets).find((k) => k.trim().toLowerCase() === lower);
    return key ? sheets[key] : [];
  }

  function previewImport(xmlText) {
    const parsed = parseSpreadsheetML(xmlText);
    if (!parsed.ok) return parsed;

    const s = getStateApi().get();
    const sets = buildExistingSets(s);
    const now = new Date().toISOString();

    // Books
    const rawBooks = findSheet(parsed.sheets, 'Books');
    const newBooks = [];
    let dupBooks = 0;
    rawBooks.forEach((row, idx) => {
      const title = String(row['Title'] || row.title || '').trim();
      if (!title) return;
      const author = String(row['Author'] || row.author || 'ACLC Library Collection').trim();
      const isbn = String(row['ISBN'] || row.isbn || '978-0-00-000000-0').trim();
      const category = String(row['Category'] || row.category || 'General').trim();
      const copies = Math.max(1, parseInt(row['Copies'] ?? row.copies, 10) || 1);
      const availableRaw = parseInt(row['Available'] ?? row.available, 10);
      const available = Number.isFinite(availableRaw) ? Math.max(0, Math.min(copies, availableRaw)) : copies;

      const isbnKey = normalizeIsbnKey(isbn);
      const taKey = `${title.toLowerCase()}::${author.toLowerCase()}`;
      if ((isbnKey && sets.bookIsbnSet.has(isbnKey)) || sets.bookTitleAuthorSet.has(taKey)) {
        dupBooks += 1;
        return;
      }
      if (isbnKey) sets.bookIsbnSet.add(isbnKey);
      sets.bookTitleAuthorSet.add(taKey);
      newBooks.push({
        id: `book-imp-${Date.now()}-${idx}`,
        title,
        author,
        isbn,
        category,
        copies,
        available,
        coverIndex: ((s.catalogTitles.length + newBooks.length) % 10) + 1,
        coverUrl: '',
        updated_at: String(row['Updated At'] || '').trim() || now,
      });
    });

    // Members
    const rawMembers = findSheet(parsed.sheets, 'Members');
    const newMembers = [];
    let dupMembers = 0;
    rawMembers.forEach((row, idx) => {
      const name = String(row['Name'] || row.name || '').trim();
      if (!name) return;
      const studentId = String(row['Student ID'] || row.studentId || '').trim();
      const dept = String(row['Department'] || row.dept || 'BSIT').trim();
      const activeLoans = Math.max(0, parseInt(row['Active Loans'] ?? row.activeLoans, 10) || 0);
      const status = normalizeMemberStatus(row['Status'] || row.status);

      const sidKey = studentId.toLowerCase();
      const nameKey = name.toLowerCase();
      if ((sidKey && sets.memberIdSet.has(sidKey)) || sets.memberNameSet.has(nameKey)) {
        dupMembers += 1;
        return;
      }
      if (sidKey) sets.memberIdSet.add(sidKey);
      sets.memberNameSet.add(nameKey);
      newMembers.push({
        id: `mem-imp-${Date.now()}-${idx}`,
        studentId,
        name,
        dept,
        activeLoans,
        status,
        updated_at: String(row['Updated At'] || '').trim() || now,
      });
    });

    // Loans
    const rawLoans = findSheet(parsed.sheets, 'Loans');
    const newLoans = [];
    let dupLoans = 0;
    rawLoans.forEach((row, idx) => {
      const title = String(row['Title'] || row.title || '').trim();
      const borrower = String(row['Borrower'] || row.borrower || '').trim();
      if (!title || !borrower) return;
      const receiptNo = String(row['Receipt No'] || row.receiptNo || '').trim();
      const borrowed = String(row['Borrowed'] || row.borrowed || '').trim();
      const due = String(row['Due'] || row.due || '').trim();
      const status = normalizeLoanStatus(row['Status'] || row.status);

      const rnoKey = receiptNo.toLowerCase();
      const tupleKey = `${title.toLowerCase()}::${borrower.toLowerCase()}::${borrowed.toLowerCase()}`;
      if ((rnoKey && sets.loanReceiptSet.has(rnoKey)) || sets.loanTupleSet.has(tupleKey)) {
        dupLoans += 1;
        return;
      }
      if (rnoKey) sets.loanReceiptSet.add(rnoKey);
      sets.loanTupleSet.add(tupleKey);
      newLoans.push({
        id: `loan-imp-${Date.now()}-${idx}`,
        receiptNo,
        title,
        borrower,
        borrowed,
        due,
        status,
        coverIndex: ((s.borrowedBooks.length + newLoans.length) % 10) + 1,
        coverUrl: '',
        updated_at: String(row['Updated At'] || '').trim() || now,
      });
    });

    // Calendar
    const rawCalendar = findSheet(parsed.sheets, 'Calendar');
    const newCalendar = [];
    let dupCalendar = 0;
    rawCalendar.forEach((row) => {
      const title = String(row['Title'] || row.title || '').trim();
      const detail = String(row['Detail'] || row.detail || '').trim();
      const dateRange = String(row['Date Range'] || row.dateRange || '').trim();
      if (!title || !dateRange) return;
      const key = `${title.toLowerCase()}::${dateRange.toLowerCase()}`;
      if (sets.calendarSet.has(key)) {
        dupCalendar += 1;
        return;
      }
      sets.calendarSet.add(key);
      newCalendar.push({ title, detail, dateRange });
    });

    const totalNew = newBooks.length + newMembers.length + newLoans.length + newCalendar.length;
    const totalDuplicates = dupBooks + dupMembers + dupLoans + dupCalendar;

    return {
      ok: true,
      totalNew,
      totalDuplicates,
      summary: {
        books: { newCount: newBooks.length, duplicateCount: dupBooks, newItems: newBooks },
        members: { newCount: newMembers.length, duplicateCount: dupMembers, newItems: newMembers },
        loans: { newCount: newLoans.length, duplicateCount: dupLoans, newItems: newLoans },
        calendar: { newCount: newCalendar.length, duplicateCount: dupCalendar, newItems: newCalendar },
      },
    };
  }

  function commitImport(xmlText) {
    const preview = previewImport(xmlText);
    if (!preview.ok) return preview;

    const stateApi = getStateApi();
    const s = stateApi.get();
    lastImportSnapshot = JSON.parse(JSON.stringify(s));

    const { books, members, loans, calendar } = preview.summary;
    const svc = getService();

    books.newItems.forEach((b) => {
      s.catalogTitles.unshift(b);
      s.kpis.totalBooks += b.copies;
      s.kpis.availableCount += b.available;
    });

    if (svc && svc.syncSequenceCounters) svc.syncSequenceCounters(s);
    members.newItems.forEach((m) => {
      if (!m.studentId) {
        const seq = s.nextMemberSeq || 1;
        s.nextMemberSeq = seq + 1;
        m.studentId = `${new Date().getFullYear()}-${String(seq).padStart(4, '0')}`;
      }
      s.memberList.unshift(m);
      s.kpis.registeredMembers += 1;
    });

    loans.newItems.forEach((l) => {
      if (!l.receiptNo) {
        const seq = s.nextReceiptSeq || 1;
        s.nextReceiptSeq = seq + 1;
        l.receiptNo = `REC-${new Date().getFullYear()}-${String(seq).padStart(5, '0')}`;
      }
      s.borrowedBooks.unshift(l);
      if (l.status !== 'Returned') {
        s.kpis.booksBorrowedCount += 1;
      }
      if (l.status === 'Overdue') {
        s.kpis.overdueCount += 1;
      }
    });

    if (!Array.isArray(s.academicCalendar)) s.academicCalendar = [];
    calendar.newItems.forEach((c) => {
      s.academicCalendar.push(c);
    });

    if (svc && svc.syncSequenceCounters) svc.syncSequenceCounters(s);

    const db = root.ACLCLibrary && root.ACLCLibrary.db;
    if (db && typeof db.enqueueSync === 'function') {
      const ts = new Date().toISOString();
      books.newItems.forEach((b) => {
        db.enqueueSync('books', b.id, {
          external_id: b.id,
          title: b.title,
          author: b.author || '',
          isbn: b.isbn || '',
          category: b.category || 'General',
          copies: b.copies || 1,
          available: b.available ?? b.copies ?? 1,
          cover_index: b.coverIndex || 1,
          cover_url: b.coverUrl || '',
          updated_at: ts,
        });
      });
      members.newItems.forEach((m) => {
        db.enqueueSync('members', m.id, {
          external_id: m.id,
          student_id: m.studentId || '',
          name: m.name,
          dept: m.dept || 'BSIT',
          active_loans: m.activeLoans || 0,
          status: m.status || 'Active',
          updated_at: ts,
        });
      });
      loans.newItems.forEach((l) => {
        db.enqueueSync('loans', l.id, {
          external_id: l.id,
          receipt_no: l.receiptNo || '',
          book_title: l.title,
          borrower_name: l.borrower,
          borrowed_date: l.borrowed,
          due_date: l.due,
          status: l.status || 'Borrowed',
          cover_index: l.coverIndex || 1,
          cover_url: l.coverUrl || '',
          updated_at: ts,
        });
      });
      calendar.newItems.forEach((c, idx) => {
        const extId = c.id || `cal-${idx}-${(c.title || '').slice(0, 20)}`;
        db.enqueueSync('calendar_events', extId, {
          external_id: extId,
          term: c.term || '1st Semester',
          title: c.title,
          subtitle: c.subtitle || '',
          date_range: c.dateRange || '',
          updated_at: ts,
        });
      });
    }

    stateApi.commit();

    return {
      ok: true,
      imported: preview.totalNew,
      skippedDuplicates: preview.totalDuplicates,
      canRevert: true,
    };
  }

  function canRevertImport() {
    return lastImportSnapshot !== null;
  }

  function revertLastImport() {
    if (!lastImportSnapshot) {
      return { ok: false, error: 'No recent import to revert.' };
    }
    const stateApi = getStateApi();
    const current = stateApi.get();
    Object.keys(current).forEach((k) => delete current[k]);
    Object.assign(current, lastImportSnapshot);
    lastImportSnapshot = null;
    stateApi.commit();
    return { ok: true };
  }

  const excelService = {
    exportWorkbookXml,
    parseSpreadsheetML,
    previewImport,
    commitImport,
    canRevertImport,
    revertLastImport,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.excel = excelService;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = excelService;
  }
})(typeof window !== 'undefined' ? window : globalThis);
