/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS test runner script */
// Tour link rules: BuildView Engine and Matterport. Run: npm run test:tours
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const source = fs.readFileSync(path.join(__dirname, "../src/lib/matterport.ts"), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const mod = { exports: {} };
class PublicError extends Error {}
new Function("require", "module", "exports", outputText)(() => ({ PublicError }), mod, mod.exports);
const t = mod.exports;

const ID = "AhSD669RHBEfXr5R8Qs3";
const ENGINE = `https://buildview-engine.vercel.app/view/${ID}`;
const IFRAME = `<iframe src="${ENGINE}" title="Nahur villa for engine" width="100%" height="600" style="border:0" allow="fullscreen; clipboard-write; xr-spatial-tracking" allowfullscreen></iframe>`;

test("Engine links and iframe code are saved as one clean link", () => {
  for (const input of [ENGINE, `${ENGINE}/`, `  ${ENGINE}?version=abc#x `, IFRAME, ENGINE.replace("https://", "")]) {
    assert.equal(t.isValidMatterportUrl(input), true, input);
    assert.equal(t.normalizeMatterportUrl(input), ENGINE);
    assert.equal(t.getMatterportEmbedUrl(input), ENGINE);
  }
  assert.equal(t.getMatterportThumbnailUrl(ENGINE), `${ENGINE}/thumb`);
});

test("look-alike and unsafe links are refused", () => {
  for (const input of [
    `https://buildview-engine.vercel.app.evil.com/view/${ID}`,
    `https://evil.com/view/${ID}`,
    `http://buildview-engine.vercel.app/view/${ID}`,
    `https://buildview-engine.vercel.app/walkthroughs/${ID}`,
    "https://buildview-engine.vercel.app/view/short",
    "javascript:alert(1)",
    "",
  ]) {
    assert.equal(t.isValidMatterportUrl(input), false, input);
    assert.throws(() => t.normalizeMatterportUrl(input), PublicError);
  }
});

test("Matterport links still work", () => {
  const saved = "https://my.matterport.com/show/?m=SxQL3iGyoDo";
  for (const input of [saved, "my.matterport.com/show/?m=SxQL3iGyoDo", `<iframe src="${saved}&amp;play=1"></iframe>`, "SxQL3iGyoDo"]) {
    assert.equal(t.normalizeMatterportUrl(input), saved);
  }
  assert.match(t.getMatterportEmbedUrl(saved), /play=1/);
});
