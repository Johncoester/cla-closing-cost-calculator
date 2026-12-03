// Builds app/www from the calculator in the repo root: same index.html, fee snapshot and ZIP data, plus the native bridge.
// The portal hook stays (it brings in the CLA settlement fees uploaded in the portal, and lets CLA clients/staff log in with their
// existing password; there is no sign-up in the app). Portal pages are copied so its links work; tests and tools are not.
const fs = require("fs"), path = require("path"), esbuild = require("esbuild");
const ROOT = path.resolve(__dirname, "../.."), APP = path.resolve(__dirname, ".."), WWW = path.join(APP, "www");
fs.rmSync(WWW, { recursive: true, force: true }); fs.mkdirSync(path.join(WWW, "portal/js"), { recursive: true });
const cp = (from, to = from) => { fs.mkdirSync(path.dirname(path.join(WWW, to)), { recursive: true }); fs.cpSync(path.join(ROOT, from), path.join(WWW, to), { recursive: true }); };
["zip-county.js", "fee-snapshot.js", "img"].forEach((f) => cp(f));
const SKIP = new Set(["test-portal.js", "tools", "README.md", "REP-PRICING.md", "config.example.js"]);
for (const f of fs.readdirSync(path.join(ROOT, "portal"))) if (!SKIP.has(f)) cp("portal/" + f);
let html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const hook = /<script src="portal\/js\/portal-hook\.js[^"]*"[^>]*><\/script>/;
if (!hook.test(html)) throw new Error("portal-hook script tag not found in index.html");
html = html.replace(hook, (m) => '<script src="app-bridge.js"></script>' + m);
html = html.replace('<meta name="viewport" content="width=device-width,initial-scale=1">', '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">');
fs.writeFileSync(path.join(WWW, "index.html"), html);
esbuild.buildSync({ entryPoints: [path.join(APP, "src/app-bridge.js")], bundle: true, minify: true, format: "iife", target: ["es2020"], outfile: path.join(WWW, "app-bridge.js") });
console.log("www built:", fs.readdirSync(WWW).join(", "));
