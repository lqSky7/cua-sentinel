# CUA Sentinel

Lightweight, zero-PII browser SDK for detecting Computer-Use AI Agents via sparse pointer kinematics.

## Overview

Traditional bot detectors rely on headless browser artifacts (`navigator.webdriver`, CDP hooks, TLS fingerprints). OS-level Computer-Use Agents (CUAs) operate inside real, authenticated browsers by injecting native pointer and keyboard events, bypassing standard fingerprinting.

CUA Sentinel runs client-side in pure JavaScript with no external ML runtime. It extracts 14 viewport-normalized pointer and timing features around click events and scores sessions using a 1.3 KB logistic regression model paired with hard abstention gates designed for zero false positives.

## Key Properties

- **Size:** 10.0 KB raw (3.3 KB gzip) all-in-one SDK; 1.3 KB model weights.
- **Latency:** ~0.10 ms per click evaluation. Event-driven on `click` only (zero background timers, zero `MutationObserver`).
- **Privacy:** Zero PII. No URLs, DOM text, input values, or keystroke characters are read or transmitted.
- **Validation:**
  - Leave-One-Site-Out (22 unseen websites): 0.9939 ROC-AUC, 0.00% FPR (0/20), 72.73% TPR (24/33) at threshold 0.50.
  - Zero-shot external human stress test (Balabit Mouse Dynamics Challenge, 10 unseen humans, 350 sessions): 0.000% FPR (0/4,048 windows, max score 0.3019).

## Quick Start

Include the script in your HTML:

```html
<script defer src="/cua-sentinel-sdk.js"></script>
```

Subscribe to risk updates and apply your own policy (logging, step-up verification, or warning UI):

```js
window.addEventListener("cua-sentinel:update", (e) => {
  const { score, flagged, clicks, inferMs, abstained, reason } = e.detail;
  if (flagged) {
    console.warn(`CUA activity flagged: ${(score * 100).toFixed(1)}% (${inferMs.toFixed(2)} ms)`);
  }
});
```

Or inspect the current session state directly:

```js
const state = window.CUASentinel.getState();
```

## How It Works

1. **Passive Observation:** Listens to `pointermove`, `pointerdown`, `pointerup`, `click`, `wheel`, and non-identifying key timing (`keydown`/`keyup` without key values). Coordinates are normalized to `[0, 1]` viewport units.
2. **Abstention Gates:** Skips scoring when evidence is insufficient or ambiguous (fewer than 3 clicks, or stationary repeated clicks with spatial span `< 0.03` viewport units) to prevent false positives on normal human interactions.
3. **Feature Extraction (14 features):** Computes pre-click approach steps, teleport ratio (clicks with zero approach trajectory), path straightness, peak/mean speed, approach duration, click hold duration, inter-click interval regularity, and scroll-to-click coupling.
4. **Scoring:** Evaluates a standardized linear model (`z = w . x_norm + b`, `p = sigmoid(z)`) directly in JS and emits a `cua-sentinel:update` event on every click.

## Repository Structure

```text
sdk/
  cua-sentinel-sdk.js       Drop-in browser SDK with embedded v2 weights
models/
  cua_model_real_v2.json    Exported logistic regression weights and scaler stats
extension/                  Manifest V3 Chrome extension for zero-PII telemetry collection
scripts/
  inspect_dataset.py        Schema and PII auditor for collected NDJSON datasets
demo/
  cua-sentinel-launch-demo.mp4  Demo video
```

## Telemetry Collector (Optional)

To collect your own PII-free training data:

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `./extension` directory.
3. Select a session label (`human` or `cua_agent`), browse normally, and export NDJSON.
4. Audit any exported file before use:

```bash
python3 scripts/inspect_dataset.py path/to/export.ndjson
```

## Limitations

- Trained primarily on macOS OS-level CUA sessions; cross-OS and multi-agent generalization (Claude Computer Use, OpenAI Operator, Playwright/DOM agents) is ongoing work.
- Touchscreens, keyboard-only navigation, and assistive devices can produce zero pre-click `pointermove` events; gate or disable enforcement on non-mouse pointer types (`pointerType !== "mouse"`).
- Designed for unmodified, off-the-shelf CUAs. Adaptive adversaries synthesizing humanized curved trajectories can degrade detection recall.

## License

MIT
