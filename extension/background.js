// Background service worker: aggregates PII-free session chunks from tabs and handles JSONL export.

const DEFAULT_CONFIG = {
  recording: true,
  label: "cua_agent",
  agentTag: "gemini_cua"
};

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(["config", "sessions"]);
  if (!existing.config) {
    await chrome.storage.local.set({ config: DEFAULT_CONFIG });
  }
  if (!existing.sessions) {
    await chrome.storage.local.set({ sessions: [] });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === "SAVE_SESSION") {
    (async () => {
      const data = await chrome.storage.local.get(["sessions", "config"]);
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      const cfg = data.config || DEFAULT_CONFIG;
      if (!cfg.recording) {
        sendResponse({ ok: false, reason: "paused" });
        return;
      }
      const sess = msg.session;
      if (!sess || !Array.isArray(sess.events) || sess.events.length < 3) {
        sendResponse({ ok: false, reason: "too_short" });
        return;
      }
      // Attach current label & agent tag from config
      sess.label = cfg.label;
      sess.agent_tag = cfg.agentTag;

      // Update existing session by id or append
      const idx = sessions.findIndex(s => s.session_id === sess.session_id);
      if (idx >= 0) {
        sessions[idx] = sess;
      } else {
        sessions.push(sess);
      }

      // Cap at 500 sessions in local storage to avoid hitting quota
      const trimmed = sessions.slice(-500);
      await chrome.storage.local.set({ sessions: trimmed });
      sendResponse({ ok: true, totalSessions: trimmed.length });
    })();
    return true;
  }

  if (msg.type === "GET_STATS") {
    (async () => {
      const data = await chrome.storage.local.get(["sessions", "config"]);
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      const cfg = data.config || DEFAULT_CONFIG;
      let totalEvents = 0;
      const byLabel = {};
      for (const s of sessions) {
        totalEvents += (s.events ? s.events.length : 0);
        byLabel[s.label] = (byLabel[s.label] || 0) + 1;
      }
      sendResponse({ config: cfg, sessionCount: sessions.length, totalEvents, byLabel });
    })();
    return true;
  }

  if (msg.type === "SET_CONFIG") {
    (async () => {
      const data = await chrome.storage.local.get(["config"]);
      const next = { ...(data.config || DEFAULT_CONFIG), ...msg.patch };
      await chrome.storage.local.set({ config: next });
      sendResponse({ ok: true, config: next });
    })();
    return true;
  }

  if (msg.type === "EXPORT_JSONL") {
    (async () => {
      const data = await chrome.storage.local.get(["sessions", "config"]);
      const sessions = Array.isArray(data.sessions) ? data.sessions : [];
      if (!sessions.length) {
        sendResponse({ ok: false, reason: "empty" });
        return;
      }
      const jsonl = sessions.map(s => JSON.stringify(s)).join("\n") + "\n";
      const dataUrl = "data:application/x-ndjson;charset=utf-8," + encodeURIComponent(jsonl);
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const labelTag = (data.config && data.config.label) || "mixed";
      const filename = `cua_telemetry_${labelTag}_${ts}.jsonl`;
      chrome.downloads.download({ url: dataUrl, filename, saveAs: false }, (downloadId) => {
        sendResponse({ ok: true, downloadId, filename, count: sessions.length });
      });
    })();
    return true;
  }

  if (msg.type === "CLEAR_SESSIONS") {
    (async () => {
      await chrome.storage.local.set({ sessions: [] });
      sendResponse({ ok: true });
    })();
    return true;
  }
});
