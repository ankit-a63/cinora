import { io, type Socket } from 'socket.io-client';
import { isSupabaseConfigured } from './supabaseClient';
import { SupabaseRealtimeAdapter } from './supabaseRealtimeAdapter';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined;

let socketInstance: Socket | null = null;
let supabaseAdapter: SupabaseRealtimeAdapter | null = null;

export function getSupabaseAdapter(): SupabaseRealtimeAdapter | null {
  if (!isSupabaseConfigured) return null;
  if (!supabaseAdapter) {
    supabaseAdapter = new SupabaseRealtimeAdapter();
  }
  return supabaseAdapter;
}

export function getSocket(): any {
  if (isSupabaseConfigured) {
    return getSupabaseAdapter()!;
  }
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
    });
  }
  if (!socketInstance.connected) {
    socketInstance.connect();
  }
  return socketInstance;
}

export function disconnectSocket(): void {
  if (supabaseAdapter) {
    supabaseAdapter.disconnect();
    supabaseAdapter = null;
  }
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
