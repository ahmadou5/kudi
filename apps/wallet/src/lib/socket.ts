import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './sdk';
import { useChainsStore, PublicChainConfig, FeeConfig } from '../store/chains.store';

export const socket: Socket = io(API_BASE_URL, {
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000
});

socket.on('connect', () => {
  const userId = (socket.auth as any)?.userId;
  if (userId) {
    console.log(`⚡ [Socket] Connected to server, joining room: ${userId}`);
    socket.emit('join:room', userId);
  }
});

socket.on('system:chains', (chains: PublicChainConfig[]) => {
  if (Array.isArray(chains) && chains.length > 0) {
    useChainsStore.getState().setChains(chains);
  }
});

socket.on('system:fees', (fees: FeeConfig) => {
  if (fees && typeof fees === 'object') {
    useChainsStore.getState().setFees(fees);
  }
});

export const connectSocket = (userId: string, token?: string | null) => {
  if (!userId || !token) return;
  const prevToken = (socket.auth as any)?.token;
  socket.auth = { token, userId };
  if (!socket.connected) {
    socket.connect();
  } else if (prevToken !== token) {
    // Re-authenticate socket handshake when JWT refreshes
    socket.disconnect();
    socket.connect();
  } else {
    socket.emit('join:room', userId);
  }
};

export const disconnectSocket = () => {
  if (socket.connected) {
    socket.disconnect();
  }
};
