#!/usr/bin/env node
/* ==========================================================================
   Kennzahlen für den Zweistundenbericht (Funktionen und Design)

   Quellen (eine Zeile je Funktion bzw. je Referenzansicht, von Hand gepflegt, mit Beleg):
     docs/kennzahlen/funktionen.json   nr, bereich, name, entwickelt, live, geprueft, blocker[, beleg, fehler]
     docs/kennzahlen/design.json       nr, ansicht, bereich, route, rolle, status, begruendung[, zustaendig, messung,
                                       abnahme, abnahmeBeleg]

   Aufruf:
     node werkzeug/kennzahlen.mjs            Text für den Bericht (Summen, Formel, Fortschritt)
     node werkzeug/kennzahlen.mjs --json     dieselben Zahlen maschinenlesbar
     node werkzeug/kennzahlen.mjs pruefen    Quellen prüfen und Block in docs/CENTRIC-FUNKTIONEN.md vergleichen (Rückgabe 1 bei Fehlern)
     node werkzeug/kennzahlen.mjs schreiben  Block (Zählung, Formel, Tabelle) in docs/CENTRIC-FUNKTIONEN.md erneuern

   Gewichtung (offen, im Ausgabetext wiederholt):
     Wert: ja = 1, teilweise = 0,5, nein = 0.
     Funktion = 0,4 · entwickelt + 0,3 · live + 0,3 · geprüft.
     Funktionsfortschritt = Summe der Funktionswerte / Zahl der Funktionen.
     Designansicht = 0,5 · Umsetzung + 0,5 · Abnahme (seit 2026-12-03; vorher nur Umsetzung).
       Umsetzung: umgesetzt = 1, teilweise = 0,5, offen = 0; „nicht zutreffend“ zählt nicht im Nenner.
       Abnahme (Bildvergleich mit der Referenz, durch einen anderen Worker): deckungsgleich = 1, geringe Abweichung = 0,75,
       Abweichung = 0,25, nicht vergleichbar oder nicht abgenommen = 0.
     Designfortschritt = Summe der Ansichtswerte / Zahl der zutreffenden Ansichten.
     Gesamtfortschritt = (Summe Funktionswerte + Summe Ansichtswerte) / (Funktionen + zutreffende Ansichten):
       jede Funktion und jede Referenzansicht ist eine gleich schwere Einheit.
   Zusätzlich je Bericht: blockiert = Zeilen mit nicht leerem Feld „blocker“, getrennt nach „blockerArt“ (Pflicht bei
   nicht leerem Blocker; zählt nicht im Fortschritt): extern = extern bzw. Betreiber offen, umsetzung = entschieden,
   in Umsetzung (genau die Blocker, die mit „entschieden E-n“, „entschieden P-n“ oder „entschieden A-n“ beginnen; P-n sind die
   Preisentscheidungen, A-n die Abschnitte der Abschlussentscheidung des Betreibers vom 03.12.2026), intern = interne Arbeit oder Prüfung offen.
   fehlerhaft = Zeilen mit nicht leerem Feld
   „fehler“ (bekannter, nicht behobener Fehler), ungeprüft = geprüft „nein“.

   Die Zahlen hängen nur von den beiden Dateien ab; die Uhr liefert allein die Zeile „erzeugt“.
   ========================================================================== */
import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const FUNKTIONEN_DATEI = path.join(WURZEL, "docs/kennzahlen/funktionen.json");
export const DESIGN_DATEI = path.join(WURZEL, "docs/kennzahlen/design.json");

export const STUFEN = Object.freeze(["ja", "teilweise", "nein"]);
/** Art eines Blockers (Koordinator 03.12.2026): ohne Einfluss auf den Fortschritt, nur für die getrennte Zählung. */
export const BLOCKER_ARTEN = Object.freeze({
  extern: "extern bzw. Betreiber offen",
  umsetzung: "entschieden, in Umsetzung",
  intern: "interne Arbeit oder Prüfung offen",
});
export const DESIGN_STATUS = Object.freeze(["umgesetzt", "teilweise", "offen", "nicht zutreffend"]);
export const DESIGN_ABNAHME = Object.freeze(["deckungsgleich", "geringe Abweichung", "Abweichung", "nicht vergleichbar"]);
export const GEWICHTE = Object.freeze({ entwickelt: 0.4, live: 0.3, geprueft: 0.3 });
const WERT = Object.freeze({ ja: 1, teilweise: 0.5, nein: 0 });
const DESIGN_WERT = Object.freeze({ umgesetzt: 1, teilweise: 0.5, offen: 0 });
const ABNAHME_WERT = Object.freeze({ deckungsgleich: 1, "geringe Abweichung": 0.75, Abweichung: 0.25, "nicht vergleichbar": 0 });
/** Wert einer zutreffenden Ansicht: halb Umsetzung, halb Abnahme (ohne Abnahme 0). */
const ansichtWert = (a) => 0.5 * DESIGN_WERT[a.status] + 0.5 * (ABNAHME_WERT[a.abnahme] || 0);

