/* ==========================================================================
   RUHEZEIT-EINSTELLUNG ABSICHERN (WP-22, Betreiberentscheidung 2026-11-29)

   Befund (Review #621): Die Einstellung `einstellungen.ruhezeit` senkte still die gesetzliche Grenze, wenn
   sie unter 11 lag; fehlte sie oder war sie ungültig, entstand in der Planprüfung GAR KEIN Ruhezeitbefund.
   Entscheidung: eine Rechnung ruhezeitLage (server/lib/regelwerk.mjs) für jede Ruhezeitprüfung —
   fehlend/ungültig (nicht numerisch, nicht endlich, ≤ 0, über 24) → 11 h; unter 11 → 11 h (keine belegte
   Ausnahme; Ausnahmen separat: docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md); 11 bis 24 → Einstellung.

   Geprüft (nur synthetische Daten; PLANER_AN / PLANER_AGGREGATE_AN bleiben AUS):
   R1  ruhezeitLage / ruhezeitWirksam / ruhezeitStufe: Matrix der Einstellungen, Hinweistext ohne Personenbezug.
   R2  Gleichlauf: dieselbe Schichtfolge (Ruhe 8 / 10,5 / 11,5 / 12,5 h) durch Befund (pruefen),
       Einsatzprüfung (hindernisBefunde), Planer-Prüfstand (nachpruefen), Verbessern (planVerbessern) und
       Ersatzsuche (ersatzKandidaten) — für jede Einstellung dieselbe Entscheidung wie die Erwartung.
   R3  Hinweis im Befund, wenn die Einstellung angehoben wurde; ohne Anhebung kein Zusatz.
   R4  Ist-Zeiten (regelHinweise) und ruhezeitVerletzt: dieselbe Grenze.
   Aufruf: npx vitest run pruefungen/ruhezeit-einstellung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { ruhezeitLage, ruhezeitWirksam, ruhezeitVerletzt, RUHEZEIT_GESETZ, RUHEZEIT_EINSTELLUNG_MAX, addDays } from "../server/lib/regelwerk.mjs";
import { ruhezeitStufe, RUHEZEIT_GESETZ as GESETZ_FACH } from "../server/lib/fachpruefung.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { nachpruefen, PLANER_AN } from "../server/lib/engine/planer.mjs";
import { PLANER_AGGREGATE_AN } from "../server/lib/engine/planeraggregate.mjs";
import { planVerbessern } from "../server/lib/engine/planer-verbessern.mjs";
import { ersatzKandidaten } from "../server/lib/engine/ersatzfakten.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { ruhezeitEinstellungFehler, bestandRuhezeitFehler, ruhezeitAusgenommen, RUHEZEIT_UNGUELTIG_CODE } from "../server/lib/regelwerk.mjs";
import { rufbereitschaft } from "../server/lib/fachpruefung.mjs";
import { BEFUND_KATALOG } from "../server/lib/bestaetigungen.mjs";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruhezeitBestandHinweis, ruhezeitEingabeFehler } from "../src/lib/ruhezeit-hinweis.js";
import { RuhezeitFeld } from "../src/ansichten/regelwerk.jsx";
import { SPEICHERLAGE, NichtGespeichert } from "../src/ansichten/speicherlage.jsx";

vi.setConfig({ testTimeout: 180000 });
const HEUTE = "2026-11-20";
beforeAll(() => { vi.useFakeTimers({ now: new Date(`${HEUTE}T10:00:00Z`), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

/* ---------- R1: die eine Rechnung ---------- */
/** [Einstellung, wirksame Stunden, angehoben] */
const MATRIX = [
  [undefined, 11, "fehlt"], [null, 11, "fehlt"], ["", 11, "fehlt"], ["  ", 11, "fehlt"],
  [0, 11, "ungueltig"], [-1, 11, "ungueltig"], [NaN, 11, "ungueltig"], ["abc", 11, "ungueltig"], [Infinity, 11, "ungueltig"],
  [true, 11, "ungueltig"], [{}, 11, "ungueltig"], [24.5, 11, "ungueltig"], [100, 11, "ungueltig"], [660, 11, "ungueltig"],
  [8, 11, "unter"], [10, 11, "unter"], [10.99, 11, "unter"], ["10", 11, "unter"],
  [11, 11, null], [12, 12, null], ["12", 12, null], [13.5, 13.5, null], [24, 24, null],
];

