package np.com.rijanpoudel.uno;

import android.content.Context;
import android.content.Intent;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import android.view.WindowManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Pure-Java Capacitor plugin providing offline Wi-Fi / hotspot multiplayer.
 * Runs a lightweight RFC 6455 WebSocket relay server + client + NSD discovery
 * with zero external dependencies and no WebView mixed-content restrictions.
 */
@CapacitorPlugin(name = "LocalLan")
public class LocalLanPlugin extends Plugin {
    private static final String SERVICE_TYPE = "_uno-local._tcp.";
    private static final String WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final int DEFAULT_PORT = 8787;
    private static final int MAX_FRAME_BYTES = 256 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 6000;
    private static final Pattern WS_KEY_PATTERN = Pattern.compile(
        "(?im)^sec-websocket-key\\s*:\\s*(.+)\\s*$"
    );
    private static final Pattern WS_ACCEPT_PATTERN = Pattern.compile(
        "(?im)^sec-websocket-accept\\s*:\\s*(.+)\\s*$"
    );

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final Map<String, PeerConnection> peers = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();

    private volatile ServerSocket serverSocket;
    private volatile boolean hosting = false;
    private volatile String registeredServiceName;

    private volatile ClientConnection clientConnection;

    private NsdManager nsdManager;
    private NsdManager.RegistrationListener registrationListener;
    private NsdManager.DiscoveryListener discoveryListener;
    private final Map<String, NsdManager.ServiceInfoCallback> infoCallbacks = new ConcurrentHashMap<>();
    private WifiManager.MulticastLock multicastLock;

    private static final class PeerConnection {
        final String id;
        final Socket socket;
        final OutputStream out;
        final Object writeLock = new Object();
        volatile boolean closed = false;

        PeerConnection(String id, Socket socket) throws IOException {
            this.id = id;
            this.socket = socket;
            this.out = socket.getOutputStream();
        }

        void sendText(String message) throws IOException {
            if (closed) throw new IOException("Peer closed");
            byte[] payload = message.getBytes(StandardCharsets.UTF_8);
            synchronized (writeLock) {
                writeFrame(out, 0x1, payload, false, null);
            }
        }

        void sendPong(byte[] payload) {
            if (closed) return;
            try {
                synchronized (writeLock) {
                    writeFrame(out, 0xA, payload, false, null);
                }
            } catch (IOException ignored) {
                // Socket closing.
            }
        }

        void close() {
            if (closed) return;
            closed = true;
            try {
                synchronized (writeLock) {
                    writeFrame(out, 0x8, new byte[0], false, null);
                }
            } catch (IOException ignored) {
                // Best-effort close frame.
            }
            try {
                socket.close();
            } catch (IOException ignored) {
                // Ignore close failure.
            }
        }
    }

    private final class ClientConnection {
        final Socket socket;
        final OutputStream out;
        final Object writeLock = new Object();
        volatile boolean closed = false;

        ClientConnection(Socket socket) throws IOException {
            this.socket = socket;
            this.out = socket.getOutputStream();
        }

        void sendText(String message) throws IOException {
            if (closed) throw new IOException("Client socket closed");
            byte[] payload = message.getBytes(StandardCharsets.UTF_8);
            synchronized (writeLock) {
                writeFrame(out, 0x1, payload, true, random);
            }
        }

        void sendPong(byte[] payload) {
            if (closed) return;
            try {
                synchronized (writeLock) {
                    writeFrame(out, 0xA, payload, true, random);
                }
            } catch (IOException ignored) {
                // Socket closing.
            }
        }

        void close() {
            if (closed) return;
            closed = true;
            try {
                synchronized (writeLock) {
                    writeFrame(out, 0x8, new byte[0], true, random);
                }
            } catch (IOException ignored) {
                // Best-effort close frame.
            }
            try {
                socket.close();
            } catch (IOException ignored) {
                // Ignore close failure.
            }
        }
    }

    private static final class AddressEntry {
        final String address;
        final String interfaceName;
        final boolean isHotspot;

        AddressEntry(String address, String interfaceName, boolean isHotspot) {
            this.address = address;
            this.interfaceName = interfaceName;
            this.isHotspot = isHotspot;
        }
    }

    // ── Plugin Methods: Host ───────────────────────────────────────────────────