export const FORMEL = [
  "Wert je Spalte: ja = 1, teilweise = 0,5, nein = 0.",
  `Funktion = ${GEWICHTE.entwickelt.toFixed(1).replace(".", ",")} · entwickelt + ${GEWICHTE.live.toFixed(1).replace(".", ",")} · live`
    + ` + ${GEWICHTE.geprueft.toFixed(1).replace(".", ",")} · live geprüft; Funktionsfortschritt = Mittel über alle Funktionen.`,
  "Designansicht = 0,5 · Umsetzung + 0,5 · Abnahme. Umsetzung: umgesetzt = 1, teilweise = 0,5, offen = 0; „nicht zutreffend“ fällt aus dem Nenner.",
  "Abnahme (Bildvergleich mit der Referenz): deckungsgleich = 1, geringe Abweichung = 0,75, Abweichung = 0,25, nicht vergleichbar oder nicht abgenommen = 0.",
  "Gesamtfortschritt = (Summe Funktionswerte + Summe Ansichtswerte) / (Funktionen + zutreffende Ansichten).",
].join("\n");

const rund1 = (x) => Math.round(x * 10) / 10;
const rund2 = (x) => Math.round(x * 100) / 100;
const prozent = (x) => `${rund1(x * 100).toFixed(1).replace(".", ",")} %`;
const leer = (s) => s === undefined || s === null || String(s).trim() === "";

/** Prüft die Funktionsliste; liefert Fehlertexte (leer = in Ordnung). */
export function funktionenPruefen(liste) {
  const fehler = [];
  if (!Array.isArray(liste) || !liste.length) return ["funktionen: keine Liste"];
  const gesehen = new Set();
  liste.forEach((f, i) => {
    const wo = `funktionen[${i}]${f && f.nr ? ` (${f.nr})` : ""}`;
    if (!f || typeof f !== "object") { fehler.push(`${wo}: kein Objekt`); return; }
    for (const feld of ["nr", "bereich", "name"]) if (leer(f[feld])) fehler.push(`${wo}: Feld ${feld} fehlt`);
    for (const feld of ["entwickelt", "live", "geprueft"]) if (!STUFEN.includes(f[feld])) fehler.push(`${wo}: ${feld} = ${JSON.stringify(f[feld])}, erlaubt ${STUFEN.join("/")}`);
    if (typeof f.blocker !== "string") fehler.push(`${wo}: Feld blocker fehlt (leer = kein Blocker)`);
    else if (!leer(f.blocker) && !Object.hasOwn(BLOCKER_ARTEN, f.blockerArt)) {
      fehler.push(`${wo}: blockerArt = ${JSON.stringify(f.blockerArt)}, erlaubt ${Object.keys(BLOCKER_ARTEN).join("/")}`);
    } else if (leer(f.blocker) && !leer(f.blockerArt)) fehler.push(`${wo}: blockerArt ohne Blocker`);
    /* Regel am Text: „entschieden E-n/P-n/A-n …“ ist genau die Art „umsetzung“ (und umgekehrt). */
    if (typeof f.blocker === "string" && !leer(f.blocker) && Object.hasOwn(BLOCKER_ARTEN, f.blockerArt)
      && (/^entschieden [EPA]-\d+/.test(f.blocker) !== (f.blockerArt === "umsetzung"))) {
      fehler.push(`${wo}: blockerArt umsetzung genau dann, wenn der Blocker mit „entschieden E-n“, „P-n“ oder „A-n“ beginnt`);
    }
    if (gesehen.has(f.nr)) fehler.push(`${wo}: Nummer doppelt`);
    gesehen.add(f.nr);
    /* Nicht live, aber live geprüft, ist ein Widerspruch. */
    if (f.live === "nein" && f.geprueft !== "nein") fehler.push(`${wo}: live nein, aber geprüft ${f.geprueft}`);
    if (f.entwickelt === "nein" && f.live !== "nein") fehler.push(`${wo}: nicht entwickelt, aber live ${f.live}`);
  });
  return fehler;
}

