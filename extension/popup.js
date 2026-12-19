const recBadge = document.getElementById("recBadge");
const labelSelect = document.getElementById("labelSelect");
const agentTag = document.getElementById("agentTag");
const toggleRecBtn = document.getElementById("toggleRecBtn");
const sessCount = document.getElementById("sessCount");
const evCount = document.getElementById("evCount");
const exportBtn = document.getElementById("exportBtn");
const clearBtn = document.getElementById("clearBtn");
const statusMsg = document.getElementById("statusMsg");

let currentConfig = { recording: true, label: "cua_agent", agentTag: "gemini_cua" };

function refresh() {
  chrome.runtime.sendMessage({ type: "GET_STATS" }, (res) => {
    if (!res) return;
    currentConfig = res.config;
    recBadge.textContent = currentConfig.recording ? "REC ON" : "PAUSED";
    recBadge.className = "pill " + (currentConfig.recording ? "on" : "off");
    toggleRecBtn.textContent = currentConfig.recording ? "Pause Recording" : "Resume Recording";
    labelSelect.value = currentConfig.label;
    agentTag.value = currentConfig.agentTag || "";
    sessCount.textContent = String(res.sessionCount || 0);
    evCount.textContent = String(res.totalEvents || 0);
  });
}

labelSelect.addEventListener("change", () => {
  chrome.runtime.sendMessage({ type: "SET_CONFIG", patch: { label: labelSelect.value } }, refresh);
});

agentTag.addEventListener("change", () => {
  chrome.runtime.sendMessage({ type: "SET_CONFIG", patch: { agentTag: agentTag.value.trim() } }, refresh);
});

toggleRecBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "SET_CONFIG", patch: { recording: !currentConfig.recording } }, refresh);
});

exportBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "EXPORT_JSONL" }, (res) => {
    if (res && res.ok) {
      statusMsg.textContent = `Exported ${res.count} sessions to Downloads/${res.filename}`;
    } else {
      statusMsg.textContent = "No sessions recorded yet.";
    }
  });
});

clearBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "CLEAR_SESSIONS" }, () => {
    statusMsg.textContent = "Cleared stored sessions.";
    refresh();
  });
});

refresh();
