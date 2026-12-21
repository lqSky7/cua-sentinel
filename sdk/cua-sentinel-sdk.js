/**
 * CUA Sentinel browser detection SDK — model v2.
 * Explicit initialization; scores and abstentions only, never blocks clicks.
 * See README.md and models/cua_model_real_v2.json for historical evaluation.
 */
(function (global) {
  // BEGIN GENERATED MODEL (scripts/sync-model.mjs)
  const MODEL = {
    "version": "CUASentinel-LOSO-LogReg-v2",
    "mean": [
      1.85679,
      0.25365,
      0.84162,
      3.8151,
      1.05551,
      0.65794,
      0.27184,
      4.12381,
      3.74805,
      0.43883,
      2.25268,
      0.26606,
      1.86637,
      0.58627
    ],
    "std": [
      1.77867,
      0.26376,
      0.2042,
      0.86893,
      0.50926,
      0.3276,
      0.25269,
      1.81181,
      0.71385,
      0.38887,
      2.04944,
      0.42736,
      0.77589,
      0.45409
    ],
    "weights": [
      -0.55265,
      0.28468,
      0.42434,
      -0.23115,
      -0.38789,
      0.26788,
      -0.32746,
      -0.5375,
      -0.13255,
      0.07411,
      -0.29634,
      -0.32768,
      -0.51934,
      0.22134
    ],
    "bias": -1.50639
  };
  // END GENERATED MODEL

  const DEFAULT_THRESHOLD = 0.50;
  const DEFAULT_MIN_CLICKS = 3;
  const UPDATE_EVENT = "cua-sentinel:update";
  const LISTENER_OPTIONS = { capture: true, passive: true };

  function meanArr(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }
  function stdArr(a) {
    if (a.length < 2) return 0;
    const m = meanArr(a);
    return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / a.length);
  }
  function medianArr(a) {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  function extractFeatures(events) {
    const cls = events.filter(e => e.ev === "cl" && e.d !== 0);
    const pms = events.filter(e => e.ev === "pm");
    const whs = events.filter(e => e.ev === "wh");
    const ptr = events.filter(e => e.ev === "pm" || e.ev === "pd" || e.ev === "pu" || e.ev === "cl");

    const f0 = Math.log1p(pms.length / Math.max(1, cls.length));

    let teleports = 0, steps = 0, idleDrifts = 0;
    let immobilePauses = 0, immobileJumps = 0;
    const speeds = [], angles = [], activeDts = [];
    const angleBins = new Array(8).fill(0);

    for (let i = 1; i < ptr.length; i++) {
      const a = ptr[i - 1], b = ptr[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const dtMs = Math.max(1.0, b.t - a.t);

      if (dtMs > 1000.0) {
        immobilePauses++;
        if (dist > 0.06) immobileJumps++;
      }
      if (dist > 0.0005) {
        steps++;
        if (dist > 0.08 && (dtMs < 50 || b.ev === "pd" || dtMs > 400)) teleports++;
        if (dist >= 0.0005 && dist <= 0.006 && dtMs >= 15) idleDrifts++;
        speeds.push(dist / (dtMs / 1000.0));
        const ang = Math.atan2(dy, dx);
        angles.push(ang);
        const bin = Math.min(7, Math.floor(((ang + Math.PI) / (2 * Math.PI)) * 8));
        angleBins[bin]++;
        if (a.ev === "pm" && b.ev === "pm" && dtMs < 120) activeDts.push(dtMs);
      }
    }

    const f1 = steps ? teleports / steps : 0.0;

    const straightVals = [];
    let lastCl = -1;
    for (let i = 0; i < ptr.length; i++) {
      if (ptr[i].ev === "cl") {
        if (lastCl >= 0 && i - lastCl >= 2) {
          const direct = Math.hypot(ptr[i].x - ptr[lastCl].x, ptr[i].y - ptr[lastCl].y);
          let plen = 0;
          for (let k = lastCl + 1; k <= i; k++) {
            plen += Math.hypot(ptr[k].x - ptr[k - 1].x, ptr[k].y - ptr[k - 1].y);
          }
          if (plen > 0.01 && direct > 0.01) straightVals.push(Math.min(1.0, direct / plen));
        }
        lastCl = i;
      }
    }
    const f2 = straightVals.length ? meanArr(straightVals) : (pms.length < 3 ? 0.98 : 0.80);
    const f3 = speeds.length ? Math.log1p(meanArr(speeds) * 100.0) : 0.0;
    const f4 = speeds.length >= 3 ? stdArr(speeds) / (meanArr(speeds) + 1e-6) : 0.0;

    const turns = [];
    for (let i = 1; i < angles.length; i++) {
      let d = Math.abs(angles[i] - angles[i - 1]);
      if (d > Math.PI) d = 2 * Math.PI - d;
      turns.push(d);
    }
    const f5 = turns.length >= 2 ? stdArr(turns) : 0.0;
    const f6 = steps ? idleDrifts / steps : 0.0;

    const hovers = [];
    for (let i = 0; i < ptr.length; i++) {
      if (ptr[i].ev === "pd" || ptr[i].ev === "cl") {
        let earliest = ptr[i].t;
        for (let k = i - 1; k >= 0; k--) {
          if (Math.hypot(ptr[k].x - ptr[i].x, ptr[k].y - ptr[i].y) <= 0.025) earliest = ptr[k].t;
          else break;
        }
        hovers.push(Math.max(0.0, ptr[i].t - earliest));
      }
    }
    const f7 = hovers.length ? Math.log1p(medianArr(hovers)) : 0.0;

    const holds = [];
    let lastPd = null;
    for (const e of events) {
      if (e.ev === "pd") lastPd = e.t;
      else if (e.ev === "pu" && lastPd !== null) {
        const h = e.t - lastPd;
        if (h > 0 && h < 1500) holds.push(h);
        lastPd = null;
      }
    }
    const f8 = holds.length ? Math.log1p(medianArr(holds)) : Math.log1p(35.0);
    const f9 = holds.length >= 2 ? stdArr(holds) / (meanArr(holds) + 1e-6) : 0.0;
    const f10 = activeDts.length ? Math.log1p(1000.0 / medianArr(activeDts)) : 0.0;

    let smoothWh = 0;
    for (let i = 1; i < whs.length; i++) {
      if (whs[i].t - whs[i - 1].t < 90) smoothWh++;
    }
    const f11 = whs.length >= 2 ? smoothWh / (whs.length - 1) : 0.0;

    const totB = angleBins.reduce((s, v) => s + v, 0);
    let ent = 0;
    if (totB > 0) {
      for (const c of angleBins) if (c > 0) { const p = c / totB; ent -= p * Math.log2(p); }
    }
    const f12 = ent;
    const f13 = immobilePauses ? immobileJumps / immobilePauses : 0.0;

    return [f0, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12, f13];
  }

  function scoreFeatures(x) {
    let z = MODEL.bias;
    for (let i = 0; i < 14; i++) {
      z += ((x[i] - MODEL.mean[i]) / (MODEL.std[i] || 1e-6)) * MODEL.weights[i];
    }
    z = Math.max(-30, Math.min(30, z));
    return 1.0 / (1.0 + Math.exp(-z));
  }

  const CUASentinel = {
    _events: [],
    _start: 0,
    _onScore: null,
    _threshold: DEFAULT_THRESHOLD,
    _minClicks: DEFAULT_MIN_CLICKS,
    _attached: false,
    _lastResult: null,
    _counts: { observed: 0, scored: 0, abstained: 0 },
    _abstentionReasons: {},

    init(options = {}) {
      // Omitted options preserve configuration. Passing null explicitly clears
      // the callback. Validate first so a rejected update cannot partly apply.
      const has = key => Object.prototype.hasOwnProperty.call(options, key);
      if (has("onScore") && options.onScore != null && typeof options.onScore !== "function") {
        throw new TypeError("onScore must be a function or null");
      }
      if (has("threshold") && (!Number.isFinite(options.threshold) || options.threshold < 0 || options.threshold > 1)) {
        throw new RangeError("threshold must be a number between 0 and 1");
      }
      if (has("minClicks") && (!Number.isInteger(options.minClicks) || options.minClicks < 2 || options.minClicks > 2000)) {
        throw new RangeError("minClicks must be an integer between 2 and 2000");
      }
      if (has("onScore") && options.onScore !== undefined) this._onScore = options.onScore;
      if (has("threshold")) this._threshold = options.threshold;
      if (has("minClicks")) this._minClicks = options.minClicks;
      if (this._attached) return this;
      this._attached = true;
      this._start = performance.now();

      let lastMove = -Infinity;
      // Compatibility for browsers where click is a MouseEvent rather than a
      // PointerEvent. Remember only the most recent completed pointer gesture.
      let pendingPointer = null;
      let lastPointerUp = null;
      const push = ev => {
        if (this._events.length >= 2000) this._events.shift();
        this._events.push(ev);
      };
      const point = (ev, e, now) => ({
        ev, t: now - this._start,
        x: e.clientX / (global.innerWidth || 1),
        y: e.clientY / (global.innerHeight || 1),
        pt: "mouse"
      });

      global.addEventListener("pointermove", e => {
        if (e.pointerType !== "mouse") return;
        const now = performance.now();
        if (now - lastMove < 7) return;
        lastMove = now;
        push(point("pm", e, now));
      }, LISTENER_OPTIONS);

      global.addEventListener("pointerdown", e => {
        const now = performance.now();
        pendingPointer = { id: e.pointerId, type: e.pointerType };
        lastPointerUp = null;
        if (e.pointerType === "mouse") push(point("pd", e, now));
      }, LISTENER_OPTIONS);

      global.addEventListener("pointerup", e => {
        const now = performance.now();
        if (pendingPointer && pendingPointer.id === e.pointerId && pendingPointer.type === e.pointerType) {
          lastPointerUp = { type: e.pointerType, x: e.clientX, y: e.clientY, time: now };
        } else {
          lastPointerUp = null;
        }
        pendingPointer = null;
        if (e.pointerType === "mouse") push(point("pu", e, now));
      }, LISTENER_OPTIONS);

      global.addEventListener("pointercancel", e => {
        if (pendingPointer && pendingPointer.id === e.pointerId) pendingPointer = null;
        lastPointerUp = null;
      }, LISTENER_OPTIONS);

      global.addEventListener("click", e => {
        const now = performance.now();
        // Explicit click modality takes precedence. A matching, recent pointer
        // release supports older click implementations without pointerType.
        const fallback = lastPointerUp && now - lastPointerUp.time <= 1000 &&
          Math.hypot(e.clientX - lastPointerUp.x, e.clientY - lastPointerUp.y) <= 2
          ? lastPointerUp.type : null;
        const pointerType = e.pointerType || fallback;
        lastPointerUp = null;
        pendingPointer = null;
        let reason = null;
        if (!e.detail) reason = "keyboard_navigation";
        else if (!pointerType) reason = "unknown_pointer_input";
        else if (pointerType !== "mouse") reason = "non_mouse_input";
        else push({ ...point("cl", e, now), d: e.detail });
        this._recordClick(reason, now);
      }, LISTENER_OPTIONS);

      global.addEventListener("wheel", e => {
        push({ ev: "wh", t: performance.now() - this._start, dy: e.deltaY });
      }, LISTENER_OPTIONS);
      return this;
    },

    _recordClick(reason, startedAt) {
      const mouseClicks = this._events.filter(e => e.ev === "cl");
      let score = null;
      if (!reason) {
        if (mouseClicks.length < this._minClicks) reason = "insufficient_clicks";
        else {
          const xs = mouseClicks.map(c => c.x), ys = mouseClicks.map(c => c.y);
          const clickSpan = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
          if (clickSpan < 0.03) reason = "stationary_clicks";
          else score = scoreFeatures(extractFeatures(this._events));
        }
      }
      const abstain = score === null;
      const flagged = !abstain && score >= this._threshold;
      const latencyMs = performance.now() - startedAt;
      this._counts.observed++;
      if (abstain) {
        this._counts.abstained++;
        this._abstentionReasons[reason] = (this._abstentionReasons[reason] || 0) + 1;
      } else this._counts.scored++;
      const result = Object.freeze({
        score, flagged, abstain, reason: reason || (flagged ? "cua_detected" : "likely_human"),
        clicks: mouseClicks.length, latencyMs,
        // Names used in earlier README examples.
        abstained: abstain, inferMs: latencyMs,
        observedClicks: this._counts.observed, scoredClicks: this._counts.scored,
        abstainedClicks: this._counts.abstained,
        abstentionRate: this._counts.abstained / this._counts.observed,
        modelVersion: MODEL.version
      });
      this._lastResult = result;
      // Event subscribers still receive the result if a host callback throws.
      global.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: result }));
      if (this._onScore) this._onScore(result);
      return result;
    },

    // Snapshot only: inspection must not count the same click twice.
    evaluate() { return this._lastResult; },

    getState() {
      const { observed, scored, abstained } = this._counts;
      return {
        initialized: this._attached,
        modelVersion: MODEL.version,
        threshold: this._threshold, minClicks: this._minClicks,
        observedClicks: observed, scoredClicks: scored, abstainedClicks: abstained,
        abstentionRate: observed ? abstained / observed : null,
        abstentionReasons: { ...this._abstentionReasons },
        lastResult: this._lastResult ? { ...this._lastResult } : null
      };
    }
  };

  if (!global.CUASentinel) global.CUASentinel = CUASentinel;
})(window);
