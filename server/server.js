import express from 'express';
import cors from 'cors';
import { createClient } from '@supabase/supabase-js';
import { execSync, spawn } from 'child_process';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// No background admin service needed — each block command self-elevates

const app = express();
const PORT = 3001;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

app.use(cors());
app.use(express.json({ limit: '50mb' }));

import dotenv from 'dotenv';
dotenv.config({ path: '../.env' }); // Adjust path if needed

const supabase = createClient(
    process.env.VITE_SUPABASE_URL || 'https://oekrmuuyequzylsrxpxi.supabase.co',
    process.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9la3JtdXV5ZXF1enlsc3J4cHhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE2MDk5OTIsImV4cCI6MjA4NzE4NTk5Mn0.RkWQb0rdL6VFxhEs8kifikr_jljIZA8XQmrcQa3a4qM'
);

// NODES
app.get('/api/nodes', async (req, res) => {
    const { data, error } = await supabase
        .from('threat_nodes')
        .select('*')
        .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

// Upsert: find existing node by label+type or create new
app.post('/api/nodes', async (req, res) => {
    const { node_type, label, properties, severity, tags } = req.body;

    // Check if node already exists
    const { data: existing } = await supabase
        .from('threat_nodes')
        .select('*')
        .eq('label', label)
        .eq('node_type', node_type)
        .limit(1);

    if (existing && existing.length > 0) {
        return res.json(existing[0]);
    }

    const { data, error } = await supabase
        .from('threat_nodes')
        .insert({ node_type, label, properties, severity, tags })
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

// Live collector status
let collectorStatus = { active: false, lastRun: null, nodesCreated: 0, edgesCreated: 0 };
app.get('/api/status', (req, res) => {
    res.json(collectorStatus);
});
app.post('/api/status', (req, res) => {
    collectorStatus = { ...collectorStatus, ...req.body };
    res.json(collectorStatus);
});

// BATCH upsert — single API call for the collector (nodes + edges)
app.post('/api/batch', async (req, res) => {
    const { nodes: batchNodes = [], edges: batchEdges = [] } = req.body;
    const nodeMap = {}; // label:type -> id
    let nodesCreated = 0, nodesSkipped = 0, edgesCreated = 0;

    try {
        // Upsert all nodes
        for (const n of batchNodes) {
            const key = `${n.node_type}:${n.label}`;
            const { data: existing } = await supabase
                .from('threat_nodes')
                .select('id')
                .eq('label', n.label)
                .eq('node_type', n.node_type)
                .limit(1);

            if (existing && existing.length > 0) {
                nodeMap[key] = existing[0].id;
                nodesSkipped++;
            } else {
                const { data: created, error } = await supabase
                    .from('threat_nodes')
                    .insert({ node_type: n.node_type, label: n.label, properties: n.properties || {}, severity: n.severity || 'info', tags: n.tags || [] })
                    .select('id')
                    .single();
                if (!error && created) {
                    nodeMap[key] = created.id;
                    nodesCreated++;
                }
            }
        }

        // Create edges using resolved node IDs
        for (const e of batchEdges) {
            const srcId = nodeMap[e.source_key];
            const tgtId = nodeMap[e.target_key];
            if (!srcId || !tgtId) continue;

            // Check if edge already exists
            const { data: existingEdge } = await supabase
                .from('threat_edges')
                .select('id')
                .eq('source_id', srcId)
                .eq('target_id', tgtId)
                .eq('relationship', e.relationship)
                .limit(1);

            if (existingEdge && existingEdge.length > 0) continue;

            const { error } = await supabase
                .from('threat_edges')
                .insert({ source_id: srcId, target_id: tgtId, relationship: e.relationship, properties: e.properties || {}, confidence: e.confidence || 0.7 });
            if (!error) edgesCreated++;
        }

        res.json({ success: true, nodes_created: nodesCreated, nodes_skipped: nodesSkipped, edges_created: edgesCreated });
    } catch (err) {
        console.error('Batch error:', err);
        res.status(500).json({ error: err.message });
    }
});


app.put('/api/nodes/:id', async (req, res) => {
    const { id } = req.params;
    const updates = req.body;
    updates.updated_at = new Date().toISOString();
    const { data, error } = await supabase
        .from('threat_nodes')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.delete('/api/nodes/:id', async (req, res) => {
    const { id } = req.params;
    const { error } = await supabase
        .from('threat_nodes')
        .delete()
        .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
});

// EDGES
app.get('/api/edges', async (req, res) => {
    const { data, error } = await supabase
        .from('threat_edges')
        .select('*')
        .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.post('/api/edges', async (req, res) => {
    const { source_id, target_id, relationship, properties, confidence } = req.body;
    const { data, error } = await supabase
        .from('threat_edges')
        .insert({ source_id, target_id, relationship, properties, confidence })
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.delete('/api/edges/:id', async (req, res) => {
    const { id } = req.params;
    const { error } = await supabase
        .from('threat_edges')
        .delete()
        .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
});

// HYPOTHESES
app.get('/api/hypotheses', async (req, res) => {
    const { data, error } = await supabase
        .from('threat_hypotheses')
        .select('*')
        .order('created_at', { ascending: false });
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.post('/api/hypotheses', async (req, res) => {
    const { title, description, status, linked_node_ids } = req.body;
    const { data, error } = await supabase
        .from('threat_hypotheses')
        .insert({ title, description, status, linked_node_ids })
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.put('/api/hypotheses/:id', async (req, res) => {
    const { id } = req.params;
    const updates = req.body;
    updates.updated_at = new Date().toISOString();
    const { data, error } = await supabase
        .from('threat_hypotheses')
        .update(updates)
        .eq('id', id)
        .select()
        .single();
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

app.delete('/api/hypotheses/:id', async (req, res) => {
    const { id } = req.params;
    const { error } = await supabase
        .from('threat_hypotheses')
        .delete()
        .eq('id', id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ success: true });
});

// SEARCH
app.get('/api/search', async (req, res) => {
    const { q } = req.query;
    if (!q) return res.json([]);
    const { data, error } = await supabase
        .from('threat_nodes')
        .select('*')
        .or(`label.ilike.%${q}%,node_type.ilike.%${q}%`)
        .limit(20);
    if (error) return res.status(500).json({ error: error.message });
    res.json(data);
});

// AI ANALYSIS (Groq)
app.post('/api/analyze', async (req, res) => {
    const { context } = req.body;
    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.GROQ_API_KEY || 'gsk_your_groq_api_key_here'}`,
            },
            body: JSON.stringify({
                model: 'llama-3.3-70b-versatile',
                messages: [
                    {
                        role: 'system',
                        content: 'You are a cybersecurity threat analyst. Analyze the given threat hunting graph data and provide actionable insights. Be concise and technical. Format your response with clear sections: SUMMARY, KEY FINDINGS, RECOMMENDED ACTIONS, and RISK ASSESSMENT. Do not use emojis.',
                    },
                    {
                        role: 'user',
                        content: context,
                    },
                ],
                temperature: 0.3,
                max_tokens: 1024,
            }),
        });
        const data = await response.json();
        res.json({ analysis: data.choices?.[0]?.message?.content || 'Analysis unavailable.' });
    } catch (err) {
        res.status(500).json({ error: 'AI analysis failed: ' + err.message });
    }
});

// ============================================================
// LOG INGESTION - Parse real logs and auto-build graph
// ============================================================

// Helper: find or create a node by label+type, return its id
async function findOrCreateNode(nodeType, label, properties = {}, severity = 'unknown', tags = []) {
    // Check if node already exists
    const { data: existing } = await supabase
        .from('threat_nodes')
        .select('id')
        .eq('label', label)
        .eq('node_type', nodeType)
        .limit(1);

    if (existing && existing.length > 0) return existing[0].id;

    const { data: created, error } = await supabase
        .from('threat_nodes')
        .insert({ node_type: nodeType, label, properties, severity, tags })
        .select('id')
        .single();

    if (error) throw new Error(`Failed to create node: ${error.message}`);
    return created.id;
}

// Helper: create edge if it doesn't exist
async function findOrCreateEdge(sourceId, targetId, relationship, properties = {}, confidence = 0.7) {
    const { data: existing } = await supabase
        .from('threat_edges')
        .select('id')
        .eq('source_id', sourceId)
        .eq('target_id', targetId)
        .eq('relationship', relationship)
        .limit(1);

    if (existing && existing.length > 0) return existing[0].id;

    const { data: created, error } = await supabase
        .from('threat_edges')
        .insert({ source_id: sourceId, target_id: targetId, relationship, properties, confidence })
        .select('id')
        .single();

    if (error) throw new Error(`Failed to create edge: ${error.message}`);
    return created.id;
}

// Determine severity from event data
function inferSeverity(eventData) {
    const suspicious = ['mimikatz', 'cobalt', 'beacon', 'powershell -enc', 'invoke-', 'iex',
        'credential', 'dump', 'lateral', 'psexec', 'wmic', 'net user', 'whoami',
        'certutil', 'bitsadmin', 'mshta', 'regsvr32', 'rundll32'];
    const str = JSON.stringify(eventData).toLowerCase();
    for (const term of suspicious) {
        if (str.includes(term)) return 'critical';
    }
    return 'medium';
}

// Parse Sysmon JSON events
function parseSysmonEvents(events) {
    const results = [];
    for (const evt of events) {
        const eventId = evt.EventID || evt.event_id || evt.System?.EventID;
        const eventData = evt.EventData || evt.event_data || evt;

        // Event ID 1: Process Creation
        if (eventId == 1 || eventId == '1') {
            const user = eventData.User || eventData.user || '';
            const hostname = eventData.Computer || evt.Computer || evt.computer || '';
            const image = eventData.Image || eventData.image || '';
            const cmdLine = eventData.CommandLine || eventData.command_line || '';
            const parentImage = eventData.ParentImage || eventData.parent_image || '';
            const hash = eventData.Hashes || eventData.hashes || '';

            results.push({
                type: 'process_creation',
                user, hostname, image, cmdLine, parentImage, hash,
                raw: evt
            });
        }
        // Event ID 3: Network Connection
        else if (eventId == 3 || eventId == '3') {
            const hostname = eventData.Computer || evt.Computer || '';
            const image = eventData.Image || eventData.image || '';
            const destIp = eventData.DestinationIp || eventData.destination_ip || '';
            const destPort = eventData.DestinationPort || eventData.destination_port || '';
            const srcIp = eventData.SourceIp || eventData.source_ip || '';
            const protocol = eventData.Protocol || eventData.protocol || '';
            const user = eventData.User || eventData.user || '';

            results.push({
                type: 'network_connection',
                hostname, image, destIp, destPort, srcIp, protocol, user,
                raw: evt
            });
        }
        // Event ID 7: Image Loaded (DLL)
        else if (eventId == 7 || eventId == '7') {
            const hostname = eventData.Computer || evt.Computer || '';
            const image = eventData.Image || eventData.image || '';
            const loaded = eventData.ImageLoaded || eventData.image_loaded || '';
            const hash = eventData.Hashes || eventData.hashes || '';

            results.push({
                type: 'image_loaded',
                hostname, image, loaded, hash,
                raw: evt
            });
        }
        // Event ID 11: File Create
        else if (eventId == 11 || eventId == '11') {
            const hostname = eventData.Computer || evt.Computer || '';
            const image = eventData.Image || eventData.image || '';
            const targetFile = eventData.TargetFilename || eventData.target_filename || '';
            const user = eventData.User || eventData.user || '';

            results.push({
                type: 'file_create',
                hostname, image, targetFile, user,
                raw: evt
            });
        }
        // Event ID 22: DNS Query
        else if (eventId == 22 || eventId == '22') {
            const hostname = eventData.Computer || evt.Computer || '';
            const queryName = eventData.QueryName || eventData.query_name || '';
            const queryResults = eventData.QueryResults || eventData.query_results || '';
            const image = eventData.Image || eventData.image || '';

            results.push({
                type: 'dns_query',
                hostname, queryName, queryResults, image,
                raw: evt
            });
        }
        // Generic: try to extract what we can
        else {
            const hostname = eventData.Computer || evt.Computer || evt.hostname || evt.host || '';
            const user = eventData.User || evt.User || evt.user || '';
            const ip = eventData.DestinationIp || eventData.SourceIp || evt.ip || evt.src_ip || evt.dst_ip || '';

            if (hostname || user || ip) {
                results.push({
                    type: 'generic',
                    hostname, user, ip,
                    eventId: eventId || 'unknown',
                    raw: evt
                });
            }
        }
    }
    return results;
}

// Parse CSV text into array of objects
function parseCsv(text) {
    const lines = text.trim().split('\n');
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
        const values = lines[i].split(',').map(v => v.trim().replace(/^"|"$/g, ''));
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = values[idx] || ''; });
        rows.push(obj);
    }
    return rows;
}

// Main ingestion endpoint
app.post('/api/ingest', async (req, res) => {
    const { format, data, rawText } = req.body;

    try {
        let parsedEvents = [];
        let records = [];

        // Step 1: Parse input into structured records
        if (format === 'sysmon' || format === 'json') {
            records = Array.isArray(data) ? data : [data];
            parsedEvents = parseSysmonEvents(records);
        } else if (format === 'csv') {
            const rows = parseCsv(rawText || '');
            // Try to map CSV columns to event-like structure
            records = rows;
            for (const row of rows) {
                parsedEvents.push({
                    type: 'csv_row',
                    hostname: row.hostname || row.host || row.computer || row.Computer || row.src_host || '',
                    user: row.user || row.User || row.username || row.account || row.Account || '',
                    ip: row.ip || row.src_ip || row.dst_ip || row.SourceIP || row.DestinationIP || row.source_ip || row.dest_ip || '',
                    domain: row.domain || row.Domain || row.query || row.dns_query || '',
                    hash: row.hash || row.Hash || row.md5 || row.sha256 || row.SHA256 || '',
                    port: row.port || row.dst_port || row.DestinationPort || '',
                    process: row.process || row.Process || row.image || row.Image || '',
                    action: row.action || row.Action || row.event || row.EventType || '',
                    raw: row
                });
            }
        } else if (format === 'zeek') {
            // Zeek conn.log or dns.log format (tab-separated)
            const rows = (rawText || '').trim().split('\n')
                .filter(l => !l.startsWith('#'));
            for (const row of rows) {
                const fields = row.split('\t');
                if (fields.length >= 8) {
                    // conn.log: ts, uid, id.orig_h, id.orig_p, id.resp_h, id.resp_p, proto, service, ...
                    parsedEvents.push({
                        type: 'zeek_conn',
                        srcIp: fields[2] || '',
                        srcPort: fields[3] || '',
                        destIp: fields[4] || '',
                        destPort: fields[5] || '',
                        protocol: fields[6] || '',
                        service: fields[7] || '',
                        raw: { fields }
                    });
                }
            }
        } else {
            return res.status(400).json({ error: 'Unsupported format. Use: sysmon, json, csv, or zeek' });
        }

        // Step 2: Build graph from parsed events
        let nodesCreated = 0;
        let edgesCreated = 0;
        const createdNodeIds = [];

        for (const evt of parsedEvents) {
            const severity = inferSeverity(evt);

            if (evt.type === 'process_creation') {
                const hostId = evt.hostname ? await findOrCreateNode('host', evt.hostname, {}, 'medium', ['sysmon']) : null;
                const userId = evt.user ? await findOrCreateNode('user', evt.user, {}, severity, ['sysmon']) : null;

                if (evt.hash) {
                    const hashVal = evt.hash.includes('=') ? evt.hash.split('=').pop().split(',')[0] : evt.hash;
                    const hashId = await findOrCreateNode('hash', hashVal, {
                        file_name: evt.image?.split('\\').pop() || '',
                        command_line: evt.cmdLine,
                        type: 'Sysmon'
                    }, severity, ['process']);
                    nodesCreated++;
                    createdNodeIds.push(hashId);

                    if (hostId) {
                        await findOrCreateEdge(hashId, hostId, 'executed_on', { command_line: evt.cmdLine }, 0.9);
                        edgesCreated++;
                    }
                }

                if (hostId && userId) {
                    await findOrCreateEdge(userId, hostId, 'logged_into', {}, 0.8);
                    edgesCreated++;
                }
                if (hostId) { nodesCreated++; createdNodeIds.push(hostId); }
                if (userId) { nodesCreated++; createdNodeIds.push(userId); }
            }

            else if (evt.type === 'network_connection') {
                const hostId = evt.hostname ? await findOrCreateNode('host', evt.hostname, { ip: evt.srcIp }, 'medium', ['sysmon']) : null;
                const destId = evt.destIp ? await findOrCreateNode('network_indicator', evt.destIp, {
                    type: 'IP',
                    port: evt.destPort,
                    protocol: evt.protocol
                }, severity, ['network']) : null;

                if (hostId && destId) {
                    await findOrCreateEdge(hostId, destId, 'communicated_with', {
                        port: evt.destPort,
                        protocol: evt.protocol,
                        process: evt.image
                    }, 0.85);
                    edgesCreated++;
                }
                if (hostId) { nodesCreated++; createdNodeIds.push(hostId); }
                if (destId) { nodesCreated++; createdNodeIds.push(destId); }
            }

            else if (evt.type === 'dns_query') {
                const hostId = evt.hostname ? await findOrCreateNode('host', evt.hostname, {}, 'medium', ['sysmon']) : null;
                const domainId = evt.queryName ? await findOrCreateNode('network_indicator', evt.queryName, {
                    type: 'Domain',
                    resolved: evt.queryResults
                }, severity, ['dns']) : null;

                if (hostId && domainId) {
                    await findOrCreateEdge(hostId, domainId, 'resolved_domain', { query_results: evt.queryResults }, 0.9);
                    edgesCreated++;
                }
                if (hostId) { nodesCreated++; createdNodeIds.push(hostId); }
                if (domainId) { nodesCreated++; createdNodeIds.push(domainId); }
            }

            else if (evt.type === 'file_create') {
                const hostId = evt.hostname ? await findOrCreateNode('host', evt.hostname, {}, 'medium', ['sysmon']) : null;
                const userId = evt.user ? await findOrCreateNode('user', evt.user, {}, severity, ['sysmon']) : null;

                if (hostId && userId) {
                    await findOrCreateEdge(userId, hostId, 'created_file', { file: evt.targetFile, process: evt.image }, 0.7);
                    edgesCreated++;
                }
                if (hostId) { nodesCreated++; createdNodeIds.push(hostId); }
                if (userId) { nodesCreated++; createdNodeIds.push(userId); }
            }

            else if (evt.type === 'zeek_conn') {
                const srcId = evt.srcIp ? await findOrCreateNode(
                    isPrivateIp(evt.srcIp) ? 'host' : 'network_indicator',
                    evt.srcIp,
                    { type: 'IP' },
                    'medium',
                    ['zeek']
                ) : null;
                const destId = evt.destIp ? await findOrCreateNode(
                    isPrivateIp(evt.destIp) ? 'host' : 'network_indicator',
                    evt.destIp,
                    { type: 'IP', port: evt.destPort },
                    severity,
                    ['zeek']
                ) : null;

                if (srcId && destId) {
                    await findOrCreateEdge(srcId, destId, 'communicated_with', {
                        port: evt.destPort,
                        protocol: evt.protocol,
                        service: evt.service
                    }, 0.7);
                    edgesCreated++;
                }
                if (srcId) { nodesCreated++; createdNodeIds.push(srcId); }
                if (destId) { nodesCreated++; createdNodeIds.push(destId); }
            }

            else if (evt.type === 'csv_row') {
                // Auto-create nodes from CSV columns
                const ids = {};
                if (evt.hostname) {
                    ids.host = await findOrCreateNode('host', evt.hostname, {}, 'medium', ['csv-import']);
                    nodesCreated++;
                    createdNodeIds.push(ids.host);
                }
                if (evt.user) {
                    ids.user = await findOrCreateNode('user', evt.user, {}, severity, ['csv-import']);
                    nodesCreated++;
                    createdNodeIds.push(ids.user);
                }
                if (evt.ip) {
                    ids.ip = await findOrCreateNode('network_indicator', evt.ip, { type: 'IP', port: evt.port }, severity, ['csv-import']);
                    nodesCreated++;
                    createdNodeIds.push(ids.ip);
                }
                if (evt.domain) {
                    ids.domain = await findOrCreateNode('network_indicator', evt.domain, { type: 'Domain' }, severity, ['csv-import']);
                    nodesCreated++;
                    createdNodeIds.push(ids.domain);
                }
                if (evt.hash) {
                    ids.hash = await findOrCreateNode('hash', evt.hash, { file_name: evt.process }, severity, ['csv-import']);
                    nodesCreated++;
                    createdNodeIds.push(ids.hash);
                }

                // Auto-create edges based on available data
                if (ids.user && ids.host) {
                    await findOrCreateEdge(ids.user, ids.host, evt.action || 'logged_into', {}, 0.7);
                    edgesCreated++;
                }
                if (ids.host && ids.ip) {
                    await findOrCreateEdge(ids.host, ids.ip, 'communicated_with', { port: evt.port }, 0.7);
                    edgesCreated++;
                }
                if (ids.host && ids.domain) {
                    await findOrCreateEdge(ids.host, ids.domain, 'resolved_domain', {}, 0.7);
                    edgesCreated++;
                }
                if (ids.hash && ids.host) {
                    await findOrCreateEdge(ids.hash, ids.host, 'found_on', {}, 0.8);
                    edgesCreated++;
                }
            }

            else if (evt.type === 'generic') {
                if (evt.hostname) {
                    const hId = await findOrCreateNode('host', evt.hostname, {}, 'medium', ['log-import']);
                    nodesCreated++; createdNodeIds.push(hId);
                }
                if (evt.user) {
                    const uId = await findOrCreateNode('user', evt.user, {}, severity, ['log-import']);
                    nodesCreated++; createdNodeIds.push(uId);
                }
                if (evt.ip) {
                    const iId = await findOrCreateNode('network_indicator', evt.ip, { type: 'IP' }, severity, ['log-import']);
                    nodesCreated++; createdNodeIds.push(iId);
                }
            }
        }

        res.json({
            success: true,
            parsed: parsedEvents.length,
            nodes_created: nodesCreated,
            edges_created: edgesCreated,
            node_ids: [...new Set(createdNodeIds)],
        });
    } catch (err) {
        console.error('Ingestion error:', err);
        res.status(500).json({ error: 'Ingestion failed: ' + err.message });
    }
});

// Helper: check if IP is private
function isPrivateIp(ip) {
    return ip.startsWith('10.') ||
        ip.startsWith('172.16.') || ip.startsWith('172.17.') || ip.startsWith('172.18.') ||
        ip.startsWith('172.19.') || ip.startsWith('172.2') || ip.startsWith('172.3') ||
        ip.startsWith('192.168.') ||
        ip.startsWith('127.') ||
        ip === 'localhost';
}

// ENRICH - AI-powered entity enrichment
app.post('/api/enrich', async (req, res) => {
    const { label, node_type, properties } = req.body;
    try {
        const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.GROQ_API_KEY || 'gsk_your_groq_api_key_here'}`,
            },
            body: JSON.stringify({
                model: 'llama-3.3-70b-versatile',
                messages: [
                    {
                        role: 'system',
                        content: `You are a threat intelligence analyst. Given a ${node_type} entity, provide threat intelligence enrichment. Respond ONLY in valid JSON with these fields:
{
  "risk_score": <0-100>,
  "threat_category": "<category>",
  "description": "<brief analysis>",
  "indicators": ["<related IOC 1>", "<related IOC 2>"],
  "recommended_actions": ["<action 1>", "<action 2>"],
  "mitre_techniques": ["<TXXXX - Name>"]
}
Do not include any text outside the JSON. Do not use emojis.`,
                    },
                    {
                        role: 'user',
                        content: `Enrich this entity:\nType: ${node_type}\nLabel: ${label}\nProperties: ${JSON.stringify(properties)}`,
                    },
                ],
                temperature: 0.2,
                max_tokens: 512,
            }),
        });
        const aiData = await response.json();
        const content = aiData.choices?.[0]?.message?.content || '{}';
        try {
            const enrichment = JSON.parse(content);
            res.json(enrichment);
        } catch {
            res.json({ description: content, risk_score: 0 });
        }
    } catch (err) {
        res.status(500).json({ error: 'Enrichment failed: ' + err.message });
    }
});

// CLEAR all threat data
app.delete('/api/clear', async (req, res) => {
    try {
        await supabase.from('threat_edges').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await supabase.from('threat_hypotheses').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        await supabase.from('threat_nodes').delete().neq('id', '00000000-0000-0000-0000-000000000000');
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: 'Clear failed: ' + err.message });
    }
});

// ============================================================
// REAL-TIME CONNECTION BLOCKING
// ============================================================
// In-memory active blocklist (synced with Windows Firewall)
const activeBlocks = new Map();

// Helper: run PowerShell via admin service (port 3002) or locally as fallback
const runPS = async (psCmd) => {
    // Method 1: Try admin service (if running)
    try {
        const response = await fetch('http://127.0.0.1:3002/run', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command: psCmd }),
            signal: AbortSignal.timeout(15000),
        });
        const data = await response.json();
        if (data.success) return data.output || '';
    } catch (e) { /* admin service not running */ }

    // Method 2: Self-elevate with temp script + output capture
    const os = await import('os');
    const fs = await import('fs');
    const tmpDir = os.default.tmpdir();
    const scriptFile = join(tmpDir, `yunvo_${Date.now()}.ps1`);
    const outputFile = join(tmpDir, `yunvo_out_${Date.now()}.txt`);

    try {
        // Write PS command to a temp script that outputs to file
        const script = `try { $result = ${psCmd}; $result | Out-File -FilePath '${outputFile.replace(/\\/g, '\\\\')}' -Encoding utf8; exit 0 } catch { $_.Exception.Message | Out-File -FilePath '${outputFile.replace(/\\/g, '\\\\')}' -Encoding utf8; exit 1 }`;
        fs.default.writeFileSync(scriptFile, script, 'utf-8');

        // Run elevated
        const launchCmd = `Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${scriptFile.replace(/\\/g, '\\\\')}' -Verb RunAs -Wait -WindowStyle Hidden`;
        const encoded = Buffer.from(launchCmd, 'utf16le').toString('base64');
        execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, { timeout: 30000 });

        // Read output
        if (fs.default.existsSync(outputFile)) {
            const out = fs.default.readFileSync(outputFile, 'utf-8').trim();
            fs.default.unlinkSync(outputFile);
            fs.default.unlinkSync(scriptFile);
            return out;
        }
        fs.default.unlinkSync(scriptFile);
        return '';
    } catch (err) {
        // Cleanup
        const fs2 = await import('fs');
        try { fs2.default.unlinkSync(scriptFile); } catch (e) { }
        try { fs2.default.unlinkSync(outputFile); } catch (e) { }

        // Method 3: Last resort — try locally
        console.log('[Block] Elevated execution failed, trying local...');
        const encoded = Buffer.from(psCmd, 'utf16le').toString('base64');
        return execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, { timeout: 15000 }).toString().trim();
    }
};

// Block an IP or domain
app.post('/api/block', async (req, res) => {
    const { value, type = 'ip', reason = 'Manual block' } = req.body;
    if (!value) return res.status(400).json({ error: 'Value is required' });

    const ruleName = `Yunvo-Block-${value.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

    try {
        if (type === 'ip' || type === 'ip_range') {
            // Block via Windows Firewall (outbound)
            await runPS(`New-NetFirewallRule -DisplayName '${ruleName}' -Direction Outbound -RemoteAddress '${value}' -Action Block -Description 'Blocked by Yunvo' -ErrorAction Stop`);

            activeBlocks.set(value, { type, reason, ruleName, blockedAt: new Date().toISOString() });
            console.log(`[Block] Blocked IP: ${value} (Rule: ${ruleName})`);

        } else if (type === 'domain') {
            const blockedIPs = [];
            // Method 1: Hosts file — redirect domain to 127.0.0.1
            const hostsPath = 'C:\\Windows\\System32\\drivers\\etc\\hosts';
            const variants = [value];
            if (!value.startsWith('www.')) variants.push(`www.${value}`);
            else variants.push(value.replace('www.', ''));

            for (const domain of variants) {
                try {
                    await runPS(`Add-Content -Path '${hostsPath}' -Value '127.0.0.1 ${domain} # Yunvo-Block' -ErrorAction Stop`);
                    console.log(`[Block] Added hosts entry: 127.0.0.1 ${domain}`);
                } catch (e) {
                    console.log(`[Block] Hosts file write failed for ${domain}: ${e.message}`);
                }
            }

            // Method 2: Flush DNS cache so hosts file takes effect
            try { await runPS('Clear-DnsClientCache'); } catch (e) { /* ignore */ }

            // Method 3: Firewall — block ALL resolved IPs (not just first)
            try {
                const allIPs = await runPS(`(Resolve-DnsName '${value}' -ErrorAction Stop).IPAddress -join ','`);
                if (allIPs) {
                    const ipList = allIPs.split(',').map(ip => ip.trim()).filter(Boolean);
                    for (const ip of ipList) {
                        try {
                            await runPS(`New-NetFirewallRule -DisplayName '${ruleName}-${ip.replace(/[.:]/g, '_')}' -Direction Outbound -RemoteAddress '${ip}' -Action Block -Description 'Blocked domain ${value}' -ErrorAction Stop`);
                            blockedIPs.push(ip);
                        } catch (e) { /* some may already exist */ }
                    }
                    console.log(`[Block] Blocked ${blockedIPs.length} IPs for domain ${value}: ${blockedIPs.join(', ')}`);
                }
            } catch (e) {
                console.log(`[Block] DNS resolve failed for ${value}: ${e.message}`);
            }
            activeBlocks.set(value, { type, reason, ruleName, blockedIPs, blockedAt: new Date().toISOString() });

        } else if (type === 'hash') {
            // Hashes can't be blocked at network level — just flag in DB
            activeBlocks.set(value, { type, reason, ruleName: 'flag-only', blockedAt: new Date().toISOString() });
            console.log(`[Block] Flagged hash: ${value}`);
        }

        res.json({ success: true, rule: ruleName, value, type });
    } catch (err) {
        console.error(`[Block] Failed to block ${value}:`, err.message);
        // Still track in memory even if firewall fails (non-admin mode)
        activeBlocks.set(value, { type, reason, ruleName, blockedAt: new Date().toISOString(), firewallFailed: true });
        res.json({ success: true, value, type, warning: 'Firewall rule may require admin privileges. Tracked in blocklist.' });
    }
});

// Unblock an IP or domain
app.delete('/api/unblock', async (req, res) => {
    const { value } = req.body;
    if (!value) return res.status(400).json({ error: 'Value is required' });

    const block = activeBlocks.get(value);
    if (!block) return res.status(404).json({ error: 'Not in active blocklist' });

    try {
        if (block.type === 'domain') {
            // Remove hosts file entries
            const hostsPath = 'C:\\Windows\\System32\\drivers\\etc\\hosts';
            const escapedValue = value.replace(/\./g, '\\.');
            try {
                await runPS(`(Get-Content '${hostsPath}') | Where-Object { $_ -notmatch '${escapedValue}.*Yunvo-Block' -and $_ -notmatch 'www\\.${escapedValue}.*Yunvo-Block' } | Set-Content '${hostsPath}'`);
                await runPS('Clear-DnsClientCache');
                console.log(`[Unblock] Removed hosts entries for ${value}`);
            } catch (e) {
                console.log(`[Unblock] Hosts cleanup failed: ${e.message}`);
            }
            // Remove all firewall rules for this domain
            try {
                await runPS(`Get-NetFirewallRule -DisplayName '${block.ruleName}*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue`);
            } catch (e) { /* ignore */ }
        } else if (block.ruleName && block.ruleName !== 'flag-only') {
            await runPS(`Remove-NetFirewallRule -DisplayName '${block.ruleName}' -ErrorAction SilentlyContinue`);
        }

        activeBlocks.delete(value);
        console.log(`[Unblock] ✓ Unblocked: ${value}`);
        res.json({ success: true, value });
    } catch (err) {
        activeBlocks.delete(value);
        console.error(`[Unblock] Error:`, err.message);
        res.json({ success: true, value, warning: 'Removed from tracker. May need manual hosts file cleanup.' });
    }
});

// List all active blocks
app.get('/api/blocked', (req, res) => {
    const list = [];
    for (const [value, info] of activeBlocks) {
        list.push({ value, ...info });
    }
    res.json(list);
});

// Serve block page
app.get('/api/blocked-page', (req, res) => {
    const blockPagePath = join(__dirname, 'blocked.html');
    try {
        let html = readFileSync(blockPagePath, 'utf-8');
        res.type('html').send(html);
    } catch (err) {
        res.type('html').send(`<html><body style="background:#0a0e17;color:#ff1744;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><h1>🛡️ Access Blocked</h1></body></html>`);
    }
});

app.listen(PORT, () => {
    console.log(`[ThreatGraph] Server running on http://localhost:${PORT}`);
});
