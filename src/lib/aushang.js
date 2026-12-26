/* Aushangplan als HTML (WP-39 document.write-Review M2): reiner Aufbau, aus
   src/app/aktionen/assistenz.js ausgelagert, Text und Verhalten unveraendert.
   Alle Bestandswerte gehen nur maskiert (h) bzw. ueber farbeSicher ins HTML. */
import { dim_, dow, pad } from "../regelwerk.js";
import { MON, DOW, zeitpunktText } from "./datum.js";
import { feiertag } from "../../server/lib/feiertage.mjs";
import { landFuerEinheit, einheitDienst, abweichendVomBetriebsmodell } from "../../server/lib/fachpruefung.mjs";
import { schichtmodellHinweis } from "./schichtmodell-schalter.js";
import { zweiterZeiten, ohneUhrzeit } from "./format.js";
import { istEntwurfstag } from "../../server/lib/planfreigabe.mjs";
import { CRYSTAL_DRUCK_CSP, CRYSTAL_DRUCK_FONT, crystalLogoImg } from "../../server/lib/crystal-druckmarke.mjs";

/** Meta-CSP der Druckseite: nur eingebettete Styles, keine Skripte, keine Verbindungen. */
export const DRUCK_CSP = CRYSTAL_DRUCK_CSP;

export const maskiere = (x) => String(x == null ? "" : x).replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
export const farbeSicher = (x) => {
  const s = String(x == null ? "" : x).trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) ? s : "inherit";
};
const ALT_DIENSTFARBE_DRUCK = Object.freeze({
  "#017070": "#1f4e99",
  "#0f766e": "#126369",
});
const altPetrolDruck = (s) => (s === "inherit" ? s : (ALT_DIENSTFARBE_DRUCK[s.toLowerCase()] || s));

/** daten: { m (Betrieb), e (Einheit oder undefined), ym2 ("JJJJ-MM"), einheitId, fg (Freigabestand oder null) } */
export function aushangHtml({ m, e, ym2, einheitId, fg }) {
  const h = maskiere;
  const [y, mo] = ym2.split("-").map(Number);
  const n = dim_(y, mo - 1);
  const erster = dow(`${ym2}-01`);
  const map = Object.fromEntries(m.dienstarten.map((d) => [d.id, d]));
  const zellen = [];
  for (let i = 0; i < erster; i++) zellen.push(null);
  for (let i = 1; i <= n; i++) zellen.push(`${ym2}-${pad(i)}`);
  const woch = [];
  for (let i = 0; i < zellen.length; i += 7) woch.push(zellen.slice(i, i + 7));
  /* IMP-6 Planwirkung (Vorgabe aus): Der Aushang zeigt die Folge der Einheit, also das Betriebsmodell. Folgen Personen
     der Einheit in diesem Monat einem eigenen Modell (oder keinem, Q5), sagt das ein Hinweis — nur die Zahl, keine
     Namen; nie still das Betriebsmodell für alle. AUS: kein Hinweis, das HTML bleibt byte-gleich. */
  const hinweis = schichtmodellHinweis(abweichendVomBetriebsmodell(m, einheitId, zellen.filter(Boolean)));
  /* Daten aus dem Bestand nur maskiert ins HTML (SI-03): Betriebs-,
     Einheiten- und Dienstartnamen sind Freitext anderer Rollen. */
  const fgZeit = fg ? zeitpunktText(fg.zeit) : "";
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${DRUCK_CSP}">
<title>Dienstplan ${MON[mo - 1]} ${y}</title><style>
@page{size:A4 landscape;margin:12mm}
:root{color-scheme:light;background:#ffffff;color:#302721}
body{font-family:${CRYSTAL_DRUCK_FONT};background:#ffffff;color:#302721;margin:0}
h1{font-size:22pt;font-weight:300;letter-spacing:-.03em;margin:0}
h1 b{font-weight:700}
.kopf{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2.5px solid #8f412b;padding-bottom:9px;margin-bottom:14px}
.marke-zeile{display:flex;align-items:center;gap:10px;margin-bottom:4px}
.rub{font-size:8pt;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#8f412b}
table{width:100%;border-collapse:collapse;table-layout:fixed}
th{font-size:8.5pt;font-weight:700;text-transform:uppercase;letter-spacing:.09em;color:#625950;padding:6px 4px;border-bottom:1.5px solid #321c16}
td{border:1px solid #d7cdc0;background:#ffffff;height:74px;vertical-align:top;padding:5px 6px;overflow-wrap:anywhere}
.tag{font-size:8.5pt;color:#625950;font-weight:600}
.we{background:#f5f1e9}.fei{background:#ffeaec}
.d{margin-top:5px;font-size:13pt;font-weight:700;letter-spacing:-.02em}
.z{font-size:7.5pt;color:#625950;margin-top:1px}
.fuss{margin-top:12px;font-size:8pt;color:#625950;display:flex;justify-content:space-between;border-top:1px solid #d7cdc0;padding-top:7px}
@media print{:root,body{color-scheme:light;background:#ffffff;color:#302721}}
</style></head><body>
<div class="kopf"><div><div class="marke-zeile">${crystalLogoImg(22)}<div class="rub">${h(m.name)}</div></div>
<h1>${e ? h(e.name) : ""} — <b>${MON[mo - 1]} ${y}</b></h1></div>
<div style="text-align:right"><div class="rub">${fg ? `Freigegeben · Stand ${h(fg.stand)}` : "Entwurf"}</div>
<div style="font-size:8pt;color:#625950;margin-top:3px">${fg ? h(fgZeit !== "–" ? fgZeit : fg.zeit) : `erstellt ${new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}`}</div></div></div>
${hinweis ? `<div class="hinweis" style="font-size:9pt;color:#625950;margin:-6px 0 10px">${h(hinweis)}</div>\n` : ""}<table><thead><tr>${DOW.map((d) => `<th>${d}</th>`).join("")}</tr></thead><tbody>
${woch.map((w) => `<tr>${w.map((d) => {
  if (!d) return '<td style="border:none"></td>';
  const fei = feiertag(d, landFuerEinheit(m, einheitId));
  const we = dow(d) >= 5;
  /* Entwurf (WP-23): Für Rollen, denen der Server die Entwurfstage vorenthält, auch keine Schichtfolge (wie personTag). */
  const id = m.sichtEntwuerfe && istEntwurfstag(m, d, m.sichtEntwuerfe.heute) ? null : einheitDienst(m, einheitId, d);
  const da = id && map[id];
  return `<td class="${fei ? "fei" : we ? "we" : ""}"><div class="tag">${Number(d.slice(8))}${fei ? " · Feiertag" : ""}</div>
${da ? `<div class="d" style="color:${altPetrolDruck(farbeSicher(da.farbe))}">${h(da.kurz)}</div><div class="z">${ohneUhrzeit(da) ? "ohne Uhrzeit" : `${h(da.start)}–${h(da.ende)}${h(zweiterZeiten(da))}`}</div>` : ""}</td>`;
}).join("")}</tr>`).join("")}
</tbody></table>
<div class="fuss"><span>CENTRIC · ${h(m.name)}</span><span>Zum Aushang bestimmt. Änderungen werden gesondert bekanntgegeben.</span></div>
</body></html>`;
  return html;
}
