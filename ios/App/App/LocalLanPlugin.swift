import Foundation
import UIKit
import Capacitor
import Network
import Darwin

/// Capacitor plugin providing offline Wi-Fi / hotspot multiplayer on iOS.
/// Uses Apple's built-in Network.framework (NWListener / NWConnection with
/// WebSocket protocol + Bonjour) with zero external dependencies and no ATS relaxations.
@objc(LocalLanPlugin)
public class LocalLanPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LocalLanPlugin"
    public let jsName = "LocalLan"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startHost", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopHost", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendToClient", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "broadcast", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnectClient", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getLocalAddresses", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setKeepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openHotspotSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connectClient", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendFromClient", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disconnectClientSocket", returnType: CAPPluginReturnPromise)
    ]

    private static let bonjourType = "_uno-local._tcp."
    private static let defaultPort: UInt16 = 8787
    private let queue = DispatchQueue(label: "np.com.rijanpoudel.uno.locallan")

    private var listener: NWListener?
    private var peers: [String: NWConnection] = [:]
    private var registeredServiceName: String?

    private var clientConnection: NWConnection?
    private var serviceBrowser: NetServiceBrowser?
    private var resolvingServices: [String: NetService] = [:]

    deinit {
        stopHostInternal()
        stopDiscoveryInternal()
        disconnectClientInternal(notify: false)
    }

    // MARK: - Host

    @objc public func startHost(_ call: CAPPluginCall) {
        let requested = call.getInt("port") ?? Int(Self.defaultPort)
        let portValue = UInt16(clamping: max(1024, min(65535, requested)))
        let roomId = call.getString("roomId") ?? ""
        let roomName = call.getString("roomName") ?? "UNO"

        queue.async { [weak self] in
            guard let self = self else { return }
            self.stopHostInternal()
            self.beginListening(
                port: NWEndpoint.Port(rawValue: portValue),
                roomName: roomName,
                roomId: roomId,
                allowFallback: true,
                call: call
            )
        }
    }

    private func beginListening(
        port: NWEndpoint.Port?,
        roomName: String,
        roomId: String,
        allowFallback: Bool,
        call: CAPPluginCall
    ) {
        let parameters = makeWebSocketParameters()
        let newListener: NWListener
        do {
            if let port = port {
                newListener = try NWListener(using: parameters, on: port)
            } else {
                newListener = try NWListener(using: parameters)
            }
        } catch {
            if allowFallback && port != nil {
                beginListening(
                    port: nil,
                    roomName: roomName,
                    roomId: roomId,
                    allowFallback: false,
                    call: call
                )
            } else {
                call.reject("Could not start local server: \(error.localizedDescription)")
            }
            return
        }

        let serviceName = makeServiceName(roomName: roomName, roomId: roomId)
        registeredServiceName = serviceName
        newListener.service = NWListener.Service(name: serviceName, type: Self.bonjourType)

        var resolved = false
        newListener.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                guard !resolved else { return }
                resolved = true
                let actualPort = Int(newListener.port?.rawValue ?? Self.defaultPort)
                let addresses = self.collectLocalAddresses()
                let primaryHost = addresses.first?["address"] as? String ?? "127.0.0.1"
                call.resolve([
                    "host": primaryHost,
                    "port": actualPort,
                    "addresses": addresses
                ])
            case .failed(let error):
                guard !resolved else { return }
                resolved = true
                newListener.cancel()
                if self.listener === newListener {
                    self.listener = nil
                    self.registeredServiceName = nil
                }
                if allowFallback && port != nil {
                    self.beginListening(
                        port: nil,
                        roomName: roomName,
                        roomId: roomId,
                        allowFallback: false,
                        call: call
                    )
                } else {
                    call.reject("Could not start local server: \(error.localizedDescription)")
                }
            default:
                break
            }
        }

        newListener.newConnectionHandler = { [weak self] connection in
            self?.acceptPeer(connection)
        }

        listener = newListener
        newListener.start(queue: queue)
    }

    private func acceptPeer(_ connection: NWConnection) {
        let clientId = "c_" + UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(10)
        peers[clientId] = connection

        connection.stateUpdateHandler = { [weak self] state in
            guard let self = self else { return }
            switch state {
            case .ready:
                var payload: [String: Any] = ["clientId": clientId]
                if case let .hostPort(host, _) = connection.endpoint {
                    payload["address"] = "\(host)"
                }
                self.notifyListeners("peerConnected", data: payload)
                self.receivePeerMessage(clientId: clientId, connection: connection)
            case .failed, .cancelled:
                self.removePeer(clientId)
            default:
                break
            }
        }
        connection.start(queue: queue)
    }

    private func receivePeerMessage(clientId: String, connection: NWConnection) {
        connection.receiveMessage { [weak self] data, context, _, error in
            guard let self = self else { return }
            if let error = error {
                _ = error
                self.removePeer(clientId)
                return
            }
            if let data = data,
               !data.isEmpty,
               let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata,
               metadata.opcode == .text,
               let text = String(data: data, encoding: .utf8) {
                self.notifyListeners("peerMessage", data: [
                    "clientId": clientId,
                    "message": text
                ])
            }
            if self.peers[clientId] === connection {
                self.receivePeerMessage(clientId: clientId, connection: connection)
            }
        }
    }

    private func removePeer(_ clientId: String) {
        guard let connection = peers.removeValue(forKey: clientId) else { return }
        connection.cancel()
        notifyListeners("peerDisconnected", data: ["clientId": clientId])
    }

    @objc public func stopHost(_ call: CAPPluginCall) {
        queue.async { [weak self] in
            self?.stopHostInternal()
            call.resolve()
        }
    }

    private func stopHostInternal() {
        listener?.cancel()
        listener = nil
        registeredServiceName = nil
        for (_, connection) in peers {
            connection.cancel()
        }
        peers.removeAll()
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = false
        }
    }

    @objc public func sendToClient(_ call: CAPPluginCall) {
        guard let clientId = call.getString("clientId"),
              let message = call.getString("message") else {
            call.reject("Missing clientId or message.")
            return
        }
        queue.async { [weak self] in
            guard let self = self, let connection = self.peers[clientId] else {
                call.resolve()
                return
            }
            self.sendText(message, on: connection) { [weak self] error in
                if error != nil {
                    self?.removePeer(clientId)
                }
                call.resolve()
            }
        }
    }

    @objc public func broadcast(_ call: CAPPluginCall) {
        guard let message = call.getString("message") else {
            call.reject("Missing message.")
            return
        }
        queue.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            for (clientId, connection) in self.peers {
                self.sendText(message, on: connection) { [weak self] error in
                    if error != nil {
                        self?.removePeer(clientId)
                    }
                }
            }
            call.resolve()
        }
    }

    @objc public func disconnectClient(_ call: CAPPluginCall) {
        let clientId = call.getString("clientId")
        queue.async { [weak self] in
            if let clientId = clientId {
                self?.removePeer(clientId)
            }
            call.resolve()
        }
    }

    @objc public func getLocalAddresses(_ call: CAPPluginCall) {
        let addresses = collectLocalAddresses()
        call.resolve(["addresses": addresses])
    }

    @objc public func setKeepAwake(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = enabled
            call.resolve()
        }
    }

    @objc public func openHotspotSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
            }
            call.resolve()
        }
    }

    // MARK: - Discovery (Bonjour via NetServiceBrowser)

    @objc public func startDiscovery(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.stopDiscoveryInternal()
            let browser = NetServiceBrowser()
            browser.delegate = self
            self.serviceBrowser = browser
            browser.searchForServices(ofType: Self.bonjourType, inDomain: "local.")
            call.resolve()
        }
    }

    @objc public func stopDiscovery(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.stopDiscoveryInternal()
            call.resolve()
        }
    }

    private func stopDiscoveryInternal() {
        serviceBrowser?.stop()
        serviceBrowser = nil
        for (_, service) in resolvingServices {
            service.stop()
        }
        resolvingServices.removeAll()
    }

    // MARK: - Client

    @objc public func connectClient(_ call: CAPPluginCall) {
        guard let host = call.getString("host")?.trimmingCharacters(in: .whitespacesAndNewlines),
              !host.isEmpty else {
            call.reject("Missing host address.")
            return
        }
        let portInt = call.getInt("port") ?? Int(Self.defaultPort)
        let portValue = UInt16(clamping: max(1024, min(65535, portInt)))
        guard let url = URL(string: "ws://\(host):\(portValue)/") else {
            call.reject("Invalid host address or port.")
            return
        }

        queue.async { [weak self] in
            guard let self = self else { return }
            self.disconnectClientInternal(notify: false)

            let connection = NWConnection(to: NWEndpoint.url(url), using: self.makeWebSocketParameters())
            self.clientConnection = connection

            var resolved = false
            connection.stateUpdateHandler = { [weak self] state in
                guard let self = self else { return }
                switch state {
                case .ready:
                    if !resolved {
                        resolved = true
                        self.notifyListeners("clientConnected", data: [
                            "host": host,
                            "port": Int(portValue)
                        ])
                        call.resolve()
                    }
                    self.receiveClientMessage(connection: connection)
                case .failed(let error):
                    if !resolved {
                        resolved = true
                        call.reject("Could not connect to local table: \(error.localizedDescription)")
                    } else {
                        self.notifyListeners("clientError", data: [
                            "message": error.localizedDescription
                        ])
                    }
                    if self.clientConnection === connection {
                        self.clientConnection = nil
                        self.notifyListeners("clientDisconnected", data: [
                            "reason": "Disconnected from local table."
                        ])
                    }
                case .cancelled:
                    if !resolved {
                        resolved = true
                        call.reject("Connection cancelled.")
                    }
                    if self.clientConnection === connection {
                        self.clientConnection = nil
                        self.notifyListeners("clientDisconnected", data: [
                            "reason": "Left local table."
                        ])
                    }
                default:
                    break
                }
            }
            connection.start(queue: self.queue)
        }
    }

    private func receiveClientMessage(connection: NWConnection) {
        connection.receiveMessage { [weak self] data, context, _, error in
            guard let self = self else { return }
            if error != nil {
                if self.clientConnection === connection {
                    self.disconnectClientInternal(notify: true)
                }
                return
            }
            if let data = data,
               !data.isEmpty,
               let metadata = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata,
               metadata.opcode == .text,
               let text = String(data: data, encoding: .utf8) {
                self.notifyListeners("clientMessage", data: ["message": text])
            }
            if self.clientConnection === connection {
                self.receiveClientMessage(connection: connection)
            }
        }
    }

    @objc public func sendFromClient(_ call: CAPPluginCall) {
        guard let message = call.getString("message") else {
            call.reject("Missing message.")
            return
        }
        queue.async { [weak self] in
            guard let self = self, let connection = self.clientConnection else {
                call.reject("Not connected to a local table.")
                return
            }
            self.sendText(message, on: connection) { error in
                if let error = error {
                    call.reject("Failed to send message: \(error.localizedDescription)")
                } else {
                    call.resolve()
                }
            }
        }
    }

    @objc public func disconnectClientSocket(_ call: CAPPluginCall) {
        queue.async { [weak self] in
            self?.disconnectClientInternal(notify: true)
            call.resolve()
        }
    }

    private func disconnectClientInternal(notify: Bool) {
        guard let connection = clientConnection else { return }
        clientConnection = nil
        connection.cancel()
        if notify {
            notifyListeners("clientDisconnected", data: ["reason": "Left local table."])
        }
    }

    // MARK: - Helpers

    private func makeWebSocketParameters() -> NWParameters {
        let wsOptions = NWProtocolWebSocket.Options()
        wsOptions.autoReplyPing = true
        let tcpOptions = NWProtocolTCP.Options()
        tcpOptions.noDelay = true
        let params = NWParameters(tls: nil, tcp: tcpOptions)
        params.defaultProtocolStack.applicationProtocols.insert(wsOptions, at: 0)
        return params
    }

    private func sendText(
        _ message: String,
        on connection: NWConnection,
        completion: @escaping (NWError?) -> Void
    ) {
        guard let data = message.data(using: .utf8) else {
            completion(nil)
            return
        }
        let metadata = NWProtocolWebSocket.Metadata(opcode: .text)
        let context = NWConnection.ContentContext(
            identifier: "uno-text",
            metadata: [metadata]
        )
        connection.send(
            content: data,
            contentContext: context,
            isComplete: true,
            completion: .contentProcessed(completion)
        )
    }

    private func makeServiceName(roomName: String, roomId: String) -> String {
        let safeCode = roomId
            .uppercased()
            .filter { $0.isLetter || $0.isNumber }
        let safeName = roomName
            .filter { $0.isLetter || $0.isNumber || $0 == " " }
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let label = safeName.isEmpty ? "UNO" : safeName
        let raw = safeCode.isEmpty ? "UNO \(label)" : "UNO-\(safeCode) \(label)"
        return String(raw.prefix(40))
    }

    private func collectLocalAddresses() -> [[String: Any]] {
        var entries: [(address: String, iface: String, isHotspot: Bool)] = []
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddr) == 0, let first = ifaddr else {
            return []
        }
        defer { freeifaddrs(ifaddr) }

        var ptr: UnsafeMutablePointer<ifaddrs>? = first
        while let current = ptr {
            let flags = Int32(current.pointee.ifa_flags)
            let isUp = (flags & (IFF_UP | IFF_RUNNING)) == (IFF_UP | IFF_RUNNING)
            let isLoopback = (flags & IFF_LOOPBACK) != 0

            if isUp && !isLoopback, let addr = current.pointee.ifa_addr, addr.pointee.sa_family == UInt8(AF_INET) {
                var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                if getnameinfo(
                    addr,
                    socklen_t(addr.pointee.sa_len),
                    &hostname,
                    socklen_t(hostname.count),
                    nil,
                    0,
                    NI_NUMERICHOST
                ) == 0 {
                    let ip = String(cString: hostname)
                    let name = String(cString: current.pointee.ifa_name).lowercased()
                    if !ip.hasPrefix("169.254.") {
                        let hotspot = name.hasPrefix("bridge") || name.hasPrefix("ap")
                        entries.append((address: ip, iface: name, isHotspot: hotspot))
                    }
                }
            }
            ptr = current.pointee.ifa_next
        }

        entries.sort { a, b in
            if a.isHotspot != b.isHotspot { return a.isHotspot && !b.isHotspot }
            let aPrivate = a.address.hasPrefix("192.168.") || a.address.hasPrefix("172.20.")
            let bPrivate = b.address.hasPrefix("192.168.") || b.address.hasPrefix("172.20.")
            if aPrivate != bPrivate { return aPrivate && !bPrivate }
            return a.address < b.address
        }

        return entries.map {
            [
                "address": $0.address,
                "interfaceName": $0.iface,
                "isHotspot": $0.isHotspot
            ]
        }
    }

    private func extractRoomCode(from serviceName: String) -> String? {
        guard serviceName.hasPrefix("UNO-") else { return nil }
        let rest = serviceName.dropFirst(4)
        let candidate = String(rest.prefix { $0 != " " }).uppercased()
        guard candidate.count == 6,
              candidate.allSatisfy({ $0.isLetter || $0.isNumber }) else {
            return nil
        }
        return candidate
    }

    private func friendlyServiceName(from serviceName: String) -> String {
        if serviceName.hasPrefix("UNO-"), let space = serviceName.firstIndex(of: " ") {
            let suffix = serviceName[serviceName.index(after: space)...].trimmingCharacters(in: .whitespaces)
            if !suffix.isEmpty { return suffix }
        }
        return serviceName
    }
}

