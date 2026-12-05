/**
 * Printable Official Library Documents Service
 * Generates print-ready HTML for:
 * - Library Clearance Slip
 * - Borrowing Receipt
 * - Overdue Fine Statement
 */
(function (root) {
  'use strict';

  function esc(val) {
    if (root.ACLCLibrary && root.ACLCLibrary.ui && root.ACLCLibrary.ui.escapeHtml) {
      return root.ACLCLibrary.ui.escapeHtml(val);
    }
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getAppName() {
    return (root.ACLCLibrary && root.ACLCLibrary.config && root.ACLCLibrary.config.appName) || 'ACLC College Ormoc City Library';
  }

  function wrapPrintShell(title, bodyHtml) {
    const appName = esc(getAppName());
    const today = new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(title)} — ${appName}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Inter', Arial, sans-serif; color: #111827; margin: 28px; font-size: 13px; line-height: 1.45; }
    .doc-box { max-width: 680px; margin: 0 auto; border: 1px solid #D1D5DB; border-radius: 8px; padding: 24px 28px; }
    .doc-head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0E4623; padding-bottom: 12px; margin-bottom: 16px; }
    .doc-org { font-size: 15px; font-weight: 700; color: #0E4623; }
    .doc-sub { font-size: 12px; color: #6B7280; margin-top: 2px; }
    .doc-title { font-size: 17px; font-weight: 700; text-align: right; color: #111827; }
    .doc-date { font-size: 12px; color: #6B7280; text-align: right; margin-top: 2px; }
    .meta-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 18px; margin-bottom: 16px; }
    .meta-lbl { font-size: 11.5px; color: #6B7280; }
    .meta-val { font-size: 13px; font-weight: 600; color: #111827; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 12.5px; }
    th, td { border: 1px solid #E5E7EB; padding: 7px 10px; text-align: left; }
    th { background: #F9FAFB; font-weight: 600; color: #374151; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; }
    .badge-ok { background: #E6F4EA; color: #166534; }
    .badge-warn { background: #FDE8E8; color: #B91C1C; }
    .sig-row { display: flex; justify-content: space-between; margin-top: 36px; padding-top: 12px; }
    .sig-box { width: 220px; border-top: 1px solid #374151; padding-top: 4px; font-size: 12px; color: #374151; text-align: center; }
    @media print { body { margin: 0; } .doc-box { border: none; } }
  </style>
</head>
<body>
  <div class="doc-box">
    <div class="doc-head">
      <div>
        <div class="doc-org">${appName}</div>
        <div class="doc-sub">Ormoc City, Leyte · Official Library Document</div>
      </div>
      <div>
        <div class="doc-title">${esc(title)}</div>
        <div class="doc-date">Issued: ${esc(today)}</div>
      </div>
    </div>
    ${bodyHtml}
    <div class="sig-row">
      <div class="sig-box">Librarian / Staff Signature</div>
      <div class="sig-box">Borrower / Student Signature</div>
    </div>
  </div>
</body>
</html>`;
  }

  function generateClearanceSlipHtml(d) {
    if (!d) return '';
    const statusBadge = d.cleared
      ? '<span class="badge badge-ok">CLEARED</span>'
      : '<span class="badge badge-warn">BLOCKED</span>';

    const overdueTable = (d.overdueLoans || []).length
      ? `<table>
           <thead>
             <tr><th>Book Title</th><th>Due Date</th><th class="num">Days Overdue</th><th class="num">Fine (PHP)</th></tr>
           </thead>
           <tbody>
             ${d.overdueLoans
               .map(
                 (l) => `<tr>
                   <td>${esc(l.title)}</td>
                   <td>${esc(l.due)}</td>
                   <td class="num">${Number(l.daysOverdue) || 0}</td>
                   <td class="num">₱${Number(l.fine || 0).toLocaleString()}</td>
                 </tr>`
               )
               .join('')}
           </tbody>
         </table>`
      : '<p style="margin-top:12px;color:#166534;font-weight:600;">No outstanding overdue books or unpaid fines.</p>';

    const body = `
      <div class="meta-grid">
        <div><div class="meta-lbl">Student / Member</div><div class="meta-val">${esc(d.displayName)}</div></div>
        <div><div class="meta-lbl">Clearance Status</div><div class="meta-val">${statusBadge}</div></div>
        <div><div class="meta-lbl">Student ID</div><div class="meta-val">${esc(d.studentId || '—')}</div></div>
        <div><div class="meta-lbl">Department</div><div class="meta-val">${esc(d.dept || '—')}</div></div>
        <div><div class="meta-lbl">Exam Period</div><div class="meta-val">${esc(d.examPeriod || 'Midterm')}</div></div>
        <div><div class="meta-lbl">Active Loans</div><div class="meta-val">${Number(d.activeLoansCount) || 0}</div></div>
        <div><div class="meta-lbl">Total Fine Due</div><div class="meta-val">₱${Number(d.totalFine || 0).toLocaleString()}</div></div>
      </div>
      ${overdueTable}
    `;
    return wrapPrintShell('Library Clearance Slip', body);
  }

  function generateBorrowingReceiptHtml(loan) {
    if (!loan) return '';
    const statusBadge =
      loan.status === 'Overdue'
        ? '<span class="badge badge-warn">Overdue</span>'
        : '<span class="badge badge-ok">Borrowed</span>';

    const body = `
      <div class="meta-grid">
        <div><div class="meta-lbl">Receipt No.</div><div class="meta-val">${esc(loan.receiptNo || loan.id || '—')}</div></div>
        <div><div class="meta-lbl">Status</div><div class="meta-val">${statusBadge}</div></div>
        <div><div class="meta-lbl">Borrower</div><div class="meta-val">${esc(loan.borrower)}</div></div>
        <div><div class="meta-lbl">Book Title</div><div class="meta-val">${esc(loan.title)}</div></div>
        <div><div class="meta-lbl">Date Borrowed</div><div class="meta-val">${esc(loan.borrowed)}</div></div>
        <div><div class="meta-lbl">Due Date</div><div class="meta-val">${esc(loan.due)}</div></div>
      </div>
      <p style="font-size:12px;color:#4B5563;margin-top:8px;">
        Please return this item on or before the due date to avoid daily overdue fines and semester clearance holds.
      </p>
    `;
    return wrapPrintShell('Borrowing Receipt', body);
  }

  function generatePaymentReceiptHtml(record) {
    if (!record) return '';
    const fineAmount = Number(record.fineAmount || 0);
    const tendered = Number(record.tendered !== undefined ? record.tendered : fineAmount);
    const change = Number(record.change !== undefined ? record.change : Math.max(0, tendered - fineAmount));
    const daysOverdue = Number(record.daysOverdue || 0);
    const fineRate = Number(record.fineRate || 0);

    const body = `
      <div class="meta-grid">
        <div><div class="meta-lbl">Receipt No.</div><div class="meta-val">${esc(record.receiptNo || record.id || '—')}</div></div>
        <div><div class="meta-lbl">Settlement Status</div><div class="meta-val"><span class="badge badge-ok">PAID &amp; RETURNED</span></div></div>
        <div><div class="meta-lbl">Borrower</div><div class="meta-val">${esc(record.borrower)}</div></div>
        <div><div class="meta-lbl">Book Title</div><div class="meta-val">${esc(record.title)}</div></div>
        <div><div class="meta-lbl">Date Borrowed</div><div class="meta-val">${esc(record.borrowed)}</div></div>
        <div><div class="meta-lbl">Due Date</div><div class="meta-val">${esc(record.due)}</div></div>
      </div>
      <table>
        <thead>
          <tr><th>Description</th><th class="num">Amount (PHP)</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Overdue Fine (${daysOverdue} day${daysOverdue === 1 ? '' : 's'} × ₱${fineRate.toLocaleString()}/day)</td>
            <td class="num">₱${fineAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td>Cash Received</td>
            <td class="num">₱${tendered.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td><strong>Change</strong></td>
            <td class="num"><strong>₱${change.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></td>
          </tr>
        </tbody>
      </table>
      <p style="font-size:12px;color:#4B5563;margin-top:10px;">
        Overdue balance settled and item returned to circulation. Account cleared for this loan.
      </p>
    `;
    return wrapPrintShell('Fine Payment & Return Receipt', body);
  }

  function generateOverdueStatementHtml(report) {
    const records = (report && report.records) || [];
    const fineRate = Number((report && report.fineRate) ?? 10);
    const totalFines = records.reduce((sum, r) => sum + (Number(r.fine) || 0), 0);

    const rowsHtml = records.length
      ? records
          .map(
            (r) => `<tr>
              <td>${esc(r.studentId || '—')}</td>
              <td>${esc(r.borrower)}</td>
              <td>${esc(r.title)}</td>
              <td>${esc(r.due)}</td>
              <td class="num">${Number(r.daysOverdue) || 0}</td>
              <td class="num">₱${Number(r.fine || 0).toLocaleString()}</td>
            </tr>`
          )
          .join('')
      : '<tr><td colspan="6" style="text-align:center;color:#6B7280;">No overdue loans recorded.</td></tr>';

    const body = `
      <div class="meta-grid">
        <div><div class="meta-lbl">Overdue Accounts</div><div class="meta-val">${records.length}</div></div>
        <div><div class="meta-lbl">Daily Fine Rate</div><div class="meta-val">₱${fineRate.toLocaleString()} / day</div></div>
        <div><div class="meta-lbl">Total Fines Due</div><div class="meta-val">₱${totalFines.toLocaleString()}</div></div>
      </div>
      <table>
        <thead>
          <tr><th>Student ID</th><th>Borrower</th><th>Book Title</th><th>Due Date</th><th class="num">Days</th><th class="num">Fine</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
    return wrapPrintShell('Overdue Fine Statement', body);
  }

  // Zero-dependency Code-128 (Set B) Bar Patterns (codes 0..106)
  const CODE128_PATTERNS = [
    '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
    '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
    '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
    '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
    '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
    '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
    '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
    '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
    '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
    '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
    '114131','311141','411131','211412','211214','211232','2331112',
  ];

  function generateCode128Svg(rawValue, { height = 54, moduleWidth = 1.6 } = {}) {
    const text = String(rawValue || '').replace(/[^\x20-\x7E]/g, '').trim() || '0000000000';
    const codes = [104]; // Start B
    let checksum = 104;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i) - 32;
      codes.push(code);
      checksum += code * (i + 1);
    }
    codes.push(checksum % 103);
    codes.push(106); // Stop

    const quiet = 10;
    let x = quiet;
    const rects = [];
    codes.forEach((c) => {
      const pat = CODE128_PATTERNS[c] || CODE128_PATTERNS[0];
      for (let j = 0; j < pat.length; j++) {
        const w = Number(pat[j]);
        if (j % 2 === 0) {
          rects.push(`<rect x="${(x * moduleWidth).toFixed(2)}" y="0" width="${(w * moduleWidth).toFixed(2)}" height="${height}" fill="#111827" />`);
        }
        x += w;
      }
    });
    const totalWidth = ((x + quiet) * moduleWidth).toFixed(2);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" width="100%" height="${height}" role="img" aria-label="Barcode ${esc(text)}">${rects.join('')}</svg>`;
  }

  function renderBarcodeCard(book) {
    const code = String((book && (book.isbn || book.id)) || '978-0-00-000000-0').trim();
    const title = String((book && book.title) || 'Library Book').trim();
    const svg = generateCode128Svg(code, { height: 48, moduleWidth: 1.5 });
    return `
      <div class="bc-card">
        <div class="bc-org">${esc(getAppName())}</div>
        <div class="bc-title">${esc(title)}</div>
        <div class="bc-svg">${svg}</div>
        <div class="bc-code">${esc(code)}</div>
      </div>
    `;
  }

  function generateBarcodeLabelHtml(book) {
    return generateBarcodeSheetHtml(book ? [book] : []);
  }

  function generateBarcodeSheetHtml(books) {
    const list = Array.isArray(books) ? books : [];
    const cards = list.map(renderBarcodeCard).join('');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Book Barcode Labels — ${esc(getAppName())}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: 'Inter', Arial, sans-serif; color: #111827; margin: 24px; }
    .bc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; }
    .bc-card { border: 1px dashed #9CA3AF; border-radius: 6px; padding: 12px 14px; text-align: center; page-break-inside: avoid; }
    .bc-org { font-size: 10.5px; font-weight: 700; color: #0E4623; text-transform: uppercase; letter-spacing: 0.04em; }
    .bc-title { font-size: 12px; font-weight: 600; color: #111827; margin: 4px 0 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bc-svg { max-width: 220px; margin: 0 auto; }
    .bc-code { font-size: 11.5px; font-family: monospace; color: #374151; margin-top: 4px; letter-spacing: 0.06em; }
    @media print { body { margin: 8px; } }
  </style>
</head>
<body>
  <div class="bc-grid">${cards || '<p>No books selected.</p>'}</div>
</body>
</html>`;
  }

  function printDocument(html) {
    if (typeof window === 'undefined' || !html) return false;
    const win = window.open('', '_blank', 'width=820,height=700');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => {
        try {
          win.print();
        } catch (_) {}
      }, 150);
      return true;
    }
    return false;
  }

  const documents = {
    generateClearanceSlipHtml,
    generateBorrowingReceiptHtml,
    generatePaymentReceiptHtml,
    generateOverdueStatementHtml,
    generateCode128Svg,
    generateBarcodeLabelHtml,
    generateBarcodeSheetHtml,
    printDocument,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.documents = documents;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = documents;
  }
})(typeof window !== 'undefined' ? window : globalThis);
