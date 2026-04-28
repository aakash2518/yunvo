import { execSync, exec } from 'child_process';
import os from 'os';

const API_URL = 'http://localhost:3001/api';
const POLL_INTERVAL = 60000; // 60 seconds — balanced for live monitoring
let lastEventTime = new Date(Date.now() - 5 * 60 * 1000).toISOString();
const TAILSCALE_PROCESS = 'tailscaled';

console.log('[Collector] Starting live system collector...');
console.log(`[Collector] Hostname: ${os.hostname()}`);
console.log(`[Collector] Platform: ${os.platform()} ${os.arch()}`);
console.log(`[Collector] Poll interval: ${POLL_INTERVAL / 1000}s`);
console.log('');

// ============================================================
// PowerShell Helpers
// ============================================================

function runPowerShell(command) {
    try {
        const out = execSync(
            `powershell -NoProfile -NoLogo -Command "${command.replace(/"/g, '\\"')}"`,
            { encoding: 'utf-8', timeout: 15000, maxBuffer: 10 * 1024 * 1024 }
        );
        return out.trim();
    } catch (err) {
        return '';
    }
}

function parsePsJson(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
        return [];
    }
}

// ============================================================
// Reverse DNS & IP-to-Service Resolution
// ============================================================

// Well-known IP ranges → friendly service names
const KNOWN_SERVICES = [
    { match: ip => ip.startsWith('57.144.'), name: 'Meta (WhatsApp/Instagram)' },
    { match: ip => ip.startsWith('31.13.'), name: 'Meta (Facebook)' },
    { match: ip => ip.startsWith('157.240.'), name: 'Meta (Facebook)' },
    { match: ip => ip.startsWith('142.250.'), name: 'Google' },
    { match: ip => ip.startsWith('172.217.'), name: 'Google' },
    { match: ip => ip.startsWith('216.239.'), name: 'Google' },
    { match: ip => ip.startsWith('74.125.'), name: 'Google' },
    { match: ip => ip.startsWith('35.186.'), name: 'Google Cloud' },
    { match: ip => ip.startsWith('35.190.'), name: 'Google Cloud' },
    { match: ip => ip.startsWith('35.244.'), name: 'Google Cloud' },
    { match: ip => ip.startsWith('192.178.'), name: 'Google' },
    { match: ip => ip.startsWith('151.101.'), name: 'Reddit/Fastly CDN' },
    { match: ip => ip.startsWith('104.18.'), name: 'Cloudflare' },
    { match: ip => ip.startsWith('104.16.'), name: 'Cloudflare' },
    { match: ip => ip.startsWith('162.159.'), name: 'Cloudflare' },
    { match: ip => ip.startsWith('13.107.'), name: 'Microsoft' },
    { match: ip => ip.startsWith('20.'), name: 'Microsoft Azure' },
    { match: ip => ip.startsWith('52.'), name: 'AWS/Microsoft' },
    { match: ip => ip.startsWith('34.'), name: 'Google Cloud' },
    { match: ip => ip.startsWith('23.'), name: 'Akamai CDN' },
    { match: ip => ip.startsWith('99.86.'), name: 'AWS CloudFront' },
    { match: ip => ip.startsWith('13.224.'), name: 'AWS CloudFront' },
    { match: ip => ip.startsWith('3.'), name: 'AWS' },
    { match: ip => ip.startsWith('192.200.'), name: 'Telegram' },
    { match: ip => ip.startsWith('149.154.'), name: 'Telegram' },
    { match: ip => ip.startsWith('68.183.'), name: 'DigitalOcean' },
    { match: ip => ip.startsWith('199.165.'), name: 'Snapchat' },
    { match: ip => ip.startsWith('129.227.'), name: 'Content Network' },
];

const dnsCache = new Map();