// MARK: - NetServiceBrowserDelegate / NetServiceDelegate

extension LocalLanPlugin: NetServiceBrowserDelegate, NetServiceDelegate {
    public func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        if let own = registeredServiceName, service.name == own {
            return
        }
        resolvingServices[service.name] = service
        service.delegate = self
        service.resolve(withTimeout: 5.0)
    }

    public func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
        resolvingServices.removeValue(forKey: service.name)
        notifyListeners("peerLost", data: ["id": service.name])
    }

    public func netServiceDidResolveAddress(_ sender: NetService) {
        guard let addresses = sender.addresses else { return }
        var ipv4: String?
        for data in addresses {
            data.withUnsafeBytes { rawBuffer in
                guard let sa = rawBuffer.baseAddress?.assumingMemoryBound(to: sockaddr.self),
                      sa.pointee.sa_family == UInt8(AF_INET) else {
                    return
                }
                var hostBuffer = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                if getnameinfo(
                    sa,
                    socklen_t(sa.pointee.sa_len),
                    &hostBuffer,
                    socklen_t(hostBuffer.count),
                    nil,
                    0,
                    NI_NUMERICHOST
                ) == 0 {
                    ipv4 = String(cString: hostBuffer)
                }
            }
            if ipv4 != nil { break }
        }
        guard let host = ipv4 else { return }
        var event: [String: Any] = [
            "id": sender.name,
            "name": friendlyServiceName(from: sender.name),
            "host": host,
            "port": sender.port
        ]
        if let code = extractRoomCode(from: sender.name) {
            event["roomId"] = code
        }
        notifyListeners("peerFound", data: event)
    }
}
