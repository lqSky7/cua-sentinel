// Privacy-by-design passive telemetry collector.
// STRICTLY NO PII: Never records URLs, page text, DOM IDs, input values, or typed characters.
(() => {
  if (window.__CUA_COLLECTOR_ATTACHED__) return;
  window.__CUA_COLLECTOR_ATTACHED__ = true;

  // Deterministic non-reversible 32-bit FNV-1a hash of hostname only (zero path/query/PII)
  function hashHost(host) {
    let h = 0x811c9dc5;
    for (let i = 0; i < host.length; i++) {
      h ^= host.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return "site_" + (h >>> 0).toString(16).padStart(8, "0");
  }

  function classifyRole(target) {
    if (!target || !target.tagName) return "oth";
    const tag = target.tagName.toLowerCase();
    if (tag === "button" || (target.getAttribute && target.getAttribute("role") === "button")) return "btn";
    if (tag === "a") return "lnk";
    if (tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable) return "inp";
    return "oth";
  }

  function classifyKey(e) {
    const k = e.key || "";
    if (k === "Enter") return "ent";
    if (k === "Backspace" || k === "Delete") return "bs";
    if (k === "Tab" || k.startsWith("Arrow") || k === "Home" || k === "End" || k === "PageUp" || k === "PageDown") return "nav";
    if (k === "Shift" || k === "Control" || k === "Alt" || k === "Meta" || k === "Escape") return "mod";
    return "chr"; // Never store the actual character!
  }

  const sessionId = "s_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
  const siteHash = hashHost(location.hostname || "local");
  const startWall = new Date().toISOString();
  const startPerf = performance.now();
  const events = [];
  let dirty = false;
  let lastMoveTs = 0;

  function normX(cx) {
    const w = window.innerWidth || 1;
    return Math.round((cx / w) * 10000) / 10000;
  }
  function normY(cy) {
    const h = window.innerHeight || 1;
    return Math.round((cy / h) * 10000) / 10000;
  }

  function pushEv(ev) {
    if (events.length >= 3000) return; // Cap per page session
    events.push(ev);
    dirty = true;
  }

  window.addEventListener("pointermove", (e) => {
    const now = performance.now();
    // Keep up to ~120Hz fidelity without flooding
    if (now - lastMoveTs < 7) return;
    lastMoveTs = now;
    pushEv({
      ev: "pm",
      t: Math.round((now - startPerf) * 10) / 10,
      x: normX(e.clientX),
      y: normY(e.clientY),
      pt: e.pointerType || "mouse",
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  window.addEventListener("pointerdown", (e) => {
    pushEv({
      ev: "pd",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      x: normX(e.clientX),
      y: normY(e.clientY),
      pt: e.pointerType || "mouse",
      b: e.button,
      r: classifyRole(e.target),
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  window.addEventListener("pointerup", (e) => {
    pushEv({
      ev: "pu",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      x: normX(e.clientX),
      y: normY(e.clientY),
      pt: e.pointerType || "mouse",
      b: e.button,
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  window.addEventListener("click", (e) => {
    pushEv({
      ev: "cl",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      x: normX(e.clientX),
      y: normY(e.clientY),
      d: e.detail, // 0 indicates keyboard-triggered click (accessibility / Tab+Enter)
      r: classifyRole(e.target),
      tr: e.isTrusted ? 1 : 0
    });
    flushSession();
  }, { capture: true, passive: true });

  window.addEventListener("wheel", (e) => {
    pushEv({
      ev: "wh",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      dx: Math.round(e.deltaX),
      dy: Math.round(e.deltaY),
      dm: e.deltaMode,
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    pushEv({
      ev: "kd",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      kc: classifyKey(e),
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  window.addEventListener("keyup", (e) => {
    pushEv({
      ev: "ku",
      t: Math.round((performance.now() - startPerf) * 10) / 10,
      kc: classifyKey(e),
      tr: e.isTrusted ? 1 : 0
    });
  }, { capture: true, passive: true });

  function flushSession() {
    if (!dirty || events.length < 3) return;
    dirty = false;
    try {
      chrome.runtime.sendMessage({
        type: "SAVE_SESSION",
        session: {
          schema_version: "1.0-pii-free",
          session_id: sessionId,
          site_hash: siteHash,
          started_at: startWall,
          vw: window.innerWidth,
          vh: window.innerHeight,
          dpr: window.devicePixelRatio || 1,
          event_count: events.length,
          events: events.slice()
        }
      });
    } catch (_) {}
  }

  setInterval(flushSession, 2500);
  window.addEventListener("pagehide", flushSession);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushSession();
  });
})();
