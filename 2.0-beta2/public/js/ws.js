// WebSocket 封装：认证、重连、事件分发
// 关键点：登出（manualClose）后，已排定的重连定时器不得再建立未认证连接。
window.WS = (() => {
  let socket = null;
  let pendingAuth = null;
  let manualClose = false;
  let reconnectTimer = null;
  const handlers = {};

  const OPEN = 1;

  function emit(type, payload) {
    const handler = handlers[type];
    if (handler) handler(payload);
  }

  function isOpen() {
    return !!socket && socket.readyState === OPEN;
  }

  function connect() {
    if (socket && (socket.readyState === OPEN || socket.readyState === 0)) return;
    manualClose = false;

    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${protocol}//${location.host}`);

    socket.onopen = () => {
      emit('ws_connected');
      if (pendingAuth) socket.send(JSON.stringify({ type: 'auth', userId: pendingAuth }));
    };

    socket.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!data || typeof data !== 'object') return;
      if (data.type === 'kicked') manualClose = true;
      emit(data.type, data);
    };

    socket.onclose = () => {
      emit('ws_disconnected');
      socket = null;
      if (manualClose) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (!manualClose) connect();
      }, 3000);
    };

    socket.onerror = (err) => emit('ws_error', err);
  }

  function auth(userId) {
    pendingAuth = userId;
    if (isOpen()) socket.send(JSON.stringify({ type: 'auth', userId }));
  }

  function send(data) {
    if (isOpen()) {
      try {
        socket.send(JSON.stringify(data));
        return true;
      } catch {}
    }
    emit('send_error', data);
    return false;
  }

  function disconnect() {
    manualClose = true;
    pendingAuth = null;
    clearTimeout(reconnectTimer);
    if (socket) {
      try {
        socket.close();
      } catch {}
      socket = null;
    }
  }

  return {
    connect,
    auth,
    send,
    disconnect,
    isOpen,
    on: (type, handler) => {
      handlers[type] = handler;
    },
    sendPrivateMsg: (receiverId, content) => send({ type: 'private_msg', receiverId, content }),
    sendGroupMsg: (groupId, content) => send({ type: 'group_msg', groupId, content }),
    sendFileMsg: (data) => send({ type: 'file_msg', ...data }),
    recall: (messageId) => send({ type: 'recall', messageId }),
  };
})();
