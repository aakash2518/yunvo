import React, { useState } from 'react';

const RELATIONSHIP_TYPES = [
    'logged_into',
    'found_on',
    'executed_on',
    'communicated_with',
    'resolved_domain',
    'scanned',
    'attempted_login',
    'accessed',
    'opened_port',
    'downloaded',
    'uploaded',
    'lateral_movement',
    'exfiltrated_to',
    'command_and_control',
    'phished_by',
    'exploited',
    'custom',
];

export default function AddEdgeModal({ nodes, onAdd, onClose }) {
    const [sourceId, setSourceId] = useState('');
    const [targetId, setTargetId] = useState('');
    const [relationship, setRelationship] = useState('logged_into');
    const [customRelationship, setCustomRelationship] = useState('');
    const [confidence, setConfidence] = useState(0.8);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!sourceId || !targetId || sourceId === targetId) return;

        const rel = relationship === 'custom' ? customRelationship.trim() : relationship;
        if (!rel) return;

        onAdd({
            source_id: sourceId,
            target_id: targetId,
            relationship: rel,
            confidence: parseFloat(confidence),
            properties: {},
        });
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
                    <span className="modal-title">Add Connection</span>
                    <button className="detail-close-btn" onClick={onClose}>
                        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body">
                        <div className="form-group">
                            <label className="form-label">Source Entity</label>
                            <select
                                className="form-select"
                                value={sourceId}
                                onChange={(e) => setSourceId(e.target.value)}
                            >
                                <option value="">Select source...</option>
                                {nodes.map((n) => (
                                    <option key={n.id} value={n.id}>
                                        [{n.node_type.toUpperCase()}] {n.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div style={{ textAlign: 'center', padding: '4px 0', color: 'var(--text-muted)', fontSize: 18 }}>
                            |
                            <br />
                            v
                        </div>

                        <div className="form-group">
                            <label className="form-label">Target Entity</label>
                            <select
                                className="form-select"
                                value={targetId}
                                onChange={(e) => setTargetId(e.target.value)}
                            >
                                <option value="">Select target...</option>
                                {nodes.map((n) => (
                                    <option key={n.id} value={n.id}>
                                        [{n.node_type.toUpperCase()}] {n.label}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="form-group">
                            <label className="form-label">Relationship Type</label>
                            <select
                                className="form-select"
                                value={relationship}
                                onChange={(e) => setRelationship(e.target.value)}
                            >
                                {RELATIONSHIP_TYPES.map((r) => (
                                    <option key={r} value={r}>
                                        {r.replace(/_/g, ' ')}
                                    </option>
                                ))}
                            </select>
                        </div>

                        {relationship === 'custom' && (
                            <div className="form-group">
                                <label className="form-label">Custom Relationship</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    placeholder="e.g. pivoted_to"
                                    value={customRelationship}
                                    onChange={(e) => setCustomRelationship(e.target.value)}
                                />
                            </div>
                        )}

                        <div className="form-group">
                            <label className="form-label">Confidence ({(confidence * 100).toFixed(0)}%)</label>
                            <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={confidence}
                                onChange={(e) => setConfidence(e.target.value)}
                                style={{ width: '100%', accentColor: 'var(--accent-blue)' }}
                            />
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-muted)' }}>
                                <span>Low</span><span>High</span>
                            </div>
                        </div>

                        {sourceId && targetId && sourceId === targetId && (
                            <div style={{ fontSize: 12, color: 'var(--accent-red)', padding: '8px 0' }}>
                                Source and target cannot be the same entity.
                            </div>
                        )}
                    </div>

                    <div className="modal-footer">
                        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={!sourceId || !targetId || sourceId === targetId}
                        >
                            Add Connection
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
