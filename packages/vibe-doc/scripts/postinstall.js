#!/usr/bin/env node

const lines = [
  "",
  `  Vibe Doc v${require("../package.json").version} installed.`,
  "",
  "  Run it from any project:",
  "",
  "    vibe-doc scan                 find documentation gaps",
  "    vibe-doc generate <docType>   write a scaffold for one doc",
  "    vibe-doc check                fail when a required doc is missing, unfilled or stale",
  "",
  "  For the guided version inside Claude Code:",
  "",
  "    /plugin marketplace add estevanhernandez-stack-ed/vibe-plugins",
  "    /plugin install vibe-doc@vibe-plugins",
  "",
];

console.log(lines.join("\n"));
