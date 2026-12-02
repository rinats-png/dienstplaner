/* ==========================================================================
   Trennung Vorschrift / Entwicklungsstand (Betreiberauftrag 2026-11-30)

   docs/acc45/RELEASE-PROZESS.md ist die geschützte Release-Richtlinie (CODEOWNERS). Der laufende Entwicklungsstand
   (Aktivierungsstand je Funktion, Restliste, Trockenlauf-Zahlen) steht in docs/acc45/ENTWICKLUNGSSTAND.md, ohne
   Code-Owner-Pflicht. Dieser Wächter sorgt dafür, dass
     (a) die Richtlinie alle Vorschriftsabschnitte behält und auf den Entwicklungsstand verweist,
     (b) der Entwicklungsstand keine Gate- oder Freigaberegeln festlegt und keinen Vorschrifttext übernimmt,
     (c) der Code-Owner-Schutz der Richtlinie bestehen bleibt.
   `befunde(rp, es, co)` liefert die verletzten Regeln; auf den echten Dateien leer. Jede Regel wird an einer Mutation rot.
   Keine Gate-Regel wird hier bewertet; G1 bis G10 prüfen release-pruefung.test.js und release-prozess-kadenz.test.js.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(join(WURZEL, p), "utf8").replace(/\r\n/g, "\n");
const RP = lies("docs/acc45/RELEASE-PROZESS.md");
const ES = lies("docs/acc45/ENTWICKLUNGSSTAND.md");
const CO = lies(".github/CODEOWNERS");

const VERWEIS = "[ENTWICKLUNGSSTAND.md](ENTWICKLUNGSSTAND.md)";
// Vorschriftsabschnitte der Richtlinie (Präfixe, damit Datumsangaben in Überschriften änderbar bleiben)
const PFLICHT_ABSCHNITTE = ["## 1. ", "## 2. ", "## 3. ", "## 4. ", "## 5. ", "## 6. ", "## 7. ", "## 8. ", "## 9. ",
  "## 10. ", "### 10.1 ", "### 10.2 ", "### 10.3 ", "## 11. ", "## Anhang A"];
// Überschriften, die im Entwicklungsstand eine Vorschrift vortäuschen würden
const REGELWORT = /Gate|Freigabe|Rolle|Ablauf|Begriff|Erstwechsel|Testrelease|Routine|Anhang|Regel|Vorschrift|Richtlinie|Sollwert/i;
// Status-Zeilen der Aktivierungstabelle (A1 … F1, V1)
const STATUSZEILE = /^\| (?:[A-F]\d+|V\d+) \|/;

function abschnitt(text, praefix) {
  const zeilen = text.split("\n");
  const i = zeilen.findIndex((z) => z.startsWith(praefix));
  if (i < 0) return null;
  const tiefe = praefix.match(/^#+/)[0].length;
  let j = zeilen.findIndex((z, k) => k > i && new RegExp(`^#{1,${tiefe}} `).test(z));
  if (j < 0) j = zeilen.length;
  return zeilen.slice(i + 1, j).join("\n");
}

function befunde(rp, es, co) {
  const b = [];
  const rpZ = rp.split("\n");
  const esZ = es.split("\n");

  // (a) Richtlinie: Abschnitte, Kernregeln, Verweise
  for (const p of PFLICHT_ABSCHNITTE) {
    if (rpZ.filter((z) => z.startsWith(p)).length !== 1) b.push(`Richtlinie: Abschnitt ${p.trim()} fehlt oder doppelt`);
  }
  for (let n = 1; n <= 10; n++) {
    if (rpZ.filter((z) => z.startsWith(`| G${n} |`)).length !== 1) b.push(`Richtlinie: Gate-Zeile G${n} fehlt`);
  }
  const s10 = abschnitt(rp, "## 10. ") ?? "";
  if (!s10.includes("Diese Liste ist eine Arbeitsliste, keine Freigabe")) b.push("Richtlinie: §10 Einleitung (keine Freigabe) fehlt");
  if (!s10.includes("Stand-Werte: offen, in Arbeit, fertig; „fertig“ erst mit Nachweis am Kandidaten")) b.push("Richtlinie: §10 Stand-Werte fehlen");
  if (!s10.includes("**Notschalter und Rückweg")) b.push("Richtlinie: §10 Notschalter und Rückweg fehlt");
  if (!(abschnitt(rp, "### 10.2 ") ?? "").includes("| Schalter | Wirkung | Nötig für alle Funktionen? |")) b.push("Richtlinie: §10.2 Schaltertabelle fehlt");
  if (!(abschnitt(rp, "### 10.1 ") ?? "").includes(VERWEIS)) b.push("Richtlinie: §10.1 verweist nicht auf ENTWICKLUNGSSTAND.md");
  if (!(abschnitt(rp, "### 10.3 ") ?? "").includes(VERWEIS)) b.push("Richtlinie: §10.3 verweist nicht auf ENTWICKLUNGSSTAND.md");
  if (!(abschnitt(rp, "## 4. ") ?? "").includes(VERWEIS)) b.push("Richtlinie: §4 verweist für den Trockenlauf-Stand nicht auf ENTWICKLUNGSSTAND.md");
  if (rpZ.some((z) => STATUSZEILE.test(z))) b.push("Richtlinie: laufende Statuszeilen (A1 … V1) stehen wieder in RELEASE-PROZESS.md");

  // (b) Entwicklungsstand: keine Regeln, kein Vorschrifttext
  if (!es.includes("Dieses Dokument ist keine Richtlinie und keine Freigabe.")) b.push("Entwicklungsstand: Hinweis „keine Richtlinie“ fehlt");
  if (!es.includes("gilt RELEASE-PROZESS.md")) b.push("Entwicklungsstand: Vorrang von RELEASE-PROZESS.md fehlt");
  if (esZ.some((z) => /^\| ?G\d+ ?\|/.test(z))) b.push("Entwicklungsstand: Gate-Tabelle (G-Zeile) definiert");
  if (/NO-GO/.test(es)) b.push("Entwicklungsstand: NO-GO-Regel definiert");
  if (/`?sollWert`?/.test(es)) b.push("Entwicklungsstand: G3-Sollwert definiert");
  if (/\| Punkt \| Regel \|/.test(es)) b.push("Entwicklungsstand: Regeltabelle definiert");
  const rpUeber = new Set(rpZ.filter((z) => /^#{1,6} /.test(z)));
  for (const u of esZ.filter((z) => /^#{2,6} /.test(z))) {
    if (rpUeber.has(u)) b.push(`Entwicklungsstand: Überschrift der Richtlinie übernommen: ${u}`);
    // Klammerzusatz „(zu RELEASE-PROZESS §…)“ ist nur Verweis, nicht Teil der Prüfung
    if (REGELWORT.test(u.replace(/\(zu RELEASE-PROZESS[^)]*\)/g, ""))) b.push(`Entwicklungsstand: Überschrift klingt nach Vorschrift: ${u}`);
  }
  const esSet = new Set(esZ);
  const uebernommen = rpZ.filter((z) => z.length >= 60 && !z.includes("ENTWICKLUNGSSTAND") && esSet.has(z));
  if (uebernommen.length) b.push(`Entwicklungsstand: ${uebernommen.length} Vorschriftzeile(n) aus RELEASE-PROZESS.md übernommen`);
  if (!esZ.some((z) => z.startsWith("| Nr | Funktion |"))) b.push("Entwicklungsstand: Aktivierungstabelle fehlt");

  // (c) Code-Owner-Schutz der Richtlinie unverändert
  if (!/^\/docs\/acc45\/RELEASE-PROZESS\.md\s+@rinats-png\s*$/m.test(co)) b.push("CODEOWNERS: Schutz von RELEASE-PROZESS.md fehlt");
  return b;
}

describe("Trennung RELEASE-PROZESS.md (Vorschrift) / ENTWICKLUNGSSTAND.md (laufender Stand)", () => {
  it("die echten Dateien verletzen keine Regel", () => {
    expect(befunde(RP, ES, CO)).toEqual([]);
  });

  const R = (f) => (t) => f(t);
  const mutationen = [
    // Richtlinie
    ["Abschnitt 6 gestrichen", "rp", R((t) => t.replace("## 6. Gates", "## Sechs Gates")), "Abschnitt ## 6."],
    ["Gate-Zeile G3 gestrichen", "rp", R((t) => t.replace("\n| G3 |", "\n| Gx |")), "Gate-Zeile G3"],
    ["§10 Stand-Werte gestrichen", "rp", R((t) => t.replace("Stand-Werte: offen, in Arbeit, fertig;", "Stand:")), "§10 Stand-Werte"],
    ["Notschalter gestrichen", "rp", R((t) => t.replace("**Notschalter und Rückweg", "**Hinweis")), "Notschalter"],
    ["Schaltertabelle gestrichen", "rp", R((t) => t.replace("| Schalter | Wirkung | Nötig für alle Funktionen? |", "| S | W | N |")), "§10.2 Schaltertabelle"],
    ["Verweis 10.1 gestrichen", "rp", R((t) => {
      const i = t.indexOf("### 10.1 "); const j = t.indexOf("### 10.2 ");
      return t.slice(0, i) + t.slice(i, j).split(VERWEIS).join("ENTWICKLUNGSSTAND") + t.slice(j);
    }), "§10.1 verweist nicht"],
    ["Statuszeile zurück in Richtlinie", "rp", R((t) => t.replace("### 10.2 ", "| B1 | Planvorschlag | x |\n\n### 10.2 ")), "Statuszeilen"],
    // Entwicklungsstand
    ["Hinweis keine Richtlinie gestrichen", "es", R((t) => t.replace("Dieses Dokument ist keine Richtlinie und keine Freigabe.", "Dieses Dokument.")), "keine Richtlinie"],
    ["Gate-Zeile im Entwicklungsstand", "es", R((t) => t + "\n| G3 | neue Regel | Pflicht |\n"), "Gate-Tabelle"],
    ["NO-GO-Regel im Entwicklungsstand", "es", R((t) => t + "\nFehlt der Nachweis, ist G5 NO-GO.\n"), "NO-GO-Regel"],
    ["Sollwert im Entwicklungsstand", "es", R((t) => t + "\nDer `sollWert` für planer ist true.\n"), "G3-Sollwert"],
    ["Regelüberschrift im Entwicklungsstand", "es", R((t) => t + "\n## 4. Freigabeablauf\n"), "klingt nach Vorschrift"],
    ["Überschrift der Richtlinie kopiert", "es", R((t) => t + "\n### 10.2 Übrige `CENTRIC_*`-Schalter (Standard aus, `docs/acc45/RELEASE-SCHALTER.json`, Klasse `schalter-aus`)\n"), "Überschrift der Richtlinie übernommen"],
    ["Vorschrifttext kopiert", "es", R((t) => t + "\n" + RP.split("\n").find((z) => z.startsWith("| G7 |")).replace("| G7 |", "Kopie:") + "\n" + RP.split("\n").find((z) => z.startsWith("Bricht eine Phase ab")) + "\n"), "Vorschriftzeile"],
    ["Aktivierungstabelle gestrichen", "es", R((t) => t.replace("| Nr | Funktion |", "| Funktion |")), "Aktivierungstabelle fehlt"],
    // CODEOWNERS
    ["Schutz der Richtlinie entfernt", "co", R((t) => t.replace(/^\/docs\/acc45\/RELEASE-PROZESS\.md.*$/m, "")), "CODEOWNERS"],
  ];
  it.each(mutationen)("Mutation rot: %s", (_name, ziel, f, erwartet) => {
    const rp = ziel === "rp" ? f(RP) : RP;
    const es = ziel === "es" ? f(ES) : ES;
    const co = ziel === "co" ? f(CO) : CO;
    if (ziel === "rp") expect(rp).not.toBe(RP);
    if (ziel === "es") expect(es).not.toBe(ES);
    if (ziel === "co") expect(co).not.toBe(CO);
    expect(befunde(rp, es, co).join(" | ")).toContain(erwartet);
  });
});
