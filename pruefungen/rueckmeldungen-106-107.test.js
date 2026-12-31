/* ==========================================================================
   Beschlüsse 106/107 — Pilot-Rückmeldungen und Supportanfragen (server/lib/rueckmeldung.mjs, /api/rueckmeldungen).
   Pilotgrenze, Rollen, Mandantentrennung, Phasen Tag 0/7/30/60, Eingabegrenzen, Betreibersicht, Auskunft, Löschen.
   Nur synthetische Daten, feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RueckmeldungenKarte, RueckmeldungenLadefehler, BetreiberListe, auswertung, diagnoseAngaben } from "../src/ansichten/rueckmeldungen.jsx";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, H, weg, daten, B, sitzungAnlegen, raumNr = 0, nr = 0;
const kopf = (token, extra = {}) => {
  nr += 1;
  return { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.72.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
};
const lese = async (a) => { let d = {}; try { d = await a.json(); } catch { /* leer */ } return { http: a.status, ...d }; };
const api = async (token, rumpf, extra = {}) => lese(await weg(new Request(`http://${WIRT}/api/rueckmeldungen`, rumpf
  ? { method: "POST", headers: kopf(token, { "content-type": "application/json", ...extra }), body: JSON.stringify(rumpf) }
  : { headers: kopf(token) }), {}));
const person = (id, rolle) => ({ id, vorname: "Testperson", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv", email: "",
  funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen, mehr = {}) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [], ...mehr });
const PILOT = (seit) => ({ preisgestaltung: { pilot: { seit, von: "betreiber", grund: "Pilot" } } });

/** m1 ist Pilot (Beginn vor zehn Tagen), m2 ist Pilot, m3 nicht. */
async function neuerRaum() {
  const raum = `rm-${++raumNr}`;
  const m1 = betrieb("m1", [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")], PILOT("2026-12-03"));
  const m2 = betrieb("m2", [person("l2", "leitung")], PILOT("2026-12-13"));
  const m3 = betrieb("m3", [person("l3", "leitung")]);
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m1, m2, m3] }, { durch: "Prüfung" });
  const t = {};
  const anlegen = async (k, rolle, p, mandantId = "m1", mehr = {}) => {
    t[k] = (await sitzungAnlegen({ bestand: raum, name: `Test ${k}`, rolle, person: p, betrieb: Number(mandantId.slice(1)) - 1, mandantId,
      ...mehr }, 2 * 3600 * 1000)).token;
  };
  await anlegen("LT", "leitung", "l1"); await anlegen("PL", "planer", "p1"); await anlegen("MA", "mitarbeiter", "a1");
  await anlegen("L2", "leitung", "l2", "m2"); await anlegen("L3", "leitung", "l3", "m3");
  await anlegen("DEMO", "leitung", "l1", "m1", { demo: true });
  return { raum, t };
}
const melden = (token, mehr = {}) => api(token, { aktion: "melden", art: "fehler", text: "Der Knopf reagiert nicht.", ...mehr });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rueckmeldung-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T10:00:00Z"));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  H = await import("../server/lib/rueckmeldung.mjs");
  weg = (await import("../server/funktionen/rueckmeldung.mjs")).default;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});

describe("Pilotgrenze und Rollen", () => {
  it("ohne Pilot nicht verfügbar und nichts zu speichern; ohne Sitzung 401, Demo 403, fremde Herkunft 403", async () => {
    const { raum, t } = await neuerRaum();
    expect(await api(t.L3)).toMatchObject({ http: 200, verfuegbar: false });
    expect((await melden(t.L3)).http).toBe(404);
    expect((await api(null)).http).toBe(401);
    expect((await api(t.DEMO)).http).toBe(403);
    expect((await api(t.LT, { aktion: "melden", art: "fehler", text: "x" }, { origin: "https://fremd.example" })).http).toBe(403);
    expect(await H.rueckmeldungenLesen(laden(), raum, "m3")).toEqual([]);
  });

  it("jede Person sieht und löscht nur eigene Meldungen, auch die Leitung; Betriebe sind getrennt", async () => {
    const { raum, t } = await neuerRaum();
    const a = await melden(t.MA);
    expect(a.http).toBe(201);
    expect((await api(t.MA)).eintraege).toHaveLength(1);
    for (const k of ["LT", "PL", "L2"]) {
      expect((await api(t[k])).eintraege, k).toEqual([]);
      expect((await api(t[k], { aktion: "loeschen", id: a.eintrag.id })).http, k).toBe(404);
    }
    /* Raum oder Betrieb aus dem Rumpf zählen nicht. */
    await melden(t.L2, { raum, mandantId: "m1" });
    expect(await H.rueckmeldungenLesen(laden(), raum, "m1")).toHaveLength(1);
    expect(await H.rueckmeldungenLesen(laden(), raum, "m2")).toHaveLength(1);
    expect((await api(t.MA, { aktion: "loeschen", id: a.eintrag.id })).http).toBe(200);
    expect((await api(t.MA)).eintraege).toEqual([]);
  });
});

