import Foundation
import Capacitor
import StarkEngine

/// Stark's offline brain on iPhone: llama.cpp with every layer on the GPU (Metal).
/// One model at a time; answers run on a background queue and stream to the page as "text" events.
@objc(StarkLlamaPlugin)
public class StarkLlamaPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StarkLlamaPlugin"
    public let jsName = "StarkLlama"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "generate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unload", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "app.stark.llama", qos: .userInitiated)
    private let lock = NSLock()
    private var engine: OpaquePointer?
    private var loadedPath: String?
    private static var backendReady = false

    private var current: OpaquePointer? {
        lock.lock(); defer { lock.unlock() }
        return engine
    }

    private func setEngine(_ e: OpaquePointer?, path: String?) {
        lock.lock(); engine = e; loadedPath = path; lock.unlock()
    }

    @objc func load(_ call: CAPPluginCall) {
        guard let raw = call.getString("path"), !raw.isEmpty else { call.reject("no model path"); return }
        let path = raw.hasPrefix("file://") ? (URL(string: raw)?.path ?? raw) : raw
        let nCtx = Int32(call.getInt("nCtx") ?? 4096)
        queue.async {
            if !Self.backendReady { stark_backend_init(nil); Self.backendReady = true }
            if let e = self.current, self.loadedPath == path {
                call.resolve(["backend": String(cString: stark_backend_name(e))])
                return
            }
            if let old = self.current { self.setEngine(nil, path: nil); stark_free(old) }
            var err = [CChar](repeating: 0, count: 256)
            let cores = ProcessInfo.processInfo.activeProcessorCount
            let threads = Int32(max(2, min(4, cores - 2)))
            guard let e = stark_load(path, nCtx, threads, -1, &err, Int32(err.count)) else {
                call.reject(String(cString: err))
                return
            }
            self.setEngine(e, path: path)
            call.resolve(["backend": String(cString: stark_backend_name(e))])
        }
    }

    @objc func generate(_ call: CAPPluginCall) {
        guard let prompt = call.getString("prompt") else { call.reject("no prompt"); return }
        let id = call.getString("id") ?? ""
        let maxTokens = Int32(call.getInt("maxTokens") ?? 900)
        let temp = Float(call.getDouble("temp") ?? 0.7)
        let topP = Float(call.getDouble("topP") ?? 0.8)
        let topK = Int32(call.getInt("topK") ?? 20)
        let repeatPenalty = Float(call.getDouble("repeat") ?? 1.1)
        queue.async {
            guard let e = self.current else { call.reject("no model loaded"); return }
            let sink = TextSink(plugin: self, id: id)
            let user = Unmanaged.passRetained(sink).toOpaque()
            let made = stark_generate(e, prompt, maxTokens, temp, topP, topK, repeatPenalty, { user, text, len in
                guard let user = user, let text = text, len > 0 else { return 0 }
                let sink = Unmanaged<TextSink>.fromOpaque(user).takeUnretainedValue()
                let bytes = UnsafeRawBufferPointer(start: UnsafeRawPointer(text), count: Int(len))
                sink.add(String(decoding: bytes, as: UTF8.self))
                return 0
            }, user)
            Unmanaged<TextSink>.fromOpaque(user).release()
            sink.flush()
            if made < 0 {
                call.resolve(["code": Int(made)])
            } else {
                call.resolve(["tokens": Int(made), "reused": Int(stark_reused_tokens(e))])
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        if let e = current { stark_stop(e) }
        call.resolve()
    }

    @objc func unload(_ call: CAPPluginCall) {
        if let e = current { stark_stop(e) }
        queue.async {
            if let e = self.current { self.setEngine(nil, path: nil); stark_free(e) }
            call.resolve()
        }
    }

    fileprivate func send(id: String, text: String) {
        notifyListeners("text", data: ["id": id, "text": text])
    }
}

/// Gathers streamed text and hands it to the page a few times a second instead of once per token.
private final class TextSink {
    private weak var plugin: StarkLlamaPlugin?
    private let id: String
    private var buffer = ""
    private var last = DispatchTime.now().uptimeNanoseconds
    private static let every: UInt64 = 35_000_000

    init(plugin: StarkLlamaPlugin, id: String) {
        self.plugin = plugin
        self.id = id
    }

    func add(_ text: String) {
        buffer += text
        if DispatchTime.now().uptimeNanoseconds - last >= Self.every { flush() }
    }

    func flush() {
        last = DispatchTime.now().uptimeNanoseconds
        guard !buffer.isEmpty else { return }
        plugin?.send(id: id, text: buffer)
        buffer = ""
    }
}
