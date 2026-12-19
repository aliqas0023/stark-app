#!/usr/bin/env bash
# Builds and runs the engine tests on a desktop machine.
#   LLAMA_DIR   llama.cpp source with a static CPU build in build-host (default /tmp/llama.cpp)
#   TINY_MODEL  a small GGUF model (default /tmp/tinymodel/tiny.gguf)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
llama=${LLAMA_DIR:-/tmp/llama.cpp}
b=$llama/build-host
out=${TMPDIR:-/tmp}/stark-engine-test
g++ -std=c++17 -O1 -g -Wall -Wextra -fsanitize=address,undefined -fno-omit-frame-pointer \
  -I"$here/../include" -I"$here/../src" -I"$llama/include" -I"$llama/ggml/include" \
  "$here/engine_test.cpp" "$here/../src/stark_engine.cpp" \
  "$b/src/libllama.a" "$b/ggml/src/libggml.a" "$b/ggml/src/libggml-cpu.a" "$b/ggml/src/libggml-base.a" \
  -lpthread -ldl -lm -o "$out"
"$out" "${TINY_MODEL:-/tmp/tinymodel/tiny.gguf}"