    @PluginMethod
    public void startHost(PluginCall call) {
        stopHostInternal();

        int requestedPort = call.getInt("port", DEFAULT_PORT);
        String roomId = call.getString("roomId", "");
        String roomName = call.getString("roomName", "UNO");

        executor.execute(() -> {
            ServerSocket server = null;
            try {
                try {
                    server = new ServerSocket();
                    server.setReuseAddress(true);
                    server.bind(new InetSocketAddress("0.0.0.0", requestedPort));
                } catch (IOException bindErr) {
                    if (server != null) {
                        try {
                            server.close();
                        } catch (IOException ignored) {}
                    }
                    // Fall back to an ephemeral port if 8787 is already busy.
                    server = new ServerSocket();
                    server.setReuseAddress(true);
                    server.bind(new InetSocketAddress("0.0.0.0", 0));
                }

                serverSocket = server;
                hosting = true;
                int actualPort = server.getLocalPort();

                List<AddressEntry> entries = collectLocalAddresses();
                String primaryHost = entries.isEmpty() ? "127.0.0.1" : entries.get(0).address;

                registerNsdService(roomName, roomId, actualPort);

                JSObject result = new JSObject();
                result.put("host", primaryHost);
                result.put("port", actualPort);
                result.put("addresses", toAddressArray(entries));
                call.resolve(result);

                while (hosting && !server.isClosed()) {
                    try {
                        Socket client = server.accept();
                        client.setTcpNoDelay(true);
                        executor.execute(() -> handleAcceptedSocket(client));
                    } catch (IOException acceptErr) {
                        if (hosting) {
                            // Transient accept error; keep loop only if socket still open.
                        }
                        if (server.isClosed()) break;
                    }
                }
            } catch (IOException err) {
                stopHostInternal();
                call.reject("Could not start local server: " + err.getMessage(), err);
            }
        });
    }

    @PluginMethod
    public void stopHost(PluginCall call) {
        stopHostInternal();
        call.resolve();
    }

    @PluginMethod
    public void sendToClient(PluginCall call) {
        String clientId = call.getString("clientId");
        String message = call.getString("message");
        if (clientId == null || message == null) {
            call.reject("Missing clientId or message.");
            return;
        }
        PeerConnection peer = peers.get(clientId);
        if (peer == null) {
            call.resolve();
            return;
        }
        executor.execute(() -> {
            try {
                peer.sendText(message);
                call.resolve();
            } catch (IOException err) {
                peers.remove(clientId);
                peer.close();
                emitPeerDisconnected(clientId);
                call.resolve();
            }
        });
    }

