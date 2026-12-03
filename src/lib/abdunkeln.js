/* V4-Tokens Version 2 (Designreferenz 2026-12-03): der helle Seitengrund ist mit #d9e4e8 deutlich dunkler als zuvor
   (#f0f3ed). Dienstfarben, die als Schrift direkt auf dem Grund stehen (etwa die Legende unter dem Monatsplan), fielen
   dort unter 4,5:1 (WCAG 1.4.3). Gegenstück zu `aufhellenBis` in lesbar.js: die Farbe wird zum Schwarz hin abgedunkelt,
   bis sie auf `grund` `mindest` erreicht. Reicht sie schon, bleibt sie unverändert. Nur Darstellung. */
import { kontrastVon } from "../gestalt/lesbar.js";

const HEX6 = /^#[0-9a-f]{6}$/i;

export function abdunkelnBis(farbe, grund, mindest = 4.5) {
  if (!HEX6.test(farbe) || !HEX6.test(grund) || kontrastVon(farbe, grund) >= mindest) return farbe;
  const f = [1, 3, 5].map((i) => parseInt(farbe.slice(i, i + 2), 16));
  const hex = (t) => "#" + f.map((v) => Math.round(v * (1 - t)).toString(16).padStart(2, "0")).join("");
  for (let t = 0.02; t < 1; t += 0.02) { const c = hex(t); if (kontrastVon(c, grund) >= mindest) return c; }
  return hex(1);
}
