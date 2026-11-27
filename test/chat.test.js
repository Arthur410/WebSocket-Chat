const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { WebSocket } = require('ws');
const { createChatServer } = require('../server');

async function connect(url) {
    const socket = new WebSocket(url);
    const greeting = once(socket, 'message');
    await once(socket, 'open');
    await greeting;
    return socket;
}

test('serves the page and handles two chat clients independently', { timeout: 5000 }, async t => {
    const { httpServer, close } = createChatServer();
    httpServer.listen(0, '127.0.0.1');
    await once(httpServer, 'listening');
    t.after(close);
    const port = httpServer.address().port;
    const response = await fetch('http://127.0.0.1:' + port);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /id="send" disabled/);

    const url = 'ws://127.0.0.1:' + port + '/chat';
    const first = await connect(url);
    const second = await connect(url);

    const echo = once(first, 'message');
    const delivery = once(second, 'message');
    first.send(JSON.stringify({ type: 'message', name: 'Имя с пробелом', text: 'exit из приложения' }));
    const expectedText = 'Имя с пробелом: exit из приложения';
    assert.equal((await echo)[0].toString(), expectedText);
    assert.equal((await delivery)[0].toString(), expectedText);

    const rejection = once(first, 'message');
    first.send(JSON.stringify({ type: 'message', name: 'Имя', text: '   ' }));
    assert.equal((await rejection)[0].toString(), 'Не удалось принять сообщение');

    const disconnected = once(first, 'close');
    first.send(JSON.stringify({ type: 'exit' }));
    assert.equal((await disconnected)[0], 1000);
    assert.equal(second.readyState, WebSocket.OPEN);
});