    @PluginMethod
    public void broadcast(PluginCall call) {
        String message = call.getString("message");
        if (message == null) {
            call.reject("Missing message.");
            return;
        }
        executor.execute(() -> {
            for (Map.Entry<String, PeerConnection> entry : peers.entrySet()) {
                try {
                    entry.getValue().sendText(message);
                } catch (IOException err) {
                    peers.remove(entry.getKey());
                    entry.getValue().close();
                    emitPeerDisconnected(entry.getKey());
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void disconnectClient(PluginCall call) {
        String clientId = call.getString("clientId");
        if (clientId != null) {
            PeerConnection peer = peers.remove(clientId);
            if (peer != null) {
                executor.execute(peer::close);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void getLocalAddresses(PluginCall call) {
        List<AddressEntry> entries = collectLocalAddresses();
        JSObject result = new JSObject();
        result.put("addresses", toAddressArray(entries));
        call.resolve(result);
    }

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", false);
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (enabled) {
                getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void openHotspotSettings(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        try {
            Intent tether = new Intent();
            tether.setClassName("com.android.settings", "com.android.settings.TetherSettings");
            tether.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(tether);
        } catch (Exception first) {
            try {
                Intent wireless = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                wireless.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(wireless);
            } catch (Exception second) {
                try {
                    Intent general = new Intent(Settings.ACTION_SETTINGS);
                    general.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getActivity().startActivity(general);
                } catch (Exception ignored) {}
            }
        }
        call.resolve();
    }

    // ── Plugin Methods: Discovery ──────────────────────────────────────────────

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        try {
            ensureNsdManager();
            if (nsdManager == null) {
                call.resolve();
                return;
            }
            acquireMulticastLock();
            discoveryListener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String regType) {}

                @Override
                public void onServiceFound(NsdServiceInfo serviceInfo) {
                    String name = serviceInfo.getServiceName();
                    if (name == null) return;
                    if (registeredServiceName != null && name.equals(registeredServiceName)) {
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                        resolveServiceModern(serviceInfo);
                    } else {
                        resolveServiceLegacy(serviceInfo);
                    }
                }

                @Override
                public void onServiceLost(NsdServiceInfo serviceInfo) {
                    String lostName = serviceInfo.getServiceName();
                    if (lostName != null) {
                        unregisterModernCallback(lostName);
                    }
                    JSObject event = new JSObject();
                    event.put("id", lostName);
                    notifyListeners("peerLost", event);
                }

                @Override
                public void onDiscoveryStopped(String serviceType) {}

                @Override
                public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                    stopDiscoveryInternal();
                }

                @Override
                public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
            };
            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
            call.resolve();
        } catch (Exception err) {
            // Discovery is best-effort; manual IP / QR join always works.
            call.resolve();
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        call.resolve();
    }

    // ── Plugin Methods: Client ─────────────────────────────────────────────────

    @PluginMethod
    public void connectClient(PluginCall call) {
        String host = call.getString("host");
        int port = call.getInt("port", DEFAULT_PORT);
        if (host == null || host.trim().isEmpty()) {
            call.reject("Missing host address.");
            return;
        }
        String cleanHost = host.trim();
        disconnectClientSocketInternal(false);

        executor.execute(() -> {
            Socket socket = new Socket();
            try {
                socket.setTcpNoDelay(true);
                socket.connect(new InetSocketAddress(cleanHost, port), CONNECT_TIMEOUT_MS);
                performClientHandshake(socket, cleanHost, port);

                ClientConnection conn = new ClientConnection(socket);
                clientConnection = conn;

                JSObject connected = new JSObject();
                connected.put("host", cleanHost);
                connected.put("port", port);
                notifyListeners("clientConnected", connected);
                call.resolve();

                readFrameLoop(
                    new BufferedInputStream(socket.getInputStream()),
                    false,
                    new FrameHandler() {
                        @Override
                        public void onText(String text) {
                            JSObject event = new JSObject();
                            event.put("message", text);
                            notifyListeners("clientMessage", event);
                        }

                        @Override
                        public void onPing(byte[] payload) {
                            conn.sendPong(payload);
                        }
                    }
                );
            } catch (Exception err) {
                if (clientConnection != null && clientConnection.socket == socket) {
                    JSObject errorEvent = new JSObject();
                    errorEvent.put("message", err.getMessage() != null ? err.getMessage() : "Connection lost");
                    notifyListeners("clientError", errorEvent);
                } else {
                    call.reject("Could not connect to local table: " + err.getMessage(), err);
                    try {
                        socket.close();
                    } catch (IOException ignored) {}
                    return;
                }
            } finally {
                boolean wasCurrent = clientConnection != null && clientConnection.socket == socket;
                if (wasCurrent) {
                    clientConnection.close();
                    clientConnection = null;
                    JSObject disc = new JSObject();
                    disc.put("reason", "Disconnected from local table.");
                    notifyListeners("clientDisconnected", disc);
                }
            }
        });
    }

    @PluginMethod
    public void sendFromClient(PluginCall call) {
        String message = call.getString("message");
        ClientConnection conn = clientConnection;
        if (message == null || conn == null || conn.closed) {
            call.reject("Not connected to a local table.");
            return;
        }
        executor.execute(() -> {
            try {
                conn.sendText(message);
                call.resolve();
            } catch (IOException err) {
                conn.close();
                call.reject("Failed to send message: " + err.getMessage(), err);
            }
        });
    }

    @PluginMethod
    public void disconnectClientSocket(PluginCall call) {
        disconnectClientSocketInternal(true);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopHostInternal();
        stopDiscoveryInternal();
        disconnectClientSocketInternal(false);
        if (getActivity() != null) {
            getActivity().runOnUiThread(() ->
                getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            );
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    // ── Server Socket Loop ─────────────────────────────────────────────────────

    private void handleAcceptedSocket(Socket socket) {
        String clientId = "c_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        PeerConnection peer = null;
        try {
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            if (!performServerHandshake(in, out)) {
                socket.close();
                return;
            }
            peer = new PeerConnection(clientId, socket);
            peers.put(clientId, peer);

            JSObject connected = new JSObject();
            connected.put("clientId", clientId);
            if (socket.getInetAddress() != null) {
                connected.put("address", socket.getInetAddress().getHostAddress());
            }
            notifyListeners("peerConnected", connected);

            final PeerConnection activePeer = peer;
            readFrameLoop(
                in,
                true,
                new FrameHandler() {
                    @Override
                    public void onText(String text) {
                        JSObject event = new JSObject();
                        event.put("clientId", clientId);
                        event.put("message", text);
                        notifyListeners("peerMessage", event);
                    }

                    @Override
                    public void onPing(byte[] payload) {
                        activePeer.sendPong(payload);
                    }
                }
            );
        } catch (IOException ignored) {
            // Peer dropped or timed out.
        } finally {
            peers.remove(clientId);
            if (peer != null) {
                peer.close();
                emitPeerDisconnected(clientId);
            } else {
                try {
                    socket.close();
                } catch (IOException ignored) {}
            }
        }
    }

    private void emitPeerDisconnected(String clientId) {
        JSObject event = new JSObject();
        event.put("clientId", clientId);
        notifyListeners("peerDisconnected", event);
    }

    private void stopHostInternal() {
        hosting = false;
        unregisterNsdService();
        ServerSocket s = serverSocket;
        serverSocket = null;
        if (s != null) {
            try {
                s.close();
            } catch (IOException ignored) {}
        }
        for (PeerConnection peer : peers.values()) {
            peer.close();
        }
        peers.clear();
    }

    private void disconnectClientSocketInternal(boolean notify) {
        ClientConnection conn = clientConnection;
        clientConnection = null;
        if (conn != null) {
            conn.close();
            if (notify) {
                JSObject disc = new JSObject();
                disc.put("reason", "Left local table.");
                notifyListeners("clientDisconnected", disc);
            }
        }
    }

    // ── NSD / mDNS ─────────────────────────────────────────────────────────────

    private void ensureNsdManager() {
        if (nsdManager == null && getContext() != null) {
            nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        }
    }

    private void registerNsdService(String roomName, String roomId, int port) {
        try {
            ensureNsdManager();
            if (nsdManager == null) return;
            unregisterNsdService();

            String safeCode = roomId == null
                ? ""
                : roomId.replaceAll("[^A-Z0-9]", "").toUpperCase(Locale.US);
            String safeName = (roomName == null ? "UNO" : roomName)
                .replaceAll("[^a-zA-Z0-9 ]", "")
                .trim();
            if (safeName.isEmpty()) safeName = "UNO";
            String serviceName = safeCode.isEmpty()
                ? "UNO " + safeName
                : "UNO-" + safeCode + " " + safeName;
            if (serviceName.length() > 40) {
                serviceName = serviceName.substring(0, 40);
            }

            NsdServiceInfo info = new NsdServiceInfo();
            info.setServiceName(serviceName);
            info.setServiceType(SERVICE_TYPE);
            info.setPort(port);

            registrationListener = new NsdManager.RegistrationListener() {
                @Override
                public void onServiceRegistered(NsdServiceInfo nsdServiceInfo) {
                    registeredServiceName = nsdServiceInfo.getServiceName();
                }

                @Override
                public void onRegistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {
                    registeredServiceName = null;
                }

                @Override
                public void onServiceUnregistered(NsdServiceInfo arg0) {
                    registeredServiceName = null;
                }

                @Override
                public void onUnregistrationFailed(NsdServiceInfo serviceInfo, int errorCode) {}
            };
            nsdManager.registerService(info, NsdManager.PROTOCOL_DNS_SD, registrationListener);
        } catch (Exception ignored) {
            // Best-effort; QR and manual IP work even when NSD fails on hotspot.
        }
    }

    private void unregisterNsdService() {
        if (nsdManager != null && registrationListener != null) {
            try {
                nsdManager.unregisterService(registrationListener);
            } catch (Exception ignored) {}
        }
        registrationListener = null;
        registeredServiceName = null;
    }

    private void emitResolvedService(NsdServiceInfo resolved, InetAddress host) {
        if (host == null) return;
        String ip = host.getHostAddress();
        if (ip == null || ip.contains(":")) return;
        String serviceName = resolved.getServiceName();
        JSObject event = new JSObject();
        event.put("id", serviceName);
        event.put("name", friendlyServiceName(serviceName));
        event.put("host", ip);
        event.put("port", resolved.getPort());
        String roomCode = extractRoomCode(serviceName);
        if (roomCode != null) {
            event.put("roomId", roomCode);
        }
        notifyListeners("peerFound", event);
    }

    private void resolveServiceModern(NsdServiceInfo serviceInfo) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || nsdManager == null) {
            return;
        }
        String name = serviceInfo.getServiceName();
        if (name == null) return;
        unregisterModernCallback(name);
        try {
            NsdManager.ServiceInfoCallback callback = new NsdManager.ServiceInfoCallback() {
                @Override
                public void onServiceInfoCallbackRegistrationFailed(int errorCode) {
                    infoCallbacks.remove(name);
                }

                @Override
                public void onServiceUpdated(NsdServiceInfo updated) {
                    List<InetAddress> hosts = updated.getHostAddresses();
                    InetAddress ipv4 = null;
                    for (InetAddress addr : hosts) {
                        if (addr instanceof Inet4Address) {
                            ipv4 = addr;
                            break;
                        }
                    }
                    emitResolvedService(updated, ipv4);
                }

                @Override
                public void onServiceLost() {
                    infoCallbacks.remove(name);
                    JSObject event = new JSObject();
                    event.put("id", name);
                    notifyListeners("peerLost", event);
                }

                @Override
                public void onServiceInfoCallbackUnregistered() {
                    infoCallbacks.remove(name);
                }
            };
            infoCallbacks.put(name, callback);
            nsdManager.registerServiceInfoCallback(serviceInfo, executor, callback);
        } catch (Exception ignored) {
            infoCallbacks.remove(name);
        }
    }

    @SuppressWarnings("deprecation")
    private void resolveServiceLegacy(NsdServiceInfo serviceInfo) {
        if (nsdManager == null) return;
        try {
            nsdManager.resolveService(
                serviceInfo,
                new NsdManager.ResolveListener() {
                    @Override
                    public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                    @Override
                    public void onServiceResolved(NsdServiceInfo resolved) {
                        emitResolvedService(resolved, resolved.getHost());
                    }
                }
            );
        } catch (Exception ignored) {
            // Older Android builds throw when concurrent resolves collide.
        }
    }

    private void unregisterModernCallback(String name) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || nsdManager == null) {
            return;
        }
        NsdManager.ServiceInfoCallback cb = infoCallbacks.remove(name);
        if (cb != null) {
            try {
                nsdManager.unregisterServiceInfoCallback(cb);
            } catch (Exception ignored) {}
        }
    }

    private void stopDiscoveryInternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && nsdManager != null) {
            for (NsdManager.ServiceInfoCallback cb : infoCallbacks.values()) {
                try {
                    nsdManager.unregisterServiceInfoCallback(cb);
                } catch (Exception ignored) {}
            }
        }
        infoCallbacks.clear();
        if (nsdManager != null && discoveryListener != null) {
            try {
                nsdManager.stopServiceDiscovery(discoveryListener);
            } catch (Exception ignored) {}
        }
        discoveryListener = null;
        releaseMulticastLock();
    }

    private void acquireMulticastLock() {
        try {
            if (multicastLock == null && getContext() != null) {
                WifiManager wifi = (WifiManager) getContext()
                    .getApplicationContext()
                    .getSystemService(Context.WIFI_SERVICE);
                if (wifi != null) {
                    multicastLock = wifi.createMulticastLock("uno-local-lan");
                    multicastLock.setReferenceCounted(false);
                }
            }
            if (multicastLock != null && !multicastLock.isHeld()) {
                multicastLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseMulticastLock() {
        try {
            if (multicastLock != null && multicastLock.isHeld()) {
                multicastLock.release();
            }
        } catch (Exception ignored) {}
    }

    private static String extractRoomCode(String serviceName) {
        if (serviceName == null || !serviceName.startsWith("UNO-")) return null;
        String rest = serviceName.substring(4);
        int space = rest.indexOf(' ');
        String candidate = (space >= 0 ? rest.substring(0, space) : rest)
            .toUpperCase(Locale.US);
        return candidate.matches("^[A-Z0-9]{6}$") ? candidate : null;
    }

    private static String friendlyServiceName(String serviceName) {
        if (serviceName == null) return "UNO table";
        if (serviceName.startsWith("UNO-")) {
            int space = serviceName.indexOf(' ');
            if (space >= 0 && space + 1 < serviceName.length()) {
                return serviceName.substring(space + 1).trim();
            }
        }
        return serviceName;
    }

    // ── Local IPv4 Discovery ───────────────────────────────────────────────────

    private static List<AddressEntry> collectLocalAddresses() {
        List<AddressEntry> result = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces == null) return result;
            for (NetworkInterface nif : Collections.list(interfaces)) {
                if (!nif.isUp() || nif.isLoopback()) continue;
                String name = nif.getName() == null ? "" : nif.getName().toLowerCase(Locale.US);
                boolean hotspot =
                    name.startsWith("ap") ||
                    name.startsWith("swlan") ||
                    name.startsWith("softap") ||
                    name.startsWith("rndis") ||
                    name.startsWith("tether") ||
                    name.startsWith("bt-pan") ||
                    name.equals("wlan1");
                Enumeration<InetAddress> addrs = nif.getInetAddresses();
                for (InetAddress addr : Collections.list(addrs)) {
                    if (!(addr instanceof Inet4Address) || addr.isLoopbackAddress()) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null || ip.startsWith("169.254.")) continue;
                    result.add(new AddressEntry(ip, name, hotspot));
                }
            }
        } catch (Exception ignored) {}

        result.sort(
            Comparator
                .comparing((AddressEntry e) -> !e.isHotspot)
                .thenComparing(e -> !e.address.startsWith("192.168."))
                .thenComparing(e -> e.address)
        );
        return result;
    }

    private static JSArray toAddressArray(List<AddressEntry> entries) {
        JSArray arr = new JSArray();
        for (AddressEntry entry : entries) {
            JSObject obj = new JSObject();
            obj.put("address", entry.address);
            obj.put("interfaceName", entry.interfaceName);
            obj.put("isHotspot", entry.isHotspot);
            arr.put(obj);
        }
        return arr;
    }

    // ── RFC 6455 WebSocket Implementation ──────────────────────────────────────

    private interface FrameHandler {
        void onText(String text);
        void onPing(byte[] payload);
    }

    private static String readHttpHeaders(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int matched = 0;
        byte[] end = new byte[] { '\r', '\n', '\r', '\n' };
        while (buf.size() < 16384) {
            int b = in.read();
            if (b == -1) throw new EOFException("Connection closed during handshake");
            buf.write(b);
            if (b == end[matched]) {
                matched += 1;
                if (matched == 4) {
                    return buf.toString(StandardCharsets.US_ASCII.name());
                }
            } else {
                matched = (b == '\r') ? 1 : 0;
            }
        }
        throw new IOException("Handshake header too large");
    }

    private static String computeAcceptKey(String key) throws IOException {
        try {
            MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
            byte[] digest = sha1.digest((key.trim() + WS_MAGIC).getBytes(StandardCharsets.US_ASCII));
            return Base64.encodeToString(digest, Base64.NO_WRAP);
        } catch (Exception err) {
            throw new IOException("SHA-1 unavailable", err);
        }
    }

    private static boolean performServerHandshake(InputStream in, OutputStream out)
        throws IOException {
        String headers = readHttpHeaders(in);
        if (!headers.startsWith("GET ")) {
            String resp =
                "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 29\r\nConnection: close\r\n\r\nUNO Local Table WebSocket API";
            out.write(resp.getBytes(StandardCharsets.US_ASCII));
            out.flush();
            return false;
        }
        Matcher matcher = WS_KEY_PATTERN.matcher(headers);
        if (!matcher.find()) {
            out.write(
                "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n".getBytes(
                    StandardCharsets.US_ASCII
                )
            );
            out.flush();
            return false;
        }
        String accept = computeAcceptKey(matcher.group(1));
        String response =
            "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Accept: " + accept + "\r\n\r\n";
        out.write(response.getBytes(StandardCharsets.US_ASCII));
        out.flush();
        return true;
    }

    private void performClientHandshake(Socket socket, String host, int port)
        throws IOException {
        byte[] nonce = new byte[16];
        random.nextBytes(nonce);
        String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
        String expectedAccept = computeAcceptKey(key);

        String request =
            "GET / HTTP/1.1\r\n" +
            "Host: " + host + ":" + port + "\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            "Sec-WebSocket-Key: " + key + "\r\n" +
            "Sec-WebSocket-Version: 13\r\n\r\n";
        OutputStream out = socket.getOutputStream();
        out.write(request.getBytes(StandardCharsets.US_ASCII));
        out.flush();

        String headers = readHttpHeaders(socket.getInputStream());
        if (!headers.startsWith("HTTP/1.1 101") && !headers.startsWith("HTTP/1.0 101")) {
            throw new IOException("Host rejected WebSocket upgrade");
        }
        Matcher matcher = WS_ACCEPT_PATTERN.matcher(headers);
        if (!matcher.find() || !expectedAccept.equals(matcher.group(1).trim())) {
            throw new IOException("Invalid WebSocket accept header");
        }
    }

    private static void readFully(InputStream in, byte[] target, int offset, int length)
        throws IOException {
        int total = 0;
        while (total < length) {
            int read = in.read(target, offset + total, length - total);
            if (read == -1) throw new EOFException("Unexpected EOF");
            total += read;
        }
    }

    private static void readFrameLoop(
        InputStream in,
        boolean expectMasked,
        FrameHandler handler
    ) throws IOException {
        ByteArrayOutputStream fragmentBuffer = new ByteArrayOutputStream();
        int fragmentOpcode = -1;

        while (true) {
            int b0 = in.read();
            if (b0 == -1) return;
            int b1 = in.read();
            if (b1 == -1) return;

            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0F;
            boolean masked = (b1 & 0x80) != 0;
            long payloadLen = b1 & 0x7F;

            if (payloadLen == 126) {
                byte[] ext = new byte[2];
                readFully(in, ext, 0, 2);
                payloadLen = ((ext[0] & 0xFF) << 8) | (ext[1] & 0xFF);
            } else if (payloadLen == 127) {
                byte[] ext = new byte[8];
                readFully(in, ext, 0, 8);
                payloadLen = 0;
                for (int i = 0; i < 8; i++) {
                    payloadLen = (payloadLen << 8) | (ext[i] & 0xFF);
                }
            }

            if (payloadLen < 0 || payloadLen > MAX_FRAME_BYTES) {
                throw new IOException("WebSocket frame exceeds limit");
            }
            if (expectMasked && !masked) {
                throw new IOException("Client frame must be masked");
            }

            byte[] mask = null;
            if (masked) {
                mask = new byte[4];
                readFully(in, mask, 0, 4);
            }

            byte[] payload = new byte[(int) payloadLen];
            if (payload.length > 0) {
                readFully(in, payload, 0, payload.length);
                if (mask != null) {
                    for (int i = 0; i < payload.length; i++) {
                        payload[i] = (byte) (payload[i] ^ mask[i % 4]);
                    }
                }
            }

            if (opcode == 0x8) {
                return;
            } else if (opcode == 0x9) {
                handler.onPing(payload);
            } else if (opcode == 0xA) {
                // Pong ignored.
            } else if (opcode == 0x1 || opcode == 0x0) {
                if (opcode == 0x1) {
                    fragmentBuffer.reset();
                    fragmentOpcode = 0x1;
                }
                if (fragmentOpcode == 0x1) {
                    if (fragmentBuffer.size() + payload.length > MAX_FRAME_BYTES) {
                        throw new IOException("Fragmented message exceeds limit");
                    }
                    fragmentBuffer.write(payload);
                    if (fin) {
                        String text = fragmentBuffer.toString(StandardCharsets.UTF_8.name());
                        fragmentBuffer.reset();
                        fragmentOpcode = -1;
                        handler.onText(text);
                    }
                }
            }
        }
    }

    private static void writeFrame(
        OutputStream out,
        int opcode,
        byte[] payload,
        boolean maskPayload,
        SecureRandom rng
    ) throws IOException {
        out.write(0x80 | (opcode & 0x0F));
        int maskBit = maskPayload ? 0x80 : 0x00;
        int len = payload.length;

        if (len < 126) {
            out.write(maskBit | len);
        } else if (len <= 0xFFFF) {
            out.write(maskBit | 126);
            out.write((len >>> 8) & 0xFF);
            out.write(len & 0xFF);
        } else {
            out.write(maskBit | 127);
            long longLen = len;
            for (int i = 7; i >= 0; i--) {
                out.write((int) ((longLen >>> (i * 8)) & 0xFF));
            }
        }

        if (maskPayload && rng != null) {
            byte[] mask = new byte[4];
            rng.nextBytes(mask);
            out.write(mask);
            byte[] masked = new byte[len];
            for (int i = 0; i < len; i++) {
                masked[i] = (byte) (payload[i] ^ mask[i % 4]);
            }
            out.write(masked);
        } else if (len > 0) {
            out.write(payload);
        }
        out.flush();
    }
}
