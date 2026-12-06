#!/usr/bin/env node
// Downloads the picked Sketchfab models (scripts/assets/sources.mjs) into assets-src/models/.
//
// Usage: pnpm assets:sketchfab
//
// Sketchfab doesn't let scripts sign in with a username and password, so this asks for your
// personal API token instead: sketchfab.com > Settings > Password & API > API Token.
// The token is typed hidden, checked against your account, used for this run only, and never
// written to disk. SKETCHFAB_TOKEN in the environment skips the prompt.

import { spawn } from "node:child_process";
import { join } from "node:path";

const TOKEN_PAGE = "https://sketchfab.com/settings/password";

/** Reads one line from the terminal without echoing it. */
function askHidden(question) {
  return new Promise((resolvePromise, reject) => {
    const input = process.stdin;
    if (!input.isTTY) {
      reject(new Error("Run this in a terminal so the token can be typed hidden."));
      return;
    }
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          input.setRawMode(false);
          input.pause();
          input.off("data", onData);
          process.stdout.write("\n");
          resolvePromise(value.trim());
          return;
        }
        if (ch === "\u0003") {
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    input.on("data", onData);
  });
}

async function checkToken(token) {
  const res = await fetch("https://api.sketchfab.com/v3/me", {
    headers: { Authorization: `Token ${token}` },
  });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) throw new Error(`Sketchfab answered ${res.status}; try again in a minute.`);
  const me = await res.json();
  return me.displayName || me.username || "your account";
}

async function main() {
  let token = process.env.SKETCHFAB_TOKEN?.trim();
  if (!token) {
    console.log(`Your Sketchfab API token is under Settings > Password & API:\n  ${TOKEN_PAGE}\n`);
    token = await askHidden("Paste your API token (hidden): ");
  }
  if (!token) throw new Error("No token entered.");

  const account = await checkToken(token);
  if (!account) throw new Error(`That token was refused. Copy it again from ${TOKEN_PAGE}`);
  console.log(`Signed in as ${account}. Downloading the Sketchfab models…\n`);

  // Hand the token to the shared fetch script through its environment only.
  const child = spawn(
    process.execPath,
    [join(import.meta.dirname, "fetch.mjs"), "--how=sketchfab"],
    { stdio: "inherit", env: { ...process.env, SKETCHFAB_TOKEN: token } },
  );
  child.on("exit", (code) => process.exit(code ?? 1));
}

main().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
