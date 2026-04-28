import React, { useState, useEffect, useCallback } from 'react';
import GraphCanvas from './components/GraphCanvas';
import Sidebar from './components/Sidebar';
import DetailPanel from './components/DetailPanel';
import AddEntityModal from './components/AddEntityModal';
import AddEdgeModal from './components/AddEdgeModal';
import AddHypothesisModal from './components/AddHypothesisModal';
import LogIngestionModal from './components/LogIngestionModal';
import ThreatIntelPage from './components/ThreatIntelPage';

const API_BASE = '/api';

export default function App() {
    const [nodes, setNodes] = useState([]);
    const [edges, setEdges] = useState([]);
    const [hypotheses, setHypotheses] = useState([]);
    const [selectedNodeId, setSelectedNodeId] = useState(null);
    const [activeHypothesisId, setActiveHypothesisId] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [activeFilters, setActiveFilters] = useState(['host', 'user', 'hash', 'network_indicator']);
    const [activeSeverities, setActiveSeverities] = useState(['critical', 'high', 'medium', 'low', 'info', 'unknown']);
    const [activeSources, setActiveSources] = useState(null); // null = show all
    const [maxNodes, setMaxNodes] = useState(50);
    const [sidebarTab, setSidebarTab] = useState('entities');
    const [loading, setLoading] = useState(true);
    const [showAddEntity, setShowAddEntity] = useState(false);
    const [showAddEdge, setShowAddEdge] = useState(false);
    const [showAddHypothesis, setShowAddHypothesis] = useState(false);
    const [showIngest, setShowIngest] = useState(false);
    const [activePage, setActivePage] = useState('graph');
    const [liveMode, setLiveMode] = useState(true);
    const [pollInterval, setPollInterval] = useState(1800000); // 30 min default
    const [aiAnalysis, setAiAnalysis] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    
    // Mobile responsiveness state
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

    // Fetch all data
    const fetchData = useCallback(async () => {
        try {
            const [nodesRes, edgesRes, hypothesesRes] = await Promise.all([
                fetch(`${API_BASE}/nodes`),
                fetch(`${API_BASE}/edges`),
                fetch(`${API_BASE}/hypotheses`),
            ]);
            const [nodesData, edgesData, hypothesesData] = await Promise.all([
                nodesRes.json(),
                edgesRes.json(),
                hypothesesRes.json(),
            ]);
            setNodes(nodesData);
            setEdges(edgesData);
            setHypotheses(hypothesesData);
        } catch (err) {
            console.error('Failed to fetch data:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    // Auto-refresh when live monitoring is active
    useEffect(() => {
        if (!liveMode) return;
        const interval = setInterval(() => {
            fetchData();
        }, pollInterval);
        return () => clearInterval(interval);
    }, [liveMode, pollInterval, fetchData]);

    // Compute all unique source tags from nodes
    const allSources = [...new Set(nodes.flatMap(n => n.tags || []))].sort();

    // Filtered nodes — hosts always visible regardless of limit
    const allFiltered = nodes.filter((n) => {
        if (!activeFilters.includes(n.node_type)) return false;
        if (!activeSeverities.includes(n.severity || 'unknown')) return false;
        if (activeSources !== null) {
            const nodeTags = n.tags || [];
            if (nodeTags.length === 0 && !activeSources.includes('manual')) return false;
            if (nodeTags.length > 0 && !nodeTags.some(t => activeSources.includes(t))) return false;
        }
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            return (
                n.label.toLowerCase().includes(q) ||
                n.node_type.toLowerCase().includes(q) ||
                JSON.stringify(n.properties).toLowerCase().includes(q) ||
                (n.tags && n.tags.some((t) => t.toLowerCase().includes(q)))
            );
        }
        return true;
    });
    // Always keep hosts/users visible, apply limit only to network_indicator and hash
    const priorityNodes = allFiltered.filter(n => n.node_type === 'host' || n.node_type === 'user');
    const otherNodes = allFiltered.filter(n => n.node_type !== 'host' && n.node_type !== 'user');
    const filteredNodes = [...priorityNodes, ...otherNodes.slice(0, Math.max(0, maxNodes - priorityNodes.length))];

    const toggleSeverity = (sev) => {
        setActiveSeverities((prev) =>
            prev.includes(sev) ? prev.filter((s) => s !== sev) : [...prev, sev]
        );
    };

    const toggleSource = (src) => {
        if (activeSources === null) {
            // First click: enable only this source
            setActiveSources([src]);
        } else if (activeSources.includes(src)) {
            const next = activeSources.filter(s => s !== src);
            setActiveSources(next.length === 0 ? null : next);
        } else {
            setActiveSources([...activeSources, src]);
        }
    };

    const clearSourceFilter = () => setActiveSources(null);

    // Selected node details
    const selectedNode = nodes.find((n) => n.id === selectedNodeId);

    // Connected edges for selected node
    const connectedEdges = edges.filter(
        (e) => e.source_id === selectedNodeId || e.target_id === selectedNodeId
    );

    // Active hypothesis
    const activeHypothesis = hypotheses.find((h) => h.id === activeHypothesisId);
    const hypothesisLinkedIds = activeHypothesis?.linked_node_ids || [];

    // Filter toggle
    const toggleFilter = (type) => {
        setActiveFilters((prev) =>
            prev.includes(type) ? prev.filter((f) => f !== type) : [...prev, type]
        );
    };

    // CRUD operations
    const addNode = async (nodeData) => {
        const res = await fetch(`${API_BASE}/nodes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nodeData),
        });
        const data = await res.json();
        setNodes((prev) => [data, ...prev]);
        setShowAddEntity(false);
    };

    const deleteNode = async (id) => {
        await fetch(`${API_BASE}/nodes/${id}`, { method: 'DELETE' });
        setNodes((prev) => prev.filter((n) => n.id !== id));
        setEdges((prev) => prev.filter((e) => e.source_id !== id && e.target_id !== id));
        if (selectedNodeId === id) setSelectedNodeId(null);
    };

    const clearSession = async () => {
        if (!window.confirm('Start a new session? This will clear ALL existing nodes, edges, and hypotheses from the database.')) return;
        try {
            await fetch(`${API_BASE}/clear`, { method: 'DELETE' });
            setNodes([]);
            setEdges([]);
            setHypotheses([]);
            setSelectedNodeId(null);
            setActiveHypothesisId(null);
            // Immediately re-fetch — collector will repopulate within seconds
            setTimeout(() => fetchData(), 2000);
        } catch (err) {
            console.error('Failed to clear session:', err);
        }
    };

    const addEdge = async (edgeData) => {
        const res = await fetch(`${API_BASE}/edges`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(edgeData),
        });
        const data = await res.json();
        setEdges((prev) => [data, ...prev]);
        setShowAddEdge(false);
    };

    const deleteEdge = async (id) => {
        await fetch(`${API_BASE}/edges/${id}`, { method: 'DELETE' });
        setEdges((prev) => prev.filter((e) => e.id !== id));
    };

    const addHypothesis = async (hypData) => {
        const res = await fetch(`${API_BASE}/hypotheses`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(hypData),
        });
        const data = await res.json();
        setHypotheses((prev) => [data, ...prev]);
        setShowAddHypothesis(false);
    };

    const updateHypothesisStatus = async (id, status) => {
        const res = await fetch(`${API_BASE}/hypotheses/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        });
        const data = await res.json();
        setHypotheses((prev) => prev.map((h) => (h.id === id ? data : h)));
    };

    const deleteHypothesis = async (id) => {
        await fetch(`${API_BASE}/hypotheses/${id}`, { method: 'DELETE' });
        setHypotheses((prev) => prev.filter((h) => h.id !== id));
        if (activeHypothesisId === id) setActiveHypothesisId(null);
    };

    // AI Analysis
    const runAnalysis = async () => {
        setAiLoading(true);
        setAiAnalysis('');
        try {
            const context = buildAnalysisContext();
            const res = await fetch(`${API_BASE}/analyze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ context }),
            });
            const data = await res.json();
            setAiAnalysis(data.analysis || 'No analysis generated.');
        } catch (err) {
            setAiAnalysis('Analysis failed: ' + err.message);
        } finally {
            setAiLoading(false);
        }
    };

    const buildAnalysisContext = () => {
        let ctx = 'THREAT HUNTING GRAPH DATA:\n\n';
        ctx += `Total Nodes: ${nodes.length}\n`;
        ctx += `Total Edges: ${edges.length}\n\n`;

        ctx += 'NODES:\n';
        nodes.forEach((n) => {
            ctx += `- [${n.node_type.toUpperCase()}] ${n.label} (Severity: ${n.severity}) Properties: ${JSON.stringify(n.properties)}\n`;
        });

        ctx += '\nRELATIONSHIPS:\n';
        edges.forEach((e) => {
            const src = nodes.find((n) => n.id === e.source_id);
            const tgt = nodes.find((n) => n.id === e.target_id);
            ctx += `- ${src?.label || 'Unknown'} --[${e.relationship}]--> ${tgt?.label || 'Unknown'} (Confidence: ${e.confidence})\n`;
        });

        if (activeHypothesis) {
            ctx += `\nACTIVE HYPOTHESIS: ${activeHypothesis.title}\n${activeHypothesis.description}\n`;
        }

        return ctx;
    };

    // Node type counts
    const typeCounts = {
        host: nodes.filter((n) => n.node_type === 'host').length,
        user: nodes.filter((n) => n.node_type === 'user').length,
        hash: nodes.filter((n) => n.node_type === 'hash').length,
        network_indicator: nodes.filter((n) => n.node_type === 'network_indicator').length,
    };

    if (loading) {
        return (
            <div className="loading-container">
                <div className="loading-spinner"></div>
                <div className="loading-text">Loading threat graph...</div>
            </div>
        );
    }

    return (
        <>
            {/* Header */}
            <header className="header-bar">
                <div className="header-logo">
                    <button className="mobile-menu-btn" onClick={() => setIsSidebarOpen(true)}>
                        <svg viewBox="0 0 24 24"><path d="M3 12h18M3 6h18M3 18h18" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" /></svg>
                    </button>
                    <div className="header-logo-icon">
                        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.93 4.93l2.83 2.83m8.48 8.48l2.83 2.83M4.93 19.07l2.83-2.83m8.48-8.48l2.83-2.83" /></svg>
                    </div>
                    <div>
                        <div className="header-title">ThreatGraph</div>
                        <div className="header-subtitle">Hypothesis-Driven Threat Hunting</div>
                    </div>
                </div>
                <button className="mobile-actions-toggle" onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}>
                    <svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg>
                </button>
                <div className={`header-actions ${isMobileMenuOpen ? 'mobile-open' : ''}`}>
                    <div className="header-stats">
                        <div className="stat-item">
                            <span style={{
                                width: 8, height: 8, borderRadius: '50%',
                                background: liveMode ? '#69f0ae' : '#78909c',
                                display: 'inline-block',
                                boxShadow: liveMode ? '0 0 8px rgba(105,240,174,0.6)' : 'none',
                                animation: liveMode ? 'node-pulse 2s ease-in-out infinite' : 'none',
                            }}></span>
                            <span style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => setLiveMode(!liveMode)}>
                                {liveMode ? 'LIVE' : 'PAUSED'}
                            </span>
                        </div>
                        <div className="stat-item poll-selector">
                            <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: '#78909c', fill: 'none', strokeWidth: 2 }}>
                                <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                            </svg>
                            <select
                                value={pollInterval}
                                onChange={(e) => setPollInterval(Number(e.target.value))}
                                className="poll-select"
                            >
                                <option value={1800000}>30 min</option>
                                <option value={900000}>15 min</option>
                                <option value={300000}>5 min</option>
                            </select>
                        </div>
                        <div className="stat-item"><span className="stat-dot host"></span>{typeCounts.host} Hosts</div>
                        <div className="stat-item"><span className="stat-dot user"></span>{typeCounts.user} Users</div>
                        <div className="stat-item"><span className="stat-dot hash"></span>{typeCounts.hash} Hashes</div>
                        <div className="stat-item"><span className="stat-dot indicator"></span>{typeCounts.network_indicator} Indicators</div>
                    </div>
                    <button className="btn btn-danger" onClick={clearSession} title="Clear all data and start fresh">
                        <svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z" /><path d="M12 8v4l3 3" /></svg>
                        New Session
                    </button>
                    <button className="btn btn-primary" onClick={() => setShowAddEntity(true)}>
                        <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
                        Add Entity
                    </button>
                    <button className="btn btn-secondary" onClick={() => setShowAddEdge(true)}>
                        <svg viewBox="0 0 24 24"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
                        Add Connection
                    </button>
                    <button className="btn btn-secondary" onClick={() => setShowIngest(true)}>
                        <svg viewBox="0 0 24 24"><polyline points="16 16 12 12 8 16" /><line x1="12" y1="12" x2="12" y2="21" /><path d="M20.39 18.39A5 5 0 0018 9h-1.26A8 8 0 103 16.3" /></svg>
                        Ingest Data
                    </button>
                    <button className={`btn ${activePage === 'intel' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setActivePage(activePage === 'intel' ? 'graph' : 'intel')}>
                        <svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                        {activePage === 'intel' ? 'Back to Graph' : 'Threat Intel'}
                    </button>
                    <button className="btn btn-secondary" onClick={runAnalysis} disabled={aiLoading}>
                        <svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 4v4l3 3" /></svg>
                        {aiLoading ? 'Analyzing...' : 'AI Analysis'}
                    </button>
                </div>
            </header>

            {/* Filter Bar */}
            <div className="graph-filter-bar">
                <div className="filter-group">
                    <span className="filter-group-label">Type</span>
                    {[{ key: 'host', label: 'Host', cls: 'host' }, { key: 'user', label: 'User', cls: 'user' }, { key: 'hash', label: 'Hash', cls: 'hash' }, { key: 'network_indicator', label: 'Network', cls: 'indicator' }].map(f => (
                        <button
                            key={f.key}
                            className={`filter-chip ${f.cls} ${activeFilters.includes(f.key) ? '' : 'inactive'}`}
                            onClick={() => toggleFilter(f.key)}
                        >
                            <span className="filter-dot"></span>{f.label}
                        </button>
                    ))}
                </div>
                <div className="filter-group">
                    <span className="filter-group-label">Severity</span>
                    {['critical', 'high', 'medium', 'low', 'info'].map(sev => (
                        <button
                            key={sev}
                            className={`filter-chip sev-${sev} ${activeSeverities.includes(sev) ? '' : 'inactive'}`}
                            onClick={() => toggleSeverity(sev)}
                        >
                            {sev}
                        </button>
                    ))}
                </div>
                {allSources.length > 0 && (
                    <div className="filter-group">
                        <span className="filter-group-label">Source</span>
                        <button
                            className={`filter-chip source-all ${activeSources === null ? '' : 'inactive'}`}
                            onClick={clearSourceFilter}
                        >
                            All
                        </button>
                        {allSources.map(src => (
                            <button
                                key={src}
                                className={`filter-chip source-chip ${activeSources === null || activeSources.includes(src) ? '' : 'inactive'}`}
                                onClick={() => toggleSource(src)}
                            >
                                {src}
                            </button>
                        ))}
                    </div>
                )}
                <div className="filter-group">
                    <span className="filter-group-label">Limit</span>
                    <input
                        type="range"
                        min="10"
                        max="200"
                        step="10"
                        value={maxNodes}
                        onChange={(e) => setMaxNodes(Number(e.target.value))}
                        className="node-limit-slider"
                    />
                    <span className="filter-count">{filteredNodes.length}/{nodes.length}</span>
                </div>
                <div className="filter-group live-toggle-group">
                    <button
                        className={`live-toggle-btn ${liveMode ? 'live' : 'paused'}`}
                        onClick={() => setLiveMode(!liveMode)}
                        title={liveMode ? 'Pause live feed to investigate' : 'Resume live data collection'}
                    >
                        <span className={`live-indicator ${liveMode ? 'pulse' : ''}`}></span>
                        {liveMode ? 'LIVE' : 'PAUSED'}
                    </button>
                </div>
            </div>

            {/* Main layout */}
            <div className="main-area">
                {activePage === 'intel' ? (
                    <ThreatIntelPage nodes={nodes} edges={edges} />
                ) : (
                    <>
                        <Sidebar
                            nodes={filteredNodes}
                            hypotheses={hypotheses}
                            searchQuery={searchQuery}
                            setSearchQuery={setSearchQuery}
                            activeFilters={activeFilters}
                            toggleFilter={toggleFilter}
                            selectedNodeId={selectedNodeId}
                            setSelectedNodeId={setSelectedNodeId}
                            activeHypothesisId={activeHypothesisId}
                            setActiveHypothesisId={setActiveHypothesisId}
                            sidebarTab={sidebarTab}
                            setSidebarTab={setSidebarTab}
                            onAddHypothesis={() => setShowAddHypothesis(true)}
                            onUpdateHypothesisStatus={updateHypothesisStatus}
                            onDeleteHypothesis={deleteHypothesis}
                            aiAnalysis={aiAnalysis}
                            aiLoading={aiLoading}
                            isOpen={isSidebarOpen}
                            onClose={() => setIsSidebarOpen(false)}
                        />

                        {/* Overlays for mobile drawers */}
                        <div 
                            className={`mobile-overlay ${isSidebarOpen || selectedNodeId ? 'active' : ''}`}
                            onClick={() => {
                                setIsSidebarOpen(false);
                                setSelectedNodeId(null);
                            }}
                        ></div>

                        <GraphCanvas
                            nodes={filteredNodes}
                            edges={edges}
                            allNodes={nodes}
                            selectedNodeId={selectedNodeId}
                            setSelectedNodeId={setSelectedNodeId}
                            hypothesisLinkedIds={hypothesisLinkedIds}
                        />

                        <DetailPanel
                            node={selectedNode}
                            connectedEdges={connectedEdges}
                            allNodes={nodes}
                            onClose={() => setSelectedNodeId(null)}
                            onDeleteNode={deleteNode}
                            onDeleteEdge={deleteEdge}
                            onSelectNode={setSelectedNodeId}
                        />
                    </>
                )}
            </div>

            {/* Modals */}
            {showAddEntity && (
                <AddEntityModal onAdd={addNode} onClose={() => setShowAddEntity(false)} />
            )}
            {showAddEdge && (
                <AddEdgeModal nodes={nodes} onAdd={addEdge} onClose={() => setShowAddEdge(false)} />
            )}
            {showAddHypothesis && (
                <AddHypothesisModal
                    nodes={nodes}
                    onAdd={addHypothesis}
                    onClose={() => setShowAddHypothesis(false)}
                />
            )}
            {showIngest && (
                <LogIngestionModal
                    onClose={() => setShowIngest(false)}
                    onIngested={fetchData}
                />
            )}
        </>
    );
}
