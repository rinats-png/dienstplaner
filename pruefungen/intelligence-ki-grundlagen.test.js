/* ==========================================================================
   Bedienweg der Intelligence-Steuerung: „Planer: Voraussetzungen im Betrieb“ (src/komponenten/ki-grundlagen.jsx,
   Aktion setzeKiGrundsteuerung in src/lib/planer-aktionen.js; Kurzliste docs/acc45/KI-STEUERUNG-BEDIENWEG.md)

   Geprüft wird, was die Leitung bedient — die echte Ansicht und die echte Aktion gegen den echten Handler (PUT/GET /api/bestand); nur
   der Browser-Speicher (src/speicher.js) ist ersetzt (Muster intelligence-planer-oberflaeche.test.js).
   1. Rechte der Oberfläche: Leitung schaltet, Planung liest, Demo liest, alle anderen sehen nichts; Rechte folgen KI_RECHTE des Servers.
   2. Anzeige: Hauptschalter erst nach beantworteter Frage; „Nein“ und „Aufheben“ nur im zweiten Schritt; Betriebsrat-Pause nie aufhebbar;
      unlesbarer Stand ohne Bedienung; Protokoll ohne Personenkennung, höchstens 20, neueste zuerst.
   3. Ende zu Ende: Ja → Server pausiert; Hauptschalter; Aufheben mit Stempel; Nein; der Planer wird im Betrieb wirksam.
   4. Negativ- und Mutationsfälle: andere Rollen wirkungslos (Betriebsrat 403 ohne CENTRIC_KI_BR_PAUSE), anderer Betrieb unberührt,
      Aufheben ohne oder mit veraltetem Stempel wirkungslos, die Aktion sendet nie andere Teile (Betriebsrat-Pause, Funktionen, Planer).
   5. Schutz: KI_STEUERUNG_PROZESS steht seit 2026-12-02 auf „an“ (Sichtbarkeit; Wirkung je Betrieb gebunden), CENTRIC_KI_BR_PAUSE bleibt ungesetzt; Quelltext ohne Inline-Stile und rohe Bedienelemente.
   Feste Uhr: Stempel kommen vom Server; die Prüfung vergleicht nur Rollen, Werte und relative Reihenfolge, nie einen Kalendertag.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const SPM = vi.hoisted(() => ({ schreib: null, liesZumVergleich: null, zugangsdaten: () => ({}) }));
vi.mock("../src/speicher.js", () => ({ schreib: (...a) => SPM.schreib(...a), liesZumVergleich: (...a) => SPM.liesZumVergleich(...a),
  zugangsdaten: (...a) => SPM.zugangsdaten(...a) }));

import { KiGrundlagen, KiGrundlagenAnsicht, KI_GRUNDLAGEN_TEXTE as T, kiGrundlagenZustand, kiGrundlagenRechte, kiGrundlagenSchritt, aufhebenAbsicht, protokollText,
  KI_GRUNDLAGEN_PROTOKOLL_ZAHL } from "../src/komponenten/ki-grundlagen.jsx";
import { PlanerSteuerung } from "../src/ansichten/planer-steuerung.jsx";
import { KI_STEUERUNG_PROZESS } from "../src/ansichten/ki-steuerung.jsx";
import { planerAktionen, KI_GRUNDLAGEN_TEILE } from "../src/lib/planer-aktionen.js";
import { kiPlanerEntscheidung, KI_RECHTE } from "../server/lib/ki-steuerung.mjs";
import { planerModusWirksam } from "../server/lib/engine/planer.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "kigrundlagen";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const T_ = {};

const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
/** [Kennung, Rolle, Betrieb-Index, Mandant] */
const ZUGAENGE = [["l1", "leitung", 0, "m-a"], ["p1", "planer", 0, "m-a"], ["s1", "subplaner", 0, "m-a"], ["a1", "mitarbeiter", 0, "m-a"],
  ["r1", "betriebsrat", 0, "m-a"], ["lb", "leitung", 1, "m-b"]];
const betrieb = (id, ids) => ({ id, name: id, status: "aktiv", einstellungen: {}, einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], personen: ids.map(([pid, rolle]) => person(pid, rolle)),
  abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [] });

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.31.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const gespeichert = async (id = "m-a") => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten.find((m) => m.id === id);
const ki = (m) => (m.einstellungen || {}).kiSteuerung || {};

