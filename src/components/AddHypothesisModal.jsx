import React, { useState } from 'react';

export default function AddHypothesisModal({ nodes, onAdd, onClose }) {
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [linkedNodeIds, setLinkedNodeIds] = useState([]);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!title.trim()) return;

        onAdd({
            title: title.trim(),
            description: description.trim(),
            status: 'open',
            linked_node_ids: linkedNodeIds,
        });
    };

    const toggleNode = (id) => {
        setLinkedNodeIds((prev) =>
            prev.includes(id) ? prev.filter((n) => n !== id) : [...prev, id]
        );
    };

    const typeColor = (type) => {
        const map = {
            host: 'var(--color-host)',
            user: 'var(--color-user)',
            hash: 'var(--color-hash)',
            network_indicator: 'var(--color-indicator)',
        };
        return map[type] || 'var(--text-secondary)';
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <span className="modal-title">New Hunting Hypothesis</span>
                    <button className="detail-close-btn" onClick={onClose}>
                        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body">
                        <div className="form-group">
                            <label className="form-label">Hypothesis Title</label>
                            <input
                                type="text"
                                className="form-input"
                                placeholder="e.g. Lateral movement via compromised service account"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                autoFocus
                            />
                        </div>

                        <div className="form-group">
                            <label className="form-label">Description</label>
                            <textarea
                                className="form-textarea"
                                placeholder="Describe the threat hypothesis, expected indicators, and investigation approach..."
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                rows={4}
                            />
                        </div>

                        <div className="form-group">
                            <label className="form-label">
                                Linked Entities ({linkedNodeIds.length} selected)
                            </label>
                            <div style={{
                                maxHeight: 200,
                                overflow: 'auto',
                                border: '1px solid var(--border-subtle)',
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--bg-tertiary)',
                            }}>
                                {nodes.map((node) => (
                                    <label
                                        key={node.id}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 8,
                                            padding: '8px 12px',
                                            cursor: 'pointer',
                                            borderBottom: '1px solid var(--border-subtle)',
                                            background: linkedNodeIds.includes(node.id)
                                                ? 'var(--accent-blue-dim)'
                                                : 'transparent',
                                            transition: 'background 150ms ease',
                                        }}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={linkedNodeIds.includes(node.id)}
                                            onChange={() => toggleNode(node.id)}
                                            style={{ accentColor: 'var(--accent-blue)' }}
                                        />
                                        <span
                                            style={{
                                                width: 8,
                                                height: 8,
                                                borderRadius: '50%',
                                                background: typeColor(node.node_type),
                                                flexShrink: 0,
                                            }}
                                        />
                                        <span style={{
                                            fontSize: 12,
                                            fontFamily: "'JetBrains Mono', monospace",
                                            color: 'var(--text-primary)',
                                            flex: 1,
                                        }}>
                                            {node.label}
                                        </span>
                                        <span className={`entity-type-badge ${node.node_type}`} style={{ fontSize: 8 }}>
                                            {node.node_type.replace('_', ' ')}
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="modal-footer">
                        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={!title.trim()}>
                            Create Hypothesis
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