/** Prüft die Liste der Referenzansichten. */
export function designPruefen(liste) {
  const fehler = [];
  if (!Array.isArray(liste) || !liste.length) return ["design: keine Liste"];
  const gesehen = new Set();
  liste.forEach((a, i) => {
    const wo = `ansichten[${i}]${a && a.nr ? ` (${a.nr})` : ""}`;
    if (!a || typeof a !== "object") { fehler.push(`${wo}: kein Objekt`); return; }
    for (const feld of ["nr", "ansicht", "bereich", "begruendung"]) if (leer(a[feld])) fehler.push(`${wo}: Feld ${feld} fehlt`);
    if (!DESIGN_STATUS.includes(a.status)) fehler.push(`${wo}: status = ${JSON.stringify(a.status)}, erlaubt ${DESIGN_STATUS.join("/")}`);
    if (gesehen.has(a.nr)) fehler.push(`${wo}: Nummer doppelt`);
    gesehen.add(a.nr);
    if (a.abnahme !== undefined) {
      if (!DESIGN_ABNAHME.includes(a.abnahme)) fehler.push(`${wo}: abnahme = ${JSON.stringify(a.abnahme)}, erlaubt ${DESIGN_ABNAHME.join("/")}`);
      if (leer(a.abnahmeBeleg)) fehler.push(`${wo}: Abnahme ohne abnahmeBeleg`);
    }
  });
  return fehler;
}

const zaehle = (liste, feld) => Object.fromEntries(STUFEN.map((s) => [s, liste.filter((f) => f[feld] === s).length]));

/** Summen und Fortschritt der Funktionen. */
export function funktionenAuswerten(liste) {
  const werte = liste.map((f) => GEWICHTE.entwickelt * WERT[f.entwickelt] + GEWICHTE.live * WERT[f.live] + GEWICHTE.geprueft * WERT[f.geprueft]);
  const summe = werte.reduce((a, b) => a + b, 0);
  const bereiche = {};
  liste.forEach((f, i) => {
    const b = (bereiche[f.bereich] ||= { gesamt: 0, punkte: 0 });
    b.gesamt += 1; b.punkte += werte[i];
  });
  for (const b of Object.values(bereiche)) { b.fortschritt = b.gesamt ? rund1(100 * b.punkte / b.gesamt) : 0; b.punkte = rund2(b.punkte); }
  return {
    gesamt: liste.length,
    entwickelt: zaehle(liste, "entwickelt"),
    live: zaehle(liste, "live"),
    geprueft: zaehle(liste, "geprueft"),
    ungeprueft: liste.filter((f) => f.geprueft === "nein").length,
    blockiert: liste.filter((f) => !leer(f.blocker)).length,
    blockiertNachArt: Object.fromEntries(Object.keys(BLOCKER_ARTEN)
      .map((a) => [a, liste.filter((f) => !leer(f.blocker) && f.blockerArt === a).length])),
    fehlerhaft: liste.filter((f) => !leer(f.fehler)).length,
    punkte: rund2(summe),
    fortschritt: liste.length ? rund1(100 * summe / liste.length) : 0,
    bereiche,
  };
}

/** Summen und Fortschritt der Referenzansichten. */
export function designAuswerten(liste) {
  const status = Object.fromEntries(DESIGN_STATUS.map((s) => [s, liste.filter((a) => a.status === s).length]));
  const zutreffend = liste.filter((a) => a.status !== "nicht zutreffend");
  const summe = zutreffend.reduce((a, b) => a + ansichtWert(b), 0);
  const umsetzung = zutreffend.reduce((a, b) => a + DESIGN_WERT[b.status], 0);
  const abnahme = Object.fromEntries([...DESIGN_ABNAHME, "nicht abgenommen"].map((s) => [s, 0]));
  for (const a of zutreffend) abnahme[DESIGN_ABNAHME.includes(a.abnahme) ? a.abnahme : "nicht abgenommen"] += 1;
  const bereiche = {};
  for (const a of zutreffend) {
    const b = (bereiche[a.bereich] ||= { gesamt: 0, umgesetzt: 0, teilweise: 0, offen: 0 });
    b.gesamt += 1; b[a.status] += 1;
  }
  const anteil = (x) => (zutreffend.length ? rund1(100 * x / zutreffend.length) : 0);
  return { gesamt: liste.length, zutreffend: zutreffend.length, status, abnahme, punkte: rund2(summe), fortschritt: anteil(summe),
    umsetzung: anteil(umsetzung), bereiche };
}

/** Gesamtfortschritt: jede Funktion und jede zutreffende Referenzansicht eine gleich schwere Einheit. */
export function gesamtAuswerten(f, d) {
  const nenner = f.gesamt + d.zutreffend;
  return { einheiten: nenner, punkte: rund2(f.punkte + d.punkte), fortschritt: nenner ? rund1(100 * (f.punkte + d.punkte) / nenner) : 0 };
}

