// Builds css/ui.css (Basecoat components, shadcn style).
// Run with `npm run build:ui`. The output is committed, so deploying needs no build step.
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";

// Basecoat ships one style file for all 50+ components. Keep only the rules for ours.
const OURS = /^(select)?\.(btn|badge|card|input|select|textarea|table|table-container|dialog|sidebar|dropdown-menu)(?![\w-])/;

function blocks(css) {
  const out = [];
  let depth = 0, start = 0, open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{" && depth++ === 0) open = i;
    else if (css[i] === "}" && --depth === 0) { out.push([css.slice(start, open).trim(), css.slice(open + 1, i)]); start = i + 1; }
    else if (css[i] === ";" && depth === 0) start = i + 1;
  }
  return out;
}

function splitSelectors(head) {
  const parts = [];
  let depth = 0, last = 0;
  for (let i = 0; i < head.length; i++) {
    if (head[i] === "(") depth++;
    else if (head[i] === ")") depth--;
    else if (head[i] === "," && !depth) { parts.push(head.slice(last, i)); last = i + 1; }
  }
  return [...parts, head.slice(last)].map(s => s.trim());
}

function pick(css) {
  return blocks(css).map(([head, body]) => {
    head = head.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (head.startsWith("@")) {
      const inner = pick(body);
      return inner ? `${head} {\n${inner}\n}` : "";
    }
    const keep = splitSelectors(head).filter(s => OURS.test(s));
    return keep.length ? `${keep.join(",\n")} {${body}}` : "";
  }).filter(Boolean).join("\n");
}

const vega = readFileSync("node_modules/basecoat-css/dist/styles/vega.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
writeFileSync("css/src/.vega-subset.css", pick(vega));
try {
  execFileSync("npx", ["@tailwindcss/cli", "-i", "css/src/ui.css", "-o", "css/ui.css", "--minify"], { stdio: "inherit" });
} finally {
  rmSync("css/src/.vega-subset.css");
}
