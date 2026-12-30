// Capacitor native bridge for offline Wi-Fi / hotspot multiplayer.
// Uses pure native sockets (Java ServerSocket/Socket on Android, Network.framework
// on iOS) so phones avoid WebView mixed-content blocks and need no internet.
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from '@capacitor/core';
import type { LocalLanAddress, LocalLanPeer } from './localLanProtocol';

export interface StartHostResult {
  host: string;
  port: number;
  addresses: LocalLanAddress[];
}

export interface LocalLanNativePlugin {
  startHost(options: {
    port?: number;
    roomName?: string;
    roomId?: string;
  }): Promise<StartHostResult>;
  stopHost(): Promise<void>;
  sendToClient(options: { clientId: string; message: string }): Promise<void>;
  broadcast(options: { message: string }): Promise<void>;
  disconnectClient(options: { clientId: string }): Promise<void>;
  getLocalAddresses(): Promise<{ addresses: LocalLanAddress[] }>;
  setKeepAwake(options: { enabled: boolean }): Promise<void>;
  openHotspotSettings(): Promise<void>;
  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
  connectClient(options: { host: string; port: number }): Promise<void>;
  sendFromClient(options: { message: string }): Promise<void>;
  disconnectClientSocket(): Promise<void>;

  addListener(
    eventName: 'peerConnected',
    listener: (data: { clientId: string; address?: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'peerDisconnected',
    listener: (data: { clientId: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'peerMessage',
    listener: (data: { clientId: string; message: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'peerFound',
    listener: (data: LocalLanPeer) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'peerLost',
    listener: (data: { id: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'clientConnected',
    listener: (data: { host: string; port: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'clientMessage',
    listener: (data: { message: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'clientDisconnected',
    listener: (data: { reason?: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'clientError',
    listener: (data: { message: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const nativePlugin = registerPlugin<LocalLanNativePlugin>('LocalLan');

export function isLocalLanSupported(): boolean {
  if (!Capacitor.isNativePlatform()) return false;
  const platform = Capacitor.getPlatform();
  return platform === 'android' || platform === 'ios';
}

export function getLocalLanPlugin(): LocalLanNativePlugin | null {
  return isLocalLanSupported() ? nativePlugin : null;
}
