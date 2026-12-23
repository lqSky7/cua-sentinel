# CUA Sentinel

Lightweight, client-side browser SDK for **detecting potential Computer-Use AI (CUA) activity** using pointer and timing signals. It provides a model score and abstention status, not a drop-in blocker or proof that a visitor is an agent. Site owners decide whether and how to use these signals; the SDK never blocks a click or sends telemetry on its own.

## Quick Start

Copy [`sdk/cua-sentinel-sdk.js`](sdk/cua-sentinel-sdk.js) into your site's public assets as `/cua-sentinel-sdk.js`. Include the script followed by the initialization code, for example just before `</body>`:

```html
<script src="/cua-sentinel-sdk.js"></script>
<script>
  window.CUASentinel.init({
    onScore(result) {
      if (result.abstain) {
        console.info("Not scored:", result.reason);
      } else {
        console.info("CUA detection score:", result.score);
      }
      if (result.flagged) console.warn("Potential CUA activity");
    }
  });
</script>
```

`init()` is required once after the script loads. If using `defer`, put initialization in a second deferred script after the SDK. No network request or enforcement is implicit. Click interactions are observed only after initialization. The default requires three eligible mouse clicks before producing a score; ambiguous input may still be abstained.

Optionally subscribe to the same result via the event API (register before initialization to receive all updates):

```js
window.addEventListener("cua-sentinel:update", ({ detail }) => {
  // One update per observed click, including abstentions.
  console.log(detail.reason, detail.score, detail.abstentionRate);
});
```

Inspect the latest state at any time with `window.CUASentinel.getState()`. Update settings without duplicating listeners or losing your callback:

```js
window.CUASentinel.init({ threshold: 0.7 });
```

Open the [interactive local demo](demo/index.html): run `python3 -m http.server 8000` from the repository root, then visit `http://localhost:8000/demo/` and use its buttons. No installation or external dependencies required.

## API

- `init({ threshold?, minClicks?, onScore? })`: defaults are `0.50` and `3` eligible mouse clicks in the bounded evidence buffer. Threshold accepts finite numbers from 0 to 1 and minClicks accepts integers from 2 to 2000. Reinitialization updates only supplied options; `onScore: null` explicitly clears the callback. An omitted or undefined callback leaves the existing callback intact. Both event and callback receive one result per observed `click`.
- `getState()`: returns `initialized`, `modelVersion`, `threshold`, `minClicks`, the observed/scored/abstained counters, `abstentionRate`, `abstentionReasons`, and `lastResult` (null before any click). Returned snapshots can be inspected without emitting updates or changing counters.
- Result: `score` (model output in [0, 1], **not a calibrated probability**; null when abstained), `flagged`, `abstain`, `reason`, `clicks` (eligible mouse clicks currently in the evidence buffer), `latencyMs`, `modelVersion`, `observedClicks`, `scoredClicks`, `abstainedClicks`, `abstentionRate`. Compatibility aliases `abstained` and `inferMs` are also included.
- Coverage (`abstentionRate`) = abstained observed click results / all click results since initialization (null before any input in `getState()`). Reasons distinguish non-mouse, keyboard, unknown modality, insufficient evidence and stationary clicks. A result with `abstain: true` is neither flagged nor a human verdict. The counters are page-local and do not send data anywhere.

## Evidence and limitations

The exported model artifact is the source of these historical values. They are **reported results**, not guarantees of deployed accuracy:

<!-- BEGIN GENERATED EVALUATION -->
- **Model:** CUASentinel-LOSO-LogReg-v2 (14 features).
- **Historical leave-one-site-out (LOSO) evaluation:** 20 human and 33 CUA windows; 5 human-site and 17 CUA-site entries (22 combined; unique site overlap not specified). ROC-AUC 0.9939. At threshold 0.50, the artifact reports zero observed false positives and 72.73% true-positive rate.
- **Historical external Balabit human evaluation:** 350 sessions; 4,048 windows reported, 453 stationary abstentions, reported FPR 0.00% at threshold 0.50; maximum reported score 0.3019.
<!-- END GENERATED EVALUATION -->

The repository does not include the original labeled windows, site overlap, per-window predictions, agent-specific breakdown, precise denominator convention for the external FPR, or historical minimum-click policy. Therefore the metrics cannot be independently reproduced from this checkout. The external result includes abstentions; it cannot establish precision or recall on unseen agents or an equivalent rate for every scored click. The current three-click default is a runtime policy, not a claim about the historical evaluation. Zero observed false positives on a finite set does not establish a zero population false-positive rate. Independent evaluation of the revised runtime and named contemporary agents remains needed.

The SDK keeps a bounded in-memory buffer of mouse motion, click, and wheel events. It uses viewport-relative coordinates and timing. It does not read URLs, DOM text, form values or keystroke characters, and it does not transmit data. These behavioral signals may still be sensitive or personal data depending on context; use suitable disclosure and retention controls for any downstream processing. The optional research extension is separate from the SDK and collects additional metadata; audit exports before sharing.

The SDK abstains on non-mouse and ambiguous click interactions, including keyboard-driven navigation; those clicks are not evidence for later mouse scores. Do not use a score as the sole basis for access denial. Results may be unreliable across input devices, operating systems, assistive technologies, agent types and changing interaction patterns. No specific Claude, OpenAI or other named agent is claimed validated by the available artifact.

## Repository structure

- `sdk/cua-sentinel-sdk.js`: dependency-free browser SDK with embedded model.
- `models/cua_model_real_v2.json`: exported model and historical evaluation summary.
- `demo/index.html`: working local Quick Start demo.
- `demo/cua-sentinel-launch-demo.mp4`: launch video.
- `extension/`: optional Manifest V3 research telemetry collector.
- `scripts/sync-model.mjs`: regenerate the embedded model and evaluation summary from the artifact.
- `scripts/inspect_dataset.py`: schema auditor for NDJSON research datasets.
- `tests/`: functional regression tests.

Updating the exported model or historical metrics? Run `node scripts/sync-model.mjs`; check synchronization and SDK regressions with `node scripts/sync-model.mjs --check` and `node --test tests/*.test.mjs` (Node 22+). The browser test runs when Chromium or Chrome is installed; set `CHROME_BIN` to its binary path if needed. If the browser is unavailable the browser test is skipped.

## Optional research telemetry collector

1. Open `chrome://extensions`, enable Developer mode, then Load unpacked `./extension`.
2. Select a session label, browse only authorized research targets, and export NDJSON.
3. Audit any exported file before use: `python3 scripts/inspect_dataset.py path/to/export.ndjson`. A schema audit is not a privacy guarantee.

## License

Original project work covered by the [license scope](LICENSE-SCOPE.md) is licensed under [MIT + NO CLAUDE (MITNC-1.0)](LICENSE), a source-available license. Existing third-party rights and notices are preserved. Earlier MIT-granted rights remain unchanged.