function resolveIpToName(ip) {
    if (dnsCache.has(ip)) return dnsCache.get(ip);

    // Check well-known services first
    for (const svc of KNOWN_SERVICES) {
        if (svc.match(ip)) {
            const label = `${ip} (${svc.name})`;
            dnsCache.set(ip, { label, service: svc.name });
            return { label, service: svc.name };
        }
    }

    // Unknown IP — just use raw IP (nslookup is too slow for real-time collection)
    dnsCache.set(ip, { label: ip, service: null });
    return { label: ip, service: null };
}

// ============================================================
// Data Collectors
// ============================================================

// 1. Active TCP connections -- real network data
function collectNetworkConnections() {
    console.log('[Collector] Reading active TCP connections...');
    const raw = runPowerShell(
        `Get-NetTCPConnection -State Established,Listen,TimeWait,CloseWait 2>$null | ` +
        `Where-Object { $_.RemoteAddress -ne '::' -and $_.RemoteAddress -ne '0.0.0.0' -and $_.RemoteAddress -ne '::1' -and $_.RemoteAddress -ne '127.0.0.1' } | ` +
        `Select-Object -First 50 LocalAddress,LocalPort,RemoteAddress,RemotePort,State,OwningProcess,@{Name='ProcessName';Expression={(Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name}} | ` +
        `ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// 1b. Tailscale exit node traffic -- phone connections routed through this laptop
function collectTailscaleTraffic() {
    console.log('[Collector] Reading Tailscale exit node traffic...');
    const raw = runPowerShell(
        `Get-NetTCPConnection -State Established 2>$null | ` +
        `Where-Object { $_.RemoteAddress -ne '::' -and $_.RemoteAddress -ne '0.0.0.0' -and $_.RemoteAddress -ne '::1' -and $_.RemoteAddress -ne '127.0.0.1' } | ` +
        `Where-Object { (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Name -eq '${TAILSCALE_PROCESS}' } | ` +
        `Select-Object RemoteAddress,RemotePort,State | ` +
        `ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// 2. Running processes with network activity
function collectProcesses() {
    console.log('[Collector] Reading running processes...');
    const raw = runPowerShell(
        `Get-Process | Where-Object { $_.Id -ne 0 } | ` +
        `Select-Object -First 30 Id,ProcessName,Path,StartTime,@{Name='User';Expression={try{(Get-Process -Id $_.Id -IncludeUserName -ErrorAction SilentlyContinue).UserName}catch{'SYSTEM'}}},` +
        `@{Name='MemoryMB';Expression={[math]::Round($_.WorkingSet64/1MB,1)}},` +
        `@{Name='CPU';Expression={[math]::Round($_.CPU,1)}} | ` +
        `Sort-Object -Property CPU -Descending | ` +
        `ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// 3. Windows Security Event Log (logon events) — requires admin
function collectSecurityEvents() {
    console.log('[Collector] Reading Windows Security events...');
    const raw = runPowerShell(
        `try { Get-WinEvent -LogName Security -MaxEvents 30 -FilterXPath "*[System[(EventID=4624 or EventID=4625 or EventID=4634 or EventID=4648 or EventID=4672)]]" -ErrorAction Stop | ` +
        `Select-Object Id,TimeCreated,` +
        `@{Name='EventID';Expression={$_.Id}},` +
        `@{Name='Computer';Expression={$_.MachineName}},` +
        `@{Name='Message';Expression={$_.Message.Substring(0, [Math]::Min(300, $_.Message.Length))}},` +
        `@{Name='User';Expression={$_.Properties[5].Value}},` +
        `@{Name='LogonType';Expression={$_.Properties[8].Value}},` +
        `@{Name='SourceIP';Expression={$_.Properties[18].Value}},` +
        `@{Name='WorkstationName';Expression={$_.Properties[11].Value}} | ` +
        `ConvertTo-Json -Depth 3 } catch { '[]' }`
    );
    return parsePsJson(raw);
}

// 4. Sysmon events (if installed)
function collectSysmonEvents() {
    console.log('[Collector] Checking for Sysmon events...');
    const raw = runPowerShell(
        `try { Get-WinEvent -LogName 'Microsoft-Windows-Sysmon/Operational' -MaxEvents 20 2>$null | ` +
        `Select-Object Id,TimeCreated,` +
        `@{Name='EventID';Expression={$_.Id}},` +
        `@{Name='Computer';Expression={$_.MachineName}},` +
        `@{Name='Message';Expression={$_.Message.Substring(0, [Math]::Min(500, $_.Message.Length))}} | ` +
        `ConvertTo-Json -Depth 3 } catch { '[]' }`
    );
    return parsePsJson(raw);
}

// 5. Logged-in users
function collectLoggedInUsers() {
    console.log('[Collector] Reading logged-in users...');
    const raw = runPowerShell(
        `Get-CimInstance -ClassName Win32_LogonSession -Filter "LogonType=2 or LogonType=10 or LogonType=11" 2>$null | ` +
        `ForEach-Object { $session = $_; Get-CimAssociatedInstance -InputObject $session -ResultClassName Win32_UserAccount -ErrorAction SilentlyContinue | ` +
        `Select-Object Name,Domain,@{Name='LogonType';Expression={$session.LogonType}},@{Name='StartTime';Expression={$session.StartTime}} } | ` +
        `ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// 6. DNS cache -- recently resolved domains
function collectDnsCache() {
    console.log('[Collector] Reading DNS cache...');
    const raw = runPowerShell(
        `Get-DnsClientCache 2>$null | ` +
        `Where-Object { $_.Type -eq 1 -or $_.Type -eq 28 } | ` +
        `Select-Object -First 30 Entry,Data,Type,TimeToLive | ` +
        `ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// 7. Firewall log events
function collectFirewallEvents() {
    console.log('[Collector] Reading Windows Firewall events...');
    const raw = runPowerShell(
        `Get-WinEvent -LogName 'Microsoft-Windows-Windows Firewall With Advanced Security/Firewall' -MaxEvents 15 2>$null | ` +
        `Select-Object Id,TimeCreated,Message | ConvertTo-Json -Depth 3`
    );
    return parsePsJson(raw);
}

// ============================================================
// Transform & Send to API
// ============================================================

function isPrivateIp(ip) {
    if (!ip || ip === '-' || ip === '::' || ip === '0.0.0.0') return true;
    return ip.startsWith('10.') || ip.startsWith('172.16.') || ip.startsWith('172.17.') ||
        ip.startsWith('192.168.') || ip.startsWith('127.') || ip === 'localhost' ||
        ip.startsWith('fe80') || ip.startsWith('::1');
}

async function sendToApi(endpoint, body) {
    try {
        const res = await fetch(`${API_URL}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return await res.json();
    } catch (err) {
        console.error(`  [Error] API call failed: ${err.message}`);
        return null;
    }
}

async function findOrCreate(nodeType, label, properties = {}, severity = 'info', tags = []) {
    return await sendToApi('/nodes', {
        node_type: nodeType,
        label,
        properties,
        severity,
        tags,
    });
}

async function createEdge(sourceId, targetId, relationship, properties = {}, confidence = 0.7) {
    return await sendToApi('/edges', {
        source_id: sourceId,
        target_id: targetId,
        relationship,
        properties,
        confidence,
    });
}

// Track created node labels to avoid duplicate API calls within a cycle
const nodeCache = new Map();

async function getOrCreateNode(nodeType, label, properties = {}, severity = 'info', tags = []) {
    const cacheKey = `${nodeType}:${label}`;
    if (nodeCache.has(cacheKey)) return nodeCache.get(cacheKey);

    const result = await findOrCreate(nodeType, label, properties, severity, tags);
    if (result && result.id) {
        nodeCache.set(cacheKey, result.id);
        return result.id;
    }
    return null;
}

// Check if a node already exists in DB
async function nodeExists(label) {
    try {
        const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(label)}`);
        const data = await res.json();
        if (data && data.length > 0) {
            const node = data[0];
            nodeCache.set(`${node.node_type}:${node.label}`, node.id);
            return node.id;
        }
    } catch { }
    return null;
}

// ============================================================
// Main Collection Cycle
// ============================================================

// Track labels we've already sent to avoid re-sending known IPs
const seenLabels = new Set();

async function collectAndIngest() {
    const startTime = Date.now();
    console.log(`\n${'='.repeat(60)}`);
    console.log(`[Collector] Starting collection cycle at ${new Date().toLocaleString()}`);
    console.log(`${'='.repeat(60)}`);

    const hostname = os.hostname();
    const batchNodes = [];
    const batchEdges = [];
    const hostKey = `host:${hostname}`;
    const phoneKey = 'host:oneplus-cph2691';

    // Helper: add node to batch (deduped)
    function addNode(nodeType, label, properties = {}, severity = 'info', tags = []) {
        const key = `${nodeType}:${label}`;
        if (seenLabels.has(key)) return key; // Skip already-known
        // Check if already in this batch
        if (!batchNodes.some(n => `${n.node_type}:${n.label}` === key)) {
            batchNodes.push({ node_type: nodeType, label, properties, severity, tags });
        }
        return key;
    }

    // Helper: add edge to batch
    function addEdge(sourceKey, targetKey, relationship, properties = {}, confidence = 0.7) {
        batchEdges.push({ source_key: sourceKey, target_key: targetKey, relationship, properties, confidence });
    }

    // --- Host node ---
    addNode('host', hostname, {
        ip: getLocalIp(),
        os: `${os.type()} ${os.release()}`,
        role: 'workstation',
        arch: os.arch(),
        uptime_hours: Math.round(os.uptime() / 3600),
    }, 'info', ['local-system', 'live-monitor']);
    // Mark host as always known so it's always in nodeMap
    seenLabels.delete(hostKey); // Always re-send host to ensure it exists in batch

    // --- Network Connections (non-Tailscale) ---
    try {
        const connections = collectNetworkConnections();
        console.log(`  Found ${connections.length} active connections`);

        for (const conn of connections) {
            if (!conn.RemoteAddress || isPrivateIp(conn.RemoteAddress)) continue;
            if ((conn.ProcessName || '').toLowerCase() === TAILSCALE_PROCESS) continue;

            const resolved = resolveIpToName(conn.RemoteAddress);
            const remoteKey = addNode('network_indicator', resolved.label, {
                type: 'IP', ip: conn.RemoteAddress, service: resolved.service || '',
                port: String(conn.RemotePort), process: conn.ProcessName || 'unknown',
            }, 'medium', ['live-connection']);

            if (!seenLabels.has(remoteKey)) {
                addEdge(hostKey, remoteKey, 'communicated_with', {
                    remote_port: String(conn.RemotePort), process: conn.ProcessName || 'unknown',
                }, 0.9);
            }
        }
    } catch (err) {
        console.log(`  [Warning] Network collection failed: ${err.message}`);
    }

    // --- Tailscale Exit Node Traffic (Phone) ---
    try {
        const tsTraffic = collectTailscaleTraffic();
        console.log(`  Found ${tsTraffic.length} Tailscale exit node connections (phone traffic)`);

        if (tsTraffic.length > 0) {
            addNode('host', 'oneplus-cph2691', {
                type: 'mobile', os: 'Android',
                tailscale_ip: '100.97.197.41', role: 'exit-node-client',
            }, 'info', ['tailscale', 'mobile-device']);
            seenLabels.delete(phoneKey); // Always re-send phone

            addEdge(phoneKey, hostKey, 'routes_through', { method: 'tailscale-exit-node' }, 0.95);

            const seenIps = new Set();
            for (const conn of tsTraffic) {
                if (!conn.RemoteAddress || isPrivateIp(conn.RemoteAddress)) continue;
                if (seenIps.has(conn.RemoteAddress)) continue;
                seenIps.add(conn.RemoteAddress);

                const resolved = resolveIpToName(conn.RemoteAddress);
                const remoteKey = addNode('network_indicator', resolved.label, {
                    type: 'IP', ip: conn.RemoteAddress, service: resolved.service || '',
                    port: String(conn.RemotePort), source: 'tailscale-exit-node',
                }, 'medium', ['tailscale', 'phone-traffic']);

                if (!seenLabels.has(remoteKey)) {
                    addEdge(phoneKey, remoteKey, 'communicated_with', {
                        port: String(conn.RemotePort), via: 'tailscale-exit-node',
                    }, 0.85);
                }
            }
        }
    } catch (err) {
        console.log(`  [Warning] Tailscale collection failed: ${err.message}`);
    }

    // --- DNS Cache ---
    try {
        const dnsEntries = collectDnsCache();
        console.log(`  Found ${dnsEntries.length} DNS cache entries`);

        const skipDomains = ['microsoft.com', 'windows.com', 'msftncsi.com', 'bing.com',
            'windowsupdate.com', 'azure.com', 'office.com', 'live.com', 'msn.com',
            'digicert.com', 'akamai', 'cloudflare', 'google.com', 'googleapis.com',
            'gstatic.com', 'youtube.com', 'facebook.com', 'apple.com', 'icloud.com'];

        for (const dns of dnsEntries) {
            if (!dns.Entry) continue;
            const domain = dns.Entry.toLowerCase();
            if (skipDomains.some(s => domain.includes(s))) continue;

            const domainKey = addNode('network_indicator', dns.Entry, {
                type: 'Domain', resolved_ip: dns.Data || '', ttl: String(dns.TimeToLive || ''),
            }, 'info', ['dns-cache']);

            if (!seenLabels.has(domainKey)) {
                addEdge(hostKey, domainKey, 'resolved_domain', { resolved_ip: dns.Data || '' }, 0.7);
            }
        }
    } catch (err) {
        console.log(`  [Warning] DNS collection failed: ${err.message}`);
    }

    // --- Send single batch API call ---
    if (batchNodes.length === 0) {
        console.log(`  No new data to send.`);
    } else {
        console.log(`  Sending batch: ${batchNodes.length} nodes, ${batchEdges.length} edges (1 API call)`);
        try {
            const result = await sendToApi('/batch', { nodes: batchNodes, edges: batchEdges });
            if (result) {
                console.log(`  Batch result: ${result.nodes_created} created, ${result.nodes_skipped} skipped, ${result.edges_created} edges`);
                // Mark all sent labels as seen
                for (const n of batchNodes) {
                    seenLabels.add(`${n.node_type}:${n.label}`);
                }
            }
        } catch (err) {
            console.log(`  [Warning] Batch send failed: ${err.message}`);
        }
    }

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n[Collector] Cycle complete in ${elapsed}s`);
    console.log(`[Collector] Next collection in ${POLL_INTERVAL / 1000}s...`);

    lastEventTime = new Date().toISOString();
}

function getLocalIp() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

// ============================================================
// Start
// ============================================================

// Clear old sample data first, then start collecting
async function start() {
    console.log('[Collector] Clearing old sample data...');
    try {
        await fetch(`${API_URL}/clear`, { method: 'DELETE' });
        console.log('[Collector] Sample data cleared.');
    } catch (err) {
        console.log('[Collector] Could not clear data (may be empty already).');
    }

    // Give Supabase a moment
    await new Promise(r => setTimeout(r, 1000));

    // First collection
    await collectAndIngest();

    // Schedule periodic collection
    setInterval(collectAndIngest, POLL_INTERVAL);
}

start();
