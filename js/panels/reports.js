/**
 * Reports Panel — Interactive Circulation Chart, Live Collection Status, and CSV Export
 */
(function (root) {
  'use strict';

  function bucketIndexForDate(dateVal, len, period) {
    if (len <= 1) return 0;
    const d = dateVal ? new Date(dateVal) : null;
    if (!d || Number.isNaN(d.getTime())) return len - 1;
    if (period === 'thisYear') {
      const m = d.getMonth();
      return Math.min(len - 1, Math.floor((m / 12) * len));
    }
    const day = d.getDate();
    return Math.min(len - 1, Math.floor(((day - 1) / 31) * len));
  }

  function buildMultiSeriesData(s, period) {
    const base = (s.circulationDatasets && (s.circulationDatasets[period] || s.circulationDatasets.thisMonth)) || [
      { week: 'Week 1', value: 0 },
      { week: 'Week 2', value: 0 },
      { week: 'Week 3', value: 0 },
      { week: 'Week 4', value: 0 },
      { week: 'Week 5', value: 0 },
    ];
    const len = base.length;
    const rows = base.map((d) => ({
      week: d.week,
      borrowed: Number(d.value) || 0,
      returned: 0,
      overdue: 0,
    }));

    (s.borrowedBooks || []).forEach((loan) => {
      const idx = bucketIndexForDate(loan.borrowed || loan.updated_at, len, period);
      rows[idx].borrowed += 1;
      if (loan.status === 'Overdue') {
        rows[idx].overdue += 1;
      }
    });

    (s.returnedHistory || []).forEach((ret) => {
      const idx = bucketIndexForDate(ret.returnedAt || ret.borrowed, len, period);
      rows[idx].returned += 1;
    });

    return rows;
  }

  function renderChart(period = 'thisMonth') {
    const { state, animate } = root.ACLCLibrary;
    const s = state.get();
    const data = buildMultiSeriesData(s, period);

    const startX = 56;
    const endX = 424;
    const topY = 14;
    const baseY = 144;
    const peak = Math.max(0, ...data.flatMap((d) => [d.borrowed, d.returned, d.overdue]));
    const maxVal = Math.max(5, Math.ceil((peak * 1.25) / 5) * 5);
    const stepX = data.length > 1 ? (endX - startX) / (data.length - 1) : 0;

    const yAxisGroup = document.getElementById('circYAxisGroup');
    if (yAxisGroup) {
      const steps = 5;
      const lines = [];
      for (let i = 0; i <= steps; i++) {
        const val = Math.round((maxVal * (steps - i)) / steps);
        const y = topY + ((baseY - topY) * i) / steps;
        const label = val >= 1000 && val % 1000 === 0 ? `${val / 1000}K` : String(val);
        const stroke = i === steps ? '#DCE4DF' : '#EEF2EF';
        lines.push(`<text x="34" y="${(y + 4).toFixed(1)}">${label}</text><line x1="40" y1="${y.toFixed(1)}" x2="444" y2="${y.toFixed(1)}" stroke="${stroke}" stroke-width="1" />`);
      }
      yAxisGroup.innerHTML = lines.join('');
    }

    const toPoints = (key) =>
      data.map((d, i) => ({
        x: startX + i * stepX,
        y: baseY - ((Number(d[key]) || 0) / maxVal) * (baseY - topY),
        week: d.week,
        value: Number(d[key]) || 0,
      }));

    const borrowedPts = toPoints('borrowed');
    const returnedPts = toPoints('returned');
    const overduePts = toPoints('overdue');

    const toLineD = (pts) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const lineD = toLineD(borrowedPts);
    const areaD = `${lineD} L ${endX} ${baseY} L ${startX} ${baseY} Z`;

    const linePath = document.getElementById('circLinePath');
    const returnedPath = document.getElementById('circReturnedLinePath');
    const overduePath = document.getElementById('circOverdueLinePath');
    const areaPath = document.getElementById('circAreaPath');
    if (!linePath || !areaPath) return;

    const hasBorrowed = data.some((d) => d.borrowed > 0);
    const hasReturned = data.some((d) => d.returned > 0);
    const hasOverdue = data.some((d) => d.overdue > 0);

    linePath.setAttribute('d', hasBorrowed ? lineD : '');
    areaPath.setAttribute('d', hasBorrowed ? areaD : '');
    if (hasBorrowed) animate.animateLineDraw(linePath);

    if (returnedPath) {
      returnedPath.setAttribute('d', hasReturned ? toLineD(returnedPts) : '');
      if (hasReturned) animate.animateLineDraw(returnedPath);
    }
    if (overduePath) {
      overduePath.setAttribute('d', hasOverdue ? toLineD(overduePts) : '');
      if (hasOverdue) animate.animateLineDraw(overduePath);
    }

    const pointsGroup = document.getElementById('circPointsGroup');
    const labelsGroup = document.getElementById('circLabelsGroup');
    const tooltip = document.getElementById('circTooltip');
    const container = document.getElementById('circChartContainer');

    pointsGroup.innerHTML = '';
    labelsGroup.innerHTML = '';

    const seriesSpecs = [
      ...(hasBorrowed ? [{ pts: borrowedPts, color: '#14532D' }] : []),
      ...(hasReturned ? [{ pts: returnedPts, color: '#0284C7' }] : []),
      ...(hasOverdue ? [{ pts: overduePts, color: '#DC2626' }] : []),
    ];

    data.forEach((row, i) => {
      const p = borrowedPts[i];
      const lbl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      lbl.setAttribute('x', p.x.toFixed(1));
      lbl.setAttribute('y', '166');
      lbl.textContent = row.week;
      labelsGroup.appendChild(lbl);

      seriesSpecs.forEach(({ pts, color }) => {
        const pt = pts[i];
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        dot.setAttribute('cx', pt.x.toFixed(1));
        dot.setAttribute('cy', pt.y.toFixed(1));
        dot.setAttribute('r', '3.8');
        dot.setAttribute('fill', color);
        dot.setAttribute('stroke', '#FFFFFF');
        dot.setAttribute('stroke-width', '1.5');
        dot.style.cursor = 'pointer';
        pointsGroup.appendChild(dot);
      });

      const hit = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      hit.setAttribute('x', (p.x - 18).toFixed(1));
      hit.setAttribute('y', String(topY));
      hit.setAttribute('width', '36');
      hit.setAttribute('height', String(baseY - topY));
      hit.setAttribute('fill', 'transparent');
      hit.style.cursor = 'pointer';

      const showTip = () => {
        document.getElementById('ctWeek').textContent = row.week;
        document.getElementById('ctVal').textContent = row.borrowed.toLocaleString();
        const retEl = document.getElementById('ctReturned');
        const ovdEl = document.getElementById('ctOverdue');
        if (retEl) retEl.textContent = row.returned.toLocaleString();
        if (ovdEl) ovdEl.textContent = row.overdue.toLocaleString();
        tooltip.classList.remove('hidden');
        const pctX = (p.x / 460) * 100;
        const pctY = (p.y / 176) * 100;
        tooltip.style.left = pctX > 68 ? `calc(${pctX}% - 135px)` : `calc(${pctX}% + 10px)`;
        tooltip.style.top = `${Math.max(2, pctY - 22)}%`;
      };

      hit.addEventListener('mouseenter', showTip);
      hit.addEventListener('click', showTip);
      pointsGroup.appendChild(hit);
    });

    container.onmouseleave = () => tooltip.classList.add('hidden');
  }

  function escHtml(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function exportWordReport() {
    const { state, ui } = root.ACLCLibrary;
    const s = state.get();
    const appName = root.ACLCLibrary?.config?.appName || 'ACLC College Ormoc City Library';
    const today = new Date().toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
    const periodEl = document.getElementById('circulationPeriod');
    const periodLabel = periodEl && periodEl.selectedOptions[0] ? periodEl.selectedOptions[0].textContent : 'This Month';

    const loanRows = (s.borrowedBooks || [])
      .map(
        (b) => `<tr>
          <td>${escHtml(b.title)}</td>
          <td>${escHtml(b.borrower)}</td>
          <td>${escHtml(b.borrowed)}</td>
          <td>${escHtml(b.due)}</td>
          <td>${escHtml(b.status)}</td>
        </tr>`
      )
      .join('') || '<tr><td colspan="5">No active circulation records.</td></tr>';

    const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8" />
  <title>Library Circulation Report</title>
  <style>
    body { font-family: Calibri, Arial, sans-serif; color: #111827; font-size: 11pt; }
    h1 { color: #14532D; font-size: 16pt; margin-bottom: 2pt; }
    .sub { color: #6B7280; font-size: 10pt; margin-bottom: 14pt; }
    h2 { color: #111827; font-size: 12.5pt; margin-top: 14pt; margin-bottom: 6pt; border-bottom: 1px solid #D1D5DB; padding-bottom: 3pt; }
    table { width: 100%; border-collapse: collapse; margin-top: 6pt; font-size: 10pt; }
    th, td { border: 1px solid #D1D5DB; padding: 5pt 7pt; text-align: left; }
    th { background-color: #F3F4F6; font-weight: bold; }
  </style>
</head>
<body>
  <h1>${escHtml(appName)}</h1>
  <div class="sub">Circulation &amp; Collection Report (${escHtml(periodLabel)}) &middot; Generated ${escHtml(today)}</div>
  <h2>Collection Status Summary</h2>
  <table>
    <thead><tr><th>Metric</th><th>Count</th></tr></thead>
    <tbody>
      <tr><td>Total Books</td><td>${(s.kpis.totalBooks || 0).toLocaleString()}</td></tr>
      <tr><td>Available Copies</td><td>${(s.kpis.availableCount || 0).toLocaleString()}</td></tr>
      <tr><td>Currently Borrowed</td><td>${(s.kpis.booksBorrowedCount || 0).toLocaleString()}</td></tr>
      <tr><td>Reserved</td><td>${(s.kpis.reservedCount || 0).toLocaleString()}</td></tr>
      <tr><td>Overdue Loans</td><td>${(s.kpis.overdueCount || 0).toLocaleString()}</td></tr>
      <tr><td>Returned (Recorded)</td><td>${((s.returnedHistory && s.returnedHistory.length) || 0).toLocaleString()}</td></tr>
      <tr><td>Fines Collected</td><td>&#8369;${Number(s.kpis.totalFineCollected || 0).toLocaleString()}</td></tr>
    </tbody>
  </table>
  <h2>Active Circulation Records</h2>
  <table>
    <thead><tr><th>Book Title</th><th>Borrower</th><th>Borrowed</th><th>Due Date</th><th>Status</th></tr></thead>
    <tbody>${loanRows}</tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(['\ufeff', docHtml], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aclc-library-report.doc';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    ui.showToast('Exported Word report (.doc)');
  }

  function render(container) {
    const { state } = root.ACLCLibrary;
    const s = state.get();
    const uiState = state.getUi();
    const period = uiState.reportsPeriod || 'thisMonth';

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_290px] gap-6">
        <div class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 flex flex-col">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 class="text-[15px] font-semibold text-[#111827]">Circulation Overview</h2>
            <div class="flex items-center gap-2">
              <select id="circulationPeriod" class="border border-[#DCE4DF] rounded-[6px] px-2.5 py-1.5 text-[12.5px] font-medium text-[#374151] bg-white focus:outline-none focus:border-[#14532D] cursor-pointer">
                <option value="thisMonth" ${period === 'thisMonth' ? 'selected' : ''}>This Month</option>
                <option value="lastMonth" ${period === 'lastMonth' ? 'selected' : ''}>Last Month</option>
                <option value="thisSemester" ${period === 'thisSemester' ? 'selected' : ''}>This Semester</option>
              </select>
              <button type="button" id="exportWordBtn" class="tactile-secondary px-3 py-1.5 rounded-[6px] border border-[#DCE4DF] text-[12.5px] font-medium text-[#14532D] hover:bg-[#F5F7F5]">
                Export Word
              </button>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-3 text-[12px] text-[#4B5563] mb-3">
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-[#14532D]"></span>Borrowed</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-[#0284C7]"></span>Returned</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-[#DC2626]"></span>Overdue</span>
          </div>
          <div id="circChartContainer" class="relative flex-1 min-h-[210px]">
            <svg id="circChart" viewBox="0 0 460 176" class="w-full h-full overflow-visible" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Circulation Overview Chart">
              <defs>
                <linearGradient id="circAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#14532D" stop-opacity="0.16" />
                  <stop offset="100%" stop-color="#14532D" stop-opacity="0.01" />
                </linearGradient>
              </defs>
              <g id="circYAxisGroup" font-size="12" fill="#6B7280" text-anchor="end" font-family="Inter, sans-serif"></g>
              <path id="circAreaPath" fill="url(#circAreaGrad)" />
              <path id="circLinePath" fill="none" stroke="#14532D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              <path id="circReturnedLinePath" fill="none" stroke="#0284C7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              <path id="circOverdueLinePath" fill="none" stroke="#DC2626" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              <g id="circPointsGroup"></g>
              <g id="circLabelsGroup" font-size="12" fill="#6B7280" text-anchor="middle" font-family="Inter, sans-serif"></g>
            </svg>
            <div id="circTooltip" class="pointer-events-none hidden absolute z-30 bg-[#0A3B1E] text-white text-[12px] rounded-[6px] px-2.5 py-1.5 shadow-lg whitespace-nowrap space-y-0.5">
              <div id="ctWeek" class="font-medium text-[#BBF7D0]"></div>
              <div class="tabular-nums">Borrowed: <span id="ctVal" class="font-bold text-white"></span></div>
              <div class="tabular-nums">Returned: <span id="ctReturned" class="font-bold text-[#7DD3FC]"></span></div>
              <div class="tabular-nums">Overdue: <span id="ctOverdue" class="font-bold text-[#FCA5A5]"></span></div>
            </div>
          </div>
        </div>

        <div class="bg-white border border-[#E5ECE7] rounded-[12px] p-6 flex flex-col">
          <h2 class="text-[15px] font-semibold text-[#111827] mb-4">Collection Status</h2>
          <div class="flex-1 flex flex-col justify-between divide-y divide-[#F1F5F2] text-[13px]">
            <div class="py-3 first:pt-0 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#166534]"></span>Available</span>
              <span class="text-[15px] font-semibold text-[#111827] tabular-nums">${s.kpis.availableCount.toLocaleString()}</span>
            </div>
            <div class="py-3 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#D97706]"></span>Borrowed</span>
              <span class="text-[15px] font-semibold text-[#B45309] tabular-nums">${s.kpis.booksBorrowedCount.toLocaleString()}</span>
            </div>
            <div class="py-3 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#2563EB]"></span>Reserved</span>
              <span class="text-[15px] font-semibold text-[#1D4ED8] tabular-nums">${(s.kpis.reservedCount || 0).toLocaleString()}</span>
            </div>
            <div class="py-3 flex items-center justify-between">
              <span class="flex items-center gap-2.5 text-[#374151]"><span class="w-2 h-2 rounded-full bg-[#DC2626]"></span>Overdue</span>
              <span class="text-[15px] font-semibold text-[#B91C1C] tabular-nums">${s.kpis.overdueCount.toLocaleString()}</span>
            </div>
            ${(() => {
              const svc = root.ACLCLibrary.service;
              const notices = svc && svc.generateOverdueNotices ? svc.generateOverdueNotices() : { records: [] };
              const byBorrower = new Map();
              let totalOwed = 0;
              (notices.records || []).forEach((r) => {
                const fine = Number(r.fine || 0);
                totalOwed += fine;
                byBorrower.set(r.borrower, (byBorrower.get(r.borrower) || 0) + fine);
              });
              let topDebtor = '';
              let topAmt = 0;
              byBorrower.forEach((amt, name) => {
                if (amt > topAmt) { topAmt = amt; topDebtor = name; }
              });
              const collected = Number(s.kpis.totalFineCollected || 0);
              return `
                <div class="py-3 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="text-[#374151] font-medium">Total Owed</div>
                    ${topDebtor ? `<div class="text-[11px] text-[#B91C1C] truncate">Top: ${escHtml(topDebtor)} (₱${topAmt.toLocaleString()})</div>` : `<div class="text-[11px] text-[#6B7280]">No unpaid fines</div>`}
                  </div>
                  <span id="reportsTotalOwed" class="text-[15px] font-bold text-[#B91C1C] tabular-nums shrink-0">₱${totalOwed.toLocaleString()}</span>
                </div>
                <div class="py-3 last:pb-0 flex items-center justify-between gap-2">
                  <span class="text-[#374151] font-medium">Fines Collected</span>
                  <span id="reportsFinesCollected" class="text-[15px] font-bold text-[#166534] tabular-nums shrink-0">₱${collected.toLocaleString()}</span>
                </div>
              `;
            })()}
          </div>
        </div>
      </div>
    `;

    renderChart(period);
    document.getElementById('circulationPeriod').addEventListener('change', (e) => {
      state.setUi({ reportsPeriod: e.target.value });
      renderChart(e.target.value);
    });
    document.getElementById('exportWordBtn').addEventListener('click', exportWordReport);
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.panels = root.ACLCLibrary.panels || {};
  root.ACLCLibrary.panels.reports = { render, renderChart };
})(typeof window !== 'undefined' ? window : globalThis);