export function quellenLesen({ funktionenDatei = FUNKTIONEN_DATEI, designDatei = DESIGN_DATEI } = {}) {
  const fj = JSON.parse(readFileSync(funktionenDatei, "utf8"));
  const dj = JSON.parse(readFileSync(designDatei, "utf8"));
  return { fStand: fj.stand || {}, funktionen: fj.funktionen, dStand: dj.stand || {}, ansichten: dj.ansichten };
}

/** Alle Zahlen als Objekt. `jetzt` nur für die Zeile „erzeugt“. */
export function kennzahlen(quellen, jetzt = new Date()) {
  const fehler = [...funktionenPruefen(quellen.funktionen), ...designPruefen(quellen.ansichten)];
  if (fehler.length) return { fehler };
  const f = funktionenAuswerten(quellen.funktionen);
  const d = designAuswerten(quellen.ansichten);
  return { erzeugt: jetzt.toISOString(), stand: { funktionen: quellen.fStand, design: quellen.dStand }, funktionen: f, design: d, gesamt: gesamtAuswerten(f, d), formel: FORMEL };
}

const blockerTeile = (f) => Object.entries(BLOCKER_ARTEN).map(([a, name]) => `${name} ${(f.blockiertNachArt || {})[a] || 0}`).join(" · ");
const teile = (z) => `ja ${z.ja} · teilweise ${z.teilweise} · nein ${z.nein}`;

/** Bericht als Text (Deutsch, für den Zweistundenbericht). */
export function berichtText(k) {
  if (k.fehler) return `Quellen fehlerhaft:\n- ${k.fehler.join("\n- ")}`;
  const f = k.funktionen, d = k.design, g = k.gesamt;
  const z = [];
  z.push(`Kennzahlen (erzeugt ${k.erzeugt}; Funktionen Stand ${k.stand.funktionen.datum || "?"}, Produktion ${k.stand.funktionen.produktion || "?"}; Design Stand ${k.stand.design.datum || "?"})`);
  z.push("");
  z.push(`Funktionen: ${f.gesamt}`);
  z.push(`  entwickelt:   ${teile(f.entwickelt)}`);
  z.push(`  live:         ${teile(f.live)}`);
  z.push(`  live geprüft: ${teile(f.geprueft)}`);
  z.push(`  ungeprüft ${f.ungeprueft} · blockiert ${f.blockiert} · fehlerhaft ${f.fehlerhaft}`);
  z.push(`  blockiert nach Art: ${blockerTeile(f)}`);
  z.push(`  Funktionsfortschritt: ${prozent(f.fortschritt / 100)} (${String(f.punkte).replace(".", ",")} von ${f.gesamt} Punkten)`);
  for (const [b, w] of Object.entries(f.bereiche)) z.push(`    ${b}: ${w.gesamt} Funktionen, ${prozent(w.fortschritt / 100)}`);
  z.push("");
  z.push(`Design: ${d.status.umgesetzt}/${d.zutreffend} Referenzansichten umgesetzt (teilweise ${d.status.teilweise}, offen ${d.status.offen}, nicht zutreffend ${d.status["nicht zutreffend"]}; ${d.gesamt} Ansichten je Thema)`);
  z.push(`  Abnahme: deckungsgleich ${d.abnahme.deckungsgleich} · geringe Abweichung ${d.abnahme["geringe Abweichung"]} · Abweichung ${d.abnahme.Abweichung} · nicht vergleichbar ${d.abnahme["nicht vergleichbar"]} · nicht abgenommen ${d.abnahme["nicht abgenommen"]}`);
  z.push(`  Designfortschritt: ${prozent(d.fortschritt / 100)} (Umsetzung allein ${prozent(d.umsetzung / 100)})`);
  for (const [b, w] of Object.entries(d.bereiche)) z.push(`    ${b}: ${w.umgesetzt}/${w.gesamt} umgesetzt, ${w.teilweise} teilweise, ${w.offen} offen`);
  z.push("");
  z.push(`Gesamtfortschritt: ${prozent(g.fortschritt / 100)} (${String(g.punkte).replace(".", ",")} von ${g.einheiten} Einheiten)`);
  z.push("");
  z.push("Formel:");
  z.push(FORMEL);
  return z.join("\n");
}

export const DOKU_DATEI = path.join(WURZEL, "docs/CENTRIC-FUNKTIONEN.md");
export const ANFANG = "<!-- KENNZAHLEN:ANFANG (erzeugt: node werkzeug/kennzahlen.mjs schreiben; nicht von Hand ändern) -->";
export const ENDE = "<!-- KENNZAHLEN:ENDE -->";
const zelle = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

