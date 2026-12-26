/* ==========================================================================
   ANW-T03-1 (Anwenderabnahme T03, P1): Eine vom Server abgewiesene Planänderung sah wie gespeichert aus. Das Tagesfenster
   bot die Person ohne Warnung an, die Absage stand nur in der Leiste hinter dem offenen Fenster.

   Hier:
     - Dieselbe Regel: Was das Tagesfenster als „Sperrt“ zeigt, weist der Server ab (fachpruefungUebermittlung,
       REGEL_SPERRE), und was es als „Nur mit Bestätigung“ zeigt, verlangt der Server bestätigt — für jede freie Person
       eines Tages und jede Dienstart. Der Server bleibt dabei unverändert streng (zaehlt = serverSetztDurch).
     - Tagesfenster: Sperre und Bestätigungspflicht an der Person; nach einer Absage die Person markiert („Nicht
       gespeichert“, „Zurücknehmen“) und die Zahl „davon 1 nicht gespeichert“.
     - Jedes Blatt zeigt den BlattHinweis (die Leiste „Nicht gespeichert“) oben.
     - Monatsplan nennt die abgewiesene Einteilung mit Weg zum Tag.
     - setzeAbweichung nimmt die Bestätigungen des Warndialogs mit (bisheriger Weg).
     - „Zurücknehmen“ (B2, Review): die Zelle auf den gespeicherten Stand des Servers, frisch gelesen; unbekannt → nichts.
   Fokus und Sichtbarkeit im Browser: e2e/anw-t03-1-ablehnung.spec.mjs. Nur synthetische Daten.
   Aufruf: TZ=UTC npx vitest run pruefungen/anw-t03-1-ablehnung-sichtbar.test.js
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand, befundeFuerEinteilung, personTag } from "../src/lib/fachlogik.js";
import { fachpruefungUebermittlung, SERVER_REGELN as SERVER_REGELN_SD } from "../server/lib/schutzdurchsetzung.mjs";
import { SERVER_REGELN, serverSetztDurch, BEFUND_KATALOG } from "../server/lib/bestaetigungen.mjs";
import { REGEL_SPERRE_CODE, REGEL_SPERRE_FEHLER } from "../server/lib/regelwerk.mjs";
import { stufeRang } from "../src/warnstufen.js";
import { addDays } from "../src/regelwerk.js";
import * as SP from "../src/speicher.js";
import { Tagesdetail, SPERRT_TEXT, NICHT_GESPEICHERT_TEXT } from "../src/ansichten/tagesdetail.jsx";
import { Monatsplan } from "../src/ansichten/monatsplan.jsx";
import { Sheet, BlattHinweis } from "../src/ui/leisten.jsx";
import { ABSAGE_ARTEN, SPEICHERLAGE } from "../src/ansichten/speicherlage.jsx";
import { aktionenPlan } from "../src/app/aktionen/plan.js";

afterEach(() => { vi.useRealTimers(); SP.ausstehendVerwerfen(); });

const HEUTE = "2026-11-15";
const uhr = () => vi.useFakeTimers({ now: new Date(`${HEUTE}T09:00:00.000Z`), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
const RUHEZEIT = (tag) => `Einteilung am ${tag} nicht möglich: Ruhezeit unter 11 Stunden. Sperrende Regeln lassen sich nicht bestätigen.`;

/** Demo-Betrieb; eine Person hat am Vortag Spätdienst und ist am Tag frei (der Fall der Abnahme, Frühdienst danach). */
function aufbau(tag = "2026-11-18") {
  const db = demobestand();
  const m = db.mandanten[0];
  const leitung = m.personen.find((p) => p.rolle === "leitung");
  const ma = m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && !Object.values(p.einschraenkungen || {}).some(Boolean));
  Object.assign(ma, { vorname: "Rita", nachname: "Ruhezeit", eintritt: "2020-01-01", austritt: null });
  m.abwesenheiten = m.abwesenheiten.filter((a) => a.personId !== ma.id);
  m.abweichungen = { ...m.abweichungen, [`${ma.id}|${addDays(tag, -2)}`]: "-", [`${ma.id}|${addDays(tag, -1)}`]: "S", [`${ma.id}|${tag}`]: "-" };
  return { db, m, ma, tag, sitz: { rolle: "leitung", db, mandant: m, person: { ...leitung, bereich: "ALLE" } } };
}

