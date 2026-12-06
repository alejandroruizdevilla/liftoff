// Shared accessibility helpers for the modal modules (quiz, settings, arcade).
window.A11y = (function () {
  const FOCUSABLE = 'a[href], button:not([disabled]):not([hidden]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function visible(el) {
    return el.getClientRects().length > 0;
  }

  // Snapshot the currently focused element; the returned function puts focus
  // back on it if it is still in the document and visible.
  function remember() {
    const el = document.activeElement;
    return function restore() {
      if (el && el !== document.body && document.contains(el) && visible(el) && typeof el.focus === "function") {
        el.focus();
      }
    };
  }

  // Keep Tab cycling inside a modal container; returns the untrap function.
  // Listens on the container so it survives innerHTML re-renders.
  function trap(container) {
    const onKeydown = (e) => {
      if (e.key !== "Tab") return;
      const items = Array.from(container.querySelectorAll(FOCUSABLE)).filter(visible);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !container.contains(active))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault(); first.focus();
      }
    };
    container.addEventListener("keydown", onKeydown);
    return () => container.removeEventListener("keydown", onKeydown);
  }

  // Move focus to a modal's panel (made programmatically focusable).
  function focusPanel(container, sel) {
    const panel = container.querySelector(sel);
    if (!panel) return;
    panel.setAttribute("tabindex", "-1");
    panel.focus({ preventScroll: true });
  }

  return { remember, trap, focusPanel };
})();
