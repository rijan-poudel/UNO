import UIKit
import Capacitor

/// Custom bridge view controller that registers the app-local LocalLan plugin
/// without needing CocoaPods or an external Swift package.
class UnoBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(LocalLanPlugin())
    }
}
