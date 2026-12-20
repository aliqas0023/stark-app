// The Explore page: ready things to try, in both languages, and each one either sent at once or waiting for the rest.
const test = require("node:test");
const assert = require("node:assert/strict");
const Explore = require("../www/explore.js");

test("Explore has the same ideas in Arabic and English, each with something to send or fill in", () => {
  for (const lang of ["ar", "en"]) {
    const { quick, groups, topics } = Explore.ideas(lang);
    assert.ok(quick.length >= 4, "quick actions");
    assert.ok(groups.length >= 6, "groups");
    for (const g of groups) {
      assert.ok(g.title && g.icon, "each group has a title and icon");
      assert.ok(g.items.length >= 3, `${g.title} has ideas`);
      for (const it of g.items) {
        assert.ok(it.text.trim().length > 3, "each idea has words");
        assert.ok(["send", "fill", "file"].includes(it.how), "each idea is sent, filled in or starts with a file");
      }
    }
    assert.ok(topics.length >= 4 && topics[0].country, "news topics start with the person's country");
  }
  const ar = Explore.ideas("ar"), en = Explore.ideas("en");
  assert.equal(ar.groups.length, en.groups.length);
  ar.groups.forEach((g, i) => assert.equal(g.items.length, en.groups[i].items.length));
});

test("a news headline becomes a question for Stark", () => {
  assert.match(Explore.explainNews({ title: "Van earthquake", source: "TRT" }, "en"), /Van earthquake.*TRT/);
  assert.match(Explore.explainNews({ title: "زلزال وان", source: "TRT" }, "ar"), /اشرحلي.*زلزال وان/);
});
