import Foundation
import Capacitor

/// Lets Stark open a newer copy of its own interface that it downloaded (web update), and go back to the built-in one.
/// Capacitor reopens the chosen folder on every start until a new app version is installed.
@objc(StarkWebPlugin)
public class StarkWebPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StarkWebPlugin"
    public let jsName = "StarkWeb"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "useBundle", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "useBuiltIn", returnType: CAPPluginReturnPromise)
    ]

    /// Raise when web updates start needing native code this version does not have.
    static let nativeApi = 5   // 4: share sheet for PDF files; 5: reminders (@capacitor/local-notifications)

    private var controller: CAPBridgeViewController? { bridge?.viewController as? CAPBridgeViewController }

    @objc func info(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["nativeApi": Self.nativeApi, "path": self.controller?.getServerBasePath() ?? ""])
        }
    }

    @objc func useBundle(_ call: CAPPluginCall) {
        guard let raw = call.getString("path"), !raw.isEmpty else { call.reject("no path"); return }
        let path = raw.hasPrefix("file://") ? (URL(string: raw)?.path ?? raw) : raw
        guard FileManager.default.fileExists(atPath: (path as NSString).appendingPathComponent("index.html")) else {
            call.reject("the update is incomplete")
            return
        }
        KeyValueStore.standard["serverBasePath"] = path
        if call.getBool("now") ?? false {
            DispatchQueue.main.async { self.controller?.setServerBasePath(path: path) }
        }
        call.resolve()
    }

    @objc func useBuiltIn(_ call: CAPPluginCall) {
        KeyValueStore.standard["serverBasePath"] = nil as String?
        let builtIn = Bundle.main.url(forResource: "public", withExtension: nil)?.path ?? ""
        call.resolve()
        if !builtIn.isEmpty {
            DispatchQueue.main.async { self.controller?.setServerBasePath(path: builtIn) }
        }
    }
}
