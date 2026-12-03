// Store screenshots from the app build: iPhone 6.9" (1320x2868) and Android phone (1080x2400).
const { chromium } = require("playwright"), path = require("path"), http = require("http"), fs = require("fs");
const WWW = path.resolve(__dirname, "../www"), OUT = path.resolve(__dirname, "../store/screenshots"), T = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };
const srv = http.createServer((q, s) => { const f = path.join(WWW, decodeURIComponent(q.url.split("?")[0]).replace(/^\/$/, "/index.html")); if (!f.startsWith(WWW) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(s); });
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = "http://127.0.0.1:" + srv.address().port + "/";
  const b = await chromium.launch();
  for (const [name, vw, vh, dpr] of [["iphone-6.9", 440, 956, 3], ["android", 360, 800, 3]]) {
    const p = await b.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr, isMobile: true, hasTouch: true });
    await p.route(/docs\.google\.com|supabase\.co/, (r) => r.abort());
    await p.goto(base); await p.waitForTimeout(1500);
    // the cloud machine can't reach the live sheet; hide the "using the snapshot" notices so shots look like a normal online session
    await p.addStyleTag({ content: ".statusbar,#claTourChip{display:none!important}" });
    const tidy = () => p.evaluate(() => document.querySelectorAll("span,b,i,em,div").forEach((e) => { if (!e.children.length && /built-in snapshot/i.test(e.textContent)) e.style.display = "none"; }));
    await p.fill("#zip", "20850"); await p.dispatchEvent("#zip", "input"); await p.waitForTimeout(400);
    await tidy(); await p.screenshot({ path: path.join(OUT, `${name}-1-inputs.png`) });
    await p.evaluate(() => document.querySelector(".hero").scrollIntoView({ block: "start" })); await p.waitForTimeout(300);
    await tidy(); await p.screenshot({ path: path.join(OUT, `${name}-2-estimate.png`) });
    await p.evaluate(() => { const s = document.querySelectorAll("#mainQ section.sec")[0]; if (s) s.scrollIntoView({ block: "start" }); }); await p.waitForTimeout(300);
    await tidy(); await p.screenshot({ path: path.join(OUT, `${name}-3-line-items.png`) });
    await p.evaluate(() => window.scrollTo(0, 0)); await p.click('button[data-mode="seller"]'); await p.waitForTimeout(500);
    await p.evaluate(() => { const h = document.querySelector("#mainS .hero"); if (h) h.scrollIntoView({ block: "start" }); }); await p.waitForTimeout(300);
    await tidy(); await p.screenshot({ path: path.join(OUT, `${name}-4-seller-net.png`) });
    await p.close();
  }
  await b.close(); srv.close(); console.log(fs.readdirSync(OUT).join("\n"));
})();
