import React from 'react';

export default function Sidebar({
    nodes,
    hypotheses,
    searchQuery,
    setSearchQuery,
    activeFilters,
    toggleFilter,
    selectedNodeId,
    setSelectedNodeId,
    activeHypothesisId,
    setActiveHypothesisId,
    sidebarTab,
    setSidebarTab,
    onAddHypothesis,
    onDeleteHypothesis,
    aiAnalysis,
    aiLoading,
    isOpen,
    onClose,
}) {
    const typeLabel = (type) => {
        const map = { host: 'Host', user: 'User', hash: 'Hash', network_indicator: 'Indicator' };
        return map[type] || type;
    };

    return (
        <div className={`sidebar ${isOpen ? 'mobile-open' : ''}`}>
            {/* Mobile Header (Close Button) */}
            <div className="sidebar-mobile-header mobile-only" style={{ padding: '10px 16px', borderBottom: '1px solid var(--border-subtle)', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>Menu</span>
                <button className="mobile-menu-btn" onClick={onClose} style={{ marginRight: 0 }}>
                    <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" /></svg>
                </button>
            </div>

            {/* Search */}
            <div className="sidebar-search">
                <div className="search-input-wrapper">
                    <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
                    <input
                        type="text"
                        className="search-input"
                        placeholder="Search entities..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
            </div>

            {/* Filter pills */}
            <div className="filter-bar">
                {['host', 'user', 'hash', 'network_indicator'].map((type) => (
                    <button
                        key={type}
                        className={`filter-pill ${type.split('_')[0]} ${!activeFilters.includes(type) ? 'inactive' : ''}`}
                        onClick={() => toggleFilter(type)}
                    >
                        <span className="filter-dot"></span>
                        {typeLabel(type)}
                    </button>
                ))}
            </div>

            {/* Tabs */}
            <div className="sidebar-tabs">
                <button
                    className={`sidebar-tab ${sidebarTab === 'entities' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('entities')}
                >
                    Entities ({nodes.length})
                </button>
                <button
                    className={`sidebar-tab ${sidebarTab === 'hypotheses' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('hypotheses')}
                >
                    Hypotheses ({hypotheses.length})
                </button>
                <button
                    className={`sidebar-tab ${sidebarTab === 'analysis' ? 'active' : ''}`}
                    onClick={() => setSidebarTab('analysis')}
                >
                    AI
                </button>
            </div>

            {/* Content area */}
            <div className="entity-list">
                {sidebarTab === 'entities' && (
                    <>
                        {nodes.length === 0 ? (
                            <div className="empty-state">
                                <svg className="empty-state-icon" viewBox="0 0 24 24">
                                    <circle cx="12" cy="12" r="10" />
                                    <path d="M8 15h8M9 9h.01M15 9h.01" />
                                </svg>
                                <div className="empty-state-title">No entities found</div>
                                <div className="empty-state-desc">Try adjusting your search or filters</div>
                            </div>
                        ) : (
                            nodes.map((node) => (
                                <div
                                    key={node.id}
                                    className={`entity-card ${selectedNodeId === node.id ? 'selected' : ''}`}
                                    onClick={() => setSelectedNodeId(node.id)}
                                >
                                    <div className="entity-card-header">
                                        <span className={`entity-type-badge ${node.node_type}`}>
                                            {typeLabel(node.node_type)}
                                        </span>
                                        <span className="entity-label">{node.label}</span>
                                        <span className={`severity-badge ${node.severity}`}>{node.severity}</span>
                                    </div>
                                    {node.tags && node.tags.length > 0 && (
                                        <div className="entity-tags">
                                            {node.tags.slice(0, 4).map((t) => (
                                                <span key={t} className="entity-tag">{t}</span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))
                        )}
                    </>
                )}

                {sidebarTab === 'hypotheses' && (
                    <>
                        <div style={{ padding: '8px 4px' }}>
                            <button className="btn btn-primary btn-full" onClick={onAddHypothesis}>
                                <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                                    <path d="M12 5v14M5 12h14" />
                                </svg>
                                New Hypothesis
                            </button>
                        </div>
                        {hypotheses.length === 0 ? (
                            <div className="empty-state">
                                <svg className="empty-state-icon" viewBox="0 0 24 24">
                                    <path d="M12 2a7 7 0 017 7c0 2.38-1.19 4.47-3 5.74V17a2 2 0 01-2 2h-4a2 2 0 01-2-2v-2.26C6.19 13.47 5 11.38 5 9a7 7 0 017-7z" />
                                    <path d="M9 21h6" />
                                </svg>
                                <div className="empty-state-title">No hypotheses yet</div>
                                <div className="empty-state-desc">Create a hypothesis to start hunting</div>
                            </div>
                        ) : (
                            hypotheses.map((h) => (
                                <div
                                    key={h.id}
                                    className={`hypothesis-card ${activeHypothesisId === h.id ? 'active' : ''}`}
                                    onClick={() => setActiveHypothesisId(activeHypothesisId === h.id ? null : h.id)}
                                >
                                    <div className="hypothesis-title">{h.title}</div>
                                    <div className="hypothesis-desc">{h.description}</div>
                                    <div className="hypothesis-meta">
                                        <span className={`hypothesis-status ${h.status}`}>{h.status}</span>
                                        <span className="hypothesis-nodes-count">
                                            {h.linked_node_ids?.length || 0} linked nodes
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', gap: 4, marginTop: 8 }}>
                                        {['open', 'investigating', 'confirmed', 'rejected'].map((s) => (
                                            <button
                                                key={s}
                                                className="btn btn-secondary btn-small"
                                                style={{ fontSize: 9, padding: '2px 6px', opacity: h.status === s ? 1 : 0.5 }}
                                                onClick={(e) => { e.stopPropagation(); onUpdateHypothesisStatus(h.id, s); }}
                                            >
                                                {s}
                                            </button>
                                        ))}
                                        <button
                                            className="btn btn-danger btn-small"
                                            style={{ fontSize: 9, padding: '2px 6px', marginLeft: 'auto' }}
                                            onClick={(e) => { e.stopPropagation(); onDeleteHypothesis(h.id); }}
                                        >
                                            Delete
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </>
                )}

                {sidebarTab === 'analysis' && (
                    <div className="ai-panel">
                        {aiLoading ? (
                            <div className="ai-loading">
                                <div className="ai-spinner"></div>
                                Analyzing threat graph...
                            </div>
                        ) : aiAnalysis ? (
                            <div className="ai-result">{aiAnalysis}</div>
                        ) : (
                            <div className="empty-state">
                                <svg className="empty-state-icon" viewBox="0 0 24 24">
                                    <path d="M12 2a10 10 0 100 20 10 10 0 000-20zm0 4v4l3 3" />
                                </svg>
                                <div className="empty-state-title">No analysis yet</div>
                                <div className="empty-state-desc">Click "AI Analysis" in the header to generate insights</div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
