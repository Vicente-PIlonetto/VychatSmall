import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/* Todo componente usado em JSX (<Nome ...>) precisa estar definido ou importado no arquivo. */
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (full.endsWith(".jsx")) files.push(full);
  }
})(new URL("../src", import.meta.url).pathname);

test("nenhum componente usado sem definição ou import", () => {
  const missing = [];
  for (const file of files) {
    const code = fs.readFileSync(file, "utf8");
    const used = new Set([...code.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map((match) => match[1]));
    const known = new Set();
    for (const match of code.matchAll(/import\s+([^;]+?)\s+from/g)) {
      match[1].replace(/[{}]/g, " ").split(",").forEach((part) => {
        const name = part.trim().split(/\s+as\s+/).pop().trim();
        if (name) known.add(name);
      });
    }
    for (const match of code.matchAll(/(?:function|const|let|class)\s+([A-Z][A-Za-z0-9]*)/g)) known.add(match[1]);
    // Parâmetro de função ou item de lista desestruturada: ([a, Icon]) => / (Icon) =>
    for (const match of code.matchAll(/\(([^()]*)\)\s*=>/g)) match[1].replace(/[[\]{}]/g, " ").split(/[,\s]+/).forEach((name) => /^[A-Z]/.test(name) && known.add(name.split(":").pop()));
    // Renomeado na desestruturação: ({ icon: Icon }) ou const { a: Nome } = ...
    for (const match of code.matchAll(/\w+\s*:\s*([A-Z][A-Za-z0-9]*)\s*[,}]/g)) known.add(match[1]);
    used.forEach((name) => {
      if (!known.has(name) && name !== "React") missing.push(`${path.basename(file)}: <${name}>`);
    });
  }
  assert.deepEqual(missing, []);
});
