// Admin Firewall Service — runs elevated, accepts commands from main server
// Listens on port 3002, only accepts requests from localhost
import http from 'http';
import { execSync } from 'child_process';

const PORT = 3002;

const server = http.createServer((req, res) => {
    // Only localhost
    const ip = req.socket.remoteAddress;
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) {
        res.writeHead(403);
        return res.end('Forbidden');
    }

    if (req.method === 'POST' && req.url === '/run') {
        let body = '';
        req.on('data', chunk => body += chunk);
        req.on('end', () => {
            try {
                const { command } = JSON.parse(body);
                if (!command) {
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: 'No command' }));
                }
                // Run PowerShell command with admin privileges
                const encoded = Buffer.from(command, 'utf16le').toString('base64');
                const output = execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, {
                    timeout: 15000
                }).toString().trim();

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, output }));
            } catch (err) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: err.message }));
            }
        });
    } else if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200);
        res.end('ok');
    } else {
        res.writeHead(404);
        res.end('Not found');
    }
});

server.listen(PORT, '127.0.0.1', () => {
    console.log(`[Admin Service] Running on http://127.0.0.1:${PORT} (elevated)`);
});
