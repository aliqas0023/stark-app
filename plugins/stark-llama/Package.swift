// swift-tools-version: 5.9
import PackageDescription

// llama.xcframework is built in CI from llama.cpp (see .github/workflows/build.yml) before the app is built.
let package = Package(
    name: "StarkLlama",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "StarkLlama",
            targets: ["StarkLlamaPlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .binaryTarget(
            name: "llama",
            path: "ios/llama.xcframework"),
        .target(
            name: "StarkEngine",
            dependencies: ["llama"],
            path: "cpp",
            exclude: ["test"],
            sources: ["src"],
            publicHeadersPath: "include"),
        .target(
            name: "StarkLlamaPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios"),
                "StarkEngine"
            ],
            path: "ios/Sources/StarkLlamaPlugin")
    ],
    cxxLanguageStandard: .cxx17
)
