/* Stark's offline brain: a small C interface over llama.cpp, shared by the iPhone and Android apps. */
#ifndef STARK_ENGINE_H
#define STARK_ENGINE_H

#ifdef __cplusplus
extern "C" {
#endif

typedef struct stark_engine stark_engine;

/* Receives answer text as it is made. Every call carries complete UTF-8.
   Return non-zero to stop the answer. */
typedef int (*stark_text_cb)(void *user, const char *text, int len);

enum {
    STARK_ERR_TOKENIZE = -1, /* the prompt could not be turned into tokens */
    STARK_ERR_TOO_LONG = -2, /* the prompt does not fit in the context */
    STARK_ERR_DECODE   = -3, /* the model failed while computing */
    STARK_ERR_BUSY     = -4, /* another answer is still running */
};

/* Once per process. backend_dir: folder holding dynamically loaded ggml backends (Android), or NULL. */
void stark_backend_init(const char *backend_dir);

/* Loads a GGUF model. n_gpu_layers < 0 puts every layer on the GPU when there is one.
   If the GPU path fails, the CPU is tried. Returns NULL and fills err on failure. */
stark_engine *stark_load(const char *model_path, int n_ctx, int n_threads, int n_gpu_layers,
                         char *err, int err_len);

/* Answers a ready-made prompt (chat template already applied). Returns the number of new tokens, or a STARK_ERR_ code.
   Work already done for the start of the same conversation is reused. */
int stark_generate(stark_engine *e, const char *prompt, int max_tokens,
                   float temp, float top_p, int top_k, float repeat_penalty,
                   stark_text_cb cb, void *user);

/* Asks a running stark_generate to finish soon. Safe from any thread. */
void stark_stop(stark_engine *e);

/* How many prompt tokens the last stark_generate took from the cache. */
int stark_reused_tokens(const stark_engine *e);

/* "Metal", "CPU", ... */
const char *stark_backend_name(const stark_engine *e);

void stark_free(stark_engine *e);

#ifdef __cplusplus
}
#endif

#endif
