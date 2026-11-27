const statusLabel = document.getElementById('status');
const messages = document.getElementById('messages');
const form = document.getElementById('form');
const input = document.getElementById('input');
const sendButton = document.getElementById('send');
const displayName = (window.prompt('Ваше имя?') || '').trim().slice(0, 40) || 'Аноним';

const socketUrl = new URL('/chat', window.location.href);
socketUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const socket = new WebSocket(socketUrl);

function setStatus(text, canSend = false) {
    statusLabel.textContent = text;
    sendButton.disabled = !canSend;
}

socket.addEventListener('open', () => setStatus('Подключено', true));
socket.addEventListener('close', () => setStatus('Соединение закрыто. Обновите страницу, чтобы подключиться.'));
socket.addEventListener('error', () => setStatus('Ошибка соединения'));
socket.addEventListener('message', event => {
    const item = document.createElement('li');
    item.textContent = event.data;
    messages.appendChild(item);
    if (messages.children.length > 100) messages.firstElementChild.remove();
});

form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || socket.readyState !== WebSocket.OPEN) return;

    try {
        socket.send(JSON.stringify(text === 'exit' || text === '/exit'
            ? { type: 'exit' }
            : { type: 'message', name: displayName, text }));
        input.value = '';
    } catch {
        setStatus('Не удалось отправить сообщение', socket.readyState === WebSocket.OPEN);
    }
});
