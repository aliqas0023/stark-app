# Native offline brain Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Run the offline brain natively (Metal on iPhone, all cores on Android) with automatic fallback, build iPhone with Xcode 27, and smooth the UI.

**Architecture:** A local Capacitor plugin `stark-llama` (in `plugins/stark-llama`) holds a C++ engine over llama.cpp shared by a Swift (iOS) and a Java/JNI (Android) wrapper. `www/local.js` prefers the plugin and falls back to wllama.

**Tech Stack:** llama.cpp b13501, Capacitor 9, Swift Package Manager, Gradle/CMake/NDK, GitHub Actions (xcode-27, ubuntu).

**Spec:** docs/superpowers/specs/2026-12-19-native-offline-brain-design.md

## Global Constraints
- llama.cpp tag `b13501` everywhere.
- iOS deployment target stays 16.0 for the app; the xcframework's own minimum is 16.4 (device is on iOS 27).
- Android ABI `arm64-v8a` only.
- Engine output is valid UTF-8 at every callback.
- Any native failure → wllama path, never a dead brain.

## Review Focus
- A multi-byte Arabic character split across two tokens must arrive whole.
- Stop pressed mid-answer: generation ends quickly and the next question still works (KV cache stays consistent).
- Prompt longer than the context: clear error code, JS retries with shorter history.
- Model file missing or corrupt: load returns an error, JS falls back.
- Second question in the same chat reuses the cached prefix.

---

### Task 1: C++ engine with tests (Linux)
**Files:** Create `plugins/stark-llama/cpp/include/stark_engine.h`, `cpp/src/stark_engine.cpp`, `cpp/src/stark_utf8.h`, Test `cpp/test/engine_test.cpp`, `cpp/test/run.sh`
**Produces:** C API `stark_backend_init(dir)`, `stark_load(path,n_ctx,n_threads,n_gpu_layers,err,len)`, `stark_generate(e,prompt,max,temp,top_p,top_k,repeat,cb,user)`, `stark_stop`, `stark_free`, `stark_reused_tokens`, `stark_backend_name`.
- [ ] Write tests: utf8 split/invalid/flush; load missing file → NULL + message; generate N tokens with tiny model; every chunk valid UTF-8; callback stop; prefix reuse > 0 on second call; too-long prompt → -2.
- [ ] Run `bash plugins/stark-llama/cpp/test/run.sh` → FAIL (no engine).
- [ ] Implement; run → PASS.
- [ ] Commit.

### Task 2: Plugin wrappers + JS
**Files:** `plugins/stark-llama/{package.json,Package.swift,ios/Sources/StarkLlamaPlugin/StarkLlamaPlugin.swift,android/**}`, `www/local.js`, `tests/local.test.js`, root `package.json`
**Consumes:** Task 1 C API. **Produces:** JS plugin `StarkLlama` with `load({path,nCtx})→{backend}`, `generate({prompt,maxTokens,...})` emitting `text` events `{text}` and resolving `{tokens,reused}`, `stop()`, `unload()`.
- [ ] Tests in `tests/local.test.js`: chatml prompt build (thinking off); native path streams text; native load failure falls back to wllama path; too-long (-2) retries with fewer messages.
- [ ] Run `npm test` → FAIL; implement; → PASS. e2e (`tests/e2e.py`) still passes (browser path).
- [ ] Commit.

### Task 3: CI — xcframework build, Xcode 27, Android NDK
**Files:** `.github/workflows/build.yml`
- [ ] iOS job on `xcode-27`, cache + build llama.xcframework from b13501 into `plugins/stark-llama/ios/llama.xcframework` before `cap sync`.
- [ ] Android: plugin CMake fetches llama.cpp b13501; release only from main.
- [ ] Push branch; read `ci-logs-*` → both success.

### Task 4: Smoothness
**Files:** `www/style.css`, `www/app.js`, `capacitor.config.json`
- [ ] Open on the last chat at start, hide splash right after first paint, keep animations to transform/opacity, honour reduced motion.
- [ ] e2e passes. Commit.

### Task 5: Merge, release, install
- [ ] Merge to main, CI green, release has both files; install via AltStore.