describe("Phasen Tag 0/7/30/60", () => {
  it("erinnert an die zuletzt erreichte Phase, nur Leitung und Planung, je einmal, nicht im Voraus", async () => {
    const { t } = await neuerRaum();
    expect(await api(t.LT)).toMatchObject({ faellig: "tag7" });
    expect((await api(t.MA)).faellig).toBeNull();
    const p = (phase, mehr = {}) => ({ aktion: "melden", art: "phase", phase, bewertung: 8, text: "", ...mehr });
    expect((await api(t.MA, p("tag7"))).http).toBe(403);
    expect((await api(t.LT, p("tag30"))).http).toBe(422);
    expect((await api(t.LT, p("tag7", { bewertung: 11 }))).http).toBe(400);
    expect((await api(t.LT, p("tag7"))).http).toBe(201);
    expect((await api(t.LT, p("tag7"))).http).toBe(409);
    expect((await api(t.LT)).faellig).toBeNull();
    expect((await api(t.PL)).faellig).toBe("tag7");
    expect((await api(t.L2)).faellig).toBe("tag0");
  });

  it("nach dem Pilotende noch 30 Tage, dann zu", () => {
    const m = { preisgestaltung: { pilotHistorie: [{ seit: "2026-10-01", bis: "2026-11-30", von: "b", grund: "g" }] } };
    expect(H.pilotBeginn(m, "2026-12-30")).toBe("2026-10-01");
    expect(H.pilotBeginn(m, "2026-12-31")).toBeNull();
    expect(H.pilotBeginn({}, "2026-12-13")).toBeNull();
  });
});

describe("Grenzen", () => {
  it("Art, Textlänge, leere Meldung, Diagnose nach Positivliste, offene Meldungen je Person, Rumpfgrenze", async () => {
    const { t } = await neuerRaum();
    expect((await melden(t.LT, { art: "sonst" })).http).toBe(400);
    expect((await melden(t.LT, { text: "   " })).http).toBe(400);
    expect((await melden(t.LT, { text: "x".repeat(2001) })).http).toBe(400);
    const a = await melden(t.LT, { diagnose: { browser: "Firefox", fenster: "390x844", cookie: "geheim", ansicht: "personal" } });
    expect(a.eintrag.diagnose).toEqual({ browser: "Firefox", fenster: "390x844" });
    for (let n = 1; n < H.GRENZEN.jePersonOffen; n++) expect((await melden(t.LT)).http).toBe(201);
    expect((await melden(t.LT)).http).toBe(422);
    expect((await import("../server/funktionen/rueckmeldung.mjs")).config.rumpfMax).toBe(8192);
  });
});

describe("Betreiber", () => {
  it("sieht alle Betriebe ohne Personenkennung, setzt Status und antwortet; Kunden dürfen das nicht", async () => {
    const { raum, t } = await neuerRaum();
    const a = await melden(t.MA, { art: "wunsch", text: "Bitte mehr Farben." });
    const betreiber = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, konto: "rm-106-bt" }, 3600 * 1000)).token;
    const sicht = await api(betreiber);
    const b = sicht.betriebe.find((x) => x.raum === raum);
    expect(b).toMatchObject({ betrieb: "Haus m1", mandantId: "m1" });
    expect(b.eintraege[0]).toMatchObject({ rolle: "mitarbeiter", text: "Bitte mehr Farben." });
    expect(JSON.stringify(b)).not.toContain("a1\"");
    const auftrag = { aktion: "bearbeiten", raum, mandantId: "m1", id: a.eintrag.id, status: "erledigt", antwort: "Kommt." };
    expect((await api(t.LT, auftrag)).http).toBe(400);
    expect((await api(betreiber, { ...auftrag, raum: "erfunden" })).http).toBe(404);
    expect((await api(betreiber, { ...auftrag, status: "weg" })).http).toBe(400);
    expect((await api(betreiber, auftrag)).http).toBe(200);
    expect((await api(t.MA)).eintraege[0]).toMatchObject({ status: "erledigt", antwort: "Kommt." });
  });
});

