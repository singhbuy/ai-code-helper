// Renders images/icon.svg to images/icon.png (the Marketplace requires PNG, at least 128x128).
import { readFileSync, writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const svg = readFileSync("images/icon.svg");
const png = new Resvg(svg, { fitTo: { mode: "width", value: 256 } }).render().asPng();
writeFileSync("images/icon.png", png);
console.log(`images/icon.png written (${png.length} bytes)`);
