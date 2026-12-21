#!/usr/bin/env node
// Synchronize the embedded inference model and historical evaluation summary
// from the exported model artifact. No metrics are recomputed or invented.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifact = JSON.parse(fs.readFileSync(path.join(root, 'models/cua_model_real_v2.json'), 'utf8'));
const { model_name, trained_on: t, loso_metrics: l, external_balabit_zero_shot: b } = artifact;
const model = { version: model_name, mean: artifact.mean, std: artifact.std, weights: artifact.weights, bias: artifact.bias };
const n = artifact.feature_names.length;
for (const key of ['mean', 'std', 'weights']) {
  if (model[key].length !== n || !model[key].every(Number.isFinite)) throw Error(`Invalid ${key}`);
}
if (!Number.isFinite(model.bias) || model.std.some(x => x <= 0)) throw Error('Invalid model scaler or bias');
const fmtPercent = v => `${(100 * v).toFixed(2)}%`;
const summary = [
  `- **Model:** ${model_name} (${n} features).`,
  `- **Historical leave-one-site-out (LOSO) evaluation:** ${t.human_windows} human and ${t.cua_windows} CUA windows; ${t.human_sites} human-site and ${t.cua_sites} CUA-site entries (${t.human_sites + t.cua_sites} combined; unique site overlap not specified). ROC-AUC ${l.roc_auc.toFixed(4)}. At threshold ${l.recommended_threshold_zero_fp.toFixed(2)}, the artifact reports zero observed false positives and ${fmtPercent(l.tpr_at_0pct_fpr)} true-positive rate.`,
  `- **Historical external Balabit human evaluation:** ${b.sessions} sessions; ${b.windows.toLocaleString('en-US')} windows reported, ${b.stationary_abstentions} stationary abstentions, reported FPR ${fmtPercent(b['fpr_at_0.50'])} at threshold 0.50; maximum reported score ${b.max_score.toFixed(4)}.`
].join('\n');
const block = (file, begin, end, content) => {
  const full = path.join(root, file);
  const old = fs.readFileSync(full, 'utf8');
  const i = old.indexOf(begin), j = old.indexOf(end, i + begin.length);
  if (i < 0 || j < 0) throw Error(`Missing generated markers in ${file}`);
  const updated = old.slice(0, i + begin.length) + '\n' + content + '\n' + old.slice(j);
  if (process.argv.includes('--check')) {
    if (old !== updated) { console.error(`${file} out of sync; run node scripts/sync-model.mjs`); process.exitCode = 1; }
  } else fs.writeFileSync(full, updated);
};
block('sdk/cua-sentinel-sdk.js', '  // BEGIN GENERATED MODEL (scripts/sync-model.mjs)', '  // END GENERATED MODEL', `  const MODEL = ${JSON.stringify(model, null, 2).replace(/\n/g, '\n  ')};`);
block('README.md', '<!-- BEGIN GENERATED EVALUATION -->', '<!-- END GENERATED EVALUATION -->', summary);
