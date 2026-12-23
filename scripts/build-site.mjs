// Stark's website (site/): the home page is written by hand; the privacy policy and terms are the server's own pages,
// so the two places can never say different things.
import { writeFile } from "node:fs/promises";
import { PUBLIC_PAGES } from "../server/worker.js";

for (const [name, page] of Object.entries(PUBLIC_PAGES)) {
  const html = await page().text();
  await writeFile(new URL(`../site/${name}.html`, import.meta.url), html);
  console.log(`site/${name}.html`, html.length, "bytes");
}
