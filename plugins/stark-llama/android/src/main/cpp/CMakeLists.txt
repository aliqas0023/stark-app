cmake_minimum_required(VERSION 3.22.1)
project(stark_llama C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# plugins/stark-llama
get_filename_component(STARK_ROOT "${CMAKE_CURRENT_LIST_DIR}/../../../.." ABSOLUTE)
set(LLAMA_SRC "${STARK_ROOT}/vendor/llama.cpp")
set(LLAMA_TAG b13501)

if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(GGML_SYSTEM_ARCH "ARM")
endif()
# ggml's own thread pool: no extra libomp.so to ship
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)

if(EXISTS "${LLAMA_SRC}/CMakeLists.txt")
    add_subdirectory("${LLAMA_SRC}" llama-build)
else()
    include(FetchContent)
    FetchContent_Declare(llama
        GIT_REPOSITORY https://github.com/ggml-org/llama.cpp.git
        GIT_TAG ${LLAMA_TAG}
        GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(llama)
endif()

add_library(stark-llama SHARED
    jni.cpp
    "${STARK_ROOT}/cpp/src/stark_engine.cpp")

target_include_directories(stark-llama PRIVATE
    "${STARK_ROOT}/cpp/include"
    "${STARK_ROOT}/cpp/src")

target_link_libraries(stark-llama llama ggml android log)
