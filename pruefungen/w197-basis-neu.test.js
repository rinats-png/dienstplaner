/* ==========================================================================
   W197 (F33): neue Vergleichsbasis vorbereitet, alte Basis dauerhaft erhalten.
   Beschluss ENTSCHEIDUNG-BETREIBER-2026-12-05-1100.md, F33 (und F28 in …-0700.md): Die alte Basis vom 2026-09-30
   bleibt unverändert und dauerhaft im Repository. Die neue Basis liegt als eigene Datei daneben. Der Vergleich nutzt sie
   erst nach gesonderter Freigabe; bis dahin zeigt `pruefungen/vergleich.mjs` auf die alte. Der Umschalt-Commit
   (Zweig w197/f33-umschalten) stellt Vergleich und Werkzeuge auf die neue Basis um. Nachweis: docs/acc45/F33-NEUE-BASIS.md.
   Gegenproben: Jede Änderung an der alten oder der neuen Basis, ein vorzeitiges Umschalten oder eine neue Basis, die
   die beschlossenen Änderungen (F26-Hinweis, B2-Fix, F31 a, F8) nicht enthält, wird rot.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const lesen = (p) => readFileSync(new URL(p, import.meta.url));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const ALT = "./basis/vergleich.json";
const NEU = "./basis/vergleich-2026-12-05.json";
/* SHA-256 der alten Basis wie in VERGLEICH-2026-12-05.md (W180, Eingaben); der neuen wie stand.json der zwei Läufe W197. */
const ALT_SHA = "f349d4dd40302ae6df38fb5f3459aa887d4b53c9709d255a5583a74bb72316d8";
const NEU_SHA = "757b5246d3b40f5572cf69454f02cf1860ac01d5035feb8090b854e825cb813b";

const neu = JSON.parse(lesen(NEU).toString("utf8"));
const eintrag = (rolle, id) => (neu.rollen[rolle].ansichten || {})[id] || (neu.rollen[rolle].blaetter || {})[id];
const hat = (e, feld, teil) => Object.keys(e[feld] || {}).some((k) => k.includes(teil));

describe("W197 F33: alte Basis bleibt, neue Basis liegt daneben", () => {
  it("die alte Basis ist byte-genau unverändert", () => {
    expect(sha(lesen(ALT))).toBe(ALT_SHA);
  });

  it("die neue Basis ist byte-genau der Stand der zwei W197-Läufe", () => {
    expect(sha(lesen(NEU))).toBe(NEU_SHA);
    expect(NEU_SHA).not.toBe(ALT_SHA);
  });

  it("die neue Basis hat das Format, das vergleich.mjs schreibt (JSON mit Einrückung 1 und Zeilenende)", () => {
    expect(lesen(NEU).toString("utf8")).toBe(JSON.stringify(neu, null, 1) + "\n");
    expect(Object.keys(neu.rollen).sort()).toEqual(["betreiber", "betriebsrat", "leitung", "mitarbeiter"]);
  });

  /* Umschalt-Commit (nach Freigabe F33): Vergleich, Laufwerkzeug und Blockwerkzeug nutzen die neue Basis; keiner
     liest mehr die alte. Die alte Datei bleibt (erster Test). */
  it("der Vergleich nutzt nach der Freigabe die neue Basis", () => {
    const skript = lesen("./vergleich.mjs").toString("utf8");
    expect(skript).toContain('const BASISDATEI = join(HIER, "basis", "vergleich-2026-12-05.json");');
    expect(skript).not.toContain('"basis", "vergleich.json"');
    const werkzeug = lesen("../werkzeug/vergleich-lauf.mjs").toString("utf8");
    expect(werkzeug).toContain('"pruefungen/basis/vergleich-2026-12-05.json"');
    expect(werkzeug).not.toContain('"pruefungen/basis/vergleich.json"');
    const bloecke = lesen("../werkzeug/vergleich-bloecke.mjs").toString("utf8");
    expect(bloecke).toContain('"basis", "vergleich-2026-12-05.json"');
    expect(bloecke).not.toContain('"basis", "vergleich.json"');
  });

  it("die neue Basis enthält die beschlossenen Änderungen", () => {
    // F26/W171 (B1): Betriebsrat ohne Einheit sieht im Personaleinsatz den Hinweis statt einer stummen leeren Tabelle.
    expect(hat(eintrag("betriebsrat", "einsatz"), "text", "keine Einheit festgelegt")).toBe(true);
    // B2: Telefonwoche nennt Entwurfstage „noch nicht veröffentlicht“ statt „frei“.
    expect(hat(eintrag("mitarbeiter", "plan"), "text", "noch nicht veröffentlicht")).toBe(true);
    // F31 a (W189): Dienstarten archivieren.
    expect(hat(eintrag("leitung", "dienste"), "knoepfe", "Frühdienst archivieren")).toBe(true);
    // F8 (W192): Vorgabengrenze ehrlich benannt.
    expect(hat(eintrag("leitung", "einstellungen"), "text", "gleichzeitig wirksame interne Vorgaben")).toBe(true);
  });

  it("die Rechte-Einschränkungen seit der alten Basis bleiben in der neuen Basis stehen", () => {
    // WP-27/P1: acht Ansichten für den Betriebsrat nicht erreichbar.
    for (const id of ["belastbarkeit", "buch", "lenkzeiten", "mittel", "nachweis", "sonder", "uebergabe", "verteilung"])
      expect(eintrag("betriebsrat", id).nicht_erreichbar, id).toBe(true);
    // Positivliste 01734869: fremde Notrufe für den Betriebsrat weg.
    expect(hat(eintrag("betriebsrat", "notrufe"), "knoepfe", "Übernehme ich")).toBe(false);
  });
});