describe("Dieselbe Regel wie der Server", () => {
  it("SERVER_REGELN steht an einer Stelle; der Server zählt mit serverSetztDurch", () => {
    expect(SERVER_REGELN_SD).toBe(SERVER_REGELN);
    for (const r of Object.keys(BEFUND_KATALOG))
      expect(serverSetztDurch(r), r).toBe(SERVER_REGELN.includes(r) && (BEFUND_KATALOG[r].sperrt || ["recht", "achtung"].includes(BEFUND_KATALOG[r].stufe)));
    expect(serverSetztDurch("ruhezeitGesetz")).toBe(true);
    expect(serverSetztDurch("folge")).toBe(false);                     // nur die Oberfläche: Hinweis, hält nicht auf
  });

  it("Fall der Abnahme: Frühdienst nach Spätdienst — Tagesfenster „Sperrt“, Server REGEL_SPERRE", () => {
    uhr();
    const { m, ma, tag } = aufbau();
    const b = befundeFuerEinteilung(m, ma.id, tag, "F").befunde;
    expect(b.some((x) => x.regel === "ruhezeitGesetz" && x.sperrt && serverSetztDurch(x.regel))).toBe(true);
    const neu = JSON.parse(JSON.stringify(m));
    neu.abweichungen[`${ma.id}|${tag}`] = "F";
    expect(fachpruefungUebermittlung(m, neu, HEUTE)).toStrictEqual({ sperre: RUHEZEIT(tag), code: REGEL_SPERRE_CODE,
      ziel: { personId: ma.id, datum: tag } });
  });

  it("jede freie Person, jede Dienstart, drei Tage: Oberfläche und Server urteilen gleich", () => {
    uhr();
    const { m } = aufbau();
    const tage = ["2026-11-18", "2026-11-21", "2026-11-25"];
    let geprueft = 0, gesperrt = 0, bestaetigung = 0;
    const posten = [];
    for (const d of tage) for (const p of m.personen) {
      if (personTag(m, p, d).dienstId || personTag(m, p, d).abwesenheit) continue;
      for (const da of m.dienstarten) {
        if (da.archiviert) continue;
        const durch = befundeFuerEinteilung(m, p.id, d, da.id).befunde.filter((x) => stufeRang(x.stufe) >= 2 && serverSetztDurch(x.regel));
        const neu = JSON.parse(JSON.stringify(m));
        neu.abweichungen[`${p.id}|${d}`] = da.id;
        const r = fachpruefungUebermittlung(m, neu, HEUTE);
        const wo = `${p.id} ${d} ${da.id}: ${JSON.stringify(durch.map((x) => x.regel))} / ${JSON.stringify(r)}`;
        /* Bekannte Abweichung außerhalb dieses Befunds (gemeldet): Posten (etwa PF mit Quelle F) kennt nur die Oberfläche
           (personTag/postenBesatzung); die Planrechnung des Servers zählt die Besatzung beim Quelldienst. Für
           „darf nicht allein eingeteilt werden“ ist der Server dort strenger — die Absage ist dann sichtbar (unten). */
        if (da.posten && !durch.length && r && r.code === REGEL_SPERRE_CODE && /nicht allein eingeteilt/.test(r.sperre)) { posten.push(wo); continue; }
        expect(!!(r && r.code === REGEL_SPERRE_CODE), `sperrt ${wo}`).toBe(durch.some((x) => x.sperrt));
        expect(!!r, `setzt durch ${wo}`).toBe(durch.length > 0);
        geprueft++;
        if (durch.some((x) => x.sperrt)) gesperrt++; else if (durch.length) bestaetigung++;
      }
    }
    expect(geprueft).toBeGreaterThan(100);
    expect(gesperrt, "der Bestand enthält gesperrte Fälle").toBeGreaterThan(0);
    expect(bestaetigung + gesperrt).toBeGreaterThan(0);
    expect(posten.length, `nur Posten mit Alleindienst weichen ab: ${posten.join("; ")}`).toBeLessThan(geprueft / 20);
  }, 120000);
});

