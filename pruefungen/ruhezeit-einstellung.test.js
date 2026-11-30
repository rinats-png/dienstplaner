/* ==========================================================================
   RUHEZEIT-EINSTELLUNG ABSICHERN (WP-22, Betreiberentscheidung 2026-11-29)

   Befund (Review #621): Die Einstellung `einstellungen.ruhezeit` senkte still die gesetzliche Grenze, wenn
   sie unter 11 lag; fehlte sie oder war sie ungültig, entstand in der Planprüfung GAR KEIN Ruhezeitbefund.
   Entscheidung: eine Rechnung ruhezeitLage (server/lib/regelwerk.mjs) für jede Ruhezeitprüfung —
   fehlend/ungültig (nicht numerisch, nicht endlich, ≤ 0, über 24) → 11 h; unter 11 → 11 h (keine belegte
   Ausnahme; Ausnahmen separat: docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md); 11 bis 24 → Einstellung.

   Geprüft (nur synthetische Daten; PLANER_AN / PLANER_AGGREGATE_AN seit 30.11.2026 AN):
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
import { ruhezeitEinstellungFehler, bestandRuhezeitFehler, ruhezeitAusgenommen, RUHEZEIT_UNGUELTIG_CODE,
  rufmerkerOhneForm, bestandRufmerkerFehler, RUFMERKER_UNGUELTIG_CODE, uhrsprung } from "../server/lib/regelwerk.mjs";
import { ruheIst } from "../server/lib/engine/ersatzfakten.mjs";
import { betriebsratAuswertung } from "../server/lib/br-auswertung.mjs";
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
  it("die Schalter sind an (Betreiberauftrag 30.11.2026)", () => { expect(PLANER_AN).toBe(true); expect(PLANER_AGGREGATE_AN).toBe(true); });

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
  /* P5 (Betreiberentscheidung 2026-11-29): „Ein bloßer Merker ‚Rufbereitschaft‘ reicht nicht aus, um tatsächlich
     geleistete Arbeit aus einer Ruhezeitprüfung auszunehmen.“ Bis dahin erwartete dieser Test true auch für
     { rufbereitschaft: true } und { ruhezeitNeutral: true } ohne Form (#635). */
  it("ruhezeitAusgenommen: nur form ruf; Merker allein, Bereitschaftsdienst und Regeldienst nicht", () => {
    expect(rufbereitschaft).toBe(ruhezeitAusgenommen);
    for (const da of [{ form: "ruf" }, { form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true }, { form: "ruf", rufbereitschaft: false }])
      expect(ruhezeitAusgenommen(da), JSON.stringify(da)).toBe(true);
    for (const da of [null, undefined, {}, { form: "bereitschaft" }, { form: "regel" }, { rufbereitschaft: "ja" }, { ruhezeitNeutral: 1 },
      { rufbereitschaft: true }, { ruhezeitNeutral: true }, { form: "regel", rufbereitschaft: true, ruhezeitNeutral: true },
      { form: "bereitschaft", ruhezeitNeutral: true }, { form: "geteilt", rufbereitschaft: true }, { form: "RUF" }])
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
  it.each([[{ form: "ruf" }], [{ form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true }]])("Form ruf %j am Vortags- oder am Folgedienst: Plan- und Einsatzprüfung gleich, kein Befund", (merker) => {
    for (const wo of ["vortag", "dienst"]) expect(mitMerker(merker, wo), wo).toEqual({ befund: 0, einsatz: 0 });
  });
  /* P5: Regeldienst (und jede andere Form) mit Merker per API oder Altdaten wird geprüft — bis 2026-11-29 kein Befund. */
  it.each([[{}], [{ form: "bereitschaft" }], [{ rufbereitschaft: true }], [{ ruhezeitNeutral: true }],
    [{ form: "regel", rufbereitschaft: true, ruhezeitNeutral: true }], [{ form: "bereitschaft", ruhezeitNeutral: true }]])(
    "ohne Form ruf %j (am Vortags- oder am Folgedienst): beide melden 10,5 h", (merker) => {
      for (const wo of ["vortag", "dienst"]) expect(mitMerker(merker, wo), wo).toEqual({ befund: 1, einsatz: 1 });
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

/* ==========================================================================
   P5 (Betreiberentscheidung 2026-11-29) — Rufbereitschaft nur über die Form
   R9  Gleichlauf: ein REGELDIENST mit Merker (rufbereitschaft / ruhezeitNeutral, per API oder Altdaten) wird in
       Planprüfung, Einsatzprüfung (Sperre), Planer-Prüfstand, Ersatzsuche, Tagesgrenze und BR-Zählung geprüft;
       form „ruf" bleibt ausgenommen. Bis 2026-11-29 schaltete der Merker allein all das ab.
   R10 Schreibweg: bestandRufmerkerFehler — nur NEUE oder in Form/Merker GEÄNDERTE Dienstarten; unverändert nie.
       (HTTP-Weg: pruefungen/ruhezeit-einstellung-schreibweg.test.js, S6.)
   R11 Zeitumstellung: Einsatzsperre und Ersatzsuche rechnen die Ruhezeit wie die Planprüfung mit uhrversatz
       (März 2027: nach Uhr 11 h, tatsächlich 10 h → Sperre; Oktober 2027: nach Uhr 10 h, tatsächlich 11 h → keine).
   ========================================================================== */
/** Langer Dienst L (07:00–19:30, 12,5 h ohne Pause): über zehn Stunden; zum Frühdienst F (06:00) bleiben 10,5 h Ruhe. */
const langerDienst = (m, merker) => {
  const f = m.dienstarten.find((x) => x.id === "F");
  m.dienstarten.push({ ...structuredClone(f), id: "L", kurz: "L", name: "Lang", start: "07:00", ende: "19:30", pause: 0, ...merker });
  return m.dienstarten.find((x) => x.id === "L");
};
/** Eine fünfte Person (Kleingruppenschutz k = 5), damit die BR-Auswertung Zahlen zeigt. */
const fuenfPersonen = (m) => { m.personen.push({ ...structuredClone(m.personen[0]), id: "tp-2004", nachname: "Testname4" }); return m; };

describe("R9: P5 — Regeldienst mit Merker wird überall geprüft, Form ruf bleibt ausgenommen", () => {
  /** Vortag V105 trägt `merker`; Folgedienst F (Ruhe 10,5 h); dazu ein langer Dienst L mit demselben Merker. */
  const lauf = (merker) => {
    const bestand = betrieb(11);
    Object.assign(bestand.dienstarten.find((x) => x.id === "V105"), merker);
    const L = langerDienst(bestand, merker);
    bestand.abweichungen[`${P0}|${addDays(D, -1)}`] = "V105";
    const stand = structuredClone(bestand);
    stand.abweichungen[`${P0}|${D}`] = "F";
    const p = bestand.personen[0], F = bestand.dienstarten.find((x) => x.id === "F");
    return mitTagesdatum(HEUTE, () => ({
      befund: pruefen(stand, D, D).filter((b) => b.art === "ruhezeit" && b.personId === P0).length,
      sperre: hindernisBefunde(bestand, p, D, F, { vorgabenBudget: neuesVorgabenBudget() }).filter((b) => b.regel === "ruhezeitGesetz").length,
      planerSperrt: nachpruefen(bestand, stand, [{ personId: P0, datum: D, dienstId: "F" }], neuesVorgabenBudget()).durch === false,
      ersatzDirekt: ersatzKandidaten(bestand, D, "F").direkt.some((k) => k.personId === P0),
      tagesgrenze: hindernisBefunde(bestand, bestand.personen[1], addDays(D, 3), L, { vorgabenBudget: neuesVorgabenBudget() })
        .filter((b) => b.regel === "tagesgrenze").length,
    }));
  };
  const GEPRUEFT = { befund: 1, sperre: 1, planerSperrt: true, ersatzDirekt: false, tagesgrenze: 1 };
  it("ohne Merker (Bezug): alles geprüft", () => { expect(lauf({})).toEqual(GEPRUEFT); });
  it.each([[{ rufbereitschaft: true }], [{ ruhezeitNeutral: true }], [{ rufbereitschaft: true, ruhezeitNeutral: true }],
    [{ form: "regel", rufbereitschaft: true, ruhezeitNeutral: true }], [{ form: "bereitschaft", rufbereitschaft: true }]])(
    "Merker ohne Form ruf %j: Ruhezeit, Sperre, Planer, Ersatzsuche und Tagesgrenze wie ohne Merker (bis 2026-11-29: alles aus)", (merker) => {
      expect(lauf(merker)).toEqual(GEPRUEFT);
    });
  it("form ruf: ausgenommen (kein Ruhezeitbefund, keine Sperre, keine Tagesgrenze)", () => {
    expect(lauf({ form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true })).toEqual({ befund: 0, sperre: 0, planerSperrt: false, ersatzDirekt: true, tagesgrenze: 0 });
  });
  it("BR-Zählung: Regeldienst mit Merker zählt lange Dienste und kurze Ruhezeit, form ruf nicht", () => {
    const zaehlen = (merker) => {
      const m = fuenfPersonen(betrieb(11));
      langerDienst(m, merker);
      for (const p of m.personen) { m.abweichungen[`${p.id}|${addDays(D, -1)}`] = "L"; m.abweichungen[`${p.id}|${D}`] = "F"; }
      const z = betriebsratAuswertung(m, HEUTE).zeilen.find((x) => x.monat === YM && x.einheitId === null);
      return { gesperrt: z.gesperrt, lang: z.langeDienste, ruhe: z.ruhezeitUnter11 };
    };
    expect(zaehlen({})).toEqual({ gesperrt: false, lang: 5, ruhe: 5 });
    for (const merker of [{ rufbereitschaft: true }, { ruhezeitNeutral: true }, { form: "regel", rufbereitschaft: true, ruhezeitNeutral: true }])
      expect(zaehlen(merker), JSON.stringify(merker)).toEqual({ gesperrt: false, lang: 5, ruhe: 5 });
    expect(zaehlen({ form: "ruf" })).toEqual({ gesperrt: false, lang: 0, ruhe: 0 });
  });
});

describe("R10: Schreibweg — Rufbereitschafts-Merker nur mit Form ruf (neu oder geändert)", () => {
  const B = (...das) => ({ mandanten: [{ id: "m0", dienstarten: das.map((x, i) => ({ id: `d${i}`, name: `Dienst ${i}`, ...x })) }] });
  it("rufmerkerOhneForm: Merker ohne Form ruf ja; Form ruf, ohne Merker oder Merker false nein", () => {
    for (const da of [{ rufbereitschaft: true }, { ruhezeitNeutral: true }, { form: "regel", ruhezeitNeutral: true }, { form: "bereitschaft", rufbereitschaft: true }])
      expect(rufmerkerOhneForm(da), JSON.stringify(da)).toBe(true);
    for (const da of [null, {}, { form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true }, { form: "regel", rufbereitschaft: false, ruhezeitNeutral: false }, { rufbereitschaft: "ja" }])
      expect(rufmerkerOhneForm(da), JSON.stringify(da)).toBe(false);
  });
  it("neu (Anlegen, alt null, neue Dienstart) und geändert werden abgewiesen; Text nennt Grund und Abhilfe, Feld zeigt die Dienstart", () => {
    const f = bestandRufmerkerFehler(null, B({ form: "regel" }, { form: "regel", rufbereitschaft: true }));
    expect(f).toMatchObject({ feld: "mandanten[0].dienstarten[1]" });
    expect(f.grund).toContain("„Dienst 1“");
    expect(f.grund).toMatch(/nicht von Ruhezeit und Tageshöchstarbeitszeit aus/);
    expect(f.grund).toMatch(/„Rufbereitschaft“ oder entfernen Sie den Merker/);
    expect(bestandRufmerkerFehler(B({ form: "regel" }), B({ form: "regel", ruhezeitNeutral: true }))).toMatchObject({ feld: "mandanten[0].dienstarten[0]" });
    expect(bestandRufmerkerFehler(B({ form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true }), B({ form: "regel", rufbereitschaft: true, ruhezeitNeutral: true })))
      .toMatchObject({ feld: "mandanten[0].dienstarten[0]" });
  });
  it("unverändert (Altdaten mit Merker ohne Form) blockiert nie — auch nicht bei Namensänderung; stimmig ist immer erlaubt", () => {
    const alt = B({ ruhezeitNeutral: true, rufbereitschaft: true });
    expect(bestandRufmerkerFehler(alt, alt)).toBe(null);
    expect(bestandRufmerkerFehler(alt, B({ ruhezeitNeutral: true, rufbereitschaft: true, name: "umbenannt" }))).toBe(null);
    expect(bestandRufmerkerFehler(alt, B({ form: "ruf", ruhezeitNeutral: true, rufbereitschaft: true }))).toBe(null);
    expect(bestandRufmerkerFehler(alt, B({ form: "regel", ruhezeitNeutral: false, rufbereitschaft: false }))).toBe(null);
    expect(bestandRufmerkerFehler(null, B({ form: "ruf", ruhezeitNeutral: true, rufbereitschaft: true }, {}))).toBe(null);
  });
  it("Kennung stabil; der Server prüft im PUT- und im Anlegeweg", () => {
    expect(RUFMERKER_UNGUELTIG_CODE).toBe("DIENSTART_RUFMERKER_OHNE_FORM");
    const q = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q.match(/bestandRufmerkerFehler\(/g)).toHaveLength(2);
    expect(q).toContain("bestandRufmerkerFehler(jetzt ? jetzt.bestand : null, zuSchreiben)");
    expect(q).toContain("bestandRufmerkerFehler(null, neuerBestand)");
  });
  it("Vorlagen sind stimmig: Leerbetrieb ohne Befund; Demo-, Pilot- und Anlage-Quellen setzen ruhezeitNeutral nur mit Form ruf", () => {
    const leer = baueLeerenBetrieb({ name: "Testbetrieb", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" });
    expect(bestandRufmerkerFehler(null, leer)).toBe(null);
    for (const d of ["../src/lib/fachlogik.js", "../werkzeug/pilot-seeds.mjs", "../src/lib/mandant-anlage.js", "../server/lib/leerbetrieb.mjs"]) {
      const q = readFileSync(new URL(d, import.meta.url), "utf8");
      for (const m of q.matchAll(/ruhezeitNeutral: true[^}]*\}/g)) expect(m[0], d).toContain('form: "ruf"');
    }
  });
  it("Maske: ein gespeicherter Merker ohne Form ruf wird sichtbar als unwirksam gekennzeichnet", () => {
    const q = readFileSync(new URL("../src/ansichten/dienstarten.jsx", import.meta.url), "utf8");
    expect(q).toContain("rufmerkerOhneForm(f)");
    expect(q).toContain("Der Merker nimmt sie nicht von Ruhezeit und Tageshöchstarbeitszeit aus");
  });
});

describe("R11: Zeitumstellung — Einsatzsperre und Ersatzsuche wie die Planprüfung", () => {
  /** Sa `vortag` Dienst S2 (start–ende), So Dienst F10 (10:00–18:00). */
  const umstellung = (vortag, start, ende) => {
    const bestand = betrieb(11);
    const f = bestand.dienstarten.find((x) => x.id === "F");
    bestand.dienstarten.push({ ...structuredClone(f), id: "S2", kurz: "S2", name: "Spät", start, ende, pause: 30 },
      { ...structuredClone(f), id: "F10", kurz: "F10", name: "Früh 10", start: "10:00", ende: "18:00", pause: 30 });
    const so = addDays(vortag, 1);
    bestand.abweichungen[`${P0}|${vortag}`] = "S2";
    const stand = structuredClone(bestand);
    stand.abweichungen[`${P0}|${so}`] = "F10";
    const p = bestand.personen[0], F10 = bestand.dienstarten.find((x) => x.id === "F10");
    return mitTagesdatum(HEUTE, () => {
      const ersatz = ersatzKandidaten(bestand, so, "F10");
      return {
        plan: pruefen(stand, so, so).filter((b) => b.art === "ruhezeit" && b.personId === P0).map((b) => b.schwere),
        sperre: hindernisBefunde(bestand, p, so, F10, { vorgabenBudget: neuesVorgabenBudget() }).filter((b) => b.regel === "ruhezeitGesetz").length,
        planerSperrt: nachpruefen(bestand, stand, [{ personId: P0, datum: so, dienstId: "F10" }], neuesVorgabenBudget()).durch === false,
        ersatzDirekt: ersatz.direkt.some((k) => k.personId === P0),
        nahe: ersatz.nahe.find((k) => k.personId === P0) || null,
        ruheIstMin: ruheIst(bestand, p, so, F10),
      };
    });
  };
  it("März 2027 (Nacht zum 28.03., 23 h): Sa 15–23 Uhr, So 10 Uhr — nach Uhr 11 h, tatsächlich 10 h: überall Verstoß", () => {
    expect(uhrsprung("2027-03-28")).toBe(-60);
    const r = umstellung("2027-03-27", "15:00", "23:00");
    expect(r).toMatchObject({ plan: ["danger"], sperre: 1, planerSperrt: true, ersatzDirekt: false, ruheIstMin: 600 });   // vorher: Sperre 0, Ersatz angeboten
    expect(r.nahe).toMatchObject({ hinderung: "ruhezeitGesetz", spielraumMin: 60, ruheVorMin: 600 });                    // ist + Spielraum = Grenze
  });
  it("Oktober 2027 (Nacht zum 31.10., 25 h): Sa 16–24 Uhr, So 10 Uhr — nach Uhr 10 h, tatsächlich 11 h: nirgends Verstoß", () => {
    expect(uhrsprung("2027-10-31")).toBe(60);
    expect(umstellung("2027-10-30", "16:00", "00:00")).toEqual({ plan: [], sperre: 0, planerSperrt: false, ersatzDirekt: true, nahe: null, ruheIstMin: 660 });   // vorher: falsche Sperre
  });
  it("Gegenprobe an gewöhnlichen Wochenenden: Uhr = tatsächlich (11 h zulässig, 10 h Verstoß)", () => {
    expect(umstellung("2027-03-20", "15:00", "23:00")).toEqual({ plan: [], sperre: 0, planerSperrt: false, ersatzDirekt: true, nahe: null, ruheIstMin: 660 });
    expect(umstellung("2027-10-23", "16:00", "00:00")).toMatchObject({ plan: ["danger"], sperre: 1, planerSperrt: true, ersatzDirekt: false, ruheIstMin: 600 });
  });
  it("BR-Zählung „Ruhezeit unter 11 h“ mit Zeitumstellung (März zählt, Oktober nicht)", () => {
    const zaehlen = (vortag, start, ende, heute) => {
      const m = fuenfPersonen(betrieb(11));
      const f = m.dienstarten.find((x) => x.id === "F");
      m.dienstarten.push({ ...structuredClone(f), id: "S2", start, ende }, { ...structuredClone(f), id: "F10", start: "10:00", ende: "18:00" });
      for (const p of m.personen) { m.abweichungen[`${p.id}|${vortag}`] = "S2"; m.abweichungen[`${p.id}|${addDays(vortag, 1)}`] = "F10"; }
      return betriebsratAuswertung(m, heute).zeilen.find((x) => x.monat === vortag.slice(0, 7) && x.einheitId === null).ruhezeitUnter11;
    };
    expect(zaehlen("2027-03-27", "15:00", "23:00", "2027-03-01")).toBe(5);   // vorher 0
    expect(zaehlen("2027-10-30", "16:00", "00:00", "2027-10-01")).toBe(0);   // vorher 5
    expect(zaehlen("2027-10-23", "16:00", "00:00", "2027-10-01")).toBe(5);
  });
});

describe("R12: Zeitumstellung — Tagesgrenze, BR-Zählung und Vergangenheit", () => {
  /** Nachtdienst N (start–ende, ohne Pause) über die Nacht nach `tag`: Tagesgrenze der Einsatzprüfung. */
  const tagesgrenze = (tag, start, ende) => {
    const m = betrieb(11);
    const f = m.dienstarten.find((x) => x.id === "F");
    m.dienstarten.push({ ...structuredClone(f), id: "NX", kurz: "NX", name: "Nacht", start, ende, pause: 0 });
    const N = m.dienstarten.find((x) => x.id === "NX");
    return mitTagesdatum(HEUTE, () => hindernisBefunde(m, m.personen[0], tag, N, { vorgabenBudget: neuesVorgabenBudget() })
      .filter((b) => b.regel === "tagesgrenze").map((b) => b.text.match(/\((\d+,\d) h\)/)[1]));
  };
  it("März 2027: Nacht 20:00–06:30 nach Uhr 10,5 h, tatsächlich 9,5 h — kein Befund; gewöhnliche Nacht: Befund", () => {
    expect(tagesgrenze("2027-03-27", "20:00", "06:30")).toEqual([]);        // vorher „10,5 h“
    expect(tagesgrenze("2027-03-20", "20:00", "06:30")).toEqual(["10,5"]);
  });
  it("Oktober 2027: Nacht 19:30–05:30 nach Uhr 10 h, tatsächlich 11 h — Befund; gewöhnliche Nacht: keiner", () => {
    expect(tagesgrenze("2027-10-30", "19:30", "05:30")).toEqual(["11,0"]);  // vorher kein Befund
    expect(tagesgrenze("2027-10-23", "19:30", "05:30")).toEqual([]);
  });
  const br = (tag, start, ende, heute, folge) => {
    const m = fuenfPersonen(betrieb(11));
    const f = m.dienstarten.find((x) => x.id === "F");
    m.dienstarten.push({ ...structuredClone(f), id: "NX", start, ende, pause: 0 }, { ...structuredClone(f), id: "F10", start: "10:00", ende: "18:00" });
    for (const p of m.personen) { m.abweichungen[`${p.id}|${tag}`] = "NX"; if (folge) m.abweichungen[`${p.id}|${addDays(tag, 1)}`] = "F10"; }
    const z = betriebsratAuswertung(m, heute).zeilen.find((x) => x.monat === tag.slice(0, 7) && x.einheitId === null);
    return { lang: z.langeDienste, ruhe: z.ruhezeitUnter11 };
  };
  it("BR-Zählung „über zehn Stunden“ mit Zeitumstellung (Zukunft)", () => {
    expect(br("2027-03-27", "20:00", "06:30", "2027-03-01").lang).toBe(0);  // vorher 5
    expect(br("2027-10-30", "19:30", "05:30", "2027-10-01").lang).toBe(5);  // vorher 0
  });
  it("Vergangenheit: die Auswertung des abgelaufenen März und Oktober 2026 zählt richtig (kein Ist nötig)", () => {
    /* Nacht zum 29.03.2026 (23 h) und zum 25.10.2026 (25 h); Auswertung aus Sicht eines späteren Tages. */
    expect(uhrsprung("2026-03-29")).toBe(-60);
    expect(uhrsprung("2026-10-25")).toBe(60);
    const S = (tag, start, ende) => { const m = fuenfPersonen(betrieb(11)); const f = m.dienstarten.find((x) => x.id === "F");
      m.dienstarten.push({ ...structuredClone(f), id: "S2", start, ende }, { ...structuredClone(f), id: "F10", start: "10:00", ende: "18:00" });
      for (const p of m.personen) { m.abweichungen[`${p.id}|${tag}`] = "S2"; m.abweichungen[`${p.id}|${addDays(tag, 1)}`] = "F10"; }
      return betriebsratAuswertung(m, "2026-11-20").zeilen.find((x) => x.monat === tag.slice(0, 7) && x.einheitId === null).ruhezeitUnter11; };
    expect(S("2026-10-24", "16:00", "00:00")).toBe(0);                      // tatsächlich 11 h
    expect(br("2026-10-24", "19:30", "05:30", "2026-11-20").lang).toBe(5);   // tatsächlich 11 h Nacht
    expect(S("2026-10-17", "16:00", "00:00")).toBe(5);                      // gewöhnlich: 10 h
  });
  it("Vergangenheit: die Planprüfung meldet den abgelaufenen März 2026, die Einsatzsperre gilt nur beim Speichern neuer Einteilungen", () => {
    const m = betrieb(11);
    const f = m.dienstarten.find((x) => x.id === "F");
    m.dienstarten.push({ ...structuredClone(f), id: "S2", kurz: "S2", start: "15:00", ende: "23:00" }, { ...structuredClone(f), id: "F10", kurz: "F10", start: "10:00", ende: "18:00" });
    m.abweichungen[`${P0}|2026-03-28`] = "S2"; m.abweichungen[`${P0}|2026-03-29`] = "F10";
    expect(mitTagesdatum(HEUTE, () => pruefen(m, "2026-03-29", "2026-03-29").filter((b) => b.art === "ruhezeit" && b.personId === P0).map((b) => b.schwere))).toEqual(["danger"]);
    /* Kein rückwirkendes Sperren: der Schreibweg prüft nur neue oder geänderte Einteilungen
       (pruefungen/ruhezeit-einstellung-schreibweg.test.js Z1: gespeicherter Märzplan 2026 bleibt, anderes speichert). */
  });
});
