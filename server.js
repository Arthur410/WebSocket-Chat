const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join } = require('node:path');
const { WebSocket, WebSocketServer } = require('ws');

const maxNameLength = 40;
const maxMessageLength = 1000;
const messageWindowMs = 10_000;
const messagesPerWindow = 20;

const assets = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
    ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function decodeMessage(data) {
    let message;
    try {
        message = JSON.parse(data.toString());
    } catch {
        return null;
    }

    if (!message || typeof message !== 'object') return null;
    if (message.type === 'exit') return { type: 'exit' };
    if (message.type !== 'message' || typeof message.name !== 'string' || typeof message.text !== 'string') return null;

    const name = message.name.trim() || 'Аноним';
    const text = message.text.trim();
    if (name.length > maxNameLength || !text || text.length > maxMessageLength) return null;

    return { type: 'message', name, text };
}

function createChatServer() {
    const files = new Map(Array.from(assets, ([path, [file, mime]]) => [
        path, { mime, body: readFileSync(join(__dirname, 'public', file)) },
    ]));
    const httpServer = createServer((request, response) => {
        const file = files.get(request.url.split('?')[0]);
        if (!file) {
            response.writeHead(404).end();
            return;
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            response.writeHead(405, { Allow: 'GET, HEAD' }).end();
            return;
        }

        response.writeHead(200, {
            'Content-Type': file.mime,
            'X-Content-Type-Options': 'nosniff',
        });
        response.end(request.method === 'HEAD' ? undefined : file.body);
    });
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 8192 });

    httpServer.on('upgrade', (request, socket, head) => {
        const sameOrigin = request.headers.origin === 'http://' + request.headers.host ||
            request.headers.origin === 'https://' + request.headers.host;
        if (request.url !== '/chat' || (request.headers.origin !== undefined && !sameOrigin)) {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return;
        }
        sockets.handleUpgrade(request, socket, head, client => {
            sockets.emit('connection', client);
        });
    });

    sockets.on('connection', client => {
        let windowEndsAt = 0;
        let messageCount = 0;

        client.on('error', () => client.terminate());
        client.send('Добро пожаловать в чат на WebSocket');
        client.on('message', (data, isBinary) => {
            const now = Date.now();
            if (now >= windowEndsAt) {
                windowEndsAt = now + messageWindowMs;
                messageCount = 0;
            }
            if (++messageCount > messagesPerWindow) {
                client.close(1008, 'Too many messages');
                return;
            }
            const message = isBinary ? null : decodeMessage(data);
            if (!message) {
                client.send('Не удалось принять сообщение');
                return;
            }
            if (message.type === 'exit') {
                client.close(1000);
                return;
            }

            for (const recipient of sockets.clients) {
                if (recipient.readyState !== WebSocket.OPEN) continue;
                if (recipient.bufferedAmount > 65536) {
                    recipient.terminate();
                    continue;
                }
                recipient.send(message.name + ': ' + message.text);
            }
        });
    });

    function close() {
        for (const client of sockets.clients) client.terminate();
        sockets.close();
        return new Promise((resolve, reject) => {
            httpServer.close(error => error ? reject(error) : resolve());
        });
    }

    return { httpServer, close };
}

if (require.main === module) {
    const { httpServer, close } = createChatServer();
    const port = Number(process.env.PORT ?? 3000);
    const host = process.env.HOST ?? '127.0.0.1';
    httpServer.listen(port, host, () => {
        console.log('Чат запущен на порту ' + httpServer.address().port);
    });

    async function shutdown() {
        try {
            await close();
        } catch (error) {
            console.error(error);
            process.exitCode = 1;
        }
    }

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
}

module.exports = { createChatServer };
