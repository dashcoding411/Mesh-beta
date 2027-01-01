// Remakes the pictures the intro uses, in src/features/onboarding/screens:
// one of each screen in screens.jsx, and `still.webp`, the phone as it stands
// on the first screen, shown until the live one is ready. Run it after
// changing a screen, or how the phone looks or stands:
//
//   node design/intro/shoot.mjs
//
// It needs Playwright, which Mesh itself doesn't: npm i --no-save playwright,
// then npx playwright install chromium. (PLAYWRIGHT can point at one you have.)
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.resolve(root, "src/features/onboarding/screens");
const tmp = mkdtempSync(path.join(tmpdir(), "intro-"));
mkdirSync(out, { recursive: true });
const SHARP = 2.4; // 300 x 650 drawings, saved 720 x 1560
const QUALITY = 0.82;

// The screens, with the app's own components, styles and fonts.
const bundle = { bundle: true, logLevel: "error", jsx: "automatic", alias: { "@": path.join(root, "src") }, loader: { ".jpg": "dataurl", ".webp": "dataurl" } };
await build({
  ...bundle, platform: "node", format: "esm", outfile: `${tmp}/screens.mjs`,
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  stdin: { resolveDir: root, loader: "js", contents: `import { renderToStaticMarkup } from "react-dom/server"; import { createElement as h } from "react"; import { SCREENS } from "${here}/screens.jsx";
    export const html = Object.entries(SCREENS).map(([id, S]) => '<div id="' + id + '" class="screen">' + renderToStaticMarkup(h(S)) + "</div>").join("");` },
});
const { html } = await import(`${tmp}/screens.mjs`);
writeFileSync(`${tmp}/tw.config.mjs`, `import base from "${root}/tailwind.config.js"; export default { ...base, content: ["${here}/screens.jsx", "${root}/src/components/ui/LogoMark.jsx", "${root}/src/features/rolls/SevenSeg.jsx"] };`);
execFileSync(path.join(root, "node_modules/.bin/tailwindcss"), ["-c", `${tmp}/tw.config.mjs`, "-i", path.join(root, "src/index.css"), "-o", `${tmp}/a.css`], { cwd: root, stdio: "ignore" });
const font = (pkg, name) => `@font-face{font-family:"${name}";src:url(data:font/woff2;base64,${readFileSync(path.join(root, "node_modules/@fontsource-variable", pkg, "files", `${pkg}-latin-wght-normal.woff2`)).toString("base64")}) format("woff2");font-weight:100 900}`;
writeFileSync(`${tmp}/index.html`, `<!doctype html><html data-theme="dark"><meta charset="utf-8"><style>${font("inter", "Inter Variable")}${font("plus-jakarta-sans", "Plus Jakarta Sans Variable")}${readFileSync(`${tmp}/a.css`, "utf8")}
body{display:flex;flex-wrap:wrap;gap:20px;padding:20px;height:auto}.screen{position:relative;width:300px;height:650px;overflow:hidden;flex:none;background:#09090b}</style>${html}`);

const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1640, height: 1400 }, deviceScaleFactor: SHARP });
await page.goto(`file://${tmp}/index.html`);
await page.evaluate(() => document.fonts.ready);
const save = (name, dataUrl) => writeFileSync(`${out}/${name}.webp`, Buffer.from(dataUrl.split(",")[1], "base64"));
const toWebp = (png) => page.evaluate(async ([src, quality]) => {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  c.getContext("2d").drawImage(img, 0, 0);
  return c.toDataURL("image/webp", quality);
}, [`data:image/png;base64,${png.toString("base64")}`, QUALITY]);
for (const el of await page.$$(".screen")) save(await el.getAttribute("id"), await toWebp(await el.screenshot()));

// The phone on its own, standing the way stage.js stands it on the first
// screen. The picture is one and a half times the space the phone is given
// (94.12 x 156.25 mm), to leave room for its corners; index.css shows it that size.
await build({
  ...bundle, format: "iife", outfile: `${tmp}/still.js`,
  stdin: { resolveDir: root, loader: "js", contents: `
    import { standing, startPhone } from "./src/features/onboarding/phone.js";
    import { ALONG, STOPS, PICTURES } from "./src/features/onboarding/story.js";
    window.still = async (quality) => {
      const canvas = document.createElement("canvas"), phone = startPhone(canvas, { alone: true }), [first] = STOPS;
      const img = new Image(); img.src = PICTURES[first.screens[0]]; await img.decode();
      phone.load("first", img);
      const width = 900, height = Math.round(width * 156.25 / 94.12), rad = Math.PI / 180;
      phone.draw({ width, height, dpr: 1, turn: standing(ALONG, 0, ...first.tilt.map((d) => d * rad)), stand: [0, 0, 0], size: width / 94.12 / 1.5,
        screen: "first", from: first.page, to: first.page, ink: first.ink, inkNext: first.ink, over: 0, along: ALONG, reach: [0, 0] });
      return canvas.toDataURL("image/webp", quality);
    };` },
});
await page.addScriptTag({ path: `${tmp}/still.js` });
save("still", await page.evaluate((q) => window.still(q), QUALITY));
await browser.close();
console.log(`${Object.keys(html.match(/class="screen"/g)).length} screens and the still, in ${path.relative(root, out)}`);
