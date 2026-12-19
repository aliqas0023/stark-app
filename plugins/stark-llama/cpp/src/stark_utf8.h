// Joins token pieces into whole UTF-8 characters. A model can split one Arabic letter across two tokens;
// the screen must only ever get complete characters. Bytes that can never form a character become U+FFFD.
#ifndef STARK_UTF8_H
#define STARK_UTF8_H

#include <cstddef>
#include <string>

namespace stark {

class Utf8Stream {
public:
    // Adds bytes and returns every complete character now available.
    std::string push(const char *data, size_t len) {
        pending_.append(data, len);
        std::string out;
        size_t i = 0, n = pending_.size();
        while (i < n) {
            const unsigned char c = pending_[i];
            if (c < 0x80) { out += (char) c; i++; continue; }
            size_t need; unsigned char lo = 0x80, hi = 0xBF;
            if (c >= 0xC2 && c <= 0xDF) need = 2;
            else if (c == 0xE0) { need = 3; lo = 0xA0; }
            else if (c == 0xED) { need = 3; hi = 0x9F; }
            else if (c >= 0xE1 && c <= 0xEF) need = 3;
            else if (c == 0xF0) { need = 4; lo = 0x90; }
            else if (c == 0xF4) { need = 4; hi = 0x8F; }
            else if (c >= 0xF1 && c <= 0xF3) need = 4;
            else { out += kRepl; i++; continue; }   // never a lead byte

            // check the continuation bytes that are already here
            size_t have = 1;
            bool bad = false;
            while (have < need && i + have < n) {
                const unsigned char cc = pending_[i + have];
                const unsigned char l = have == 1 ? lo : 0x80, h = have == 1 ? hi : 0xBF;
                if (cc < l || cc > h) { bad = true; break; }
                have++;
            }
            if (bad) { out += kRepl; i++; continue; }
            if (have < need) break;                  // unfinished: wait for the next piece
            out.append(pending_, i, need);
            i += need;
        }
        pending_.erase(0, i);
        return out;
    }

    // End of the answer: an unfinished character becomes one replacement mark.
    std::string flush() {
        if (pending_.empty()) return {};
        pending_.clear();
        return kRepl;
    }

private:
    static constexpr const char *kRepl = "\xEF\xBF\xBD";
    std::string pending_;
};

} // namespace stark

#endif
