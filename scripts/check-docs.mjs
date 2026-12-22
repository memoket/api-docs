#!/usr/bin/env node

import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const files = [
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "LICENSE-ASSETS.md",
  "agent-setup.md",
];
const errors = [];

for (const file of files) {
  const content = await fs.readFile(path.join(root, file), "utf8");
  const fences = content.match(/^```/gm)?.length ?? 0;
  if (fences % 2 !== 0) errors.push(`${file}: unbalanced fenced code blocks`);

  const links = /!?\[[^\]]*\]\(([^)]+)\)|<img[^>]+src="([^"]+)"/g;
  for (const match of content.matchAll(links)) {
    const raw = (match[1] || match[2]).trim().replace(/^<|>$/g, "");
    const target = raw.split("#")[0];
    if (!target || /^(https?:|mailto:)/.test(target)) continue;
    const resolved = path.resolve(root, path.dirname(file), decodeURIComponent(target));
    try {
      await fs.access(resolved);
    } catch {
      errors.push(`${file}: missing local target ${target}`);
    }
  }
}

const readme = await fs.readFile(path.join(root, "README.md"), "utf8");
for (const required of [
  "https://api.memoket.ai",
  "summary.completed",
  "X-Memoket-Signature",
  "SECURITY.md",
]) {
  if (!readme.includes(required)) errors.push(`README.md: missing required contract text ${required}`);
}

if (errors.length) {
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log("Documentation structure and local links passed.");
