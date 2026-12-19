// Stark's offline brain over llama.cpp. One engine = one model + one context, used by one answer at a time.
#include "stark_engine.h"
#include "stark_utf8.h"

#if __has_include(<llama/llama.h>)      // iPhone: llama.xcframework
#include <llama/llama.h>
#include <llama/ggml-backend.h>
#else                                    // Android and desktop tests: llama.cpp sources
#include "llama.h"
#include "ggml-backend.h"
#endif

#include <algorithm>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <mutex>
#include <string>
#include <vector>

namespace {

constexpr int kBatch = 512;

void quiet_log(enum ggml_log_level level, const char *text, void *) {
    if (level == GGML_LOG_LEVEL_ERROR) std::fputs(text, stderr);
}

void set_err(char *err, int len, const char *msg) {
    if (err && len > 0) { std::snprintf(err, (size_t) len, "%s", msg); }
}

std::string backend_of(llama_model *model, int n_gpu_layers) {
    if (n_gpu_layers == 0) return "CPU";
    for (size_t i = 0; i < ggml_backend_dev_count(); i++) {
        ggml_backend_dev_t dev = ggml_backend_dev_get(i);
        const auto type = ggml_backend_dev_type(dev);
        if (type == GGML_BACKEND_DEVICE_TYPE_GPU || type == GGML_BACKEND_DEVICE_TYPE_IGPU) {
            const char *name = ggml_backend_reg_name(ggml_backend_dev_backend_reg(dev));
            return name ? name : "GPU";
        }
    }
    (void) model;
    return "CPU";
}

} // namespace

struct stark_engine {
    llama_model *model = nullptr;
    llama_context *ctx = nullptr;
    const llama_vocab *vocab = nullptr;
    llama_batch_ext *batch = nullptr;
    std::vector<llama_token> cached;   // tokens whose results sit in the KV cache, in order
    std::atomic<bool> stop{false};
    std::atomic<bool> busy{false};
    int reused = 0;
    std::string backend = "CPU";
};

