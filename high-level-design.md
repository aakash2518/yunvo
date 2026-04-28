# Yunvo — Threat Hunting Graph Platform

## High-Level Design Document

---

## 1. Overview

**Yunvo** is a real-time threat hunting and investigation platform inspired by Microsoft Sentinel. It provides an interactive graph-based visualization of security entities (hosts, users, network indicators, file hashes) and their relationships, enabling security analysts to identify, track, and investigate threats across their environment.

The platform ingests data from multiple sources — system logs, network traffic, DNS queries, and live Tailscale VPN traffic — and presents it as an interactive force-directed graph.

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     Frontend (React + D3)                │
│  ┌──────────┐  ┌──────────────┐  ┌────────────────────┐ │
│  │ Sidebar   │  │ Graph Canvas │  │  Detail Panel      │ │
│  │ • Entities│  │ • D3 Force   │  │  • Node Properties │ │
│  │ • Hypoths │  │ • Zoom/Pan   │  │  • Connected Edges │ │
│  │ • AI      │  │ • Filtering  │  │  • Actions         │ │
│  └──────────┘  └──────────────┘  └────────────────────┘ │
│  ┌──────────────────────────────────────────────────────┐ │
│  │ Filter Bar: Type | Severity | Source | Node Limit   │ │
│  └──────────────────────────────────────────────────────┘ │
└────────────────────────┬────────────────────────────────┘
                         │ HTTP REST
┌────────────────────────▼────────────────────────────────┐
│                  Backend (Express.js)                     │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────────┐  │
│  │ CRUD API     │  │ Ingestion    │  │ AI Analysis    │  │
│  │ /nodes       │  │ /ingest      │  │ /analyze       │  │
│  │ /edges       │  │ Sysmon/CSV   │  │ Groq LLM      │  │
│  │ /hypotheses  │  │ Zeek logs    │  │                │  │
│  └──────┬──────┘  └──────────────┘  └────────────────┘  │
└─────────┼───────────────────────────────────────────────┘
          │ SQL
┌─────────▼───────────────────────────────────────────────┐
│                    Supabase (PostgreSQL)                  │
│  ┌────────────────┐ ┌──────────────┐ ┌───────────────┐  │
│  │ threat_nodes    │ │ threat_edges │ │ threat_hypos  │  │
│  │ id, label, type │ │ src, tgt,    │ │ title, status │  │
│  │ severity, tags  │ │ relationship │ │ linked_nodes  │  │
│  │ properties      │ │ confidence   │ │               │  │
│  └────────────────┘ └──────────────┘ └───────────────┘  │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│                  Live Collectors                         │
│  ┌───────────────────────┐  ┌─────────────────────────┐ │
│  │ System Collector       │  │ Tailscale Collector     │ │
│  │ • TCP connections      │  │ • Exit node traffic     │ │
│  │ • DNS cache            │  │ • Phone ↔ IP mapping    │ │
│  │ • Processes             │  │ • Routes-through edges │ │
│  │ • Security events      │  │                         │ │
│  │ • Sysmon (if present)  │  │                         │ │
│  └───────────────────────┘  └─────────────────────────┘ │
│              Polls every 15s → POST /api/nodes, /edges   │
└─────────────────────────────────────────────────────────┘
```

---

## 3. Data Model

### 3.1 Node Types

| Type | Description | Example Labels |
|------|-------------|----------------|
| `host` | Physical or virtual machine | `Aditya`, `oneplus-cph2691`, `srv1238004` |
| `user` | Human account or identity | `admin`, `SYSTEM`, `astroisback365` |
| `hash` | File hash (MD5/SHA256) | `a1b2c3...`, `e4f5g6...` |
| `network_indicator` | IP address, domain, or URL | `151.101.1.91`, `evil-domain.com` |

### 3.2 Node Properties

```json
{
  "id": "uuid",
  "node_type": "host | user | hash | network_indicator",
  "label": "string",
  "severity": "critical | high | medium | low | info | unknown",
  "tags": ["tailscale", "phone-traffic", "dns-cache", "live-connection"],
  "properties": { /* type-specific key-value pairs */ },
  "created_at": "timestamp"
}
```

### 3.3 Edge Types (Relationships)

| Relationship | Description |
|---|---|
| `communicated_with` | Network connection from host/device to IP |
| `routes_through` | Traffic routed via VPN exit node |
| `resolved_domain` | DNS resolution from host to domain |
| `logged_into` | User logged into a host |
| `attempted_login` | Failed login attempt |
| `executed` | Process execution on a host |
| `connected_to` | Network indicator connects to another |
| `associated_with` | Generic entity association |

### 3.4 Hypothesis Model

```json
{
  "id": "uuid",
  "title": "Suspicious lateral movement",
  "description": "Multiple failed logins followed by successful auth",
  "status": "investigating | confirmed | dismissed",
  "linked_node_ids": ["node-uuid-1", "node-uuid-2"],
  "created_at": "timestamp"
}
```

---

## 4. Component Design

### 4.1 Frontend (`src/`)

| Component | File | Responsibility |
|---|---|---|
| **App** | `App.jsx` | Root component, state management, data fetching, filter logic |
| **GraphCanvas** | `components/GraphCanvas.jsx` | D3 force-directed graph rendering, zoom/pan, node interaction |
| **Sidebar** | `components/Sidebar.jsx` | Entity list, hypothesis list, search, AI analysis panel |
| **DetailPanel** | `components/DetailPanel.jsx` | Selected node properties, connected edges, actions |
| **AddEntityModal** | `components/AddEntityModal.jsx` | Manual node creation form |
| **AddEdgeModal** | `components/AddEdgeModal.jsx` | Manual edge creation between nodes |
| **AddHypothesisModal** | `components/AddHypothesisModal.jsx` | Create investigation hypothesis |
| **LogIngestionModal** | `components/LogIngestionModal.jsx` | Upload and parse log files (Sysmon, CSV, Zeek) |

### 4.2 Filter System

The filter bar provides four filter dimensions:

| Filter | Type | Behavior |
|---|---|---|
| **Type** | Enum toggle | Show/hide by node_type (host, user, hash, network) |
| **Severity** | Enum toggle | Show/hide by severity level |
| **Source** | Dynamic tags | Filter by data source (tailscale, dns-cache, live-connection) |
| **Limit** | Range slider | Cap max displayed nodes (10–200, default 50) |

Filters are applied client-side with `Array.filter().slice()`:
```
nodes → type filter → severity filter → source filter → search filter → limit slice
```

### 4.3 Backend (`server/`)

| Module | File | Responsibility |
|---|---|---|
| **API Server** | `server.js` | REST API, CRUD operations, log ingestion, AI analysis |
| **Live Collector** | `collector.js` | Periodic system data collection, Tailscale traffic capture |

### 4.4 AI Integration

- **Provider**: Groq API (LLaMA 3.3 70B)
- **Endpoint**: `POST /api/analyze`
- **Input**: Current graph context (nodes, edges, hypotheses)
- **Output**: Threat analysis, recommended next steps, IOC identification

---

## 5. Data Flow

### 5.1 Live Collection Pipeline

```
PowerShell cmdlets → collector.js → POST /api/nodes → Supabase
                                   → POST /api/edges → Supabase