/** Markdown-Block für docs/CENTRIC-FUNKTIONEN.md: Zählung, Formel, Tabelle je Funktion. Ohne Uhr (vergleichbar im Test). */
export function dokuBlock(quellen) {
  const k = kennzahlen(quellen, new Date(0));
  if (k.fehler) throw new Error(k.fehler.join("; "));
  const f = k.funktionen, d = k.design, g = k.gesamt;
  const z = [ANFANG, ""];
  z.push(`Stand ${quellen.fStand.datum || "?"} · Entwicklung \`${quellen.fStand.entwicklung || "?"}\` · Produktion \`${quellen.fStand.produktion || "?"}\` · Quelle \`docs/kennzahlen/funktionen.json\``);
  z.push("");
  z.push("| Spalte | ja | teilweise | nein |", "|---|---|---|---|");
  z.push(`| entwickelt | ${f.entwickelt.ja} | ${f.entwickelt.teilweise} | ${f.entwickelt.nein} |`);
  z.push(`| live (Image und produktiv konfiguriert) | ${f.live.ja} | ${f.live.teilweise} | ${f.live.nein} |`);
  z.push(`| live geprüft | ${f.geprueft.ja} | ${f.geprueft.teilweise} | ${f.geprueft.nein} |`);
  z.push("");
  z.push(`${f.gesamt} Funktionen · blockiert ${f.blockiert} (${blockerTeile(f)}) · fehlerhaft ${f.fehlerhaft} · Funktionsfortschritt ${prozent(f.fortschritt / 100)} · `
    + `Design ${d.status.umgesetzt}/${d.zutreffend} umgesetzt, abgenommen deckungsgleich ${d.abnahme.deckungsgleich} · gering ${d.abnahme["geringe Abweichung"]} · `
    + `Abweichung ${d.abnahme.Abweichung} · nicht vergleichbar ${d.abnahme["nicht vergleichbar"]} · nicht abgenommen ${d.abnahme["nicht abgenommen"]} `
    + `(Designfortschritt ${prozent(d.fortschritt / 100)}, \`docs/kennzahlen/design.json\`) · Gesamtfortschritt ${prozent(g.fortschritt / 100)}`);
  z.push("");
  z.push(...FORMEL.split("\n").map((l) => `- ${l}`));
  z.push("");
  z.push("| Nr | Bereich | Funktion | entwickelt | live | live geprüft | Blocker | Beleg |", "|---|---|---|---|---|---|---|---|");
  for (const x of quellen.funktionen) z.push(`| ${zelle(x.nr)} | ${zelle(x.bereich)} | ${zelle(x.name)} | ${x.entwickelt} | ${x.live} | ${x.geprueft} | ${zelle(x.blocker)} | ${zelle(x.beleg)} |`);
  z.push("", ENDE);
  return z.join("\n");
}

/** Setzt den Block in den Text der Doku ein (zwischen ANFANG und ENDE). */
export function dokuEinsetzen(text, block) {
  const a = text.indexOf(ANFANG), e = text.indexOf(ENDE);
  if (a < 0 || e < a) throw new Error("Marken KENNZAHLEN:ANFANG/ENDE fehlen in der Doku");
  return text.slice(0, a) + block + text.slice(e + ENDE.length);
}

async function main(argv) {
  const q = quellenLesen();
  const k = kennzahlen(q);
  if (argv[0] === "pruefen") {
    if (k.fehler) { console.error(berichtText(k)); return 1; }
    const alt = readFileSync(DOKU_DATEI, "utf8");
    if (dokuEinsetzen(alt, dokuBlock(q)) !== alt) { console.error("docs/CENTRIC-FUNKTIONEN.md weicht ab: node werkzeug/kennzahlen.mjs schreiben"); return 1; }
    console.log("Quellen und Doku in Ordnung.");
    return 0;
  }
  if (argv[0] === "schreiben") {
    writeFileSync(DOKU_DATEI, dokuEinsetzen(readFileSync(DOKU_DATEI, "utf8"), dokuBlock(q)));
    console.log("docs/CENTRIC-FUNKTIONEN.md geschrieben.");
    return 0;
  }
  if (argv.includes("--json")) console.log(JSON.stringify(k, null, 2));
  else console.log(berichtText(k));
  return k.fehler ? 1 : 0;
}

const direkt = (() => { try { return realpathSync(process.argv[1] || "") === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (direkt) process.exitCode = await main(process.argv.slice(2));
