# Fast offline brain and smoother app (design)

Approved by the owner on 2026-12-19 ("سوي كلشي انت حجيته … اريدهم باداء عالي على كلا الانظمه").

## Why
The owner wants Stark on the iPhone 12 Pro Max (iOS 27) and the Honor tablet (Android) to feel strong, fast and smooth.
The online brain is already fast. The slow part is the offline brain: it runs llama.cpp as WebAssembly inside the
web view, on the CPU, most likely on one core, and the larger model can hit the web view's memory limit.

## Goals
- The offline brain runs natively: on iPhone with the GPU (Metal), on Android on all fast cores.
- If the native brain cannot start, the app falls back to the current in-page brain by itself.
- A follow-up question reuses the work already done on the earlier conversation (prompt cache), so replies start faster.
- The iPhone app is built with the iOS 27 tools (Xcode 27).
- The interface opens straight onto the last chat and its motion stays light.

## Non-goals
- No new models, no change to the online brain, no new features.
- No App Store distribution.

## Anti-goals
- Garbled Arabic: a reply must never show broken letters because a character was split across tokens.
- A crash with no way back: any native failure must leave the old brain working.

## Approaches
1. **Own native plugin around llama.cpp (chosen).** One small C++ engine shared by both systems, a Swift wrapper
   for iPhone linked against llama.cpp built for iOS with Metal, and a Java/JNI wrapper for Android building
   llama.cpp from source with the CPU variants. Most work, most control, and the C++ core can be tested here.
2. Ready-made `llama-cpp-capacitor` 0.1.5: its iOS side passes Swift strings straight into C through `dlsym`
   and has placeholder code. Rejected as likely to crash.
3. Keep wllama and make it multi-threaded: still no GPU and still bounded by the web view's memory. Small gain.

## Decisions
- llama.cpp pinned to tag `b13501` for both systems.
- iPhone: llama.xcframework built in CI from that tag (`build-xcframework.sh ios-device`), cached; all layers on Metal,
  CPU retry if the GPU path fails.
- Android: arm64-v8a only, `GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS` so each phone loads the fastest CPU code it supports.
- Prompt is built in JS in Qwen3's ChatML form with an empty think block (thinking off); the native side only
  tokenizes, decodes and samples. Sampling: penalties 1.1 over 64, top-k 20, top-p 0.8, temp 0.7.
- Context 4096, batch 512, prefix reuse of the KV cache between turns.
- Text leaves the engine only as complete UTF-8; invalid bytes become U+FFFD.

## Left to the builder
Exact thread counts, how often streamed text is pushed to the page, CSS details of the smoothness pass.