describe("Tagesfenster", () => {
  const akt = new Proxy({}, { get: () => () => {} });

  it("Sperre an der Person, Knopf verweist auf den Hinweis", () => {
    uhr();
    const { sitz, ma, tag } = aufbau();
    const html = renderToStaticMarkup(h(Tagesdetail, { sitz, datum: tag, onClose() {}, akt }));
    const id = `tag-hinweis-v-${ma.id}`;
    const hinweis = new RegExp(`<div id="${id}"[^>]*>(.*?)</div>`, "s").exec(html);
    expect(hinweis, "Hinweis an Rita").not.toBe(null);
    expect(hinweis[1]).toContain(`${SPERRT_TEXT}: Ruhezeit`);
    expect(html).toMatch(new RegExp(`<button[^>]*aria-describedby="${id}"[^>]*>\\+ F</button>`));
  });

  it("nach einer Absage: Person markiert, Zurücknehmen, „davon 1 nicht gespeichert“; ohne Absage nichts davon", async () => {
    uhr();
    const { sitz, m, ma, tag } = aufbau();
    m.abweichungen[`${ma.id}|${tag}`] = "F";                            // lokal eingeteilt, vom Server abgewiesen
    m.aenderungen = [{ id: "c1", personId: ma.id, datum: tag, von: "-", nach: "F" }, ...(m.aenderungen || [])];
    const vorher = globalThis.fetch;
    globalThis.fetch = async () => ({ status: 403, headers: { get: () => null },
      json: async () => ({ fehler: REGEL_SPERRE_FEHLER, code: REGEL_SPERRE_CODE, text: RUHEZEIT(tag), ziel: { personId: ma.id, datum: tag } }) });
    try { await SP.schreib({ version: 9, mandanten: [{ id: "m1" }] }, { durch: "Test", sofort: true }); } finally { globalThis.fetch = vorher; }
    const html = renderToStaticMarkup(h(Tagesdetail, { sitz, datum: tag, onClose() {}, akt }));
    expect(html).toContain("davon 1 nicht gespeichert");
    const id = `tag-hinweis-e-${ma.id}`;
    expect(html).toContain(`<div id="${id}"`);
    expect(html).toContain(`${NICHT_GESPEICHERT_TEXT}: ${RUHEZEIT(tag)}`);
    expect(html).toMatch(new RegExp(`<button[^>]*aria-describedby="${id}"[^>]*>Zurücknehmen</button>`));
    /* Monatsplan: Hinweis mit Person, Tag und Weg zum Tag. */
    const plan = renderToStaticMarkup(h(Monatsplan, { sitz, ym: tag.slice(0, 7), setYm() {}, oeffneTag() {}, akt, schmal: true }));
    expect(plan).toContain("Nicht gespeichert — Ruhezeit, Rita");
    expect(plan).toContain(`Tag ${tag.slice(8, 10)}.${tag.slice(5, 7)}. öffnen`);
    SP.ausstehendVerwerfen();
    const ohne = renderToStaticMarkup(h(Tagesdetail, { sitz, datum: tag, onClose() {}, akt }));
    expect(ohne).not.toContain("nicht gespeichert");
    expect(ohne).not.toContain("Zurücknehmen");
  });
});

describe("Leiste im Blatt", () => {
  it("BlattHinweis steht oben in jedem offenen Blatt, ohne Hinweis nichts", () => {
    const mit = renderToStaticMarkup(h(BlattHinweis.Provider, { value: h("div", { role: "alert" }, "Absage") },
      h(Sheet, { open: true, onClose() {}, titel: "Tag" }, h("p", null, "Inhalt"))));
    expect(mit).toMatch(/role="dialog"[\s\S]*<div role="alert">Absage<\/div><p>Inhalt<\/p>/);
    const ohne = renderToStaticMarkup(h(Sheet, { open: true, onClose() {}, titel: "Tag" }, h("p", null, "Inhalt")));
    expect(ohne).not.toContain("Absage");
  });

  it("Absagen zum Inhalt rücken ins Bild; Netz und Sitzung nicht", () => {
    for (const a of ABSAGE_ARTEN) expect(SPEICHERLAGE[a], a).toBeTruthy();
    expect(ABSAGE_ARTEN).toContain("regel");
    for (const a of ["netz", "abgemeldet", "server", "unbekannt"]) expect(ABSAGE_ARTEN).not.toContain(a);
  });
});

