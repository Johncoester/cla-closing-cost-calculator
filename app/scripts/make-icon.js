// Draws the app icon and splash from a vector (the website logo PNG is too small for a 1024px icon).
// Brand colors from the calculator: green #99c93f on near-black #10140d.
const sharp = require("sharp"), path = require("path"), A = path.resolve(__dirname, "../assets");
const mark = (s) => `
  <g transform="translate(${s.x},${s.y}) scale(${s.k})">
    <path d="M60 300 L400 40 L740 300" fill="none" stroke="#99c93f" stroke-width="70" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="345" y="210" width="110" height="110" rx="10" fill="#99c93f"/>
    <rect x="395" y="210" width="10" height="110" fill="${s.bg}"/><rect x="345" y="260" width="110" height="10" fill="${s.bg}"/>
    <text x="400" y="560" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="230" fill="#99c93f" letter-spacing="6">CLA</text>
  </g>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="#10140d"/>${mark({ x: 112, y: 200, k: 1, bg: "#10140d" })}</svg>`;
const fg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${mark({ x: 232, y: 300, k: 0.7, bg: "#10140d" })}</svg>`;
const splash = (bg, txt) => `<svg xmlns="http://www.w3.org/2000/svg" width="2732" height="2732"><rect width="2732" height="2732" fill="${bg}"/>${mark({ x: 1066, y: 1050, k: 0.75, bg })}<text x="1366" y="1620" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="70" fill="${txt}">Title &amp; Escrow · Closing Costs</text></svg>`;
(async () => {
  await sharp(Buffer.from(icon)).png().toFile(path.join(A, "icon-only.png"));
  await sharp(Buffer.from(fg)).png().toFile(path.join(A, "icon-foreground.png"));
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: "#10140d" } }).png().toFile(path.join(A, "icon-background.png"));
  await sharp(Buffer.from(splash("#ffffff", "#10140d"))).png().toFile(path.join(A, "splash.png"));
  await sharp(Buffer.from(splash("#10140d", "#ffffff"))).png().toFile(path.join(A, "splash-dark.png"));
  const S = path.resolve(__dirname, "../store");
  await sharp(Buffer.from(icon)).resize(512, 512).png().toFile(path.join(S, "play-icon-512.png"));
  const fgx = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500"><rect width="1024" height="500" fill="#10140d"/>${mark({ x: 60, y: 70, k: 0.45, bg: "#10140d" })}
    <text x="470" y="215" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="54" fill="#ffffff">Closing costs,</text>
    <text x="470" y="285" font-family="DejaVu Sans, Arial, sans-serif" font-weight="bold" font-size="54" fill="#99c93f">in seconds.</text>
    <text x="470" y="345" font-family="DejaVu Sans, Arial, sans-serif" font-size="26" fill="#b7c0ae">C.L.A. Title &amp; Escrow</text></svg>`;
  await sharp(Buffer.from(fgx)).png().toFile(path.join(S, "play-feature-graphic.png"));
  console.log("assets drawn");
})();
