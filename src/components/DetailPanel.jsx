import React, { useState } from 'react';

export default function DetailPanel({
    node,
    connectedEdges,
    allNodes,
    onClose,
    onDeleteNode,
    onDeleteEdge,
    onSelectNode,
}) {
    const [enrichment, setEnrichment] = useState(null);
    const [enrichLoading, setEnrichLoading] = useState(false);
    const [prevNodeId, setPrevNodeId] = useState(null);
    const [blockStatus, setBlockStatus] = useState(null); // null, 'blocked', 'blocking', 'unblocking'

    // Reset enrichment and block status when switching nodes
    if (node && node.id !== prevNodeId) {
        setPrevNodeId(node?.id);
        setEnrichment(null);
        setBlockStatus(null);
    }

    if (!node) {
        return (
            <div className="detail-panel hidden"></div>
        );
    }

    const typeLabel = (type) => {
        const map = { host: 'Host', user: 'User', hash: 'Hash', network_indicator: 'Network Indicator' };
        return map[type] || type;
    };

    const getConnectedNode = (edge) => {
        const otherId = edge.source_id === node.id ? edge.target_id : edge.source_id;
        return allNodes.find((n) => n.id === otherId);
    };

    const getDirection = (edge) => {
        return edge.source_id === node.id ? '-->' : '<--';
    };

    // Get the blockable value (IP/domain from node)
    const getBlockValue = () => {
        if (node.properties?.ip) return { value: node.properties.ip, type: 'ip' };
        if (node.node_type === 'network_indicator') return { value: node.label.split(' ')[0], type: 'ip' };
        if (node.node_type === 'host') return { value: node.label, type: 'domain' };
        return null;
    };

    const handleBlock = async () => {
        const blockable = getBlockValue();
        if (!blockable) return;
        setBlockStatus('blocking');
        try {
            const res = await fetch('/api/block', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    value: blockable.value,
                    type: blockable.type,
                    reason: `Blocked from detail panel: ${node.label}`,
                }),
            });
            const data = await res.json();
            setBlockStatus('blocked');
        } catch (err) {
            setBlockStatus(null);
        }
    };

    const handleUnblock = async () => {
        const blockable = getBlockValue();
        if (!blockable) return;
        setBlockStatus('unblocking');
        try {
            await fetch('/api/unblock', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ value: blockable.value }),
            });
            setBlockStatus(null);
        } catch (err) {
            setBlockStatus('blocked');
        }
    };

    const handleEnrich = async () => {
        setEnrichLoading(true);
        try {
            const res = await fetch('/api/enrich', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    label: node.label,
                    node_type: node.node_type,
                    properties: node.properties,
                }),
            });
            const data = await res.json();
            setEnrichment(data);
        } catch (err) {
            setEnrichment({ error: err.message });
        } finally {
            setEnrichLoading(false);
        }
    };

    const blockable = getBlockValue();

    return (
        <div className="detail-panel">
            {/* Header */}
            <div className="detail-header">
                <h3>Entity Details</h3>
                <button className="detail-close-btn" onClick={onClose}>
                    <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                </button>
            </div>

            {/* Identity */}
            <div className="detail-section">
                <div className="detail-section-title">Identity</div>
                <div className="detail-prop">
                    <span className="detail-prop-key">Label</span>
                    <span className="detail-prop-value">{node.label}</span>
                </div>
                <div className="detail-prop">
                    <span className="detail-prop-key">Type</span>
                    <span className={`entity-type-badge ${node.node_type}`}>
                        {typeLabel(node.node_type)}
                    </span>
                </div>
                <div className="detail-prop">
                    <span className="detail-prop-key">Severity</span>
                    <span className={`severity-badge ${node.severity}`}>{node.severity}</span>
                </div>
                <div className="detail-prop">
                    <span className="detail-prop-key">ID</span>
                    <span className="detail-prop-value" style={{ fontSize: 10 }}>{node.id}</span>
                </div>
            </div>

            {/* Properties */}
            {node.properties && Object.keys(node.properties).length > 0 && (
                <div className="detail-section">
                    <div className="detail-section-title">Properties</div>
                    {Object.entries(node.properties).map(([key, value]) => (
                        <div key={key} className="detail-prop">
                            <span className="detail-prop-key">{key}</span>
                            <span className="detail-prop-value">
                                {Array.isArray(value) ? value.join(', ') : String(value)}
                            </span>
                        </div>
                    ))}
                </div>
            )}

            {/* Tags */}
            {node.tags && node.tags.length > 0 && (
                <div className="detail-section">
                    <div className="detail-section-title">Tags</div>
                    <div className="entity-tags" style={{ flexWrap: 'wrap' }}>
                        {node.tags.map((t) => (
                            <span key={t} className="entity-tag">{t}</span>
                        ))}
                    </div>
                </div>
            )}

            {/* Connections */}
            <div className="detail-section">
                <div className="detail-section-title">
                    Connections ({connectedEdges.length})
                </div>
                {connectedEdges.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>
                        No connections found
                    </div>
                ) : (
                    <ul className="detail-connections">
                        {connectedEdges.map((edge) => {
                            const other = getConnectedNode(edge);
                            return (
                                <li
                                    key={edge.id}
                                    className="detail-connection-item"
                                    onClick={() => other && onSelectNode(other.id)}
                                >
                                    <span className="connection-direction">{getDirection(edge)}</span>
                                    <span className="connection-label">{edge.relationship}</span>
                                    <span className="connection-target">{other?.label || 'Unknown'}</span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {/* BLOCK / UNBLOCK ACTION */}
            {blockable && (
                <div className="detail-section">
                    <div className="detail-section-title">Firewall Control</div>
                    {blockStatus === 'blocked' ? (
                        <div>
                            <div className="block-status-banner blocked">
                                <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: '#ff1744', fill: 'none', strokeWidth: 2 }}>
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                    <path d="M9 9l6 6M15 9l-6 6" />
                                </svg>
                                <span>Blocked: <code>{blockable.value}</code></span>
                            </div>
                            <button
                                className="btn btn-secondary btn-full"
                                onClick={handleUnblock}
                                disabled={blockStatus === 'unblocking'}
                                style={{ marginTop: 6 }}
                            >
                                <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                    <path d="M9 12l2 2 4-4" />
                                </svg>
                                {blockStatus === 'unblocking' ? 'Unblocking...' : 'Unblock Connection'}
                            </button>
                        </div>
                    ) : (
                        <button
                            className="btn btn-block btn-full"
                            onClick={handleBlock}
                            disabled={blockStatus === 'blocking'}
                        >
                            <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                <path d="M9 9l6 6M15 9l-6 6" />
                            </svg>
                            {blockStatus === 'blocking' ? 'Blocking...' : `Block ${blockable.type === 'ip' ? 'IP' : 'Domain'}: ${blockable.value}`}
                        </button>
                    )}
                </div>
            )}

            {/* AI Enrichment */}
            <div className="detail-section">
                <div className="detail-section-title">Threat Intelligence</div>
                {!enrichment && !enrichLoading && (
                    <button className="btn btn-secondary btn-full" onClick={handleEnrich}>
                        <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                            <circle cx="11" cy="11" r="8" />
                            <path d="M21 21l-4.35-4.35" />
                            <path d="M11 8v6M8 11h6" />
                        </svg>
                        Enrich with AI
                    </button>
                )}
                {enrichLoading && (
                    <div className="ai-loading">
                        <div className="ai-spinner"></div>
                        Analyzing entity...
                    </div>
                )}
                {enrichment && !enrichment.error && (
                    <div style={{ fontSize: 12 }}>
                        {enrichment.risk_score !== undefined && (
                            <div className="detail-prop">
                                <span className="detail-prop-key">Risk Score</span>
                                <span style={{
                                    fontSize: 14,
                                    fontWeight: 700,
                                    fontFamily: "'JetBrains Mono', monospace",
                                    color: enrichment.risk_score >= 70 ? 'var(--severity-critical)' :
                                        enrichment.risk_score >= 40 ? 'var(--severity-medium)' :
                                            'var(--severity-low)',
                                }}>
                                    {enrichment.risk_score}/100
                                </span>
                            </div>
                        )}
                        {enrichment.threat_category && (
                            <div className="detail-prop">
                                <span className="detail-prop-key">Category</span>
                                <span className="detail-prop-value">{enrichment.threat_category}</span>
                            </div>
                        )}
                        {enrichment.description && (
                            <div style={{
                                background: 'var(--bg-tertiary)',
                                borderRadius: 'var(--radius-sm)',
                                padding: '8px 10px',
                                margin: '8px 0',
                                color: 'var(--text-secondary)',
                                lineHeight: 1.5,
                                fontSize: 11,
                            }}>
                                {enrichment.description}
                            </div>
                        )}
                        {enrichment.mitre_techniques && enrichment.mitre_techniques.length > 0 && (
                            <div style={{ marginTop: 8 }}>
                                <div className="detail-section-title" style={{ marginBottom: 4 }}>MITRE ATT&CK</div>
                                <div className="entity-tags">
                                    {enrichment.mitre_techniques.map((t, i) => (
                                        <span key={i} className="entity-tag" style={{
                                            background: 'rgba(255,171,64,0.1)',
                                            color: 'var(--color-hash)',
                                            border: '1px solid rgba(255,171,64,0.2)',
                                        }}>{t}</span>
                                    ))}
                                </div>
                            </div>
                        )}
                        {enrichment.recommended_actions && enrichment.recommended_actions.length > 0 && (
                            <div style={{ marginTop: 8 }}>
                                <div className="detail-section-title" style={{ marginBottom: 4 }}>Recommended Actions</div>
                                <ul style={{ listStyle: 'none', padding: 0 }}>
                                    {enrichment.recommended_actions.map((a, i) => (
                                        <li key={i} style={{
                                            fontSize: 11,
                                            color: 'var(--text-secondary)',
                                            padding: '3px 0',
                                            borderBottom: '1px solid var(--border-subtle)',
                                        }}>
                                            {a}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                )}
                {enrichment?.error && (
                    <div style={{ fontSize: 12, color: 'var(--accent-red)', padding: '8px 0' }}>
                        Enrichment failed: {enrichment.error}
                    </div>
                )}
            </div>

            {/* Timestamps */}
            <div className="detail-section">
                <div className="detail-section-title">Metadata</div>
                <div className="detail-prop">
                    <span className="detail-prop-key">Created</span>
                    <span className="detail-prop-value">
                        {new Date(node.created_at).toLocaleString()}
                    </span>
                </div>
                <div className="detail-prop">
                    <span className="detail-prop-key">Updated</span>
                    <span className="detail-prop-value">
                        {new Date(node.updated_at).toLocaleString()}
                    </span>
                </div>
            </div>

            {/* Actions */}
            <div className="detail-section">
                <button
                    className="btn btn-danger btn-full"
                    onClick={() => {
                        if (confirm('Delete this entity and all its connections?')) {
                            onDeleteNode(node.id);
                        }
                    }}
                >
                    <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                    </svg>
                    Delete Entity
                </button>
            </div>
        </div>
    );
}

