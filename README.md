# 🕸️ Yunvo — Threat Hunting Graph Platform

Welcome to **Yunvo**, a real-time threat hunting and investigation platform inspired by Microsoft Sentinel. Yunvo provides security analysts with an interactive, node-based visual interface to investigate security incidents, track anomalies, and analyze complex entity relationships within their network.

By visualizing data from multiple sources (system logs, network traffic, DNS queries, and live Tailscale VPN traffic) as a force-directed graph, Yunvo enables rapid identification and tracking of threats across your environment.

## ✨ Key Features

- **Interactive Graph Visualization:** Built with D3.js, explore entities (hosts, users, hashes, IPs) and their relationships (connections, logins, DNS resolutions) in a dynamic, force-directed graph.
- **Live Data Collection:** Continuously ingests telemetry from Windows machines using PowerShell and monitors mobile traffic routed through Tailscale exit nodes.
- **Log Ingestion:** Manually upload and parse log files including Sysmon JSON, CSV, and Zeek logs.
- **AI-Powered Threat Analysis:** Integrated with the **Groq API (LLaMA 3.3 70B)** to provide automated contextual analysis of the current graph, generating threat insights and recommended next steps.
- **Dynamic Filtering & Search:** Instantly filter graph nodes by type, severity, data source, and entity limit to focus on what matters most.
- **Hypothesis Tracking:** Create and manage investigation hypotheses linked directly to suspicious nodes.

---

## 🛠️ Tech Stack

**Yunvo** is built using a modern, fast, and scalable full-stack architecture:

### Frontend
- **React 18**: Component-based UI framework.
- **D3.js v7**: Powerful library for rendering the interactive force-directed graph.
- **Vite 6**: Lightning-fast build tool and development server.
- **Vanilla CSS**: Clean, modern styling featuring dark theme and glassmorphism.

### Backend
- **Node.js & Express.js**: REST API server handling CRUD operations, log ingestion, and AI requests.
- **Live Collector**: A Node.js worker using PowerShell to poll live Windows system data and Tailscale network events.

### Database & Storage
- **Supabase (PostgreSQL)**: Fully managed backend database providing persistent storage for nodes, edges, and hypotheses with real-time capabilities.

### AI Integration
- **Groq API (LLaMA 3.3)**: High-performance LLM inference engine used for intelligent threat analysis.

---

## 📦 Prerequisites

Before running Yunvo, ensure you have the following installed:
- **Node.js** (v18 or higher) & **npm**
- **Windows OS** (Required for the live data collector script)
- **Supabase Account** (Free tier works perfectly)
- **Groq API Key** (For AI Analysis features)
- **Tailscale** (Optional, for mobile traffic monitoring)

---

## 🚀 Installation & Setup

### 1. Clone the Repository
```bash
git clone <your-repo-url>
cd yunvo-main
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
Create a `.env` file in the root directory and add the following keys:
```env
# Supabase Configuration
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

# Groq AI Configuration (for backend)
GROQ_API_KEY=your_groq_api_key
```

### 4. Database Setup (Supabase)
Run the following SQL commands in your Supabase SQL Editor to initialize the database:

```sql
-- Threat Nodes Table
CREATE TABLE threat_nodes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  node_type TEXT NOT NULL,
  label TEXT NOT NULL,
  severity TEXT DEFAULT 'unknown',
  tags JSONB DEFAULT '[]',
  properties JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Threat Edges Table
CREATE TABLE threat_edges (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  source_id UUID REFERENCES threat_nodes(id) ON DELETE CASCADE,
  target_id UUID REFERENCES threat_nodes(id) ON DELETE CASCADE,
  relationship TEXT NOT NULL,
  confidence INTEGER DEFAULT 100,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Hypotheses Table
CREATE TABLE threat_hypos (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'investigating',
  linked_node_ids JSONB DEFAULT '[]',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);
```

---

## 💻 Running the Application

Yunvo provides three main development scripts:

1. **Start Full Stack (Web App + Server)**
   ```bash
   npm run dev
   ```
   This will start the Vite frontend (http://localhost:5173) and the Express backend (http://localhost:3001) concurrently.

2. **Start the Live Collector (Windows Only)**
   ```bash
   npm run collect
   ```
   This runs the background script that gathers system telemetry and posts it to the database.

3. **Start Everything (App + Server + Collector)**
   ```bash
   npm run dev:live
   ```

---

## 🔍 How to Use

1. **Investigate**: Open the web application. You will see a central canvas showing existing nodes and their connections.
2. **Filter**: Use the top bar to filter out noise based on node type (e.g., `host`, `user`, `hash`, `network_indicator`), severity, or data source.
3. **Analyze**: Click the **Analyze Graph (AI)** button in the sidebar to send the current graph state to the Groq LLM for real-time threat hunting insights.
4. **Hypothesize**: Create and track hypotheses in the left sidebar as your investigation progresses.
5. **Ingest**: Click "Import Data" to manually parse raw Sysmon, CSV, or Zeek logs into the visual graph.

---

## 🛡️ Future Roadmap
- MITRE ATT&CK integration.
- Configurable alert rules for suspicious behavior patterns.
- Integration with external threat intelligence APIs (VirusTotal, AbuseIPDB).
- Automated investigation playbooks.

---

*Built with ❤️ for Security Analysts.*