describe("R1: ruhezeitLage — fehlend, ungültig oder unter 11 h ergibt 11 h; strenger bleibt", () => {
  it("Konstanten: 11 h Gesetz (eine Quelle, fachpruefung reicht weiter), Obergrenze 24 h", () => {
    expect(RUHEZEIT_GESETZ).toBe(11);
    expect(GESETZ_FACH).toBe(RUHEZEIT_GESETZ);
    expect(RUHEZEIT_EINSTELLUNG_MAX).toBe(24);
  });
  it.each(MATRIX)("Einstellung %j → %d h (%s)", (e, h, an) => {
    const l = ruhezeitLage(e);
    expect(l.stunden).toBe(h);
    expect(l.angehoben).toBe(an);
    expect(ruhezeitWirksam(e)).toBe(h);
    if (an === null) expect(l.hinweis).toBe(null);
    else {
      expect(l.hinweis).toMatch(/^Einstellung Ruhezeit .*(fehlt|ungültig|unter 11 h); gesetzliche 11 h angewendet$/);
      expect(l.hinweis.length).toBeLessThan(90);
    }
  });
  it("Hinweistexte genau (Wert nur, wenn er eine endliche Zahl ist)", () => {
    expect(ruhezeitLage(undefined).hinweis).toBe("Einstellung Ruhezeit fehlt; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(10).hinweis).toBe("Einstellung Ruhezeit 10 h unter 11 h; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(10.5).hinweis).toBe("Einstellung Ruhezeit 10,5 h unter 11 h; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(100).hinweis).toBe("Einstellung Ruhezeit 100 h ungültig; gesetzliche 11 h angewendet");
    expect(ruhezeitLage("abc").hinweis).toBe("Einstellung Ruhezeit ungültig; gesetzliche 11 h angewendet");
    expect(ruhezeitLage(-1).hinweis).toBe("Einstellung Ruhezeit -1 h ungültig; gesetzliche 11 h angewendet");
  });
  it("ruhezeitStufe: unter 11 h immer „recht“, bis zur wirksamen Grenze „achtung“", () => {
    for (const [e, h] of MATRIX) {
      expect(ruhezeitStufe(10.5, e), String(e)).toBe("recht");
      expect(ruhezeitStufe(11.5, e), String(e)).toBe(h > 11.5 ? "achtung" : null);
      expect(ruhezeitStufe(h, e), String(e)).toBe(null);
    }
    expect(ruhezeitStufe(0, undefined)).toBe("recht");
    expect(ruhezeitStufe(-3, -1)).toBe("recht");
  });
});

/* ---------- R2: derselbe Plan durch alle Prüfpfade ---------- */
const D = "2026-12-08";          // Dienstag, nach HEUTE, Monat offen
const YM = D.slice(0, 7);
/** Dienst am Vortag mit Ende E; Frühdienst F am Tag D um 06:00: Ruhe = 30 − E Stunden. */
const VORTAG = { S: 8, V105: 10.5, V115: 11.5, V125: 12.5 };
const ENDE = { V105: ["11:30", "19:30"], V115: ["10:30", "18:30"], V125: ["09:30", "17:30"] };

function betrieb(einstellung) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Ruhezeit", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  const s = m.dienstarten.find((x) => x.id === "S");
  for (const [id, [start, ende]] of Object.entries(ENDE)) m.dienstarten.push({ ...structuredClone(s), id, kurz: id, name: `Dienst ${id}`, start, ende });
  m.personen = Array.from({ length: 4 }, (_, i) => ({ id: `tp-${2000 + i}`, vorname: "Testvorname", nachname: `Testname${i}`, geburtstag: "1980-05-05",
    eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  if (einstellung === "__fehlt__") delete m.einstellungen.ruhezeit; else m.einstellungen.ruhezeit = einstellung;
  return m;
}
const P0 = "tp-2000";
const EINSTELLUNGEN = [["fehlt", "__fehlt__"], ["0", 0], ["-1", -1], ["NaN", NaN], ["abc", "abc"], ["8", 8], ["10", 10], ["11", 11], ["12", 12], ["100", 100]];
const wirksamFuer = (e) => (e === "__fehlt__" ? 11 : ruhezeitWirksam(e));

/** Entscheidung je Prüfpfad für „Vortag v, Frühdienst am D“: Befund ja/nein (und Gesetz ja/nein, wo der Pfad es trennt). */
function entscheidungen(einstellung, v) {
  const bestand = betrieb(einstellung);
  bestand.abweichungen[`${P0}|${addDays(D, -1)}`] = v;
  const stand = structuredClone(bestand);
  stand.abweichungen[`${P0}|${D}`] = "F";
  const p = bestand.personen[0];
  const F = bestand.dienstarten.find((x) => x.id === "F");
  return mitTagesdatum(HEUTE, () => {
    const befund = pruefen(stand, D, D).filter((b) => b.art === "ruhezeit" && b.personId === P0);
    const einsatz = hindernisBefunde(bestand, p, D, F, { vorgabenBudget: neuesVorgabenBudget() })
      .filter((b) => b.regel === "ruhezeitGesetz" || b.regel === "ruhezeitBetrieb");
    const planer = nachpruefen(bestand, stand, [{ personId: P0, datum: D, dienstId: "F" }], neuesVorgabenBudget());
    const verb = planVerbessern(stand, YM, { heute: HEUTE });
    const ersatz = ersatzKandidaten(bestand, D, "F");
    const nahe = ersatz.nahe.find((k) => k.personId === P0);
    return { befund, einsatz, planer, verb, ersatz, nahe };
  });
}

describe("R2: Gleichlauf — Befund, Einsatzprüfung, Planer-Prüfstand, Verbessern, Ersatzsuche", () => {
  it("die Schalter bleiben aus", () => { expect(PLANER_AN).toBe(false); expect(PLANER_AGGREGATE_AN).toBe(false); });

  it.each(EINSTELLUNGEN)("Einstellung %s: jede Ruhe gegen dieselbe wirksame Grenze, in jedem Pfad dieselbe Entscheidung", (_n, e) => {
    const grenze = wirksamFuer(e);
    for (const [v, ruhe] of Object.entries(VORTAG)) {
      const r = entscheidungen(e, v);
      const soll = ruhe < grenze;
      const gesetz = ruhe < RUHEZEIT_GESETZ;
      const ctx = `${String(e)} / ${v} (${ruhe} h)`;
      const ist = {
        befund: r.befund.length > 0,
        einsatz: r.einsatz.length > 0,
        planerSperrt: r.planer.durch === false,
        verbessernKonflikt: r.verb.ok === true && r.verb.konflikte > 0,
        ersatzHindert: !r.ersatz.direkt.some((k) => k.personId === P0),
      };
      expect(ist, ctx).toEqual({ befund: soll, einsatz: soll, planerSperrt: soll, verbessernKonflikt: soll, ersatzHindert: soll });
      /* Rechtsstufe: unter 11 h immer Gesetz, sonst Betrieb. */
      if (soll) {
        expect(r.einsatz[0].regel, ctx).toBe(gesetz ? "ruhezeitGesetz" : "ruhezeitBetrieb");
        expect(r.planer.gesetz > 0, ctx).toBe(gesetz);
        expect(r.nahe, ctx).toMatchObject({ hinderung: gesetz ? "ruhezeitGesetz" : "ruhezeitBetrieb", spielraumMin: Math.round((grenze - ruhe) * 60) });
      } else {
        expect(r.planer, ctx).toMatchObject({ durch: true, gesetz: 0 });
        expect(r.nahe, ctx).toBeUndefined();
      }
    }
  });
});

describe("R3: Hinweis im Befund, wenn die Einstellung angehoben wurde", () => {
  it.each(EINSTELLUNGEN)("Einstellung %s", (_n, e) => {
    const r = entscheidungen(e, "V105");
    const l = ruhezeitLage(e === "__fehlt__" ? undefined : e);
    expect(r.befund).toHaveLength(1);
    expect(r.einsatz).toHaveLength(1);
    if (l.hinweis) {
      expect(r.befund[0].text.endsWith(` — ${l.hinweis}`)).toBe(true);
      expect(r.einsatz[0].text.endsWith(` — ${l.hinweis}`)).toBe(true);
    } else {
      expect(r.befund[0].text).not.toContain("Einstellung Ruhezeit");
      expect(r.einsatz[0].text).not.toContain("Einstellung Ruhezeit");
    }
    /* Kein Personenbezug im Hinweis (der Befundtitel trägt den Namen wie bisher, der Zusatz nicht). */
    if (l.hinweis) expect(/Testname|Testvorname|tp-/.test(l.hinweis)).toBe(false);
  });
  it("strengere Einstellung: Quelle nennt die wirksame Grenze des Betriebs", () => {
    const r = entscheidungen(12, "V115");
    expect(r.einsatz[0]).toMatchObject({ regel: "ruhezeitBetrieb", quelle: "Ruhezeit 12,0 h laut Tarif oder Betrieb" });
  });
});

describe("R4: Ist-Zeiten und ruhezeitVerletzt rechnen mit derselben Grenze", () => {
  const ist = (einstellung) => {
    const m = betrieb(einstellung);
    m.erfassung = { [`${P0}|${addDays(D, -1)}`]: { start: "11:30", ende: "19:30", bestaetigt: true } };   // Ruhe 10,5 h
    return regelHinweise(m, P0, D, { start: "06:00", ende: "14:00", pause: 30 }).filter((h) => h.code === "RUHEZEIT");
  };
  it.each(EINSTELLUNGEN)("Einstellung %s: 10,5 h Ruhe ist ein Hinweis mit „nötig: 11 h“ (12: 12 h)", (_n, e) => {
    const h = ist(e);
    expect(h).toHaveLength(1);
    expect(h[0].text).toContain(`nötig: ${wirksamFuer(e)} h`);
    const l = ruhezeitLage(e === "__fehlt__" ? undefined : e);
    expect(h[0].text.includes("Einstellung Ruhezeit")).toBe(!!l.hinweis);
  });
  it("ruhezeitVerletzt: 10,5 h verletzt bei jeder Einstellung; 11,5 h nur bei strengerer", () => {
    const V = { start: "11:30", ende: "19:30", pause: 30 }, W = { start: "10:30", ende: "18:30", pause: 30 }, F = { start: "06:00", ende: "14:00", pause: 30 };
    for (const [, e] of EINSTELLUNGEN) {
      const einst = e === "__fehlt__" ? {} : { ruhezeit: e };
      expect(ruhezeitVerletzt(einst, "2026-08-03", V, F), String(e)).toBe(true);
      expect(ruhezeitVerletzt(einst, "2026-08-03", W, F), String(e)).toBe(wirksamFuer(e) > 11.5);
    }
    expect(ruhezeitVerletzt(undefined, "2026-08-03", V, F)).toBe(true);
  });
});

/* ==========================================================================
   Review B zu #631 (Betreiberentscheidung 2026-11-29): Validierung, Kennzeichnung, Schwere, Rufbereitschaft
   R5  ruhezeitEinstellungFehler / bestandRuhezeitFehler: nur NEUE oder GEÄNDERTE Werte; 11–24 h, Typ number.
       (Der HTTP-Weg: pruefungen/ruhezeit-einstellung-schreibweg.test.js.)
   R6  Schwere des Planbefunds = Rechtsstufe und Sperrwirkung der Einsatzprüfung (unter 11 h: danger/recht/sperrt;
       ab 11 h unter strengerer Betriebsgrenze: warn/achtung/sperrt nicht) — für jede Einstellung.
   R7  Rufbereitschaft: EINE Funktion (ruhezeitAusgenommen) für Planprüfung, Einsatzprüfung, geteilten Dienst.
   R8  Oberfläche: Kennzeichnung ungültiger Bestandseinstellungen, Eingabe 11–24 mit Fehlertext, Speicherleiste.
   ========================================================================== */
describe("R5: Schreibweg — nur neue oder geänderte Werte, 11 bis 24 h", () => {
  it.each([[11], [11.5], [24], [undefined]])("zulässig: %j", (w) => {
    expect(ruhezeitEinstellungFehler(w)).toBe(null);
  });
  it.each([[10.99], [10], [8], [0], [-1], [24.01], [100], [NaN], [Infinity], ["12"], [null], [true], [{}]])("unzulässig: %j", (w) => {
    const g = ruhezeitEinstellungFehler(w);
    expect(typeof g).toBe("string");
    expect(g).toMatch(/11 bis 24/);
  });
  it("unter 11 h: Text nennt § 5 Abs. 1 ArbZG und die belegte Ausnahme, keinen Schalter", () => {
    expect(ruhezeitEinstellungFehler(10)).toBe("Eine Mindestruhezeit von 10 h liegt unter den gesetzlichen 11 h (§ 5 Abs. 1 ArbZG). "
      + "Eine Verkürzung ist nur mit einer belegten Ausnahme zulässig, und die lässt sich nicht als Einstellung hinterlegen. Erlaubt sind 11 bis 24 h.");
  });
  const B = (...werte) => ({ mandanten: werte.map((w, i) => ({ id: `m${i}`, einstellungen: w === "__fehlt__" ? {} : { ruhezeit: w } })) });
  it("unverändert ungültig (10, 0, abc, 100, null, 8,5) blockiert nie; geändert ungültig wird abgewiesen", () => {
    for (const alt of [10, 0, "abc", 100, null, 8.5]) {
      expect(bestandRuhezeitFehler(B(alt), B(alt)), String(alt)).toBe(null);
      expect(bestandRuhezeitFehler(B(alt), B(9)), String(alt)).toMatchObject({ feld: "mandanten[0].einstellungen.ruhezeit" });
      expect(bestandRuhezeitFehler(B(alt), B(12)), String(alt)).toBe(null);
      expect(bestandRuhezeitFehler(B(alt), B("__fehlt__")), String(alt)).toBe(null);
    }
  });
  it("neuer Betrieb (ohne Vorgänger) und Anlegen (alt null) zählen als geändert; der zweite Betrieb wird gefunden", () => {
    expect(bestandRuhezeitFehler(null, B(10))).toMatchObject({ feld: "mandanten[0].einstellungen.ruhezeit" });
    expect(bestandRuhezeitFehler(null, B(11))).toBe(null);
    expect(bestandRuhezeitFehler(null, B("__fehlt__"))).toBe(null);
    expect(bestandRuhezeitFehler(B(10, 12), B(10, 25))).toMatchObject({ feld: "mandanten[1].einstellungen.ruhezeit" });
    expect(bestandRuhezeitFehler(B(10), { mandanten: [{ id: "m0", einstellungen: { ruhezeit: 10 } }, { id: "neu", einstellungen: { ruhezeit: 10 } }] }))
      .toMatchObject({ feld: "mandanten[1].einstellungen.ruhezeit" });
  });
  it("Kennung stabil; der Schreibweg des Servers ruft die Prüfung im PUT- und im Anlegeweg auf", () => {
    expect(RUHEZEIT_UNGUELTIG_CODE).toBe("RUHEZEIT_EINSTELLUNG_UNGUELTIG");
    const q = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q.match(/bestandRuhezeitFehler\(/g)).toHaveLength(2);
    expect(q).toContain("bestandRuhezeitFehler(jetzt ? jetzt.bestand : null, zuSchreiben)");
    expect(q).toContain("bestandRuhezeitFehler(null, neuerBestand)");
  });
});

describe("R6: Schwere des Planbefunds = Rechtsstufe und Sperre der Einsatzprüfung", () => {
  it("Katalog: ruhezeitGesetz recht/sperrt, ruhezeitBetrieb achtung/sperrt nicht", () => {
    expect(BEFUND_KATALOG.ruhezeitGesetz).toMatchObject({ stufe: "recht", sperrt: true });
    expect(BEFUND_KATALOG.ruhezeitBetrieb).toMatchObject({ stufe: "achtung", sperrt: false });
  });
  it.each(EINSTELLUNGEN)("Einstellung %s: danger ⇔ ruhezeitGesetz (sperrt) ⇔ Planer gesetz; warn ⇔ ruhezeitBetrieb", (_n, e) => {
    const grenze = wirksamFuer(e);
    for (const [v, ruhe] of Object.entries(VORTAG)) {
      if (!(ruhe < grenze)) continue;
      const r = entscheidungen(e, v);
      const ctx = `${String(e)} / ${v} (${ruhe} h)`;
      const gesetz = ruhe < RUHEZEIT_GESETZ;
      expect(r.befund[0].schwere, ctx).toBe(gesetz ? "danger" : "warn");
      expect(BEFUND_KATALOG[r.einsatz[0].regel].sperrt, ctx).toBe(gesetz);
      expect(r.befund[0].schwere === "danger", ctx).toBe(r.einsatz[0].stufe === "recht");
      expect(r.planer.gesetz > 0, ctx).toBe(r.befund[0].schwere === "danger");
    }
  });
  it("8 bis unter 11 h ist „danger“ (bis 2026-11-29 „warn“), 8 h ebenso", () => {
    for (const v of ["S", "V105"]) expect(entscheidungen(11, v).befund[0].schwere, v).toBe("danger");
  });
});

describe("R7: Rufbereitschaft — eine Funktion für alle Ruhezeitprüfungen", () => {
  it("ruhezeitAusgenommen: form ruf, rufbereitschaft, ruhezeitNeutral; nicht Bereitschaftsdienst oder Regeldienst", () => {
    expect(rufbereitschaft).toBe(ruhezeitAusgenommen);
    for (const da of [{ form: "ruf" }, { rufbereitschaft: true }, { ruhezeitNeutral: true }]) expect(ruhezeitAusgenommen(da), JSON.stringify(da)).toBe(true);
    for (const da of [null, undefined, {}, { form: "bereitschaft" }, { form: "regel" }, { rufbereitschaft: "ja" }, { ruhezeitNeutral: 1 }])
      expect(ruhezeitAusgenommen(da), JSON.stringify(da)).toBe(false);
  });
  const mitMerker = (merker, wo) => {
    const bestand = betrieb(11);
    Object.assign(bestand.dienstarten.find((x) => x.id === (wo === "vortag" ? "V105" : "F")), merker);
    bestand.abweichungen[`${P0}|${addDays(D, -1)}`] = "V105";
    const stand = structuredClone(bestand);
    stand.abweichungen[`${P0}|${D}`] = "F";
    const F = bestand.dienstarten.find((x) => x.id === "F");
    return mitTagesdatum(HEUTE, () => ({
      befund: pruefen(stand, D, D).filter((b) => b.art === "ruhezeit" && b.personId === P0).length,
      einsatz: hindernisBefunde(bestand, bestand.personen[0], D, F, { vorgabenBudget: neuesVorgabenBudget() })
        .filter((b) => b.regel === "ruhezeitGesetz" || b.regel === "ruhezeitBetrieb").length,
    }));
  };
  it.each([[{ form: "ruf" }], [{ rufbereitschaft: true }], [{ ruhezeitNeutral: true }]])("Merker %j am Vortags- oder am Folgedienst: Plan- und Einsatzprüfung gleich, kein Befund", (merker) => {
    for (const wo of ["vortag", "dienst"]) expect(mitMerker(merker, wo), wo).toEqual({ befund: 0, einsatz: 0 });
  });
  it.each([[{}], [{ form: "bereitschaft" }]])("ohne Merker %j: beide melden 10,5 h", (merker) => {
    expect(mitMerker(merker, "vortag")).toEqual({ befund: 1, einsatz: 1 });
  });
  it("keine zweite Fassung der Merker-Rechnung in Planprüfung, Einsatzprüfung und geteiltem Dienst", () => {
    for (const d of ["../server/lib/engine/befunde.mjs", "../server/lib/modul-geteilterdienst.mjs", "../server/lib/fachpruefung.mjs"]) {
      const q = readFileSync(new URL(d, import.meta.url), "utf8");
      expect(/da\.ruhezeitNeutral|\.form === "ruf" \|\|/.test(q), d).toBe(false);
    }
  });
});

describe("R8: Oberfläche — Kennzeichnung, Eingabe 11 bis 24, Speicherleiste", () => {
  it.each([[10, "Gespeichert: 10 h"], [undefined, "Gespeichert: fehlt"], ["abc", "Gespeichert: ungültiger Wert"],
    [100, "Gespeichert: 100 h (ungültiger Wert)"], [0, "Gespeichert: 0 h (ungültiger Wert)"]])("gespeichert %j: sichtbare Meldung „%s; wirksam: 11 h …“", (e, anfang) => {
    const hw = ruhezeitBestandHinweis(e);
    expect(hw.text.startsWith(`${anfang}; wirksam: 11 h, gesetzliche Mindestruhezeit (§ 5 Abs. 1 ArbZG). Eine Verkürzung ist nur mit belegter Ausnahme zulässig.`)).toBe(true);
    const html = renderToStaticMarkup(h(RuhezeitFeld, { label: "Mindestruhezeit zwischen Diensten in Stunden", wert: e, setze: () => {} }));
    expect(html).toContain('role="status"');
    expect(html).toContain(anfang);
    expect(html).toContain('min="11"');
    expect(html).toContain('max="24"');
    expect(html).not.toMatch(/gelockert|lockerer/);
  });
  it.each([[11], [12], [24]])("gespeichert %d: keine Meldung, Feld beschriftet, Hinweis 11 bis 24", (e) => {
    expect(ruhezeitBestandHinweis(e)).toBe(null);
    const html = renderToStaticMarkup(h(RuhezeitFeld, { label: "Mindestruhezeit", wert: e, setze: () => {} }));
    expect(html).not.toContain('role="status"');
    expect(html).toContain("Erlaubt sind 11 bis 24 Stunden.");
    const id = /<label[^>]*for="([^"]+)"/.exec(html)[1];
    expect(html).toContain(`id="${id}"`);
  });
  it("Eingabe: dieselbe Regel wie der Server (Komma erlaubt, leer ein Fehler)", () => {
    expect(ruhezeitEingabeFehler("11")).toBe(null);
    expect(ruhezeitEingabeFehler("12,5")).toBe(null);
    expect(ruhezeitEingabeFehler("10")).toBe(ruhezeitEinstellungFehler(10));
    expect(ruhezeitEingabeFehler("25")).toBe(ruhezeitEinstellungFehler(25));
    expect(ruhezeitEingabeFehler("")).toMatch(/11 bis 24/);
    expect(ruhezeitEingabeFehler("x")).toMatch(/Zahl/);
  });
  it("Leiste „Nicht gespeichert“ bei abgewiesener Änderung: Grund des Servers als Begründung, kein roher Code", () => {
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp).toContain('if (status === 422 && e && e.code === RUHEZEIT_UNGUELTIG_CODE) return "ruhezeit";');
    expect(sp).toContain('grund: String(e.text || e.message).slice(0, 500)');
    expect(sp.match(/RUHEZEIT_UNGUELTIG_CODE\)\) kalendertagAngaben/g)).toHaveLength(2);   // Voll-PUT und Teilweg
    const grund = `${ruhezeitEinstellungFehler(10)} Es wurde nichts geändert.`;
    const html = renderToStaticMarkup(h(NichtGespeichert, { lage: { art: "ruhezeit", text: "Die Mindestruhezeit ist ungültig.", grund,
      status: 422, zeit: "2026-11-29T08:00:00.000Z" }, melde: () => {}, aufGeloest: () => {} }));
    expect(html).toContain(`Begründung: ${grund}`);
    expect(html).not.toContain(RUHEZEIT_UNGUELTIG_CODE);
    expect(SPEICHERLAGE.ruhezeit).toBeUndefined();   // V4-3b-Schnitt eingefroren; eigene Leiste ist ein offener Punkt
  });
});