extern "C" {

void stark_backend_init(const char *backend_dir) {
    static std::once_flag once;
    std::call_once(once, [backend_dir] {
        llama_log_set(quiet_log, nullptr);
        if (backend_dir && *backend_dir) ggml_backend_load_all_from_path(backend_dir);
        llama_backend_init();
    });
}

static llama_context *make_context(llama_model *model, int n_ctx, int n_threads) {
    llama_context_params cp = llama_context_default_params();
    cp.n_ctx = (uint32_t) n_ctx;
    cp.n_batch = kBatch;
    cp.n_ubatch = kBatch;
    cp.n_seq_max = 1;
    cp.n_threads = n_threads;
    cp.n_threads_batch = n_threads;
    cp.no_perf = true;
    return llama_init_from_model(model, cp);
}

stark_engine *stark_load(const char *model_path, int n_ctx, int n_threads, int n_gpu_layers, char *err, int err_len) {
    set_err(err, err_len, "");
    if (!model_path || !*model_path) { set_err(err, err_len, "no model file"); return nullptr; }
    if (FILE *f = std::fopen(model_path, "rb")) std::fclose(f);
    else { set_err(err, err_len, "model file not found"); return nullptr; }

    n_threads = std::max(1, n_threads);
    n_ctx = std::max(256, n_ctx);

    // GPU first when asked, then the CPU if the GPU path fails
    std::vector<int> tries = {n_gpu_layers};
    if (n_gpu_layers != 0) tries.push_back(0);

    for (int layers : tries) {
        llama_model_params mp = llama_model_default_params();
        mp.n_gpu_layers = layers < 0 ? 999 : layers;
        llama_model *model = llama_model_load_from_file(model_path, mp);
        if (!model) { set_err(err, err_len, "the model file could not be read"); continue; }
        llama_context *ctx = make_context(model, n_ctx, n_threads);
        if (!ctx) { llama_model_free(model); set_err(err, err_len, "not enough memory for the model"); continue; }
        llama_batch_ext *batch = llama_batch_ext_init(ctx);
        if (!batch) { llama_free(ctx); llama_model_free(model); set_err(err, err_len, "could not prepare the model"); continue; }

        auto *e = new stark_engine();
        e->model = model;
        e->ctx = ctx;
        e->vocab = llama_model_get_vocab(model);
        e->batch = batch;
        e->backend = backend_of(model, layers);
        set_err(err, err_len, "");
        return e;
    }
    return nullptr;
}

// Feeds tokens[from..to) at positions from..to; asks for logits only on the very last one.
static bool feed(stark_engine *e, const std::vector<llama_token> &tokens, size_t from, size_t to) {
    for (size_t i = from; i < to; i += kBatch) {
        const size_t end = std::min(to, i + kBatch);
        llama_batch_ext_clear(e->batch);
        for (size_t k = i; k < end; k++) {
            const int32_t idx = llama_batch_ext_add_token(e->batch, 0, tokens[k]);
            if (idx < 0) return false;
            const llama_pos pos = (llama_pos) k;
            llama_batch_ext_set_pos(e->batch, idx, &pos);
            if (k + 1 == to) llama_batch_ext_set_output_logits(e->batch, idx, true);
        }
        if (llama_process(e->ctx, LLAMA_PROCESS_TYPE_DECODE, e->batch) != 0) return false;
    }
    return true;
}

int stark_generate(stark_engine *e, const char *prompt, int max_tokens, float temp, float top_p, int top_k,
                   float repeat_penalty, stark_text_cb cb, void *user) {
    if (!e || !prompt) return STARK_ERR_TOKENIZE;
    bool expected = false;
    if (!e->busy.compare_exchange_strong(expected, true)) return STARK_ERR_BUSY;
    struct Release { std::atomic<bool> &b; ~Release() { b = false; } } release{e->busy};
    e->stop = false;
    e->reused = 0;

    // the prompt as tokens
    const int plen = (int) std::strlen(prompt);
    std::vector<llama_token> tokens(plen + 8);
    int nt = llama_tokenize(e->vocab, prompt, plen, tokens.data(), (int) tokens.size(), true, true);
    if (nt < 0) {
        if (nt == INT32_MIN) return STARK_ERR_TOKENIZE;
        tokens.resize((size_t) -nt);
        nt = llama_tokenize(e->vocab, prompt, plen, tokens.data(), (int) tokens.size(), true, true);
    }
    if (nt <= 0) return STARK_ERR_TOKENIZE;
    tokens.resize((size_t) nt);

    const int n_ctx = (int) llama_n_ctx(e->ctx);
    if (nt + 1 >= n_ctx) return STARK_ERR_TOO_LONG;
    max_tokens = std::min(max_tokens, n_ctx - nt - 1);

    // keep what the cache already holds for the same beginning
    size_t keep = 0;
    while (keep < e->cached.size() && keep < tokens.size() && e->cached[keep] == tokens[keep]) keep++;
    if (keep == tokens.size()) keep--;   // the last prompt token must be computed again for fresh logits
    llama_memory_t mem = llama_get_memory(e->ctx);
    if (!llama_memory_seq_rm(mem, 0, (llama_pos) keep, -1)) {
        llama_memory_clear(mem, true);
        keep = 0;
    }
    e->cached.resize(keep);
    e->reused = (int) keep;

    if (!feed(e, tokens, keep, tokens.size())) {
        llama_memory_clear(mem, true);
        e->cached.clear();
        return STARK_ERR_DECODE;
    }
    e->cached = tokens;

    // sampling
    llama_sampler *smpl = llama_sampler_chain_init(llama_sampler_chain_default_params());
    if (repeat_penalty > 1.0f)
        llama_sampler_chain_add(smpl, llama_sampler_init_penalties(llama_vocab_n_tokens(e->vocab), 64, repeat_penalty, 0.0f, 0.0f));
    if (temp <= 0.0f) {
        llama_sampler_chain_add(smpl, llama_sampler_init_greedy());
    } else {
        if (top_k > 0) llama_sampler_chain_add(smpl, llama_sampler_init_top_k(top_k));
        if (top_p > 0.0f && top_p < 1.0f) llama_sampler_chain_add(smpl, llama_sampler_init_top_p(top_p, 1));
        llama_sampler_chain_add(smpl, llama_sampler_init_temp(temp));
        llama_sampler_chain_add(smpl, llama_sampler_init_dist((uint32_t) std::time(nullptr)));
    }

    stark::Utf8Stream utf8;
    char piece[256];
    int made = 0;
    int result = 0;
    bool stopped = false;
    const auto emit = [&](const std::string &text) {
        if (text.empty() || !cb) return;
        if (cb(user, text.data(), (int) text.size()) != 0) stopped = true;
    };

    while (made < max_tokens && !stopped && !e->stop) {
        const llama_token tok = llama_sampler_sample(smpl, e->ctx, -1);
        if (llama_vocab_is_eog(e->vocab, tok)) break;
        made++;
        const int n = llama_token_to_piece(e->vocab, tok, piece, sizeof piece, 0, true);
        if (n > 0) emit(utf8.push(piece, (size_t) n));

        // compute the new token so the cache stays in step with `cached`
        const llama_pos pos = (llama_pos) e->cached.size();
        llama_batch_ext_clear(e->batch);
        const int32_t idx = llama_batch_ext_add_token(e->batch, 0, tok);
        llama_batch_ext_set_pos(e->batch, idx, &pos);
        llama_batch_ext_set_output_logits(e->batch, idx, true);
        if (llama_process(e->ctx, LLAMA_PROCESS_TYPE_DECODE, e->batch) != 0) { result = STARK_ERR_DECODE; break; }
        e->cached.push_back(tok);
    }
    if (!stopped) emit(utf8.flush());
    llama_sampler_free(smpl);

    if (result < 0) {
        llama_memory_clear(mem, true);
        e->cached.clear();
        return result;
    }
    return made;
}

void stark_stop(stark_engine *e) { if (e) e->stop = true; }

int stark_reused_tokens(const stark_engine *e) { return e ? e->reused : 0; }

const char *stark_backend_name(const stark_engine *e) { return e ? e->backend.c_str() : ""; }

void stark_free(stark_engine *e) {
    if (!e) return;
    if (e->batch) llama_batch_ext_free(e->batch);
    if (e->ctx) llama_free(e->ctx);
    if (e->model) llama_model_free(e->model);
    delete e;
}

} // extern "C"
