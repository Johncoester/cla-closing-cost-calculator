// Smoke test of the app build in a browser: page loads with no errors, the PDF button makes a multi-section PDF.
const { chromium } = require("playwright"), path = require("path"), http = require("http"), fs = require("fs");
const WWW = path.resolve(__dirname, "../www"), TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const srv = http.createServer((q, s) => { const f = path.join(WWW, decodeURIComponent(q.url.split("?")[0]).replace(/^\/$/, "/index.html")); if (!f.startsWith(WWW) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://127.0.0.1:" + srv.address().port + "/";
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 844 } }), errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  await p.route(/docs\.google\.com|supabase\.co|fonts\.g/, (r) => r.abort());
  await p.goto(base); await p.waitForTimeout(1200);
  const label = await p.textContent("#print");
  const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), p.click("#print")]);
  const file = path.resolve(__dirname, "../www-test.pdf"); await dl.saveAs(file);
  const size = require("fs").statSync(file).size;
  console.log({ label, pdf: dl.suggestedFilename(), size, errs });
  if (errs.length || size < 20000 || !/PDF/.test(label)) { console.log("FAIL"); process.exit(1); } console.log("ALL PASS");
  await b.close(); srv.close();
})();