/** Die Oberfläche einer Rolle: gelesene Sicht als lokaler Stand, echte Aktionen, Meldungen gesammelt. */
async function oberflaeche(id) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: T_[id] });
  expect(r.status, `${id} lesen`).toBe(200);
  const [, rolle, , mandantId] = ZUGAENGE.find((x) => x[0] === id);
  const ref = { current: { ...JSON.parse(JSON.stringify(r.bestand)), session: { mandantId } } };
  const o = { ref, etag: r.etag, meldungen: [], rolle, id, token: T_[id], puts: 0 };
  const k = { ref, melde: (t) => o.meldungen.push(t), upd: (fn) => { ref.current = fn(ref.current); }, get sitz() { return o.sitz(); } };
  o.akt = planerAktionen(k);
  o.lokal = () => ref.current.mandanten.find((m) => m.id === mandantId);
  o.sitz = (extra = {}) => ({ rolle: "kunde", zugangRolle: rolle, mandant: o.lokal(), person: { id, rolle, vorname: "V", nachname: "N" }, ...extra });
  return o;
}
let aktuell = null;
SPM.schreib = (bestand, opt) => (async () => {
  aktuell.puts += 1;
  const { session: _s, ...rest } = bestand;
  const e = await anfrage("/api/bestand", { methode: "PUT", token: aktuell.token, rumpf: { bestand: rest, etag: aktuell.etag, durch: opt.durch } });
  if (e.status === 200) opt.onGespeichert(bestand); else if (e.status === 409) opt.onKonflikt(e); else opt.onFehler({ status: e.status, text: e.fehler });
})();
SPM.liesZumVergleich = async () => {
  const r = await anfrage("/api/bestand", { methode: "GET", token: aktuell.token });
  if (r.status !== 200) throw new Error("Lesen fehlgeschlagen.");
  return r.bestand;
};
const mit = async (o, fn) => { aktuell = o; return fn(); };

const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
const knopf = (baum, text) => finde(baum, (n) => typeof n.props.onClick === "function" && textVon(n.props.children).trim() === text)[0] || null;
const knoepfe = (s) => [...s.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
const html = (el) => renderToStaticMarkup(el);
/** Kennung als eigenes Wort (kein Buchstabe, keine Ziffer, kein _ davor oder danach); bewusst ohne Backslash-Wortgrenze. */
const kennung = (id) => new RegExp(`(^|[^A-Za-z0-9_])${id}([^A-Za-z0-9_]|$)`);
/** Nur der Teil der Fläche (data-testid="ki-grundlagen") aus dem HTML der Planer-Einstellungen. */
const teil = (s) => { const i = s.indexOf('data-testid="ki-grundlagen"'); return i < 0 ? "" : s.slice(s.lastIndexOf("<div", i)); };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-kigrund-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_KI_BR_PAUSE;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [
    betrieb("m-a", ZUGAENGE.filter((z) => z[2] === 0).map(([id, rolle]) => [id, rolle])),
    betrieb("m-b", [["lb", "leitung"], ["xb", "mitarbeiter"]]),
  ] }, { durch: "Pruefung" });
  let c = 0;
  for (const [id, rolle, b, mandantId] of ZUGAENGE) {
    c += 1;
    const code = `KGL${c}-AAAA-${String(c).padStart(4, "0")}`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: id, bestand: RAUM, rolle, person: id, betrieb: b, mandantId, angelegt: "2026-01-01T00:00:00.000Z" });
    T_[id] = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(T_[id], id).toBeTruthy();
  }
}, 120000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

const ST = (x = {}) => ({ am: "2026-11-10T10:00:00.000Z", vonRolle: "leitung", vonPerson: "l1", ...x });
const sitzR = (rolle, einstellungen = {}, extra = {}) => ({ rolle: "kunde", zugangRolle: rolle, mandant: { id: "m", einstellungen, personen: [] }, person: { rolle }, ...extra });

/* ------------------------------------------------------------------ 1. Rechte */
describe("1. Rechte der Oberfläche (Tabellen des Servers)", () => {
  it("Leitung schaltet, Planung liest, alle anderen sehen nichts; Demo liest nur", () => {
    expect(kiGrundlagenRechte(sitzR("leitung"))).toEqual({ sehen: true, steuern: true });
    expect(kiGrundlagenRechte(sitzR("planer"))).toEqual({ sehen: true, steuern: false });
    expect(kiGrundlagenRechte(sitzR("leitung"), { demo: true })).toEqual({ sehen: true, steuern: false });
    expect(kiGrundlagenRechte(sitzR("leitung", {}, { demo: true }))).toEqual({ sehen: true, steuern: false });
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "kunde", "gast", undefined]) expect(kiGrundlagenRechte(sitzR(r)), String(r)).toEqual({ sehen: false, steuern: false });
    expect(kiGrundlagenRechte(null)).toEqual({ sehen: false, steuern: false });
  });
  it("nur die Rolle mit allen drei Rechten des Servers schaltet (heute genau die Leitung); die Rolle des Zugangs geht vor", () => {
    expect(Object.keys(KI_RECHTE).filter((r) => ["betrieb", "frage", "leitungPause"].every((x) => KI_RECHTE[r].includes(x)))).toEqual(["leitung"]);
    expect(kiGrundlagenRechte(sitzR("leitung", {}, { zugangRolle: "kunde" })).steuern).toBe(false);
    expect(kiGrundlagenRechte({ ...sitzR("x"), zugangRolle: undefined, person: { rolle: "leitung" } }).steuern).toBe(true);
  });
  it("in den Planer-Einstellungen: Leitung bedient, Planung liest, Demo liest, Schichtverantwortung/Beschäftigte/Betriebsrat/Betreiber sehen nichts", () => {
    const akt = { setzeKiGrundsteuerung: () => Promise.resolve({ ok: true, text: "" }), setzePlanerSteuerung: () => Promise.resolve({ ok: true, text: "" }) };
    const e = { kiSteuerung: { betriebsratFrage: { antwort: "nein", ...ST() } } };
    const l = teil(html(h(PlanerSteuerung, { sitz: sitzR("leitung", e), akt })));
    expect(l).toContain(T.titel);
    expect(l).toContain(`aria-label="${T.haupt}"`);
    expect(knoepfe(l)).toEqual(expect.arrayContaining([T.ja, T.nein, T.pauseSetzen]));
    const p = teil(html(h(PlanerSteuerung, { sitz: sitzR("planer", e), akt })));
    expect(p).toContain(T.titel);
    expect(p).toContain(T.nurLesen);
    expect(p).not.toContain('role="switch"');
    expect(knoepfe(p).filter((k) => !k.startsWith(T.protokollAuf))).toEqual([]);
    SPM.zugangsdaten = () => ({ demo: true });
    try {
      const d = teil(html(h(PlanerSteuerung, { sitz: sitzR("leitung", e), akt })));
      expect(d).toContain(T.demoLesen);
      expect(knoepfe(d).filter((k) => !k.startsWith(T.protokollAuf))).toEqual([]);
    } finally { SPM.zugangsdaten = () => ({}); }
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber"]) {
      expect(html(h(PlanerSteuerung, { sitz: sitzR(r, e), akt })), r).toBe("");
      expect(html(h(KiGrundlagen, { sitz: sitzR(r, e), akt })), r).toBe("");
    }
  });
});