describe("Auskunft und Löschen", () => {
  it("die eigene Auskunft nennt die eigenen Meldungen; Anonymisierung und Raumlöschung entfernen sie", async () => {
    const { raum, t } = await neuerRaum();
    await melden(t.MA, { text: "Meldung aus der Auskunftsprobe." });
    const aus = await daten(new Request(`http://${WIRT}/api/auskunft`, { headers: kopf(t.MA) }), {});
    expect(aus.status).toBe(200);
    expect(JSON.stringify(await aus.json())).toContain("Meldung aus der Auskunftsprobe.");
    await H.rueckmeldungenNachfuehren(laden(), raum, { id: "m1", personen: [{ ...person("a1", "mitarbeiter"), anonym: true }] });
    expect(await H.rueckmeldungenLesen(laden(), raum, "m1")).toEqual([]);
    await melden(t.LT);
    const { raumLoeschen } = await import("../server/lib/raumloeschung.mjs");
    const { getStore } = await import("../server/lib/ablage.mjs");
    await raumLoeschen(laden(), getStore({ name: "centric-sitzungen", consistency: "strong" }), raum);
    expect(await H.rueckmeldungenLesen(laden(), raum, "m1")).toEqual([]);
  });
});

describe("Löschbuch und entfernte Personen", () => {
  it("Löschbuch: von Hand Gelöschtes und Meldungen anonymisierter Personen kommen mit einer alten Serversicherung nicht wieder", async () => {
    const L = await import("../server/lib/loeschbuch.mjs");
    const { raum, t } = await neuerRaum();
    L.loeschbuchErfassungSetzen(true);
    try {
      const weg1 = (await melden(t.LT, { text: "von Hand gelöscht" })).eintrag.id;
      await melden(t.LT, { text: "bleibt" });
      await melden(t.MA, { text: "gleich anonym" });
      const schluessel = H.rueckmeldungSchluessel(raum, "m1");
      const sicherung = await laden().get(schluessel, { type: "json" });
      const standAlt = await laden().get(L.LOESCHBUCH_STAND(raum), { type: "json" });
      const alt = await B.bestandLesen(laden(), raum);
      expect((await api(t.LT, { aktion: "loeschen", id: weg1 })).http).toBe(200);
      /* a1 wird nach der Sicherung anonymisiert (das Löschbuch erfasst das beim Schreiben). */
      const g = await B.bestandLesen(laden(), raum);
      g.bestand.mandanten[0].personen.find((p) => p.id === "a1").anonym = true;
      await B.bestandSchreiben(laden(), raum, g.bestand, { durch: "Prüfung" });
      /* Die ältere Sicherung kommt zurück (Bestand, Ablage, Stand); das Buch liegt außerhalb und bleibt. */
      L.loeschbuchErfassungSetzen(false);
      await B.bestandSchreiben(laden(), raum, alt.bestand, { durch: "Prüfung" });
      L.loeschbuchErfassungSetzen(true);
      await laden().setJSON(schluessel, sicherung);
      if (standAlt) await laden().setJSON(L.LOESCHBUCH_STAND(raum), standAlt); else await laden().delete(L.LOESCHBUCH_STAND(raum));
      const KB = await import("../server/lib/kontowiderrufbuch.mjs");
      const WB = await import("../server/lib/widerrufbuch.mjs");
      await KB.kontobuchGeprueft(laden()); await WB.buchGeprueft(laden());
      process.env.CENTRIC_LOESCHBUCH = "true";
      expect((await L.raumFreigabe(laden(), raum)).frei).toBe(true);
      expect((await H.rueckmeldungenLesen(laden(), raum, "m1")).map((e) => e.text)).toEqual(["bleibt"]);
      expect(JSON.stringify(await L.loeschbuchGeprueft(laden()))).not.toContain(raum);
    } finally { delete process.env.CENTRIC_LOESCHBUCH; L.loeschbuchErfassungSetzen(undefined); L.loeschbuchVergessen(); }
  });

  it("vollständig aus dem Bestand entfernte Person: beim Speichern gehen ihre Freitexte mit, andere bleiben", async () => {
    const { raum, t } = await neuerRaum();
    await melden(t.MA, { text: "von der entfernten Person" });
    await melden(t.LT, { text: "bleibt" });
    const stand = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(t.LT) }), {}));
    const bestand = stand.bestand;
    bestand.mandanten[0].personen = bestand.mandanten[0].personen.filter((p) => p.id !== "a1");
    const put = await lese(await daten(new Request(`http://${WIRT}/api/bestand`, { method: "PUT",
      headers: kopf(t.LT, { "content-type": "application/json" }), body: JSON.stringify({ bestand, etag: stand.etag }) }), {}));
    expect(put.http, JSON.stringify(put).slice(0, 300)).toBe(200);
    expect((await H.rueckmeldungenLesen(laden(), raum, "m1")).map((e) => e.text)).toEqual(["bleibt"]);
    /* Auch die reine Funktion (Datenschutzlauf, Löschbuch) entfernt Fehlende; ohne Personenliste bleibt alles. */
    expect(await H.rueckmeldungenNachfuehren(laden(), raum, { id: "m1" })).toBe(false);
    expect(await H.rueckmeldungenNachfuehren(laden(), raum, { id: "m1", personen: [] })).toBe(true);
    expect(await H.rueckmeldungenLesen(laden(), raum, "m1")).toEqual([]);
  });
});

