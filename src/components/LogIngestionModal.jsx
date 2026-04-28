import React, { useState, useRef } from 'react';

const FORMAT_INFO = {
    sysmon: {
        title: 'Sysmon / Windows Event Log (JSON)',
        description: 'Paste or upload Sysmon JSON events. Supports Event IDs: 1 (Process Create), 3 (Network), 7 (DLL Load), 11 (File Create), 22 (DNS Query).',
        placeholder: `[
  {
    "EventID": 1,
    "Computer": "WS-FINANCE-01",
    "EventData": {
      "User": "CORP\\\\j.doe",
      "Image": "C:\\\\Windows\\\\System32\\\\cmd.exe",
      "CommandLine": "cmd.exe /c whoami",
      "Hashes": "SHA256=abc123...",
      "ParentImage": "C:\\\\Users\\\\j.doe\\\\Downloads\\\\payload.exe"
    }
  },
  {
    "EventID": 3,
    "Computer": "WS-FINANCE-01",
    "EventData": {
      "Image": "C:\\\\Users\\\\j.doe\\\\Downloads\\\\payload.exe",
      "SourceIp": "10.0.2.15",
      "DestinationIp": "185.220.101.34",
      "DestinationPort": "443",
      "Protocol": "tcp"
    }
  }
]`,
    },
    csv: {
        title: 'CSV Log File',
        description: 'Upload or paste CSV with headers. Auto-detects columns: hostname, user, ip, domain, hash, port, process, action.',
        placeholder: `hostname,user,ip,action,port
WS-FINANCE-01,j.doe,185.220.101.34,communicated_with,443
DC-PRIMARY,admin.jsmith,10.0.1.5,logged_into,3389
SRV-WEB-01,unknown_ext,45.33.32.156,attempted_login,22
WS-DEV-03,r.kumar,8.8.8.8,resolved_domain,53`,
    },
    zeek: {
        title: 'Zeek Connection Log',
        description: 'Paste Zeek conn.log data (tab-separated). Lines starting with # are ignored.',
        placeholder: `#ts\tuid\tid.orig_h\tid.orig_p\tid.resp_h\tid.resp_p\tproto\tservice
1646000000.000\tCabc123\t10.0.2.15\t49152\t185.220.101.34\t443\ttcp\tssl
1646000001.000\tCdef456\t10.0.1.5\t52341\t10.0.1.20\t5432\ttcp\tpostgresql
1646000002.000\tCghi789\t45.33.32.156\t12345\t10.0.3.10\t80\ttcp\thttp`,
    },
    json: {
        title: 'Generic JSON Events',
        description: 'Paste any JSON array of event objects. The system will auto-detect fields like hostname, user, ip, Computer, DestinationIp, etc.',
        placeholder: `[
  {
    "hostname": "WS-FINANCE-01",
    "user": "j.doe",
    "src_ip": "10.0.2.15",
    "dst_ip": "185.220.101.34",
    "event": "outbound_connection"
  },
  {
    "hostname": "DC-PRIMARY",
    "user": "admin.jsmith",
    "event": "privilege_escalation"
  }
]`,
    },
};