```

Collection sources:
1. `Get-NetTCPConnection` → Active TCP connections
2. `Get-DnsClientCache` → DNS resolution cache
3. `Get-Process` → Running processes
4. `Get-WinEvent -LogName Security` → Logon events (requires admin)
5. `Get-WinEvent -LogName Sysmon` → Process/network telemetry (if installed)
6. **Tailscale exit node** → Phone traffic via `tailscaled` process

### 5.2 Tailscale Exit Node Traffic Flow

```
📱 Phone (oneplus-cph2691)
    │
    │ Tailscale WireGuard tunnel
    ▼
💻 Laptop (Aditya) — tailscaled process
    │
    │ collector.js identifies tailscaled connections
    │ Creates phone host node + routes_through edge
    │ Maps each external IP as phone-traffic
    ▼
🗄️ Supabase → 📊 Graph Visualization
```

### 5.3 Log Ingestion Pipeline

```
User uploads file → LogIngestionModal → POST /api/ingest
                                            │
                       ┌────────────────────┼────────────────────┐
                       ▼                    ▼                    ▼
                  Sysmon JSON          CSV/Generic           Zeek Logs
                  parseSysmonEvents    parseCsv              Tab-separated
                       │                    │                    │
                       └────────────────────┼────────────────────┘
                                            ▼
                                    Build graph nodes/edges
                                    Store in Supabase
```

---

## 6. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | React 18 | UI component framework |
| **Visualization** | D3.js v7 | Force-directed graph rendering |
| **Styling** | Vanilla CSS | Dark theme, glassmorphism, animations |
| **Build** | Vite 6 | Fast HMR development server |
| **Backend** | Express.js v4 | REST API server |
| **Database** | Supabase (PostgreSQL) | Persistent storage with real-time capabilities |
| **AI** | Groq API (LLaMA 3.3) | Threat analysis and recommendations |
| **VPN** | Tailscale | Exit node for mobile traffic monitoring |
| **System** | PowerShell | Windows telemetry collection |

---

## 7. Security Considerations

- **Supabase RLS**: Row-level security should be configured for multi-tenant deployments
- **API Authentication**: Currently unauthenticated (local dev); add JWT/API key for production
- **Tailscale**: Traffic monitoring is opt-in via exit node configuration
- **Data Sensitivity**: Collected IPs, domains, and process data is stored in Supabase — encrypt at rest
- **AI Context**: Graph data sent to Groq API for analysis — review data classification policies

---

## 8. Deployment

### Development
```bash
npm run dev          # Start frontend + backend
npm run collect      # Start live collector (separate terminal)
npm run dev:live     # Start all three concurrently
```

### Production
```bash
npm run build        # Build frontend bundle
npm run preview      # Preview production build
```

### Tailscale Exit Node Setup
```bash
tailscale up --advertise-exit-node   # On laptop
# Approve in admin: https://login.tailscale.com/admin/machines
# On phone: Tailscale app → Exit Node → select laptop
```

---

## 9. Future Enhancements

- [ ] **MITRE ATT&CK mapping** — Tag nodes/edges with ATT&CK technique IDs
- [ ] **Alert rules** — Configurable triggers for suspicious patterns
- [ ] **Timeline view** — Chronological event timeline alongside graph
- [ ] **Multi-device Tailscale** — Support monitoring multiple exit node clients
- [ ] **Enrichment APIs** — VirusTotal, AbuseIPDB, Shodan integration
- [ ] **Playbooks** — Automated response workflows
- [ ] **Export/Report** — PDF/CSV export of investigation findings
- [ ] **Real-time WebSocket** — Push updates instead of polling
