import React, { useState } from 'react';

const ENTITY_TYPES = [
    { value: 'host', label: 'Host', fields: ['ip', 'os', 'role', 'domain', 'department'] },
    { value: 'user', label: 'User', fields: ['full_name', 'role', 'department', 'last_logon'] },
    { value: 'hash', label: 'Hash', fields: ['type', 'file_name', 'detection', 'first_seen'] },
    { value: 'network_indicator', label: 'Network Indicator', fields: ['type', 'geo', 'category', 'threat_feed'] },
];

const SEVERITY_OPTIONS = ['critical', 'high', 'medium', 'low', 'info', 'unknown'];

export default function AddEntityModal({ onAdd, onClose }) {
    const [nodeType, setNodeType] = useState('host');
    const [label, setLabel] = useState('');
    const [severity, setSeverity] = useState('medium');
    const [tagsInput, setTagsInput] = useState('');
    const [properties, setProperties] = useState({});

    const currentType = ENTITY_TYPES.find((t) => t.value === nodeType);

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!label.trim()) return;

        const tags = tagsInput
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);

        const cleanProps = {};
        Object.entries(properties).forEach(([k, v]) => {
            if (v && v.trim()) cleanProps[k] = v.trim();
        });

        onAdd({
            node_type: nodeType,
            label: label.trim(),
            severity,
            tags,
            properties: cleanProps,
        });
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <span className="modal-title">Add Entity</span>
                    <button className="detail-close-btn" onClick={onClose}>
                        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body">
                        <div className="form-group">
                            <label className="form-label">Entity Type</label>
                            <select
                                className="form-select"
                                value={nodeType}
                                onChange={(e) => {
                                    setNodeType(e.target.value);
                                    setProperties({});
                                }}
                            >
                                {ENTITY_TYPES.map((t) => (
                                    <option key={t.value} value={t.value}>{t.label}</option>
                                ))}
                            </select>
                        </div>

                        <div className="form-group">
                            <label className="form-label">Label / Identifier</label>
                            <input
                                type="text"
                                className="form-input"
                                placeholder={
                                    nodeType === 'host' ? 'e.g. SRV-WEB-02' :
                                        nodeType === 'user' ? 'e.g. admin.jdoe' :
                                            nodeType === 'hash' ? 'e.g. a1b2c3d4e5f6...' :
                                                'e.g. 192.168.1.100'
                                }
                                value={label}
                                onChange={(e) => setLabel(e.target.value)}
                                autoFocus
                            />
                        </div>

                        <div className="form-group">
                            <label className="form-label">Severity</label>
                            <select
                                className="form-select"
                                value={severity}
                                onChange={(e) => setSeverity(e.target.value)}
                            >
                                {SEVERITY_OPTIONS.map((s) => (
                                    <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                                ))}
                            </select>
                        </div>

                        <div className="form-group">
                            <label className="form-label">Tags (comma separated)</label>
                            <input
                                type="text"
                                className="form-input"
                                placeholder="e.g. malware, suspicious, tier-0"
                                value={tagsInput}
                                onChange={(e) => setTagsInput(e.target.value)}
                            />
                        </div>

                        {/* Dynamic property fields */}
                        {currentType?.fields.map((field) => (
                            <div key={field} className="form-group">
                                <label className="form-label">{field.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</label>
                                <input
                                    type="text"
                                    className="form-input"
                                    placeholder={`Enter ${field.replace(/_/g, ' ')}`}
                                    value={properties[field] || ''}
                                    onChange={(e) =>
                                        setProperties((prev) => ({ ...prev, [field]: e.target.value }))
                                    }
                                />
                            </div>
                        ))}
                    </div>

                    <div className="modal-footer">
                        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={!label.trim()}>
                            Add Entity
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