export default function LogIngestionModal({ onClose, onIngested }) {
    const [format, setFormat] = useState('sysmon');
    const [inputText, setInputText] = useState('');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const fileInputRef = useRef(null);

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            setInputText(evt.target.result);
            setError('');
            setResult(null);
        };
        reader.readAsText(file);
    };

    const handleLoadSample = () => {
        setInputText(FORMAT_INFO[format].placeholder);
        setError('');
        setResult(null);
    };

    const handleIngest = async () => {
        if (!inputText.trim()) {
            setError('Please provide log data to ingest.');
            return;
        }

        setLoading(true);
        setError('');
        setResult(null);

        try {
            let body = {};

            if (format === 'csv' || format === 'zeek') {
                body = { format, rawText: inputText };
            } else {
                // Try to parse as JSON
                let parsed;
                try {
                    parsed = JSON.parse(inputText);
                } catch {
                    setError('Invalid JSON. Please check the format and try again.');
                    setLoading(false);
                    return;
                }
                body = { format, data: parsed };
            }

            const res = await fetch('/api/ingest', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });

            const data = await res.json();

            if (!res.ok) {
                setError(data.error || 'Ingestion failed.');
            } else {
                setResult(data);
                if (onIngested) onIngested();
            }
        } catch (err) {
            setError('Ingestion failed: ' + err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleClearGraph = async () => {
        if (!confirm('This will delete ALL nodes, edges, and hypotheses. Are you sure?')) return;
        try {
            await fetch('/api/clear', { method: 'DELETE' });
            if (onIngested) onIngested();
            setResult({ cleared: true });
        } catch (err) {
            setError('Clear failed: ' + err.message);
        }
    };

    const info = FORMAT_INFO[format];

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal" style={{ width: 640, maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                    <span className="modal-title">Ingest Log Data</span>
                    <button className="detail-close-btn" onClick={onClose}>
                        <svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                </div>

                <div className="modal-body">
                    {/* Format selector */}
                    <div className="form-group">
                        <label className="form-label">Log Format</label>
                        <div style={{ display: 'flex', gap: 6 }}>
                            {Object.keys(FORMAT_INFO).map((f) => (
                                <button
                                    key={f}
                                    className={`btn ${format === f ? 'btn-primary' : 'btn-secondary'} btn-small`}
                                    onClick={() => { setFormat(f); setInputText(''); setResult(null); setError(''); }}
                                >
                                    {f.toUpperCase()}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Info */}
                    <div style={{
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '10px 14px',
                        marginBottom: 16,
                        fontSize: 12,
                        color: 'var(--text-secondary)',
                    }}>
                        <strong style={{ color: 'var(--text-primary)' }}>{info.title}</strong>
                        <br />
                        {info.description}
                    </div>

                    {/* File upload + sample button */}
                    <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                        <input
                            type="file"
                            ref={fileInputRef}
                            style={{ display: 'none' }}
                            accept=".json,.csv,.log,.txt"
                            onChange={handleFileUpload}
                        />
                        <button
                            className="btn btn-secondary btn-small"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                            </svg>
                            Upload File
                        </button>
                        <button className="btn btn-secondary btn-small" onClick={handleLoadSample}>
                            Load Sample Data
                        </button>
                        <div style={{ flex: 1 }}></div>
                        <button className="btn btn-danger btn-small" onClick={handleClearGraph}>
                            Clear All Graph Data
                        </button>
                    </div>

                    {/* Text input */}
                    <div className="form-group">
                        <label className="form-label">Log Data ({inputText.split('\n').length} lines)</label>
                        <textarea
                            className="form-textarea"
                            style={{ minHeight: 220, fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}
                            placeholder={info.placeholder}
                            value={inputText}
                            onChange={(e) => { setInputText(e.target.value); setError(''); setResult(null); }}
                        />
                    </div>

                    {/* Error */}
                    {error && (
                        <div style={{
                            background: 'rgba(255,82,82,0.1)',
                            border: '1px solid rgba(255,82,82,0.2)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '10px 14px',
                            fontSize: 12,
                            color: 'var(--accent-red)',
                            marginBottom: 12,
                        }}>
                            {error}
                        </div>
                    )}

                    {/* Result */}
                    {result && !result.cleared && (
                        <div style={{
                            background: 'rgba(105,240,174,0.08)',
                            border: '1px solid rgba(105,240,174,0.2)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '14px',
                            fontSize: 12,
                            color: 'var(--accent-green)',
                            marginBottom: 12,
                        }}>
                            <strong>Ingestion Complete</strong>
                            <div style={{ marginTop: 6, color: 'var(--text-secondary)' }}>
                                Events parsed: {result.parsed} | Nodes created: {result.nodes_created} | Edges created: {result.edges_created}
                            </div>
                        </div>
                    )}

                    {result && result.cleared && (
                        <div style={{
                            background: 'rgba(64,196,255,0.08)',
                            border: '1px solid rgba(64,196,255,0.2)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '14px',
                            fontSize: 12,
                            color: 'var(--severity-info)',
                        }}>
                            All graph data has been cleared. You can now ingest fresh data.
                        </div>
                    )}
                </div>

                <div className="modal-footer">
                    <button className="btn btn-secondary" onClick={onClose}>Close</button>
                    <button
                        className="btn btn-primary"
                        onClick={handleIngest}
                        disabled={loading || !inputText.trim()}
                    >
                        {loading ? (
                            <>
                                <div className="ai-spinner" style={{ width: 14, height: 14 }}></div>
                                Ingesting...
                            </>
                        ) : (
                            <>
                                <svg viewBox="0 0 24 24" style={{ width: 14, height: 14, stroke: 'currentColor', fill: 'none', strokeWidth: 2 }}>
                                    <polyline points="16 16 12 12 8 16" />
                                    <line x1="12" y1="12" x2="12" y2="21" />
                                    <path d="M20.39 18.39A5 5 0 0018 9h-1.26A8 8 0 103 16.3" />
                                </svg>
                                Ingest and Build Graph
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
