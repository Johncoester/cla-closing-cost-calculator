// Native features for the app build of the calculator (bundled into www/app-bridge.js by scripts/build-www.js).
// - "Print / Save PDF" makes a PDF of the estimate and opens the phone's share sheet (save to Files, email, text, print, AirDrop...).
// - "Copy quote" / "Copy summary" still copy, then open the share sheet with the same text.
// - Splash screen + status bar handling. The calculator itself is unchanged (index.html from the repo root).
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";

const native = Capacitor.isNativePlatform();
document.documentElement.classList.add("cla-app", native ? "cla-native" : "cla-web");

const CSS = `
.cla-app body{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}
.cla-pdf{position:fixed;left:-20000px;top:0;width:816px;background:#fff;color:#111;padding:24px 32px}
.cla-pdf .col.in,.cla-pdf .foot,.cla-pdf .btn,.cla-pdf .seg,.cla-pdf .noprint,.cla-pdf .claChip,.cla-pdf header,.cla-pdf .statusbar,.cla-pdf .modebar{display:none!important}
.cla-pdf .pband{display:flex!important;align-items:flex-end;justify-content:space-between;border-bottom:4px solid #99c93f;padding:0 0 6px;margin:0 0 10px}
.cla-pdf .pband img{height:44px;width:auto}
.cla-pdf .pband .pttl{text-align:right}.cla-pdf .pband b{display:block;font-size:20px;font-weight:800;color:#10140d}.cla-pdf .pband span{display:block;font-size:12px;color:#4a5242}
.cla-pdf .pband .ps{display:none}.cla-pdf.seller .pband .ps{display:block}.cla-pdf.seller .pband .pq{display:none}
.cla-pdf main{display:block!important}
.cla-pdf .cla-pdf-foot{margin-top:14px;font:600 11px Inter,Arial,sans-serif;color:#5d6656}
.cla-busy{opacity:.6;pointer-events:none}`;
const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);

function today() { return new Date().toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }); }

async function estimatePdf() {
  const main = document.querySelector("main:not([hidden])");
  if (!main) throw new Error("no estimate on screen");
  const box = document.createElement("div"); box.className = "cla-pdf" + (main.id === "mainS" ? " seller" : "");
  const band = document.querySelector(".pband"); if (band) box.appendChild(band.cloneNode(true));
  box.appendChild(main.cloneNode(true));
  const foot = document.createElement("div"); foot.className = "cla-pdf-foot";
  foot.textContent = "C.L.A. Title & Escrow · 888-924-9008 · www.clatitle.com · Estimate prepared " + today() + ". Estimates only; final figures come from your Closing Disclosure.";
  box.appendChild(foot);
  // keep typed values in the clone (cloneNode copies attributes, not live values)
  const src = main.querySelectorAll("input,select,textarea"), dst = box.querySelectorAll("main input,main select,main textarea");
  src.forEach((el, i) => { const d = dst[i]; if (!d) return; if (el.type === "checkbox" || el.type === "radio") d.checked = el.checked; else d.value = el.value; });
  document.body.appendChild(box);
  try {
    const canvas = await html2canvas(box, { scale: 2, backgroundColor: "#ffffff", useCORS: true, windowWidth: 816, logging: false });
    const pdf = new jsPDF({ unit: "pt", format: "letter" });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight(), m = 24;
    const w = pw - 2 * m, pageHpx = Math.floor((ph - 2 * m) * canvas.width / w);
    for (let y = 0, page = 0; y < canvas.height; y += pageHpx, page++) {
      const h = Math.min(pageHpx, canvas.height - y), c = document.createElement("canvas");
      c.width = canvas.width; c.height = h; c.getContext("2d").drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (page) pdf.addPage();
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", m, m, w, h * w / canvas.width);
    }
    return pdf;
  } finally { box.remove(); }
}

async function sharePdf(btn) {
  btn && btn.classList.add("cla-busy");
  try {
    const pdf = await estimatePdf(), name = "CLA-Closing-Cost-Estimate-" + new Date().toISOString().slice(0, 10) + ".pdf";
    if (!native) { pdf.save(name); return; }
    const data = pdf.output("datauristring").split(",")[1];
    const f = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    await Share.share({ title: "Closing cost estimate", text: "Closing cost estimate from C.L.A. Title & Escrow", files: [f.uri], dialogTitle: "Share estimate" });
  } catch (e) {
    if (!/cancel/i.test(String(e && e.message))) alert("Couldn't make the PDF: " + (e && e.message || e));
  } finally { btn && btn.classList.remove("cla-busy"); }
}

function wire() {
  for (const id of ["print", "sPrint"]) {
    const b = document.getElementById(id); if (!b) continue;
    b.removeAttribute("onclick"); b.textContent = native ? "Share PDF" : "Save PDF";
    b.addEventListener("click", (e) => { e.preventDefault(); sharePdf(b); });
  }
  if (native && navigator.clipboard) {
    const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
    navigator.clipboard.writeText = async (t) => { try { await orig(t); } catch (e) {} Share.share({ title: "Closing cost estimate", text: t }).catch(() => {}); };
  }
}

window.CLA_APP = { estimatePdf, sharePdf, native };
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
if (native) {
  StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  setTimeout(() => SplashScreen.hide().catch(() => {}), 300);
}
