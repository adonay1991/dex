#!/usr/bin/env bun
// dex CLI — F1 will implement the real command surface (DESIGN §6.1).
// F0 stub: proves workspace wiring and pins the contract the CLI will speak.

import { formatDecisionRef, parseDecisionRef } from "@dex/core";

const VERSION = "0.0.0-f0";

const argv = Bun.argv.slice(2);

if (argv[0] === "--version" || argv[0] === "-v") {
  console.log(VERSION);
  process.exit(0);
}

if (argv[0] === "id" && argv[1]) {
  const n = parseDecisionRef(argv[1]);
  if (n === null) {
    console.error(`error: "${argv[1]}" is not a valid decision ref (expected DEC-<n>)`);
    process.exit(2);
  }
  console.log(formatDecisionRef(n));
  process.exit(0);
}

console.log(`dex ${VERSION} — decision log CLI (F0 scaffold)

Planned commands (DESIGN §6.1): add (default), ls, search, show, open, id, event,
consequence, reaffirm, link, relate, supersede, retro, export, login, token, use.

Only \`dex id <ref>\` and \`dex --version\` work in this stub.`);
process.exit(argv.length === 0 ? 0 : 2);