/* ------------------------------------------------------------------ 2. Anzeige */
describe("2. Anzeige: Reihenfolge der Schritte, Pausen, Protokoll", () => {
  const ansicht = (e, o = {}) => html(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand(e), steuern: true, ...o }));
  it("Frage offen: kein Hauptschalter, Hinweis; Frage beantwortet: Hauptschalter da", () => {
    const leer = ansicht({});
    expect(leer).not.toContain('role="switch"');
    expect(leer).toContain(T.hauptErstFrage);
    expect(leer).toContain(T.unbeantwortet);
    expect(leer).toContain("nicht eingerichtet");
    const beantwortet = ansicht({ kiSteuerung: { betriebsratFrage: { antwort: "nein", ...ST() } } });
    expect(beantwortet).toContain(`role="switch" aria-checked="false" aria-label="${T.haupt}"`);
    expect(beantwortet).not.toContain(T.hauptErstFrage);
    const an = ansicht({ kiSteuerung: { betriebsratFrage: { antwort: "nein", ...ST() }, betrieb: { an: true, ...ST() } } });
    expect(an).toContain(`aria-checked="true" aria-label="${T.haupt}"`);
    expect(an).toContain("eingerichtet");
    const beschaeftigtAn = ansicht({ kiSteuerung: { betriebsratFrage: { antwort: "nein", ...ST() }, betrieb: { an: true, ...ST() } } }, { beschaeftigt: true });
    expect(beschaeftigtAn).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*role="switch"[^>]*aria-label="${T.haupt}"`));
  });
  it("„Nein“ nur im zweiten Schritt: der erste Klick sendet nichts, die Erklärung steht da; erst „Erklärung abgeben“ sendet", () => {
    const gesendet = [];
    let bestaetigen = null;
    const z = kiGrundlagenZustand({});
    const baum = KiGrundlagenAnsicht({ z, steuern: true, onFrage: (a) => { if (a === "nein") bestaetigen = "nein"; else gesendet.push(a); } });
    knopf(baum, T.nein).props.onClick();
    expect(gesendet).toEqual([]);
    expect(bestaetigen).toBe("nein");
    const zwei = html(h(KiGrundlagenAnsicht, { z, steuern: true, bestaetigen: "nein" }));
    expect(zwei).toContain(T.neinErklaerung);
    expect(knoepfe(zwei)).toEqual(expect.arrayContaining([T.neinBestaetigen, T.abbrechen]));
    expect(knoepfe(zwei)).not.toContain(T.nein);
  });
  it("Schritte der Fläche (Mutationsschutz): „Nein“ und „Aufheben“ senden erst nach der Bestätigung; Hauptschalter an erst mit Antwort", () => {
    const leer = kiGrundlagenZustand({});
    const LP = { aktiv: true, nr: 2, ...ST({ am: "2026-11-12T08:00:00.000Z" }) };
    const pausiert = kiGrundlagenZustand({ kiSteuerung: { betriebsratFrage: { antwort: "ja", ...ST() }, leitungPause: LP } });
    expect(kiGrundlagenSchritt("frage-ja", leer)).toEqual({ senden: { betriebsratFrage: { antwort: "ja" } }, bestaetigen: null });
    expect(kiGrundlagenSchritt("frage-nein", leer)).toEqual({ senden: null, bestaetigen: "nein" });
    expect(kiGrundlagenSchritt("bestaetigt-nein", leer)).toEqual({ senden: { betriebsratFrage: { antwort: "nein" } }, bestaetigen: null });
    expect(kiGrundlagenSchritt("haupt-an", leer).senden).toBeNull();
    expect(kiGrundlagenSchritt("haupt-an", pausiert).senden).toEqual({ betrieb: { an: true } });
    expect(kiGrundlagenSchritt("haupt-aus", leer).senden).toEqual({ betrieb: { an: false } });
    expect(kiGrundlagenSchritt("pause-setzen", leer).senden).toEqual({ leitungPause: { aktiv: true } });
    expect(kiGrundlagenSchritt("pause-aufheben", pausiert)).toEqual({ senden: null, bestaetigen: "aufheben" });
    expect(kiGrundlagenSchritt("pause-aufheben", leer)).toEqual({ senden: null, bestaetigen: null });
    expect(kiGrundlagenSchritt("bestaetigt-aufheben", pausiert).senden).toEqual({ leitungPause: { aktiv: false, am: LP.am, nr: 2 } });
    expect(kiGrundlagenSchritt("bestaetigt-aufheben", leer).senden).toBeNull();
    for (const w of ["abbrechen", "pause", "funktion", undefined]) expect(kiGrundlagenSchritt(w, pausiert), String(w)).toEqual({ senden: null, bestaetigen: null });
  });
  it("Pause der Leitung: setzen sofort, aufheben im zweiten Schritt (nach „ja“ mit der Erklärung zur Beteiligung); Stempel der gesehenen Pause", () => {
    const LP = { aktiv: true, nr: 4, ...ST({ am: "2026-11-12T08:00:00.000Z" }) };
    const e = { kiSteuerung: { betriebsratFrage: { antwort: "ja", ...ST() }, leitungPause: LP } };
    const z = kiGrundlagenZustand(e);
    const eins = html(h(KiGrundlagenAnsicht, { z, steuern: true }));
    expect(eins).toContain(T.pauseLeitung);
    expect(knoepfe(eins)).toContain(T.pauseAufheben);
    expect(knoepfe(eins)).not.toContain(T.pauseSetzen);
    const zwei = html(h(KiGrundlagenAnsicht, { z, steuern: true, bestaetigen: "aufheben" }));
    expect(zwei).toContain(T.aufhebenErklaerungJa);
    expect(knoepfe(zwei)).toContain(T.aufhebenBestaetigen);
    expect(aufhebenAbsicht(z)).toEqual({ leitungPause: { aktiv: false, am: LP.am, nr: 4 } });
    const ohneJa = kiGrundlagenZustand({ kiSteuerung: { betriebsratFrage: { antwort: "nein", ...ST() }, leitungPause: LP } });
    expect(html(h(KiGrundlagenAnsicht, { z: ohneJa, steuern: true, bestaetigen: "aufheben" }))).toContain(T.aufhebenErklaerung);
    /* unlesbare Leitungspause: gilt als aktiv; Aufheben ohne Stempel (der Server erlaubt das nur für den unlesbaren Stand) */
    const kaputt = kiGrundlagenZustand({ kiSteuerung: { leitungPause: "kaputt" } });
    expect(kaputt.leitungPauseAktiv).toBe(true);
    expect(html(h(KiGrundlagenAnsicht, { z: kaputt, steuern: true }))).toContain(T.pauseLeitungUnlesbar);
    expect(aufhebenAbsicht(kaputt)).toEqual({ leitungPause: { aktiv: false } });
    expect(knoepfe(html(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand({}), steuern: true })))).toContain(T.pauseSetzen);
  });
  it("Pause des Betriebsrats (auch unlesbar): angezeigt, nie ein Knopf zum Aufheben", () => {
    for (const pause of [{ aktiv: true, nr: 1, ...ST({ vonRolle: "betriebsrat", vonPerson: "r1" }) }, "kaputt"]) {
      const s = html(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand({ kiSteuerung: { pause } }), steuern: true }));
      expect(s).toMatch(/Pause des Betriebsrats (aktiv|nicht lesbar)/);
      expect(s).toContain(T.pauseBetriebsratHinweis);
      expect(knoepfe(s).some((k) => /aufheben/i.test(k))).toBe(false);
      expect(s).not.toMatch(kennung("r1"));                  // Personenkennung des Betriebsratsmitglieds (eigenes Wort, ohne Buchstabe/Ziffer/_ daneben)
    }
  });
  it("unlesbarer Stand der Steuerung: Warnung, keine Bedienung", () => {
    for (const e of [{ kiSteuerung: "kaputt" }, { kiSteuerung: [1] }, "kein-objekt"]) {
      const s = html(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand(e), steuern: true }));
      expect(s, JSON.stringify(e)).toContain(T.unlesbar);
      expect(knoepfe(s).filter((k) => !k.startsWith(T.protokollAuf)), JSON.stringify(e)).toEqual([]);
      expect(s).not.toContain('role="switch"');
    }
  });
  it("Protokoll: höchstens 20, neueste zuerst, nur Rolle (keine Personenkennung), unbekannte Art allgemein", () => {
    const eintraege = Array.from({ length: 25 }, (_, i) => ({ art: i % 2 ? "betrieb-an" : "frage", ziel: "betrieb", wert: i % 2 ? true : "nein",
      am: `2026-11-${String(1 + i).padStart(2, "0")}T10:00:00.000Z`, vonRolle: i === 24 ? "betriebsrat" : "leitung", vonPerson: `geheim-${i}` }));
    eintraege.push({ art: "unbekannt-xyz", ziel: "x", am: "2026-11-30T10:00:00.000Z", vonRolle: "leitung", vonPerson: "geheim-x" });
    const z = kiGrundlagenZustand({ kiSteuerung: { protokoll: eintraege } });
    expect(z.protokoll).toHaveLength(KI_GRUNDLAGEN_PROTOKOLL_ZAHL);
    expect(z.protokoll[0].text).toBe("Änderung der Steuerung");
    expect(z.protokoll[1]).toMatchObject({ text: "Frage nach der Vertretung beantwortet: Nein", rolle: "Betriebsrat" });
    expect(z.protokoll[0].datum).toMatch(/^\d{1,2}\.\d{1,2}\.\d{4}$/);
    const zu = html(h(KiGrundlagenAnsicht, { z, steuern: true }));
    expect(zu).not.toContain('id="ki-grundlagen-protokoll"');
    expect(zu).toContain('aria-expanded="false"');
    const offen = html(h(KiGrundlagenAnsicht, { z, steuern: true, protokollOffen: true }));
    expect(offen).toContain('aria-expanded="true"');
    expect(offen).not.toMatch(/geheim-/);
    expect([...offen.matchAll(/<li>/g)].length).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(z)).not.toMatch(/geheim-|vonPerson/);
    expect(protokollText({ art: "funktion-an", ziel: "F3<script>" })).toBe("Funktion F3 eingeschaltet");
    expect(protokollText(null)).toBe("Änderung der Steuerung");
  });
  it("FB4-14: alle 4 bisher fehlenden Protokoll-Ereignisse (und sämtliche Server-Ereignisarten) sind übersetzt", () => {
    expect(protokollText({ art: "planer-gewichte", ziel: "planer", wert: "aktualisiert" })).toBe("Optimierungsgewichte des Planers geändert");
    expect(protokollText({ art: "pause-verlangt", ziel: "betrieb", wert: "offen" })).toBe("Pausierung verlangt");
    expect(protokollText({ art: "pause-verlangen-pausiert", ziel: "betrieb", wert: "pausiert" })).toBe("Verlangte Pausierung umgesetzt");
    expect(protokollText({ art: "pause-verlangen-abgelehnt", ziel: "betrieb", wert: "abgelehnt" })).toBe("Verlangte Pausierung abgelehnt");
    const serverQuelle = readFileSync(new URL("../server/lib/ki-steuerung.mjs", import.meta.url), "utf8");
    const arten = new Set();
    for (const m of serverQuelle.matchAll(/\{\s*art:\s*([^,}]+)/g)) {
      for (const s of m[1].matchAll(/"([a-z-]+)"/g)) arten.add(s[1]);
    }
    arten.add("pause-verlangen-pausiert");
    arten.add("pause-verlangen-abgelehnt");
    expect([...arten].sort()).toEqual([
      "betrieb-an", "betrieb-aus", "frage", "funktion-an", "funktion-aus",
      "leitungspause-aufgehoben", "leitungspause-gesetzt",
      "pause-aufgehoben", "pause-gesetzt", "pause-verlangen-abgelehnt", "pause-verlangen-pausiert", "pause-verlangt",
      "planer-an", "planer-aus", "planer-gewichte", "planer-mehrarbeit", "planermodus",
      "system-sperre", "system-sperre-aufgehoben",
    ]);
    for (const art of arten) {
      expect(protokollText({ art, ziel: "F3", wert: "nein" }), art).not.toBe("Änderung der Steuerung");
    }
  });
});

/* ------------------------------------------------------------------ 3. Ende zu Ende */
describe("3. Ende zu Ende: Oberfläche → Aktion → PUT /api/bestand → Serverstand", () => {
  const klick = async (id, waehle) => {
    const o = await oberflaeche(id);
    const aufrufe = [];
    const z = kiGrundlagenZustand(o.lokal().einstellungen);
    const baum = KiGrundlagenAnsicht({ z, steuern: true, onFrage: (a) => aufrufe.push(a === "ja" ? { betriebsratFrage: { antwort: "ja" } } : "nein-schritt"),
      onHaupt: (an) => aufrufe.push({ betrieb: { an } }), onPauseSetzen: () => aufrufe.push({ leitungPause: { aktiv: true } }),
      onPauseAufheben: () => aufrufe.push("aufheben-schritt") });
    waehle(baum);
    return { o, z, aufrufe };
  };
  it("Ja → der Server setzt die Pause der Leitung; der Planer bleibt aus", async () => {
    const { o, aufrufe } = await klick("l1", (b) => knopf(b, T.ja).props.onClick());
    expect(aufrufe).toEqual([{ betriebsratFrage: { antwort: "ja" } }]);
    const r = await mit(o, () => o.akt.setzeKiGrundsteuerung(aufrufe[0]));
    expect(r.ok, r.text).toBe(true);
    const s = ki(await gespeichert());
    expect(s.betriebsratFrage).toMatchObject({ antwort: "ja", vonRolle: "leitung", vonPerson: "l1" });
    expect(s.leitungPause).toMatchObject({ aktiv: true, vonRolle: "leitung" });
    expect(ki(o.lokal()).leitungPause.aktiv).toBe(true);           // Serverstand übernommen
  });
  it("Hauptschalter an (Schalter der Ansicht) — der Planer bleibt pausiert", async () => {
    const { o, aufrufe } = await klick("l1", (b) => finde(b, (n) => n.props.label === T.haupt && typeof n.props.onChange === "function")[0].props.onChange(true));
    expect(aufrufe).toEqual([{ betrieb: { an: true } }]);
    const r = await mit(o, () => o.akt.setzeKiGrundsteuerung(aufrufe[0]));
    expect(r.ok, r.text).toBe(true);
    expect(ki(await gespeichert()).betrieb).toMatchObject({ an: true, vonRolle: "leitung" });
    expect(kiPlanerEntscheidung((await gespeichert()).einstellungen)).toBe("KI_PAUSIERT");
  });
  it("Mutation: Aufheben mit veraltetem Stempel oder aus einer veralteten Sicht bleibt wirkungslos und sichtbar ohne „geändert“", async () => {
    const o = await oberflaeche("l1");
    const lp = ki(o.lokal()).leitungPause;
    const falsch = await mit(o, () => o.akt.setzeKiGrundsteuerung({ leitungPause: { aktiv: false, am: lp.am, nr: lp.nr + 1 } }));
    expect(falsch.ok).toBe(false);
    expect(falsch.text).toMatch(/nicht übernommen/);
    expect(ki(await gespeichert()).leitungPause.aktiv).toBe(true);
    /* Veraltete Sicht: eine zweite Sitzung hat inzwischen geschrieben; die alte Sicht hebt nichts auf (Konflikt). */
    const alt = await oberflaeche("l1");
    const neu = await oberflaeche("l1");
    expect((await mit(neu, () => neu.akt.setzeKiGrundsteuerung({ betrieb: { an: false } }))).ok).toBe(true);
    const r = await mit(alt, () => alt.akt.setzeKiGrundsteuerung(aufhebenAbsicht(kiGrundlagenZustand(alt.lokal().einstellungen))));
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/zwischenzeitlich geändert/);
    expect(ki(await gespeichert()).leitungPause.aktiv).toBe(true);
    const zurueck = await oberflaeche("l1");
    expect((await mit(zurueck, () => zurueck.akt.setzeKiGrundsteuerung({ betrieb: { an: true } }))).ok).toBe(true);
  });
  it("Aufheben im zweiten Schritt mit dem gesehenen Stempel: der Server hebt auf", async () => {
    const { o, z, aufrufe } = await klick("l1", (b) => knopf(b, T.pauseAufheben).props.onClick());
    expect(aufrufe).toEqual(["aufheben-schritt"]);                   // erster Klick sendet nichts
    const zwei = KiGrundlagenAnsicht({ z, steuern: true, bestaetigen: "aufheben", onBestaetigen: (w) => aufrufe.push(w) });
    knopf(zwei, T.aufhebenBestaetigen).props.onClick();
    expect(aufrufe[1]).toBe("aufheben");
    const r = await mit(o, () => o.akt.setzeKiGrundsteuerung(aufhebenAbsicht(z)));
    expect(r.ok, r.text).toBe(true);
    expect(ki(await gespeichert()).leitungPause).toMatchObject({ aktiv: false, vonRolle: "leitung" });
    expect(kiPlanerEntscheidung((await gespeichert()).einstellungen)).toBe("KI_AUS");   // Planerschalter fehlt noch
  });
  it("Nein nach Erklärung, Planerschalter an: der Planer ist im Betrieb wirksam (Knopfdruck); Protokoll nennt jeden Schritt mit Rolle", async () => {
    const o = await oberflaeche("l1");
    const r = await mit(o, () => o.akt.setzeKiGrundsteuerung({ betriebsratFrage: { antwort: "nein" } }));
    expect(r.ok, r.text).toBe(true);
    const o2 = await oberflaeche("l1");
    expect((await mit(o2, () => o2.akt.setzePlanerSteuerung({ planerSchalter: { an: true } }))).ok).toBe(true);
    const e = (await gespeichert()).einstellungen;
    expect(kiPlanerEntscheidung(e)).toBe("OK");
    expect(planerModusWirksam(e)).toBe("knopfdruck");
    const o3 = await oberflaeche("l1");
    const z = kiGrundlagenZustand(o3.lokal().einstellungen);
    expect(z.protokoll.map((x) => x.text)).toEqual(["Planer für diesen Betrieb eingeschaltet", "Frage nach der Vertretung beantwortet: Nein",
      "Pause der Leitung aufgehoben", "Intelligence für diesen Betrieb eingeschaltet", "Intelligence für diesen Betrieb ausgeschaltet",
      "Intelligence für diesen Betrieb eingeschaltet", "Pause der Leitung gesetzt", "Frage nach der Vertretung beantwortet: Ja"]);
    expect(z.protokoll.every((x) => x.rolle === "Leitung")).toBe(true);
    const s = html(h(KiGrundlagenAnsicht, { z, steuern: true, protokollOffen: true }));
    expect(s).not.toMatch(kennung("l1"));                    // Personenkennung der Leitung (eigenes Wort, ohne Buchstabe/Ziffer/_ daneben)
  });
  it("Hauptschalter aus schaltet den Planer im Betrieb sofort aus", async () => {
    const o = await oberflaeche("l1");
    expect((await mit(o, () => o.akt.setzeKiGrundsteuerung({ betrieb: { an: false } }))).ok).toBe(true);
    expect(planerModusWirksam((await gespeichert()).einstellungen)).toBe("aus");
    const o2 = await oberflaeche("l1");
    expect((await mit(o2, () => o2.akt.setzeKiGrundsteuerung({ betrieb: { an: true } }))).ok).toBe(true);
  });
});

/* ------------------------------------------------------------------ 4. Negativfälle */
describe("4. Negativ- und Mutationsfälle: Rollen, Mandant, Mitbestimmung, Teile", () => {
  it("Review C-1: unlesbarer Stand der Steuerung — beide Aktionen weisen selbst ab, kein PUT (nicht nur die Oberfläche)", async () => {
    for (const kaputt of ["kaputt", [1], 7, true]) {
      const o = await oberflaeche("l1");
      o.ref.current = { ...o.ref.current, mandanten: o.ref.current.mandanten.map((m) => (m.id === "m-a" ? { ...m, einstellungen: { ...m.einstellungen, kiSteuerung: kaputt } } : m)) };
      for (const r of [await mit(o, () => o.akt.setzeKiGrundsteuerung({ betrieb: { an: true } })), await mit(o, () => o.akt.setzePlanerSteuerung({ planerSchalter: { an: true } }))]) {
        expect(r.ok, JSON.stringify(kaputt)).toBe(false);
        expect(r.text).toMatch(/nicht lesbar/);
      }
      expect(o.puts, JSON.stringify(kaputt)).toBe(0);
    }
  });
  it("Planung, Schichtverantwortung, Beschäftigte: wirkungslos, sichtbar „nicht übernommen“; Betriebsrat ohne CENTRIC_KI_BR_PAUSE: 403", async () => {
    expect(process.env.CENTRIC_KI_BR_PAUSE).toBeUndefined();
    const vorher = ki(await gespeichert());
    for (const id of ["p1", "s1", "a1", "r1"]) {
      for (const absicht of [{ betrieb: { an: false } }, { betriebsratFrage: { antwort: "ja" } }, { leitungPause: { aktiv: true } }]) {
        const o = await oberflaeche(id);
        const r = await mit(o, () => o.akt.setzeKiGrundsteuerung(absicht));
        expect(r.ok, `${id} ${JSON.stringify(absicht)}`).toBe(false);
        expect(r.text, id).toMatch(id === "r1" ? /nicht gespeichert/ : /nicht übernommen|nicht gespeichert/);
      }
    }
    const nachher = ki(await gespeichert());
    expect(nachher.betrieb).toEqual(vorher.betrieb);
    expect(nachher.betriebsratFrage).toEqual(vorher.betriebsratFrage);
    expect(nachher.leitungPause).toEqual(vorher.leitungPause);
    expect(nachher.protokoll).toEqual(vorher.protokoll);
  });
  it("anderer Betrieb: die Leitung von B sieht nichts von A, A's Schalten berührt B nicht; B schaltet nur B", async () => {
    expect(ki(await gespeichert("m-b"))).toEqual({});
    const ob = await oberflaeche("lb");
    expect(ob.ref.current.mandanten.map((m) => m.id)).toEqual(["m-b"]);   // nur der eigene Betrieb in der Sicht
    const z = kiGrundlagenZustand(ob.lokal().einstellungen);
    expect([z.betriebAn, z.frage, z.protokoll.length]).toEqual([false, null, 0]);
    const vorherA = ki(await gespeichert("m-a"));
    expect((await mit(ob, () => ob.akt.setzeKiGrundsteuerung({ betriebsratFrage: { antwort: "ja" } }))).ok).toBe(true);
    expect(ki(await gespeichert("m-b")).leitungPause).toMatchObject({ aktiv: true, vonRolle: "leitung", vonPerson: "lb" });
    expect(ki(await gespeichert("m-a"))).toEqual(vorherA);
  });
  it("die Aktion sendet nur einen Teil aus KI_GRUNDLAGEN_TEILE: Betriebsrat-Pause, Funktionen, Planer, mehrere Teile, Unsinn → kein PUT", async () => {
    /* + systemSperre (nur Aufheben, Leitung): Betreiberentscheidung 01.12., PR #716 */
    expect([...KI_GRUNDLAGEN_TEILE]).toEqual(["betriebsratFrage", "betrieb", "leitungPause", "systemSperre"]);
    const o = await oberflaeche("l1");
    for (const absicht of [{ pause: { aktiv: false, am: "x", nr: 1 } }, { funktionen: { F3: { an: true } } }, { planerSchalter: { an: false } },
      { betrieb: { an: true }, betriebsratFrage: { antwort: "nein" } }, {}, [], null, "betrieb", { betrieb: true }, { betrieb: [true] }]) {
      const r = await mit(o, () => o.akt.setzeKiGrundsteuerung(absicht));
      expect(r.ok, JSON.stringify(absicht)).toBe(false);
    }
    expect(o.puts).toBe(0);
  });
  it("Mitbestimmung: Hauptschalter ohne beantwortete Frage lehnt der Server ab (neuer Betrieb, nur über die Aktion erzwungen)", async () => {
    await B.bestandSchreiben(laden(), RAUM, { ...(await B.bestandLesen(laden(), RAUM)).bestand,
      mandanten: (await B.bestandLesen(laden(), RAUM)).bestand.mandanten.map((m) => (m.id === "m-b" ? { ...m, einstellungen: {} } : m)) }, { durch: "Pruefung" });
    const ob = await oberflaeche("lb");
    const r = await mit(ob, () => ob.akt.setzeKiGrundsteuerung({ betrieb: { an: true } }));
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/Frage zu beantworten|nicht gespeichert/);
    expect(ki(await gespeichert("m-b")).betrieb).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ 5. Schutz */
describe("5. Schutz: keine Aktivierung, kein Umweg", () => {
  it("KI_STEUERUNG_PROZESS steht auf „an“ (Betreiberentscheidung 2026-12-02: Sichtbarkeit, Wirkung je Betrieb gebunden); CENTRIC_KI_BR_PAUSE ist nicht gesetzt", () => {
    expect(KI_STEUERUNG_PROZESS).toBe("an");
    expect(process.env.CENTRIC_KI_BR_PAUSE).toBeUndefined();
  });
  it("Quelltext: keine Umgebung, kein Prozessschalter, keine Inline-Stile, keine rohen Bedienelemente, keine Rohrollen", () => {
    const q = readFileSync(new URL("../src/komponenten/ki-grundlagen.jsx", import.meta.url), "utf8");
    const code = q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/process\.env|CENTRIC_|KI_STEUERUNG_PROZESS|prozess/);
    expect(code).not.toMatch(/style=\{/);
    expect(code).not.toMatch(/<summary|<details|<button|<a [^>]*href|<input|<select|<textarea/);
    expect(code).not.toMatch(/rolle === "|\.rolle ===/);
    expect(code).not.toMatch(/#[0-9a-f]{3,6}\b|rgba?\(/i);
    expect(code).not.toMatch(/\bpause: \{/);                           // nie die Pause des Betriebsrats senden
  });
  it("Browserprobe: Flächen eindeutig, alle benutzt, neu, ohne Ausnahmen; eigener Raum; keine Kalendertage, keine festen Wartezeiten", () => {
    const lies = (r) => readFileSync(new URL(`../${r}`, import.meta.url), "utf8");
    const spec = lies("e2e/intelligence-ki-grundlagen.spec.mjs");
    const liste = (q, name) => {
      const t = q.match(new RegExp(`export const ${name} = Object\\.freeze\\(\\[([^\\]]*)\\]\\)`));
      expect(t, name).not.toBe(null);
      return [...t[1].matchAll(/"([a-z-]+)"/g)].map((x) => x[1]);
    };
    const eigene = liste(spec, "GRUNDLAGEN_FLAECHEN");
    expect(new Set(eigene).size).toBe(eigene.length);
    expect([...new Set([...spec.matchAll(/axePruefen\(page, testInfo, "([a-z-]+)"\)/g)].map((x) => x[1]))].sort()).toEqual([...eigene].sort());
    const fremd = [...liste(lies("e2e/intelligence-planer.spec.mjs"), "PLANER_FLAECHEN"), ...liste(lies("e2e/intelligence-planer-verbessern.spec.mjs"), "VERBESSERN_FLAECHEN"),
      ...liste(lies("e2e/intelligence-planer-monatswechsel.spec.mjs"), "MONATSWECHSEL_FLAECHEN")];
    for (const f of eigene) expect(fremd, f).not.toContain(f);
    for (const f of eigene) expect(lies("e2e/barrierefreiheit.spec.mjs").includes(`"${f}"`), f).toBe(false);
    expect(JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen.filter((x) => eigene.includes(x.flaeche))).toEqual([]);
    expect(spec).toMatch(/test\.use\(\{ baseURL: U \? U\.basis : undefined \}\)/);
    expect(spec).toContain("U.raeumeGrundlagen[testInfo.project.name]");
    expect(spec).not.toMatch(/test\.only|\.fixme\(|waitForTimeout|setTimeout|new Date\(|Date\.now\(/);
    expect(spec).not.toMatch(/"20\d\d-\d\d(-\d\d)?"/);
    expect(spec).not.toMatch(/\/api\/zugaenge|\/api\/betreiber|mandant-anlegen/);   // kein Anlegen je Test, kein Betreiberweg
  });
});
