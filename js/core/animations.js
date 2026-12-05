/**
 * GPU-Composited Animation Controller
 * Animates panels, staggered rows, KPIs, popovers, and SVG charts using transform & opacity only.
 */
(function (root) {
  'use strict';

  function prefersReducedMotion() {
    return (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function animateViewEnter(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('view-enter');
    void el.offsetWidth;
    el.classList.add('view-enter');
  }

  function animateStagger(container, selector = '.stagger-target') {
    if (!container || prefersReducedMotion()) return;
    const items = container.querySelectorAll(selector);
    items.forEach((item, idx) => {
      item.style.setProperty('--stagger-index', String(Math.min(idx, 12)));
      item.classList.remove('stagger-item');
      void item.offsetWidth;
      item.classList.add('stagger-item');
    });
  }

  function animatePopover(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('popover-open');
    void el.offsetWidth;
    el.classList.add('popover-open');
  }

  function bumpKpi(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove('kpi-bump');
    void el.offsetWidth;
    el.classList.add('kpi-bump');
  }

  function animateLineDraw(pathEl) {
    if (!pathEl || prefersReducedMotion() || typeof pathEl.getTotalLength !== 'function') return;
    try {
      const length = pathEl.getTotalLength();
      pathEl.style.transition = 'none';
      pathEl.style.strokeDasharray = `${length} ${length}`;
      pathEl.style.strokeDashoffset = String(length);
      pathEl.getBoundingClientRect();
      pathEl.style.transition = 'stroke-dashoffset 520ms cubic-bezier(0.16, 1, 0.3, 1)';
      pathEl.style.strokeDashoffset = '0';
    } catch (_) {
      // Safe fallback in non-layout environments
    }
  }

  const animations = {
    animateViewEnter,
    animateStagger,
    animatePopover,
    bumpKpi,
    animateLineDraw,
  };

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.animate = animations;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = animations;
  }
})(typeof window !== 'undefined' ? window : globalThis);
