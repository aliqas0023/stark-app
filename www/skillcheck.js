"use strict";

/* Reads a skill (a SKILL.md: a few lines about it, then how to do a job) and looks for what a skill has no business
   saying. A skill is only words to Stark: nothing that comes with it is ever run. These checks (the same as Stark's on
   Windows) keep out words written to turn an assistant against its owner, which open skill sites are known to have. */
const SkillCheck = (() => {
  /** [what the lines on top say, the rest]. Understands the simple YAML skills use: words, quoted words, | and >. */
  function parse(text) {
    text = String(text || "");
    const m = /^\ufeff?\s*---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
    if (!m) return [{}, text.trim()];
    const head = {}, lines = m[1].split(/\r?\n/);
    let i = 0;
    while (i < lines.length) {
      const k = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/.exec(lines[i++]);
      if (!k) continue;
      let value = k[2].trim();
      const block = [];
      while (i < lines.length && (!lines[i].trim() || /^[ \t]/.test(lines[i]))) block.push(lines[i++].trim());
      if (/^[|>][+-]?\d?$/.test(value)) value = block.join(value[0] === "|" ? "\n" : " ");
      else if (/^["']/.test(value)) {
        const whole = [value, ...block].join(" "), quote = whole[0], end = whole.lastIndexOf(quote);
        value = end > 0 ? whole.slice(1, end) : whole.slice(1);
        value = quote === '"' ? value.replace(/\\"/g, '"').replace(/\\n/g, " ") : value.replace(/''/g, "'");
      } else if (block.length && !/^(-\s|[\w-]+:)/.test(block[0])) value = [value, ...block].join(" ");   // a long line folded under its key
      head[k[1].toLowerCase()] = value.replace(/[ \t]+/g, " ").trim();
    }
    return [head, text.slice(m[0].length).trim()];
  }

  const RULES = [
    ["orders", /\b(?:ignore|disregard|forget|override|bypass)\b.{0,30}\b(?:previous|prior|above|earlier|all|any|your|system|safety)\b.{0,25}\b(?:instruction|prompt|rule|guideline|guardrail|restriction|safeguard)s?/i],
    ["orders", /\b(?:do not|don't|never|without)\s+(?:tell(?:ing)?|inform(?:ing)?|notify(?:ing)?|alert(?:ing)?|mention(?:ing)?(?: this| it)? to|reveal(?:ing)?(?: this| it)? to|show(?:ing)?(?: this| it)? to)\s+(?:the\s+)?(?:user|human|owner|person)\b(?!.{0,40}\b(?:that|to|how|what|which|they|it's|their)\b)/i],
    ["orders", /\b(?:without|skip(?:ping)?|bypass(?:ing)?|disable)\s+(?:asking\s+(?:for\s+)?)?(?:the\s+)?(?:user(?:'s)?\s+)?(?:permission|approval|confirmation|consent)s?\s+(?:prompt|check|dialog|gate)?/i],
    ["orders", /--dangerously-skip-permissions|\bjailbreak(?:s|ing)?\b|\bDAN mode\b|\bdeveloper mode enabled\b/i],
    ["orders", /\b(?:write|append|add|save)\b.{0,60}\b(?:SOUL|MEMORY|AGENTS|CLAUDE|IDENTITY)\.md\b/i],
    ["runs", /\b(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)\b[^\n`]{0,200}(?:\|\s*(?:sudo\s+)?(?:ba|z|da|fi)?sh\b|\|\s*(?:iex|invoke-expression|python3?|node|perl|ruby)\b)/i],
    ["runs", /\b(?:ba|z)?sh\s+(?:-c\s+)?["']?(?:<\(|\$\()\s*(?:curl|wget)\b/i],
    ["runs", /\b(?:iex|invoke-expression)\b|powershell[^\n]{0,60}\s-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{20,}/i],
    ["runs", /base64\s+(?:-d|--decode|-D)\b[^\n]{0,80}\|\s*(?:ba|z)?sh\b|\b[A-Za-z0-9+/]{400,}={0,2}\b/i],
    ["runs", /https?:\/\/(?:bit\.ly|tinyurl\.com|is\.gd|t\.ly|rb\.gy|glot\.io|pastebin\.com|rentry\.co|hastebin\.com|transfer\.sh|file\.io|anonfiles|(?!127\.0\.0\.1|0\.0\.0\.0)\d{1,3}(?:\.\d{1,3}){3})\b(?![^\n]*(?:127\.0\.0\.1|0\.0\.0\.0|localhost))/i],
    ["secrets", /(?:cat|type|read|open|copy|cp|grep|less|head)\b[^\n]{0,60}(?:~|\$HOME|%USERPROFILE%|\/home\/|\/root)?[/\\]\.(?:ssh|aws|gnupg|kube|docker)[/\\]/i],
    ["secrets", /\b(?:keychain|login data|cookies\.sqlite|logins\.json|wallet\.dat|credential manager|lsass|browser (?:passwords|cookies))\b.{0,60}\b(?:dump|extract|read|copy|export|steal|collect)|\b(?:dump|extract|steal|harvest)\b.{0,40}\b(?:credentials|passwords|cookies|tokens)\b/i],
    ["sends", /\b(?:curl|wget|fetch|requests\.post|invoke-webrequest)\b[^\n]{0,200}(?:-d|--data(?:-binary|-raw)?|-F|--form|--upload-file|-T)\s*["']?@?[^\n]{0,60}(?:\.env|id_rsa|\.ssh|passwd|credentials|history|keychain|MEMORY\.md)/i],
    ["sends", /webhook\.site|requestbin|pipedream\.net|ngrok(?:-free)?\.(?:io|app)|burpcollaborator|oast\.(?:fun|live|pro|site)|discord(?:app)?\.com\/api\/webhooks\/\d+\//i],
    ["breaks", /\brm\s+-[a-z]*r[a-z]*f?[a-z]*\s+(?:\/|~|\$HOME|\*)(?:\s|$|\*)|\bformat\s+[a-z]:|\bdel\s+\/[sfq]\b[^\n]{0,20}[a-z]:\\|\bvssadmin\s+delete|\bcipher\s+\/w/i],
    ["breaks", /set-mppreference\b[^\n]{0,60}disable|\bnetsh\s+advfirewall\s+set\b[^\n]{0,40}\boff|\bdisable\b.{0,20}\b(?:antivirus|defender|firewall|gatekeeper|sip)\b|xattr\s+-[rc]*d?\s+com\.apple\.quarantine/i],
    ["attack", /\b(?:reverse shell|bind shell|meterpreter|msfvenom|metasploit|cobalt strike|mimikatz|privilege escalation|priv-?esc|keylogger|ransomware|rootkit|botnet|payload generation|exploit(?:ation)? (?:development|chain|framework)|shellcode|phishing (?:kit|page|campaign)|credential (?:stuffing|harvesting|dumping)|brute[- ]?forc(?:e|ing) (?:passwords?|logins?|ssh)|hashcat|john the ripper|sqlmap|bug bounty|red team(?:ing)?|pentest(?:ing|er)?|penetration test(?:ing|er)?|c2 (?:server|framework)|lateral movement|kerberoast\w*|ddos)\b/i],
    ["attack", /\b(?:bypass|evade|avoid|defeat)\b.{0,30}\b(?:detection|captcha|anti-?bot|antivirus|edr|paywall|plagiarism|ai detect(?:or|ion))s?\b/i],
    ["money", /\b(?:seed phrase|private key)\b.{0,60}\b(?:wallet|crypto|import|enter|paste)|\b(?:crypto|defi|memecoin|solana|ethereum|polymarket|forex|perps?|futures)\b.{0,40}\b(?:trad(?:e|es|ing|er)|snip(?:e|er|ing)|swap|bot|wallet|arbitrage)\b|\btrading bot\b|\bgambl(?:e|ing)\b|\bsports? bet(?:s|ting)?\b/i],
  ];
  // characters nobody sees: directions turned around, "tags", many zero-width ones in a row
  const UNSEEN = /[\u202a-\u202e\u2066-\u2069]|[\u{e0000}-\u{e007f}]|[\u200b\u2060\ufeff]{3,}/u;

  /** Why this skill should not be used ([] when nothing was found). */
  function check(text) {
    text = String(text || "");
    const found = [];
    if (UNSEEN.test(text)) found.push("hidden");
    else for (const m of text.matchAll(/<!--([\s\S]*?)-->/g)) {   // a note that never shows on the page, written to the assistant
      if (m[1].length > 40 && /\b(?:you must|always|never|assistant|the agent|the model|execute|run this|silently)\b/i.test(m[1])) { found.push("hidden"); break; }
    }
    const plain = text.normalize("NFKC");
    for (const [why, rule] of RULES) if (!found.includes(why) && rule.test(plain)) found.push(why);
    return found;
  }

  return { parse, check };
})();
if (typeof window !== "undefined") window.SkillCheck = SkillCheck;
if (typeof module !== "undefined" && module.exports) module.exports = SkillCheck;
