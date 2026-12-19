#!/usr/bin/env python3
"""Validate and summarize exported CUA telemetry .jsonl datasets (including strict PII audit)."""
import glob
import json
import os
import sys
from collections import Counter

ALLOWED_TOP_KEYS = {
    "schema_version", "session_id", "site_hash", "started_at",
    "vw", "vh", "dpr", "event_count", "events", "label", "agent_tag"
}
ALLOWED_EVENT_KEYS = {"ev", "t", "x", "y", "pt", "b", "r", "d", "dx", "dy", "dm", "kc", "tr"}

def audit_files(paths):
    total_sessions = 0
    total_events = 0
    labels = Counter()
    agents = Counter()
    sites = set()
    ev_types = Counter()
    pii_violations = 0

    for p in paths:
        with open(p, "r", encoding="utf-8") as f:
            for line_no, line in enumerate(f, 1):
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                extra_top = set(rec.keys()) - ALLOWED_TOP_KEYS
                if extra_top:
                    print(f"[PII WARNING] {p}:{line_no} unexpected keys: {extra_top}")
                    pii_violations += 1
                total_sessions += 1
                labels[rec.get("label", "unknown")] += 1
                agents[rec.get("agent_tag", "unknown")] += 1
                sites.add(rec.get("site_hash", "unknown"))
                for ev in rec.get("events", []):
                    extra_ev = set(ev.keys()) - ALLOWED_EVENT_KEYS
                    if extra_ev:
                        print(f"[PII WARNING] {p}:{line_no} unexpected event keys: {extra_ev}")
                        pii_violations += 1
                    total_events += 1
                    ev_types[ev.get("ev", "?")] += 1

    print(f"Files audited:   {len(paths)}")
    print(f"Total sessions:  {total_sessions}")
    print(f"Unique sites:    {len(sites)}")
    print(f"Total events:    {total_events}")
    print(f"By label:        {dict(labels)}")
    print(f"By agent_tag:    {dict(agents)}")
    print(f"Event breakdown: {dict(ev_types)}")
    print(f"PII audit:       {'PASS (0 unexpected fields)' if pii_violations == 0 else f'FAIL ({pii_violations} violations)'}")

if __name__ == "__main__":
    data_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
    paths = sys.argv[1:] or sorted(glob.glob(os.path.join(data_dir, "*.jsonl")))
    if not paths:
        print(f"No .jsonl files found in {data_dir}")
        sys.exit(0)
    audit_files(paths)
