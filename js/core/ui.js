/**
 * Shared UI Helpers (XSS-safe escaping, Modals, Drawers, Toast, KPI sync)
 */
(function (root) {
  'use strict';

  let toastTimer = null;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeImageUrl(url) {
    const clean = String(url || '').trim();
    if (!clean) return '';
    if (/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(clean)) return clean;
    if (/^(?:https?:\/\/|\.\/|\/)[^\s"'<>]+$/i.test(clean)) return clean;
    return '';
  }

  function createBookCover(coverIndex, coverUrl) {
    const safeUrl = sanitizeImageUrl(coverUrl);
    if (safeUrl) {
      return `<img src="${escapeHtml(safeUrl)}" alt="" width="24" height="32" class="w-6 h-8 rounded-[3px] object-cover shrink-0 border border-[#E5ECE7]" />`;
    }
    const n = (((Number(coverIndex) || 1) - 1) % 10) + 1;
    return `<img src="./covers/cover-${n}.webp" alt="" width="24" height="32" class="w-6 h-8 rounded-[3px] object-cover shrink-0 border border-[#E5ECE7]" />`;
  }

  function compressImageToDataUrl(file, { maxWidth = 240, maxHeight = 320, quality = 0.78 } = {}) {
    return new Promise((resolve, reject) => {
      if (!file || typeof FileReader === 'undefined') {
        reject(new Error('Image reader unavailable'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        if (typeof Image === 'undefined' || typeof document === 'undefined') {
          resolve(rawUrl);
          return;
        }
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.onload = () => {
          const ratio = Math.min(maxWidth / (img.width || maxWidth), maxHeight / (img.height || maxHeight), 1);
          const w = Math.max(1, Math.round((img.width || maxWidth) * ratio));
          const h = Math.max(1, Math.round((img.height || maxHeight) * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          try {
            resolve(canvas.toDataURL('image/jpeg', quality));
          } catch (_) {
            resolve(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function bindDirtySave(formEl, saveBtnEl) {
    if (!formEl || !saveBtnEl) return { refresh() {}, isDirty: () => false };

    const getSnapshot = () => {
      const entries = [];
      const fields = formEl.querySelectorAll(
        'input:not([type="file"]):not([type="hidden"]):not([data-dirty-ignore]), input[type="hidden"][data-dirty-track], select:not([data-dirty-ignore]), textarea:not([data-dirty-ignore])'
      );
      fields.forEach((el, idx) => {
        const key = el.id || el.name || `f_${idx}`;
        const val = el.type === 'checkbox' || el.type === 'radio' ? String(el.checked) : String(el.value ?? '');
        entries.push([key, val]);
      });
      return JSON.stringify(entries);
    };

    let baseline = getSnapshot();

    const sync = () => {
      const dirty = getSnapshot() !== baseline;
      saveBtnEl.disabled = !dirty;
      saveBtnEl.classList.toggle('opacity-50', !dirty);
      saveBtnEl.classList.toggle('cursor-not-allowed', !dirty);
      return dirty;
    };

    formEl.addEventListener('input', sync);
    formEl.addEventListener('change', sync);
    sync();

    return {
      sync,
      refresh() {
        baseline = getSnapshot();
        sync();
      },
      isDirty() {
        return getSnapshot() !== baseline;
      },
    };
  }

  function getDistinctValues(rows, getter) {
    const seen = new Set();
    const values = [];
    (rows || []).forEach((row) => {
      const val = String(getter(row) ?? '').trim();
      if (!val) return;
      const key = val.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      values.push(val);
    });
    return values;
  }

  function cycleSort(currentSort, key, groupValues) {
    if (Array.isArray(groupValues) && groupValues.length > 0) {
      if (!currentSort || currentSort.key !== key || currentSort.mode !== 'group') {
        return { key, step: 1, mode: 'group', groupValue: groupValues[0] };
      }
      const nextStep = currentSort.step + 1;
      if (nextStep > groupValues.length) {
        return { key: '', step: 0 };
      }
      return { key, step: nextStep, mode: 'group', groupValue: groupValues[nextStep - 1] };
    }

    if (!currentSort || currentSort.key !== key) {
      return { key, step: 1 }; // 1 = Asc
    }
    const nextStep = (currentSort.step + 1) % 3;
    return nextStep === 0 ? { key: '', step: 0 } : { key, step: nextStep };
  }

  function sortRows(rows, sortState, getters) {
    const list = rows.slice();
    if (!sortState || !sortState.key || !sortState.step) return list;
    const getter = getters[sortState.key];
    if (!getter) return list;

    if (sortState.mode === 'group' && sortState.groupValue !== undefined) {
      const target = String(sortState.groupValue).trim().toLowerCase();
      return list
        .map((row, idx) => ({
          row,
          idx,
          exact: String(getter(row) ?? '').trim().toLowerCase() === target ? 0 : 1,
        }))
        .sort((a, b) => (a.exact - b.exact) || (a.idx - b.idx))
        .map((entry) => entry.row);
    }

    const dir = sortState.step === 1 ? 1 : -1;
    return list.sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dir;
      }
      return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }

  function sortIndicator(sortState, key) {
    if (!sortState || sortState.key !== key || !sortState.step) return '';
    if (sortState.mode === 'group' && sortState.groupValue) {
      return ` · ${sortState.groupValue}`;
    }
    return sortState.step === 1 ? ' ↑' : ' ↓';
  }

  function formatDisplayDate(dateObj) {
    return dateObj.toLocaleDateString('en-US', {
      month: 'short',
      day: '2-digit',
      year: 'numeric',
    });
  }

  function addDaysFormatted(days) {
    const d = new Date();
    d.setDate(d.getDate() + (Number(days) || 14));
    return formatDisplayDate(d);
  }

  function syncKpis() {
    const stateApi = root.ACLCLibrary && root.ACLCLibrary.state;
    const anim = root.ACLCLibrary && root.ACLCLibrary.animate;
    if (!stateApi || typeof document === 'undefined') return;

    const s = stateApi.get();
    const { kpis } = s;
    const mappings = [
      ['kpiTotalBooks', kpis.totalBooks],
      ['kpiMembers', kpis.registeredMembers],
      ['kpiBorrowed', kpis.booksBorrowedCount],
      ['kpiOverdue', kpis.overdueCount],
    ];

    mappings.forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (!el) return;
      const nextText = Number(val || 0).toLocaleString();
      if (el.textContent !== nextText) {
        el.textContent = nextText;
        if (anim) anim.bumpKpi(el);
      }
    });

    const booksMetaEl = document.getElementById('kpiTotalBooksMeta');
    if (booksMetaEl) {
      const titlesCount = (s.catalogTitles || []).length;
      booksMetaEl.textContent = titlesCount > 0 ? `${titlesCount} ${titlesCount === 1 ? 'title' : 'titles'}` : '';
    }

    const membersMetaEl = document.getElementById('kpiMembersMeta');
    if (membersMetaEl) {
      const activeMembers = (s.memberList || []).filter((m) => m.status !== 'Inactive').length;
      membersMetaEl.textContent = activeMembers > 0 ? `${activeMembers} active` : '';
    }

    const borrowedMetaEl = document.getElementById('kpiBorrowedMeta');
    if (borrowedMetaEl) {
      const avail = Number(kpis.availableCount || 0);
      borrowedMetaEl.textContent = avail > 0 ? `${avail.toLocaleString()} avail` : '';
    }
  }

  function showToast(msg, options) {
    if (typeof document === 'undefined') return;
    const t = document.getElementById('toast');
    if (!t) return;
    const opts = options && typeof options === 'object' ? options : {};
    if (opts.actionLabel && typeof opts.onAction === 'function') {
      t.innerHTML = `<div class="flex items-center gap-2.5"><span>${escapeHtml(msg)}</span><button type="button" id="toastActionBtn" class="px-2.5 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white font-semibold text-[12px] shrink-0">${escapeHtml(opts.actionLabel)}</button></div>`;
      const actBtn = document.getElementById('toastActionBtn');
      if (actBtn) {
        actBtn.addEventListener('click', () => {
          clearTimeout(toastTimer);
          t.classList.remove('is-visible');
          opts.onAction();
        });
      }
    } else {
      t.textContent = msg;
    }
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    const duration = Number(opts.durationMs) || (opts.actionLabel ? 5000 : 2600);
    toastTimer = setTimeout(() => t.classList.remove('is-visible'), duration);
  }

  function openModal(id) {
    if (typeof document === 'undefined') return;
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.add('is-open');
    m.setAttribute('aria-hidden', 'false');
    if (!m.contains(document.activeElement)) {
      const inputs = Array.from(m.querySelectorAll('input:not([type="hidden"]), select'));
      const firstEmpty = inputs.find((el) => el.tagName === 'INPUT' && !String(el.value || '').trim());
      const focusTarget = firstEmpty || inputs[0];
      if (focusTarget) {
        focusTarget.focus({ preventScroll: true });
      }
    }
  }

  function closeModal(id) {
    if (typeof document === 'undefined') return;
    const m = document.getElementById(id);
    if (!m) return;
    if (m.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    m.classList.remove('is-open');
    m.setAttribute('aria-hidden', 'true');
  }

  function closeAllModals() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('.modal-backdrop.is-open').forEach((m) => closeModal(m.id));
  }

  const ui = {
    escapeHtml,
    sanitizeImageUrl,
    createBookCover,
    compressImageToDataUrl,
    bindDirtySave,
    cycleSort,
    getDistinctValues,
    sortRows,
    sortIndicator,
    formatDisplayDate,
    addDaysFormatted,
    syncKpis,
    showToast,
    openModal,
    closeModal,
    closeAllModals,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.ui = ui;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ui;
  }
})(typeof window !== 'undefined' ? window : globalThis);
