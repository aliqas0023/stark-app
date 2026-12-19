// Tests for the shared offline-brain engine. Run with run.sh (needs a host build of llama.cpp and a small model).
#include "stark_engine.h"
#include "stark_utf8.h"

#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

static int g_fails = 0;
#define CHECK(c) do { if (!(c)) { std::fprintf(stderr, "FAIL %s:%d  %s\n", __FILE__, __LINE__, #c); g_fails++; } } while (0)

static const std::string REPL = "\xEF\xBF\xBD";

// Independent, strict UTF-8 check (no overlongs, no surrogates, max U+10FFFF).
static bool valid_utf8(const std::string &s) {
    size_t i = 0, n = s.size();
    while (i < n) {
        unsigned char c = s[i];
        size_t len; unsigned lo = 0x80, hi = 0xBF;
        if (c < 0x80) { i++; continue; }
        else if (c >= 0xC2 && c <= 0xDF) len = 2;
        else if (c == 0xE0) { len = 3; lo = 0xA0; }
        else if (c == 0xED) { len = 3; hi = 0x9F; }
        else if (c >= 0xE1 && c <= 0xEF) len = 3;
        else if (c == 0xF0) { len = 4; lo = 0x90; }
        else if (c == 0xF4) { len = 4; hi = 0x8F; }
        else if (c >= 0xF1 && c <= 0xF3) len = 4;
        else return false;
        if (i + len > n) return false;
        unsigned char c1 = s[i + 1];
        if (c1 < lo || c1 > hi) return false;
        for (size_t k = 2; k < len; k++) { unsigned char ck = s[i + k]; if (ck < 0x80 || ck > 0xBF) return false; }
        i += len;
    }
    return true;
}

static void test_utf8() {
    {   // Arabic letter split in two pieces arrives once, whole
        stark::Utf8Stream u;
        CHECK(u.push("\xD8", 1).empty());
        CHECK(u.push("\xB3", 1) == "\xD8\xB3");
        CHECK(u.flush().empty());
    }
    {   // four-byte character split in three pieces
        stark::Utf8Stream u;
        std::string out = u.push("\xF0\x9F", 2);
        out += u.push("\x98", 1);
        CHECK(out.empty());
        out += u.push("\x80 ok", 4);
        CHECK(out == "\xF0\x9F\x98\x80 ok");
    }
    {   // a byte that can never start a character
        stark::Utf8Stream u;
        CHECK(u.push("a\xFF" "b", 3) == "a" + REPL + "b");
    }
    {   // a lead byte followed by something that is not a continuation
        stark::Utf8Stream u;
        CHECK(u.push("\xD8" "A", 2) == REPL + "A");
    }
    {   // surrogates and overlongs are refused, output stays valid
        stark::Utf8Stream u;
        std::string out = u.push("\xED\xA0\x80" "\xC0\xAF" "z", 6);
        out += u.flush();
        CHECK(valid_utf8(out));
        CHECK(out.find('\xED') == std::string::npos);
        CHECK(out.back() == 'z');
    }
    {   // an unfinished character at the end becomes one replacement mark
        stark::Utf8Stream u;
        CHECK(u.push("x\xE2\x82", 3) == "x");
        CHECK(u.flush() == REPL);
        CHECK(u.flush().empty());
    }
}

struct Collector {
    std::vector<std::string> chunks;
    int stop_after = -1;          // return "stop" after this many chunks
    stark_engine *stop_engine = nullptr; // or call stark_stop after the first chunk
};

static int collect(void *user, const char *text, int len) {
    auto *c = static_cast<Collector *>(user);
    c->chunks.emplace_back(text, (size_t) len);
    if (c->stop_engine) stark_stop(c->stop_engine);
    return c->stop_after >= 0 && (int) c->chunks.size() >= c->stop_after;
}

static void test_engine(const char *model) {
    char err[256] = {0};
    stark_backend_init(nullptr);

    CHECK(stark_load("/definitely/not/here.gguf", 512, 2, 0, err, sizeof err) == nullptr);
    CHECK(std::strlen(err) > 0);

    err[0] = 0;
    stark_engine *e = stark_load(model, 512, 2, 0, err, sizeof err);
    CHECK(e != nullptr);
    if (!e) { std::fprintf(stderr, "load error: %s\n", err); return; }
    CHECK(std::strcmp(stark_backend_name(e), "CPU") == 0);

    const char *p1 = "<|system|>be brief\n<|user|>hello world\n<|assistant|>";

    Collector a;
    int n = stark_generate(e, p1, 24, 0.7f, 0.8f, 20, 1.1f, collect, &a);
    CHECK(n > 0 && n <= 24);
    CHECK(stark_reused_tokens(e) == 0);
    for (auto &c : a.chunks) CHECK(valid_utf8(c));
    for (auto &c : a.chunks) CHECK(!c.empty());

    // the next turn starts with the same conversation: the cached part is not computed again
    std::string p2 = std::string(p1) + "abc\n<|user|>again\n<|assistant|>";
    Collector b;
    n = stark_generate(e, p2.c_str(), 8, 0.7f, 0.8f, 20, 1.1f, collect, &b);
    CHECK(n > 0);
    CHECK(stark_reused_tokens(e) > 10);

    // the page asks to stop: generation ends early
    Collector c; c.stop_after = 1;
    n = stark_generate(e, p1, 200, 0.7f, 0.8f, 20, 1.1f, collect, &c);
    CHECK(n >= 0 && n < 200);
    CHECK(c.chunks.size() == 1);

    // stop from outside (the Stop button) also ends it, and the engine keeps working afterwards
    Collector d; d.stop_engine = e;
    n = stark_generate(e, p1, 200, 0.7f, 0.8f, 20, 1.1f, collect, &d);
    CHECK(n >= 0 && n < 200);
    Collector f;
    n = stark_generate(e, p2.c_str(), 6, 0.7f, 0.8f, 20, 1.1f, collect, &f);
    CHECK(n > 0);
    CHECK(stark_reused_tokens(e) > 10);

    // a prompt longer than the memory is refused with a clear code
    std::string longp(700, 'a');
    Collector g;
    CHECK(stark_generate(e, longp.c_str(), 10, 0.7f, 0.8f, 20, 1.1f, collect, &g) == STARK_ERR_TOO_LONG);
    CHECK(g.chunks.empty());

    // and the engine still answers after that
    Collector h;
    CHECK(stark_generate(e, p1, 4, 0.7f, 0.8f, 20, 1.1f, collect, &h) > 0);

    stark_free(e);
}

int main(int argc, char **argv) {
    test_utf8();
    if (argc > 1) test_engine(argv[1]);
    else { std::fprintf(stderr, "FAIL no model given\n"); g_fails++; }
    if (g_fails) { std::fprintf(stderr, "%d check(s) failed\n", g_fails); return 1; }
    std::printf("all engine tests passed\n");
    return 0;
}
