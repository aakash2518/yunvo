import React, { useState, useEffect, useCallback, useMemo } from 'react';

const API_BASE = '/api';

// IP zone classification
const classifyZone = (ip) => {
    if (!ip) return 'unknown';
    if (ip.startsWith('10.') || ip.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 'internal';
    if (ip.startsWith('100.') || ip.startsWith('fd7a:')) return 'vpn';
    if (ip === '127.0.0.1' || ip === '::1' || ip === '0.0.0.0') return 'loopback';
    return 'external';
};

// Cloud provider detection from IP/domain
const CLOUD_PATTERNS = [
    { name: 'Microsoft', patterns: ['microsoft.com', 'azure', 'windows.net', 'msedge.net', 'office.com', 'live.com', 'bing.com', 'msn.com', 'skype.com', 'outlook.com', 'trafficmanager.net', 'msftconnecttest'], color: '#00a4ef', icon: '🔷' },
    { name: 'Google', patterns: ['google', 'goog', '1e100.net', 'gstatic', 'googleapis', 'youtube', 'gvt1', 'gvt2', 'doubleclick'], color: '#4285f4', icon: '🔵' },
    { name: 'Amazon AWS', patterns: ['amazonaws', 'aws', 'cloudfront', 'amazon'], color: '#ff9900', icon: '🟡' },
    { name: 'Cloudflare', patterns: ['cloudflare', '1dot1dot1dot1', '1.1.1.1', '1.0.0.1'], color: '#f48120', icon: '🟠' },
    { name: 'Akamai', patterns: ['akamai', 'akadns', 'akamaiedge', 'akstat'], color: '#009bdb', icon: '🔹' },
    { name: 'Meta', patterns: ['facebook', 'fbcdn', 'instagram', 'whatsapp', 'meta.com', 'fb.com'], color: '#1877f2', icon: '🔵' },
    { name: 'Apple', patterns: ['apple.com', 'icloud', 'apple-dns', 'mzstatic', 'cdn-apple'], color: '#a2aaad', icon: '🍎' },
    { name: 'Tailscale', patterns: ['tailscale', 'ts.net'], color: '#4f46e5', icon: '🔮' },
];

const classifyCloud = (label) => {
    if (!label) return null;
    const lower = label.toLowerCase();
    for (const provider of CLOUD_PATTERNS) {
        if (provider.patterns.some(p => lower.includes(p))) return provider;
    }
    return null;
};

export default function ThreatIntelPage({ nodes, edges }) {
    const [activeTab, setActiveTab] = useState('rules');
    const [rules, setRules] = useState([
        { id: 1, name: 'High connection count', description: 'Flag IPs connecting to more than 5 unique hosts', type: 'network_indicator', condition: 'connection_count > 5', severity: 'high', scope: 'global', enabled: true },
        { id: 2, name: 'Known malware ports', description: 'Flag connections on suspicious ports (4444, 5555, 8888, 1337)', type: 'network_indicator', condition: 'port in [4444,5555,8888,1337]', severity: 'critical', scope: 'global', enabled: true },
        { id: 3, name: 'Unusual DNS resolution', description: 'Flag domains with high entropy names (possible DGA)', type: 'network_indicator', condition: 'domain_entropy > 3.5', severity: 'medium', scope: 'global', enabled: false },
        { id: 4, name: 'New host detected', description: 'Alert when a previously unseen host appears', type: 'host', condition: 'is_new === true', severity: 'low', scope: 'global', enabled: true },
    ]);
    const [blocklist, setBlocklist] = useState([
        { id: 1, value: '185.220.101.0/24', type: 'ip_range', reason: 'Known Tor exit node range', added: '2026-03-01', enabled: true },
        { id: 2, value: 'evil-domain.xyz', type: 'domain', reason: 'Phishing domain', added: '2026-03-02', enabled: true },
    ]);
    const [responses, setResponses] = useState([
        { id: 'auto_flag_ioc', name: 'Auto-flag known IOCs', description: 'Automatically flag nodes matching known indicators of compromise', enabled: true, threshold: 0, scope: 'global' },
        { id: 'auto_hypothesis', name: 'Auto-create hypothesis', description: 'Create investigation hypothesis when suspicious patterns are detected', enabled: false, threshold: 3, scope: 'global' },
        { id: 'auto_severity', name: 'Auto-elevate severity', description: 'Escalate node severity based on connection count thresholds', enabled: true, threshold: 10, scope: 'global' },
        { id: 'alert_new_host', name: 'Alert on new hosts', description: 'Generate alert when a new host node is detected in the graph', enabled: true, threshold: 0, scope: 'global' },
        { id: 'auto_blocklist', name: 'Auto-blocklist critical', description: 'Add nodes to blocklist when they reach critical severity', enabled: false, threshold: 0, scope: 'global' },
    ]);
    const [showAddRule, setShowAddRule] = useState(false);
    const [showAddBlock, setShowAddBlock] = useState(false);
    const [newRule, setNewRule] = useState({ name: '', description: '', type: 'network_indicator', condition: '', severity: 'medium', scope: 'global' });
    const [newBlock, setNewBlock] = useState({ value: '', type: 'ip', reason: '' });

    // Compute live stats
    const totalNodes = nodes.length;
    const totalEdges = edges.length;
    const hostCount = nodes.filter(n => n.node_type === 'host').length;
    const indicatorCount = nodes.filter(n => n.node_type === 'network_indicator').length;
    const criticalCount = nodes.filter(n => n.severity === 'critical').length;
    const highCount = nodes.filter(n => n.severity === 'high').length;
    const tailscaleNodes = nodes.filter(n => (n.tags || []).includes('tailscale')).length;
    const phoneTraffic = nodes.filter(n => (n.tags || []).includes('phone-traffic')).length;

    // ===== NETWORK ZONE CLASSIFICATION =====
    const zoneData = useMemo(() => {
        const zones = { internal: [], vpn: [], external: [], loopback: [] };
        const crossZone = [];

        nodes.forEach(n => {
            const ip = n.properties?.ip || n.label;
            const zone = classifyZone(ip);
            if (zones[zone]) zones[zone].push({ ...n, zone });
        });

        // Detect cross-zone traffic
        edges.forEach(e => {
            const src = nodes.find(n => n.id === e.source_id);
            const tgt = nodes.find(n => n.id === e.target_id);
            if (src && tgt) {
                const srcZone = classifyZone(src.properties?.ip || src.label);
                const tgtZone = classifyZone(tgt.properties?.ip || tgt.label);
                if (srcZone !== tgtZone && srcZone !== 'loopback' && tgtZone !== 'loopback') {
                    crossZone.push({ source: src, target: tgt, srcZone, tgtZone, edge: e });
                }
            }
        });

        return { zones, crossZone };
    }, [nodes, edges]);

    // ===== CLOUD PROVIDER CLASSIFICATION =====
    const cloudData = useMemo(() => {
        const byProvider = {};
        const unclassified = [];

        nodes.filter(n => n.node_type === 'network_indicator').forEach(n => {
            const provider = classifyCloud(n.label);
            if (provider) {
                if (!byProvider[provider.name]) byProvider[provider.name] = { ...provider, nodes: [], totalEdges: 0 };
                byProvider[provider.name].nodes.push(n);
                byProvider[provider.name].totalEdges += edges.filter(e => e.source_id === n.id || e.target_id === n.id).length;
            } else {
                unclassified.push(n);
            }
        });

        return { byProvider, unclassified };
    }, [nodes, edges]);

    // Segmentation policies
    const [zonePolicies, setZonePolicies] = useState([
        { id: 1, name: 'Block External → Internal', description: 'Alert when external IPs communicate with internal network', srcZone: 'external', dstZone: 'internal', action: 'alert', enabled: true },
        { id: 2, name: 'Monitor VPN ↔ External', description: 'Monitor VPN traffic going to external endpoints', srcZone: 'vpn', dstZone: 'external', action: 'monitor', enabled: true },
        { id: 3, name: 'Restrict Internal → External (Direct)', description: 'Flag internal hosts connecting directly to external IPs', srcZone: 'internal', dstZone: 'external', action: 'alert', enabled: false },
    ]);

    const [cloudPolicies, setCloudPolicies] = useState([
        { id: 1, name: 'Monitor Unknown Cloud', description: 'Alert on connections to unrecognized cloud providers', enabled: true },
        { id: 2, name: 'Flag High-Volume Transfers', description: 'Alert when cloud connection count exceeds threshold', threshold: 20, enabled: false },
        { id: 3, name: 'Block Unauthorized Storage', description: 'Block access to non-approved cloud storage', enabled: false },
    ]);

    const toggleRule = (id) => {
        setRules(prev => prev.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r));
    };

    const deleteRule = (id) => {
        setRules(prev => prev.filter(r => r.id !== id));
    };

    const addRule = () => {
        if (!newRule.name || !newRule.condition) return;
        setRules(prev => [...prev, { ...newRule, id: Date.now(), enabled: true }]);
        setNewRule({ name: '', description: '', type: 'network_indicator', condition: '', severity: 'medium', scope: 'global' });
        setShowAddRule(false);
    };

    const toggleBlock = async (id) => {
        const entry = blocklist.find(b => b.id === id);
        if (!entry) return;
        if (entry.enabled) {
            // Unblock
            await fetch(`${API_BASE}/unblock`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: entry.value }) });
        } else {
            // Re-block
            await fetch(`${API_BASE}/block`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: entry.value, type: entry.type, reason: entry.reason }) });
        }
        setBlocklist(prev => prev.map(b => b.id === id ? { ...b, enabled: !b.enabled } : b));
    };

    const deleteBlock = async (id) => {
        const entry = blocklist.find(b => b.id === id);
        if (entry && entry.enabled) {
            await fetch(`${API_BASE}/unblock`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: entry.value }) });
        }
        setBlocklist(prev => prev.filter(b => b.id !== id));
    };

    const addBlock = async () => {
        if (!newBlock.value) return;
        const res = await fetch(`${API_BASE}/block`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value: newBlock.value, type: newBlock.type, reason: newBlock.reason || 'Manual block' }),
        });
        const result = await res.json();
        setBlocklist(prev => [...prev, {
            ...newBlock,
            id: Date.now(),
            added: new Date().toISOString().split('T')[0],
            enabled: true,
            warning: result.warning || null,
        }]);
        setNewBlock({ value: '', type: 'ip', reason: '' });
        setShowAddBlock(false);
    };

    const toggleResponse = (id) => {
        setResponses(prev => prev.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r));
    };

    const updateThreshold = (id, val) => {
        setResponses(prev => prev.map(r => r.id === id ? { ...r, threshold: Number(val) } : r));
    };

    const updateScope = (id, scope) => {
        setResponses(prev => prev.map(r => r.id === id ? { ...r, scope } : r));
    };

    const tabs = [
        { id: 'rules', label: 'Risk Rules', icon: '⚡' },
        { id: 'blocklist', label: 'Blocklist', icon: '🛡️' },
        { id: 'response', label: 'Auto Response', icon: '🤖' },
        { id: 'feeds', label: 'Intel Feeds', icon: '📡' },
        { id: 'zones', label: 'Network Zones', icon: '🔒' },
        { id: 'cloud', label: 'Cloud Security', icon: '☁️' },
    ];

    return (
        <div className="ti-page">
            {/* Header Stats Banner */}
            <div className="ti-stats-banner">
                <div className="ti-stat">
                    <span className="ti-stat-value">{totalNodes}</span>
                    <span className="ti-stat-label">Total Nodes</span>
                </div>
                <div className="ti-stat">
                    <span className="ti-stat-value">{totalEdges}</span>
                    <span className="ti-stat-label">Total Edges</span>
                </div>
                <div className="ti-stat">
                    <span className="ti-stat-value">{hostCount}</span>
                    <span className="ti-stat-label">Hosts</span>
                </div>
                <div className="ti-stat">
                    <span className="ti-stat-value">{indicatorCount}</span>
                    <span className="ti-stat-label">Indicators</span>
                </div>
                <div className="ti-stat critical">
                    <span className="ti-stat-value">{criticalCount}</span>
                    <span className="ti-stat-label">Critical</span>
                </div>
                <div className="ti-stat warning">
                    <span className="ti-stat-value">{highCount}</span>
                    <span className="ti-stat-label">High</span>
                </div>
                <div className="ti-stat accent">
                    <span className="ti-stat-value">{tailscaleNodes}</span>
                    <span className="ti-stat-label">Tailscale</span>
                </div>
                <div className="ti-stat accent">
                    <span className="ti-stat-value">{phoneTraffic}</span>
                    <span className="ti-stat-label">Phone IPs</span>
                </div>
            </div>

            {/* Tab Navigation */}
            <div className="ti-tabs">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        className={`ti-tab ${activeTab === tab.id ? 'active' : ''}`}
                        onClick={() => setActiveTab(tab.id)}
                    >
                        <span className="ti-tab-icon">{tab.icon}</span>
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Tab Content */}
            <div className="ti-content">
                {/* ===== RISK RULES ===== */}
                {activeTab === 'rules' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <div>
                                <h3>Risk Rules Engine</h3>
                                <p className="ti-section-desc">Configure severity thresholds and detection rules. Rules can be applied globally or per-host.</p>
                            </div>
                            <button className="ti-add-btn" onClick={() => setShowAddRule(true)}>+ Add Rule</button>
                        </div>

                        {showAddRule && (
                            <div className="ti-add-form">
                                <div className="ti-form-row">
                                    <input placeholder="Rule name" value={newRule.name} onChange={e => setNewRule(p => ({ ...p, name: e.target.value }))} />
                                    <select value={newRule.type} onChange={e => setNewRule(p => ({ ...p, type: e.target.value }))}>
                                        <option value="host">Host</option>
                                        <option value="user">User</option>
                                        <option value="network_indicator">Network Indicator</option>
                                        <option value="hash">Hash</option>
                                    </select>
                                    <select value={newRule.severity} onChange={e => setNewRule(p => ({ ...p, severity: e.target.value }))}>
                                        <option value="critical">Critical</option>
                                        <option value="high">High</option>
                                        <option value="medium">Medium</option>
                                        <option value="low">Low</option>
                                    </select>
                                </div>
                                <div className="ti-form-row">
                                    <input placeholder="Condition expression" value={newRule.condition} onChange={e => setNewRule(p => ({ ...p, condition: e.target.value }))} style={{ flex: 2 }} />
                                    <select value={newRule.scope} onChange={e => setNewRule(p => ({ ...p, scope: e.target.value }))}>
                                        <option value="global">Global</option>
                                        <option value="per-host">Per Host</option>
                                    </select>
                                    <button className="ti-save-btn" onClick={addRule}>Save</button>
                                    <button className="ti-cancel-btn" onClick={() => setShowAddRule(false)}>Cancel</button>
                                </div>
                                <input placeholder="Description (optional)" value={newRule.description} onChange={e => setNewRule(p => ({ ...p, description: e.target.value }))} className="ti-full-input" />
                            </div>
                        )}

                        <div className="ti-rules-list">
                            {rules.map(rule => (
                                <div key={rule.id} className={`ti-rule-card ${rule.enabled ? '' : 'disabled'}`}>
                                    <div className="ti-rule-toggle">
                                        <button
                                            className={`ti-toggle ${rule.enabled ? 'on' : 'off'}`}
                                            onClick={() => toggleRule(rule.id)}
                                        >
                                            <span className="ti-toggle-slider"></span>
                                        </button>
                                    </div>
                                    <div className="ti-rule-info">
                                        <div className="ti-rule-name">{rule.name}</div>
                                        <div className="ti-rule-desc">{rule.description}</div>
                                        <div className="ti-rule-meta">
                                            <span className={`ti-badge severity-${rule.severity}`}>{rule.severity}</span>
                                            <span className="ti-badge type">{rule.type.replace('_', ' ')}</span>
                                            <span className="ti-badge scope">{rule.scope}</span>
                                            <code className="ti-condition">{rule.condition}</code>
                                        </div>
                                    </div>
                                    <button className="ti-delete-btn" onClick={() => deleteRule(rule.id)}>×</button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* ===== BLOCKLIST ===== */}
                {activeTab === 'blocklist' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <div>
                                <h3>Firewall & Block Rules</h3>
                                <p className="ti-section-desc">Manage blocked IPs, domains, and hashes. Blocked entities are flagged in the graph.</p>
                            </div>
                            <div className="ti-header-actions">
                                <button className="ti-export-btn" onClick={() => {
                                    const text = blocklist.filter(b => b.enabled).map(b => b.value).join('\n');
                                    navigator.clipboard.writeText(text);
                                }}>Export CSV</button>
                                <button className="ti-add-btn" onClick={() => setShowAddBlock(true)}>+ Add Entry</button>
                            </div>
                        </div>

                        {showAddBlock && (
                            <div className="ti-add-form">
                                <div className="ti-form-row">
                                    <input placeholder="IP, domain, or hash" value={newBlock.value} onChange={e => setNewBlock(p => ({ ...p, value: e.target.value }))} style={{ flex: 2 }} />
                                    <select value={newBlock.type} onChange={e => setNewBlock(p => ({ ...p, type: e.target.value }))}>
                                        <option value="ip">IP Address</option>
                                        <option value="ip_range">IP Range (CIDR)</option>
                                        <option value="domain">Domain</option>
                                        <option value="hash">File Hash</option>
                                    </select>
                                    <button className="ti-save-btn" onClick={addBlock}>Add</button>
                                    <button className="ti-cancel-btn" onClick={() => setShowAddBlock(false)}>Cancel</button>
                                </div>
                                <input placeholder="Reason" value={newBlock.reason} onChange={e => setNewBlock(p => ({ ...p, reason: e.target.value }))} className="ti-full-input" />
                            </div>
                        )}

                        <table className="ti-table">
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Value</th>
                                    <th>Type</th>
                                    <th>Reason</th>
                                    <th>Added</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {blocklist.map(entry => (
                                    <tr key={entry.id} className={entry.enabled ? '' : 'disabled-row'}>
                                        <td>
                                            <button
                                                className={`ti-toggle small ${entry.enabled ? 'on' : 'off'}`}
                                                onClick={() => toggleBlock(entry.id)}
                                            >
                                                <span className="ti-toggle-slider"></span>
                                            </button>
                                        </td>
                                        <td><code>{entry.value}</code></td>
                                        <td><span className="ti-badge type">{entry.type}</span></td>
                                        <td>{entry.reason}</td>
                                        <td>{entry.added}</td>
                                        <td>
                                            <button className="ti-delete-btn small" onClick={() => deleteBlock(entry.id)}>×</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* ===== AUTONOMOUS RESPONSE ===== */}
                {activeTab === 'response' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <div>
                                <h3>Autonomous Response System</h3>
                                <p className="ti-section-desc">Configure automated actions that trigger when threats are detected. Each action can be scoped globally or per-host.</p>
                            </div>
                        </div>

                        <div className="ti-response-grid">
                            {responses.map(resp => (
                                <div key={resp.id} className={`ti-response-card ${resp.enabled ? 'active' : ''}`}>
                                    <div className="ti-response-header">
                                        <h4>{resp.name}</h4>
                                        <button
                                            className={`ti-toggle ${resp.enabled ? 'on' : 'off'}`}
                                            onClick={() => toggleResponse(resp.id)}
                                        >
                                            <span className="ti-toggle-slider"></span>
                                        </button>
                                    </div>
                                    <p className="ti-response-desc">{resp.description}</p>
                                    <div className="ti-response-config">
                                        {resp.threshold !== undefined && (
                                            <div className="ti-config-row">
                                                <label>Threshold</label>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    value={resp.threshold}
                                                    onChange={e => updateThreshold(resp.id, e.target.value)}
                                                    disabled={!resp.enabled}
                                                />
                                            </div>
                                        )}
                                        <div className="ti-config-row">
                                            <label>Scope</label>
                                            <select
                                                value={resp.scope}
                                                onChange={e => updateScope(resp.id, e.target.value)}
                                                disabled={!resp.enabled}
                                            >
                                                <option value="global">Global</option>
                                                <option value="per-host">Per Host</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* ===== INTELLIGENCE FEEDS ===== */}
                {activeTab === 'feeds' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <div>
                                <h3>Intelligence Feeds & Sources</h3>
                                <p className="ti-section-desc">Active data collection sources feeding into the threat graph.</p>
                            </div>
                        </div>

                        <div className="ti-feeds-grid">
                            <div className="ti-feed-card active">
                                <div className="ti-feed-status online"></div>
                                <div className="ti-feed-info">
                                    <h4>System Collector</h4>
                                    <p>TCP connections, DNS cache, processes from local system</p>
                                    <div className="ti-feed-meta">
                                        <span>Interval: 60s</span>
                                        <span>Source: PowerShell</span>
                                    </div>
                                </div>
                            </div>

                            <div className={`ti-feed-card ${tailscaleNodes > 0 ? 'active' : ''}`}>
                                <div className={`ti-feed-status ${tailscaleNodes > 0 ? 'online' : 'offline'}`}></div>
                                <div className="ti-feed-info">
                                    <h4>Tailscale Exit Node</h4>
                                    <p>Phone traffic via tailscaled process (exit node routing)</p>
                                    <div className="ti-feed-meta">
                                        <span>Device: oneplus-cph2691</span>
                                        <span>{phoneTraffic} IPs captured</span>
                                    </div>
                                </div>
                            </div>

                            <div className="ti-feed-card">
                                <div className="ti-feed-status offline"></div>
                                <div className="ti-feed-info">
                                    <h4>Sysmon Events</h4>
                                    <p>Process creation, network connections, file activity</p>
                                    <div className="ti-feed-meta">
                                        <span>Status: Not installed</span>
                                    </div>
                                </div>
                            </div>

                            <div className="ti-feed-card">
                                <div className="ti-feed-status offline"></div>
                                <div className="ti-feed-info">
                                    <h4>Windows Security Log</h4>
                                    <p>Logon events, privilege escalation, account activity</p>
                                    <div className="ti-feed-meta">
                                        <span>Status: Requires admin</span>
                                    </div>
                                </div>
                            </div>

                            <div className="ti-feed-card">
                                <div className="ti-feed-status offline"></div>
                                <div className="ti-feed-info">
                                    <h4>Log File Upload</h4>
                                    <p>Manual ingestion of Sysmon JSON, CSV, and Zeek logs</p>
                                    <div className="ti-feed-meta">
                                        <span>Formats: JSON, CSV, Zeek</span>
                                    </div>
                                </div>
                            </div>

                            <div className="ti-feed-card future">
                                <div className="ti-feed-status planned"></div>
                                <div className="ti-feed-info">
                                    <h4>VirusTotal API</h4>
                                    <p>Hash and IP reputation lookups via VirusTotal</p>
                                    <div className="ti-feed-meta">
                                        <span>Status: Planned</span>
                                    </div>
                                </div>
                            </div>

                            <div className="ti-feed-card future">
                                <div className="ti-feed-status planned"></div>
                                <div className="ti-feed-info">
                                    <h4>AbuseIPDB</h4>
                                    <p>IP abuse confidence scoring and reputation</p>
                                    <div className="ti-feed-meta">
                                        <span>Status: Planned</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ===== NETWORK ZONES ===== */}
                {activeTab === 'zones' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <h3>🔒 Network Segmentation</h3>
                            <p className="ti-section-desc">Auto-classified from live connection data. Detects cross-zone traffic violations.</p>
                        </div>

                        {/* Zone Summary Cards */}
                        <div className="zone-grid">
                            {[
                                { key: 'internal', label: 'Internal', color: '#00e676', desc: '10.x / 192.168.x / 172.16-31.x', icon: '🏠' },
                                { key: 'vpn', label: 'VPN / Tailscale', color: '#7c4dff', desc: '100.x / fd7a: (Tailscale mesh)', icon: '🔮' },
                                { key: 'external', label: 'External', color: '#ff5252', desc: 'Public internet endpoints', icon: '🌐' },
                                { key: 'loopback', label: 'Loopback', color: '#78909c', desc: '127.0.0.1 / ::1', icon: '🔄' },
                            ].map(z => (
                                <div key={z.key} className="zone-card" style={{ borderColor: z.color + '40' }}>
                                    <div className="zone-card-header">
                                        <span className="zone-icon">{z.icon}</span>
                                        <span className="zone-name" style={{ color: z.color }}>{z.label}</span>
                                        <span className="zone-count" style={{ background: z.color + '20', color: z.color }}>{zoneData.zones[z.key]?.length || 0}</span>
                                    </div>
                                    <p className="zone-desc">{z.desc}</p>
                                    <div className="zone-ips">
                                        {(zoneData.zones[z.key] || []).slice(0, 5).map(n => (
                                            <span key={n.id} className="zone-ip-badge">{n.label}</span>
                                        ))}
                                        {(zoneData.zones[z.key]?.length || 0) > 5 && <span className="zone-ip-more">+{zoneData.zones[z.key].length - 5} more</span>}
                                    </div>
                                </div>
                            ))}
                        </div>

                        {/* Cross-Zone Traffic */}
                        <div className="ti-subsection">
                            <h4>⚠️ Cross-Zone Traffic ({zoneData.crossZone.length} flows)</h4>
                            {zoneData.crossZone.length === 0 ? (
                                <div className="ti-empty">No cross-zone traffic detected</div>
                            ) : (
                                <div className="zone-traffic-list">
                                    {zoneData.crossZone.slice(0, 20).map((flow, i) => (
                                        <div key={i} className="zone-traffic-row">
                                            <span className={`zone-badge ${flow.srcZone}`}>{flow.srcZone}</span>
                                            <span className="zone-arrow">→</span>
                                            <span className={`zone-badge ${flow.tgtZone}`}>{flow.tgtZone}</span>
                                            <span className="zone-flow-label">{flow.source?.label}</span>
                                            <span className="zone-arrow-thin">⟶</span>
                                            <span className="zone-flow-label">{flow.target?.label}</span>
                                        </div>
                                    ))}
                                    {zoneData.crossZone.length > 20 && <div className="ti-note">Showing 20 of {zoneData.crossZone.length} flows</div>}
                                </div>
                            )}
                        </div>

                        {/* Segmentation Policies */}
                        <div className="ti-subsection">
                            <h4>📋 Segmentation Policies</h4>
                            <div className="zone-policies">
                                {zonePolicies.map(p => (
                                    <div key={p.id} className={`zone-policy-card ${p.enabled ? 'enabled' : 'disabled'}`}>
                                        <div className="zone-policy-header">
                                            <span className="zone-policy-name">{p.name}</span>
                                            <label className="toggle-switch">
                                                <input type="checkbox" checked={p.enabled} onChange={() => setZonePolicies(prev => prev.map(x => x.id === p.id ? { ...x, enabled: !x.enabled } : x))} />
                                                <span className="toggle-slider"></span>
                                            </label>
                                        </div>
                                        <p className="zone-policy-desc">{p.description}</p>
                                        <div className="zone-policy-meta">
                                            <span className={`zone-badge ${p.srcZone}`}>{p.srcZone}</span>
                                            <span className="zone-arrow">→</span>
                                            <span className={`zone-badge ${p.dstZone}`}>{p.dstZone}</span>
                                            <span className={`zone-action-badge ${p.action}`}>{p.action}</span>
                                            {p.enabled && (
                                                <span className="zone-violation-count">
                                                    {zoneData.crossZone.filter(f => f.srcZone === p.srcZone && f.tgtZone === p.dstZone).length} violations
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                {/* ===== CLOUD SECURITY ===== */}
                {activeTab === 'cloud' && (
                    <div className="ti-section">
                        <div className="ti-section-header">
                            <h3>☁️ Cloud Security Monitor</h3>
                            <p className="ti-section-desc">Auto-detects cloud service connections and categorizes by provider.</p>
                        </div>

                        {/* Cloud Provider Cards */}
                        <div className="cloud-grid">
                            {Object.values(cloudData.byProvider).sort((a, b) => b.nodes.length - a.nodes.length).map(provider => (
                                <div key={provider.name} className="cloud-card" style={{ borderColor: provider.color + '40' }}>
                                    <div className="cloud-card-header">
                                        <span className="cloud-icon">{provider.icon}</span>
                                        <span className="cloud-name" style={{ color: provider.color }}>{provider.name}</span>
                                    </div>
                                    <div className="cloud-stats">
                                        <div className="cloud-stat">
                                            <span className="cloud-stat-value" style={{ color: provider.color }}>{provider.nodes.length}</span>
                                            <span className="cloud-stat-label">Endpoints</span>
                                        </div>
                                        <div className="cloud-stat">
                                            <span className="cloud-stat-value" style={{ color: provider.color }}>{provider.totalEdges}</span>
                                            <span className="cloud-stat-label">Connections</span>
                                        </div>
                                    </div>
                                    <div className="cloud-endpoints">
                                        {provider.nodes.slice(0, 4).map(n => (
                                            <span key={n.id} className="cloud-endpoint-badge">{n.label.length > 35 ? n.label.slice(0, 35) + '…' : n.label}</span>
                                        ))}
                                        {provider.nodes.length > 4 && <span className="zone-ip-more">+{provider.nodes.length - 4} more</span>}
                                    </div>
                                </div>
                            ))}
                            {cloudData.unclassified.length > 0 && (
                                <div className="cloud-card unclassified" style={{ borderColor: '#ff174440' }}>
                                    <div className="cloud-card-header">
                                        <span className="cloud-icon">❓</span>
                                        <span className="cloud-name" style={{ color: '#ff1744' }}>Unclassified</span>
                                    </div>
                                    <div className="cloud-stats">
                                        <div className="cloud-stat">
                                            <span className="cloud-stat-value" style={{ color: '#ff1744' }}>{cloudData.unclassified.length}</span>
                                            <span className="cloud-stat-label">Endpoints</span>
                                        </div>
                                    </div>
                                    <div className="cloud-endpoints">
                                        {cloudData.unclassified.slice(0, 4).map(n => (
                                            <span key={n.id} className="cloud-endpoint-badge warn">{n.label.length > 35 ? n.label.slice(0, 35) + '…' : n.label}</span>
                                        ))}
                                        {cloudData.unclassified.length > 4 && <span className="zone-ip-more">+{cloudData.unclassified.length - 4} more</span>}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Cloud Policies */}
                        <div className="ti-subsection">
                            <h4>📋 Cloud Security Policies</h4>
                            <div className="zone-policies">
                                {cloudPolicies.map(p => (
                                    <div key={p.id} className={`zone-policy-card ${p.enabled ? 'enabled' : 'disabled'}`}>
                                        <div className="zone-policy-header">
                                            <span className="zone-policy-name">{p.name}</span>
                                            <label className="toggle-switch">
                                                <input type="checkbox" checked={p.enabled} onChange={() => setCloudPolicies(prev => prev.map(x => x.id === p.id ? { ...x, enabled: !x.enabled } : x))} />
                                                <span className="toggle-slider"></span>
                                            </label>
                                        </div>
                                        <p className="zone-policy-desc">{p.description}</p>
                                        {p.threshold && <div className="zone-policy-meta"><span className="ti-note">Threshold: {p.threshold} connections</span></div>}
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Cloud Traffic Summary */}
                        <div className="ti-subsection">
                            <h4>📊 Traffic Summary</h4>
                            <div className="cloud-summary">
                                <div className="cloud-summary-stat">
                                    <span className="cloud-summary-value">{Object.keys(cloudData.byProvider).length}</span>
                                    <span className="cloud-summary-label">Cloud Providers</span>
                                </div>
                                <div className="cloud-summary-stat">
                                    <span className="cloud-summary-value">{Object.values(cloudData.byProvider).reduce((s, p) => s + p.nodes.length, 0)}</span>
                                    <span className="cloud-summary-label">Cloud Endpoints</span>
                                </div>
                                <div className="cloud-summary-stat">
                                    <span className="cloud-summary-value">{Object.values(cloudData.byProvider).reduce((s, p) => s + p.totalEdges, 0)}</span>
                                    <span className="cloud-summary-label">Cloud Connections</span>
                                </div>
                                <div className="cloud-summary-stat warn">
                                    <span className="cloud-summary-value">{cloudData.unclassified.length}</span>
                                    <span className="cloud-summary-label">Unclassified</span>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