describe("Oberfläche", () => {
  const bild = (el) => renderToStaticMarkup(el);
  it("ohne Pilot nichts; im Pilot Fälligkeit, eigene Meldungen und Antwort", () => {
    expect(bild(React.createElement(RueckmeldungenKarte, { d: { verfuegbar: false } }))).toBe("");
    const html = bild(React.createElement(RueckmeldungenKarte, { d: { verfuegbar: true, faellig: "tag7", phasen: [], eintraege: [
      { id: "1", am: "2026-12-10T09:00:00Z", art: "frage", text: "Wie geht das?", status: "erledigt", antwort: "So.", antwortAm: "2026-12-11T09:00:00Z" }] } }));
    for (const s of ["Rückmeldung und Support", "Tag 7", "Wie geht das?", "Antwort · 11.12.2026"]) expect(html).toContain(s);
  });
  it("Auswertung: Mittelwert je Zeitpunkt und offene Meldungen je Art", () => {
    const e = [{ art: "phase", phase: "tag0", bewertung: 6 }, { art: "phase", phase: "tag0", bewertung: 9 }, { art: "fehler", status: "offen" },
      { art: "fehler", status: "erledigt" }];
    const [b] = auswertung([{ eintraege: e }]);
    expect(b.phasen[0]).toEqual({ id: "tag0", anzahl: 2, schnitt: 7.5 });
    expect(b.offen).toEqual([{ art: "fehler", anzahl: 1 }]);
    expect(bild(React.createElement(BetreiberListe, { d: { verfuegbar: true, betriebe: [] } }))).toContain("Noch keine Meldungen");
  });
  it("Diagnose: nur Browserfamilie und Fenstergröße", () => {
    expect(diagnoseAngaben({ navigator: { userAgent: "Mozilla/5.0 Gecko Firefox/140.0" }, innerWidth: 390, innerHeight: 844 }))
      .toEqual({ browser: "Firefox", fenster: "390x844" });
  });
  it("Ladefehler zeigt ehrlichen Alert-Hinweis mit Retry und verschluckt Fehler nicht stumm", async () => {
    const html = bild(React.createElement(RueckmeldungenLadefehler, { neu: () => {} }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("konnten gerade nicht geladen werden");
    expect(html).toContain("Erneut laden");
    const { readFile } = await import("node:fs/promises");
    const src = await readFile(new URL("../src/ansichten/rueckmeldungen.jsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/holen\(\)\.then\(setDaten\)\.catch\(\(\) => \{\}\)/);
    expect(src).toMatch(/setFehler\(true\)/);
  });
});

describe("FB6-03: qaBetreiberRaum-Isolation im QA-Modus", () => {
  it("raumgebundener QA-Betreiber sieht/bearbeitet nur eigenen Raum und keinen Website-Kontakteingang; normaler Betreiber unverändert", async () => {
    const KE = await import("../server/lib/kontakt-eingang.mjs");
    const { raum: raumQa, t: tQa } = await neuerRaum();
    const { raum: raumFremd, t: tFremd } = await neuerRaum();
    const eigeneMeldung = await melden(tQa.MA, { text: "QA-eigene Meldung" });
    const fremdeMeldung = await melden(tFremd.MA, { text: "Fremde Pilot-Meldung" });
    expect(eigeneMeldung.http).toBe(201);
    expect(fremdeMeldung.http).toBe(201);

    // Fremder Mandant direkt im QA-Raum-Schlüssel (fail-closed über qaRaumMandanten)
    await H.rueckmeldungenAendern(laden(), raumQa, "mandant-fremd", () => [
      { id: "stray-1", am: "2026-12-13T09:00:00Z", personId: "x1", rolle: "leitung", status: "offen", art: "fehler", text: "Streueintrag" },
    ]);

    // Website-Kontakteingang (global, ohne Raumbezug)
    const gespeichert = await KE.eingangSpeichern(laden(), {
      anliegen: "frage", name: "Erika", betrieb: "Fremd GmbH", mail: "erika@example.org", nachricht: "Vertrauliche Anfrage",
    }, { jetzt: Date.parse("2026-12-13T09:30:00Z") });
    expect(gespeichert.ok).toBe(true);
    const kontaktId = gespeichert.ok ? gespeichert.id : "";

    const qaBetreiber = (await sitzungAnlegen({ bestand: raumQa, name: "QA-Betreiber", rolle: "betreiber", konto: "rm-106-qa-bt" }, 2 * 3600 * 1000)).token;
    const normalBetreiber = (await sitzungAnlegen({ name: "Normal-Betreiber", rolle: "betreiber", konto: "rm-106-normal-bt" }, 2 * 3600 * 1000)).token;
    const vorQaModus = process.env.CENTRIC_QA_MODUS;
    process.env.CENTRIC_QA_MODUS = "1";
    try {
      // GET als raumgebundener QA-Betreiber
      const sichtQa = await api(qaBetreiber);
      expect(sichtQa.http).toBe(200);
      expect(sichtQa.betreiber).toBe(true);
      expect(sichtQa.betriebe.every((b) => b.raum === raumQa && b.mandantId === "m1")).toBe(true);
      expect(sichtQa.betriebe.flatMap((b) => b.eintraege).map((e) => e.id)).toEqual([eigeneMeldung.eintrag.id]);
      expect(sichtQa.kontakt.eintraege).toEqual([]);
      expect(sichtQa.kontakt.fehler).toBe(false);

      // POST fremder Raum → 403, unverändert
      const fRaum = await api(qaBetreiber, {
        aktion: "bearbeiten", raum: raumFremd, mandantId: "m1", id: fremdeMeldung.eintrag.id, status: "erledigt", antwort: "Leck",
      });
      expect(fRaum.http).toBe(403);
      expect((await H.rueckmeldungenLesen(laden(), raumFremd, "m1"))[0].status).toBe("offen");

      // POST fremder Mandant im QA-Raum → 403, unverändert
      const fMandant = await api(qaBetreiber, {
        aktion: "bearbeiten", raum: raumQa, mandantId: "mandant-fremd", id: "stray-1", status: "erledigt",
      });
      expect(fMandant.http).toBe(403);
      expect((await H.rueckmeldungenLesen(laden(), raumQa, "mandant-fremd"))[0].status).toBe("offen");

      // POST globaler Kontakteingang (erledigt & löschen) → 403, unverändert
      expect((await api(qaBetreiber, { aktion: "kontakt", id: kontaktId, status: "erledigt" })).http).toBe(403);
      expect((await api(qaBetreiber, { aktion: "kontakt", id: kontaktId, loeschen: true })).http).toBe(403);
      const eingangNachher = await KE.eingaengeLesen(laden(), { jetzt: Date.parse("2026-12-13T10:00:00Z") });
      expect(eingangNachher.eintraege.find((e) => e.id === kontaktId)?.status).toBe("neu");

      // POST eigener QA-Raum & gültiger Mandant → 200
      const eigen = await api(qaBetreiber, {
        aktion: "bearbeiten", raum: raumQa, mandantId: "m1", id: eigeneMeldung.eintrag.id, status: "erledigt", antwort: "QA-Antwort",
      });
      expect(eigen.http).toBe(200);
      expect((await H.rueckmeldungenLesen(laden(), raumQa, "m1"))[0]).toMatchObject({ status: "erledigt", antwort: "QA-Antwort" });

      // Ungebundener Betreiber ohne s.bestand bleibt auch unter QA-Modus unverändert
      const sichtNormal = await api(normalBetreiber);
      expect(sichtNormal.http).toBe(200);
      const raeume = new Set(sichtNormal.betriebe.map((b) => b.raum));
      expect(raeume.has(raumQa)).toBe(true);
      expect(raeume.has(raumFremd)).toBe(true);
      expect(sichtNormal.kontakt.eintraege.some((e) => e.id === kontaktId)).toBe(true);
      expect((await api(normalBetreiber, { aktion: "kontakt", id: kontaktId, status: "erledigt" })).http).toBe(200);
    } finally {
      if (vorQaModus === undefined) delete process.env.CENTRIC_QA_MODUS;
      else process.env.CENTRIC_QA_MODUS = vorQaModus;
    }

    // Außerhalb QA-Modus sieht auch ein Betreiber mit s.bestand alles (0 % Änderung für Produktion)
    const sichtOhneQa = await api(qaBetreiber);
    expect(sichtOhneQa.http).toBe(200);
    expect(new Set(sichtOhneQa.betriebe.map((b) => b.raum)).has(raumFremd)).toBe(true);
    expect(sichtOhneQa.kontakt.eintraege.some((e) => e.id === kontaktId)).toBe(true);
  });
});

describe("rueckmeldungenHolen Fehlerunterscheidung", () => {
  it("liefert bei 200 verfuegbar=false, 403 und 404 { verfuegbar: false }, wirft bei 5xx/429/defektem JSON/Netzfehler", async () => {
    const { rueckmeldungenHolen } = await import("../src/speicher.js");
    const jsonAntwort = (status, body) => new Response(JSON.stringify(body), {
      status, headers: { "content-type": "application/json" },
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      fetchMock.mockResolvedValueOnce(jsonAntwort(200, { verfuegbar: true, eintraege: [{ id: "e1" }] }));
      expect(await rueckmeldungenHolen()).toEqual({ verfuegbar: true, eintraege: [{ id: "e1" }] });

      fetchMock.mockResolvedValueOnce(jsonAntwort(200, { verfuegbar: false }));
      expect(await rueckmeldungenHolen()).toEqual({ verfuegbar: false });

      fetchMock.mockResolvedValueOnce(jsonAntwort(403, { fehler: "Demo" }));
      expect(await rueckmeldungenHolen()).toEqual({ verfuegbar: false });

      fetchMock.mockResolvedValueOnce(jsonAntwort(404, { fehler: "Nicht gefunden" }));
      expect(await rueckmeldungenHolen()).toEqual({ verfuegbar: false });

      fetchMock.mockResolvedValueOnce(jsonAntwort(500, { fehler: "Intern" }));
      await expect(rueckmeldungenHolen()).rejects.toThrow("rueckmeldungen-ladefehler-500");

      fetchMock.mockResolvedValueOnce(jsonAntwort(503, { fehler: "Belegt" }));
      await expect(rueckmeldungenHolen()).rejects.toThrow("rueckmeldungen-ladefehler-503");

      fetchMock.mockResolvedValueOnce(jsonAntwort(429, { fehler: "Limit" }));
      await expect(rueckmeldungenHolen()).rejects.toThrow("rueckmeldungen-ladefehler-429");

      fetchMock.mockResolvedValueOnce(new Response("{kaputt", { status: 200 }));
      await expect(rueckmeldungenHolen()).rejects.toThrow("rueckmeldungen-ladefehler-200");

      fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
      await expect(rueckmeldungenHolen()).rejects.toThrow("Failed to fetch");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