describe("Bestätigung aus dem Warndialog geht mit (bisheriger Weg)", () => {
  it("setzeAbweichung(…, best) vermerkt die Bestätigung, ohne best nicht", () => {
    uhr();
    const lauf = (bestFuer) => {
      const { db, m, ma, sitz } = aufbau();
      const best = bestFuer ? bestFuer(ma) : undefined;
      let jetzt = m;
      const k = { mUpd: (fn) => { jetzt = fn(jetzt); }, melde() {}, ref: { current: db }, sitz,
        wer: () => ({ personId: sitz.person.id, name: "Leitung", rolle: "leitung" }) };
      const pl = aktionenPlan(k);
      pl.setzeAbweichung(ma.id, "2026-11-20", "S", best);
      return { ma, m: jetzt };
    };
    const ohne = lauf(undefined);
    expect(ohne.m.abweichungen[`${ohne.ma.id}|2026-11-20`]).toBe("S");
    expect((ohne.m.bestaetigungen || []).filter((b) => b.aktion === "plan")).toEqual([]);
    const { m, ma } = lauf((x) => ({ eintraege: [{ personId: x.id, datum: "2026-11-20", dienstId: "S",
      befunde: [{ regel: "ruhezeitBetrieb", stufe: "achtung", text: "t" }] }], gelesen: false, grundArt: null, grundText: "" }));
    const neu = (m.bestaetigungen || []).filter((b) => b.aktion === "plan");
    expect(neu).toHaveLength(1);
    expect(neu[0]).toMatchObject({ personId: ma.id, datum: "2026-11-20", dienstId: "S", stufe: "achtung",
      befunde: [{ regel: "ruhezeitBetrieb", stufe: "achtung" }] });
  });
});

describe("Zurücknehmen auf den gespeicherten Stand (B2)", () => {
  /** Lokaler Stand mit abgewiesener Einteilung C; der Server hat A (oder nichts, oder ist nicht lesbar). */
  async function zurueck(serverAntwort) {
    uhr();
    const { db, m, ma, sitz } = aufbau();
    db.session = { ...(db.session || {}), mandantId: m.id };
    const d = "2026-11-20", key = `${ma.id}|${d}`;
    const server = JSON.parse(JSON.stringify(m));
    m.abweichungen[key] = "F";                                            // C: abgewiesen, lokal noch da
    m.aenderungen = [{ id: "c-neu", personId: ma.id, datum: d, von: "N", nach: "F" },   // „von“ wäre geraten (B)
      { id: "c-alt", personId: ma.id, datum: d, von: "-", nach: "N" }, ...(m.aenderungen || [])];
    server.aenderungen = [{ id: "c-alt", personId: ma.id, datum: d, von: "-", nach: "N" }, ...(server.aenderungen || [])];
    let jetzt = m; const meldungen = [];
    const k = { mUpd: (fn) => { jetzt = fn(jetzt); }, melde: (t) => meldungen.push(t), ref: { current: db }, sitz,
      wer: () => ({ personId: sitz.person.id, name: "Leitung", rolle: "leitung" }) };
    const vorher = globalThis.fetch;
    globalThis.fetch = async () => serverAntwort(server, key);
    try { return { ok: await aktionenPlan(k).zelleAufServerstand(ma.id, d), m: jetzt, key, meldungen }; }
    finally { globalThis.fetch = vorher; }
  }
  const antwort = (bestand) => ({ status: 200, headers: { get: () => null }, json: async () => ({ bestand }) });

  it("Server hat A: die Zelle wird A, nicht der von-Wert des Protokolls; der lokale Protokolleintrag der Zelle fällt weg", async () => {
    const r = await zurueck((server, key) => { server.abweichungen[key] = "S"; return antwort({ mandanten: [server] }); });
    expect(r.ok).toBe(true);
    expect(r.m.abweichungen[r.key]).toBe("S");
    expect(r.m.aenderungen.map((a) => a.id)).not.toContain("c-neu");
    expect(r.m.aenderungen.map((a) => a.id)).toContain("c-alt");
  });

  it("Server ohne Eintrag (etwa nach rundeUebernehmen ohne Protokoll): Zelle zurück auf die Schichtfolge", async () => {
    const r = await zurueck((server, key) => { delete server.abweichungen[key]; return antwort({ mandanten: [server] }); });
    expect(r.ok).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(r.m.abweichungen, r.key)).toBe(false);
  });

  it("Stand nicht sicher bekannt (Netz, Speicher des Dienstarbeiters, Betrieb fehlt): nichts geändert, Meldung", async () => {
    const faelle = [
      () => { throw new Error("Failed to fetch"); },
      (server) => ({ status: 200, headers: { get: (h) => (h === "x-centric-offline" ? "ja" : null) }, json: async () => ({ bestand: { mandanten: [server] } }) }),
      () => antwort({ mandanten: [] }),
      () => ({ status: 500, headers: { get: () => null }, json: async () => ({}) }),
    ];
    for (const f of faelle) {
      const r = await zurueck(f);
      expect(r.ok).toBe(false);
      expect(r.m.abweichungen[r.key]).toBe("F");
      expect(r.m.aenderungen.map((a) => a.id)).toContain("c-neu");
      expect(r.meldungen.join(" ")).toMatch(/nicht sicher lesen — nichts geändert/);
    }
  });
});
