// Java <-> engine bridge for Android. Text crosses as UTF-8 bytes (JNI's own string form cannot carry emoji safely).
#include <jni.h>
#include <android/log.h>

#include <string>
#include <vector>

#include "stark_engine.h"

namespace {

struct Sink {
    JNIEnv *env;
    jobject target;
    jmethodID onText;
};

int on_text(void *user, const char *text, int len) {
    auto *s = static_cast<Sink *>(user);
    jbyteArray bytes = s->env->NewByteArray(len);
    if (!bytes) return 1;
    s->env->SetByteArrayRegion(bytes, 0, len, reinterpret_cast<const jbyte *>(text));
    const jint stop = s->env->CallIntMethod(s->target, s->onText, bytes);
    s->env->DeleteLocalRef(bytes);
    if (s->env->ExceptionCheck()) { s->env->ExceptionClear(); return 1; }
    return stop;
}

std::string utf8(JNIEnv *env, jbyteArray arr) {
    if (!arr) return {};
    const jsize n = env->GetArrayLength(arr);
    std::string out((size_t) n, '\0');
    env->GetByteArrayRegion(arr, 0, n, reinterpret_cast<jbyte *>(&out[0]));
    return out;
}

stark_engine *as_engine(jlong h) { return reinterpret_cast<stark_engine *>(h); }

} // namespace

extern "C" {

JNIEXPORT void JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeInit(JNIEnv *env, jclass, jstring backendDir) {
    const char *dir = backendDir ? env->GetStringUTFChars(backendDir, nullptr) : nullptr;
    stark_backend_init(dir);
    if (dir) env->ReleaseStringUTFChars(backendDir, dir);
}

JNIEXPORT jlong JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeLoad(JNIEnv *env, jclass, jbyteArray path, jint nCtx, jint nThreads,
                                                 jobjectArray errOut) {
    const std::string p = utf8(env, path);
    char err[256] = {0};
    stark_engine *e = stark_load(p.c_str(), nCtx, nThreads, 0, err, sizeof err);
    if (!e && errOut && env->GetArrayLength(errOut) > 0) {
        jstring msg = env->NewStringUTF(err);
        env->SetObjectArrayElement(errOut, 0, msg);
        env->DeleteLocalRef(msg);
    }
    return reinterpret_cast<jlong>(e);
}

JNIEXPORT jint JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeGenerate(JNIEnv *env, jclass, jlong h, jbyteArray prompt, jint maxTokens,
                                                     jfloat temp, jfloat topP, jint topK, jfloat repeat, jobject target) {
    stark_engine *e = as_engine(h);
    if (!e) return STARK_ERR_DECODE;
    const std::string p = utf8(env, prompt);
    jclass cls = env->GetObjectClass(target);
    Sink sink{env, target, env->GetMethodID(cls, "onText", "([B)I")};
    env->DeleteLocalRef(cls);
    if (!sink.onText) { env->ExceptionClear(); return STARK_ERR_DECODE; }
    return stark_generate(e, p.c_str(), maxTokens, temp, topP, topK, repeat, on_text, &sink);
}

JNIEXPORT void JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeStop(JNIEnv *, jclass, jlong h) { stark_stop(as_engine(h)); }

JNIEXPORT jint JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeReused(JNIEnv *, jclass, jlong h) { return stark_reused_tokens(as_engine(h)); }

JNIEXPORT jstring JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeBackend(JNIEnv *env, jclass, jlong h) {
    return env->NewStringUTF(stark_backend_name(as_engine(h)));
}

JNIEXPORT void JNICALL
Java_app_stark_llama_StarkLlamaPlugin_nativeFree(JNIEnv *, jclass, jlong h) { stark_free(as_engine(h)); }

} // extern "C"
