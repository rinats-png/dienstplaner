/* ==========================================================================
   FN-ABNAHME-BELEGE (W6-FN-BELEGE)

   Echte fachliche Verhaltensnachweise für die 16 P1/P2-Funktionen aus der
   Master-Restliste (FN:K1, FN:K2, FN:K3, FN:K4, FN:B9, FN:B10, FN:P15, FN:S3,
   FN:S5, FN:Z10, FN:Z12, FN:Z13, FN:D3, FN:D5, FN:D6, FN:T11).

   Strikte Trennung nach ehrlichem Stand:
     (a) verifiziert aktiv/nutzbar (ohne Schalter, lokal ausführbar):
         FN:B9, FN:B10, FN:Z12, FN:Z13
     (b) verifiziert hinter Schalter/Opt-in (Standard AUS; AUS-Fail-Closed
         UND isolierter AN-Test klar getrennt):
         FN:K1, FN:K2, FN:K3, FN:K4, FN:S3, FN:S5, FN:Z10, FN:D3, FN:T11
     (c) extern blockiert / fehlt Live-Infrastruktur (lokale Trockenlauf-/
         Fail-Closed- und Kernpfad-Nachweise; kein behaupteter Live-Beweis):
         FN:P15 (Live-Mail), FN:D5 (SMTP/Resend), FN:D6 (VAPID/Echtgeräte)

   Keine Quelltext-Greps als Funktionsbeweis; alle Prüfungen laufen über echte
   Module, echte HTTP-Handler und React-SSR mit fester Uhr und Wegwerfablage.
   ========================================================================== */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { BRANCHENMODULE, modulAktiv, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, paketBuchbar } from "../server/lib/paketstand.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND, standFuerPruefungen } from "../server/lib/einwilligung.mjs";
import { postenLage } from "../server/lib/modul-posten.mjs";
import { wachbuchZusammen } from "../server/lib/modul-wachbuch.mjs";
import { objektberichtDaten, objektberichtCsv } from "../server/lib/modul-objektbericht.mjs";
import { pruefeBereiche, bereichsLage } from "../server/lib/modul-bereichsplan.mjs";
import { istBetreuungsQualifikation, pruefePflegeNiveaus, pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { bestandGrenzenFehler } from "../server/lib/branchenmodule.mjs";
import { bereitschaftAnrechnung } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { geteilteZeiten, geteiltesFenster } from "../server/lib/modul-geteilterdienst.mjs";
import { funktionsLage } from "../server/lib/modul-funktionsdienst.mjs";
import { rotationUeberschneidungen } from "../server/lib/modul-rotation.mjs";
import { anlageLaeuft, anlagenBedarf } from "../server/lib/modul-anlagen.mjs";
import { pruefeKontiModell, kontiKennzahlen, jahresabgleich } from "../server/lib/modul-kontimodelle.mjs";
import { BESTAND_GRENZE_BYTES, FRUEHWARNUNG_BYTES, bestandGroesse, bestandGroesseFuer,
  groesseVermerken, groesseLeeren, raeumeUeberSchwelle, groessterBestand } from "../server/lib/bestandgroesse.mjs";
import { BestandGroesseHinweis } from "../src/ansichten/resturlaub-hinweise.jsx";
import { SPEICHERLAGE } from "../src/ansichten/speicherlage.jsx";
import { krankmeldungMelden, krankmeldungSchritt, diagnoseHinweis, krankmeldungMitteilungen, KRANK_STATUS, KRANK_ART } from "../server/lib/krankmeldung.mjs";
import { klaerungsMarker, ersatzVorbereiten, KLAERUNG_HINWEIS, VORSCHLAG_HINWEIS } from "../server/lib/klaerung.mjs";
import { jahrBisMonat, abschlussAuswahl, abschlussTeile } from "../server/lib/abschluss-segmentweise.mjs";
import { abschlussSegmentweiseAn, abschlussOhneSperreAn, importAn, planmusterAn, schichtmodellPflegeAn,
  schichtmodellWirkungAb, schichtmodellWirkungWirksam, optInBereitschaft } from "../server/lib/schalter.mjs";
import { wirkungsbeginnServer, wirkungsbeginnFestschreiben, wirkungsbeginnHeuteSetzen } from "../server/lib/schichtmodell-sperre.mjs";
import { planhistorieAnalysieren } from "../server/lib/import/planmuster.mjs";
import { verlustwegAn, vertretungswegAn } from "../server/lib/kontowiederherstellung-zugang.mjs";
import { UEBERGABE_UNVERAENDERLICH, zusammenfuehren, bestandFuerRolle } from "../server/lib/rechte.mjs";
import { kann, offeneUebergaben } from "../src/lib/fachlogik.js";
import { sendeMail, mailFehler, pruefLinkErlaubt } from "../server/lib/post.mjs";
import { smtpKonfig, smtpStatus } from "../server/lib/post-smtp.mjs";
import { sendePush, pushKlasse } from "../server/lib/webpush.mjs";
import { pushBetrieb, pushBetriebZuruecksetzenFuerPruefungen } from "../server/lib/push-betrieb.mjs";
import { hotp, base32Dekodieren, schrittZu, abloesebuchQuelle, ABLOESEBUCH_VORGABE } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const WIRT = "127.0.0.1:3000";
const ORIGIN = `http://${WIRT}`;
const PFEFFER = "pfeffer-fn-abnahme-belege-0123456789abcdef";
const ADMIN = "admin-fn-abnahme-belege-geheim-nur-test";
const T0 = Date.UTC(2026, 11, 20, 10, 0, 15);
const TAG = 86400000;

let wurzel;
let store;
let datenHandler;
let lageHandler;
let einrichtenHandler;
let importHandler;
let planhistorieHandler;
let B;
let K;
let CODES;
let S;
let V;
let nr = 0;
let jetzt = T0;

const uhrSetzen = (ms) => { jetzt = ms; vi.setSystemTime(ms); };
const vor = (s = 30) => uhrSetzen(jetzt + s * 1000);
const ip = () => { nr += 1; return `10.92.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`; };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

async function mitEnv(werte, fn) {
  const alt = new Map();
  for (const [k, v] of Object.entries(werte)) {
    alt.set(k, Object.prototype.hasOwnProperty.call(process.env, k) ? process.env[k] : undefined);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try { return await fn(); }
  finally {
    for (const [k, v] of alt.entries()) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

async function http(handler, pfad, { method = "GET", body, token, headers = {} } = {}) {
  const h = { host: WIRT, origin: ORIGIN, "x-forwarded-for": ip(), ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined && typeof body !== "string" && !(body instanceof Uint8Array)) h["content-type"] = "application/json";
  const req = new Request(`${ORIGIN}${pfad}`, {
    method,
    headers: h,
    ...(body === undefined ? {} : { body: typeof body === "string" || body instanceof Uint8Array ? body : JSON.stringify(body) }),
  });
  const res = await handler(req, {});
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* nicht JSON */ }
  return { status: res.status, text, json, headers: res.headers };
}

function basisMandant(id = "m1", extra = {}) {
  return {
    id,
    name: `Betrieb ${id}`,
    status: "aktiv",
    pakete: [],
    einheiten: [
      { id: "e1", name: "Bereich 1", versatzTage: 0 },
      { id: "e2", name: "Bereich 2", versatzTage: 0 },
      { id: "e3", name: "Bereich 3", versatzTage: 0 },
    ],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, soll: 1 },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, soll: 1 },
    ],
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    anker: "2026-01-05",
    qualifikationen: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    personen: [
      { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", status: "aktiv",
        personalnummer: "PN-L1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "l2", vorname: "Lars", nachname: "Zweit", rolle: "leitung", bereich: "ALLE", status: "aktiv",
        personalnummer: "PN-L2", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
      { id: "l3", vorname: "Lena", nachname: "Dritt", rolle: "leitung", bereich: "ALLE", status: "aktiv",
        personalnummer: "PN-L3", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e3" }] },
      { id: "p1", vorname: "Pia", nachname: "Planung", rolle: "planer", bereich: "ALLE", status: "aktiv",
        personalnummer: "PN-P1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "s1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", status: "aktiv",
        personalnummer: "PN-S1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "a1", vorname: "Anna", nachname: "Aktiv", rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
        personalnummer: "PN-A1", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "a2", vorname: "Ben", nachname: "Ersatz", rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
        personalnummer: "PN-A2", eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
    nachrichten: [],
    anfragen: [],
    bestaetigungen: [],
    erfassung: {},
    einstempeln: {},
    uebergaben: [],
    protokoll: [],
    ...extra,
  };
}

async function codeAnlegen(code, { bestand, rolle, person = null, mandantId = "m1", betrieb = 0 }) {
  await K.kontoSchreiben(store, CODES.ablageSchluessel(code), {
    name: `${rolle}-${person || "betreiber"}`,
    bestand,
    betrieb,
    mandantId: rolle === "betreiber" ? null : mandantId,
    rolle,
    person,
    angelegt: new Date(jetzt).toISOString(),
    gesperrt: false,
  });
}

async function sitzungAnlegen({ bestand, rolle, person = null, mandantId = "m1", zweifaktor = true }) {
  const { token } = await S.sitzungAnlegen({
    name: `${rolle}-${person || "sys"}`,
    bestand,
    betrieb: 0,
    mandantId: rolle === "betreiber" ? null : mandantId,
    rolle,
    person,
    zweifaktor,
  });
  return token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhrSetzen(T0);
  wirkungsbeginnHeuteSetzen(() => "2026-12-20");

  wurzel = await mkdtemp(path.join(tmpdir(), "centric-fn-abnahme-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_ADMIN = ADMIN;
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_LOESCHWEG_KONTROLLIERT;
  delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
  delete process.env.CENTRIC_ABSCHLUSS_OHNE_SPERRE;
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG;
  delete process.env.CENTRIC_ABLOESEBUCH;
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_IMPORT_PLANMUSTER;
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
  delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
  delete process.env.CENTRIC_MAIL_WEG;
  delete process.env.RESEND_API_KEY;
  delete process.env.VAPID_PUBLIC;
  delete process.env.VAPID_PRIVATE;
  delete process.env.CENTRIC_PUSH_ANMELDUNG_SPERRE;
  delete process.env.CENTRIC_PUSH_ZUSTELLUNG_SPERRE;

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  datenHandler = (await import("../server/funktionen/daten.mjs")).default;
  lageHandler = (await import("../server/funktionen/lage.mjs")).default;
  einrichtenHandler = (await import("../server/funktionen/einrichten.mjs")).default;
  importHandler = (await import("../server/funktionen/import.mjs")).default;
  planhistorieHandler = (await import("../server/funktionen/planhistorie.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  S = await import("../server/lib/sitzungen.mjs");
  V = await import("../server/lib/verwalter.mjs");
});

afterAll(async () => {
  wirkungsbeginnHeuteSetzen(null);
  groesseLeeren();
  vi.useRealTimers();
  if (wurzel) {
    await rm(wurzel, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    await rm(`${wurzel}-zustand`, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

/* ==========================================================================
   KATEGORIE (a) — verifiziert aktiv/nutzbar (ohne Schalter, lokal)
   ========================================================================== */
describe("Kategorie (a): aktiv/nutzbar ohne Schalter", () => {
  it("FN:B9 Betriebslage (/lage): sperrt Fremde, liefert pseudonymisierte Lage und verarbeitet Vorfall-Aktionen", async () => {
    const anon = await http(lageHandler, "/lage");
    expect(anon.status).toBe(401);

    const maTok = await sitzungAnlegen({ bestand: "fn-b9", rolle: "mitarbeiter", person: "a1" });
    const verboten = await http(lageHandler, "/lage", { token: maTok });
    expect(verboten.status).toBe(403);

    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
    const btSchluessel = "pruef-fn-b9-betreiber";
    await K.kontoSchreiben(store, btSchluessel, {
      name: "betreiber-sys", bestand: "fn-b9", betrieb: 0, mandantId: null, rolle: "betreiber", person: null,
      angelegt: new Date(jetzt).toISOString(), gesperrt: false,
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "betreiber-sys" });
    await ZF.zweifaktorBestaetigen(store, btFid, totp(btEin.geheimnis), jetzt);
    const { token: btTok } = await S.sitzungAnlegen({
      name: "betreiber-sys", bestand: "fn-b9", betrieb: 0, mandantId: null, rolle: "betreiber", person: null,
      konto: btSchluessel, zweifaktor: true,
    });
    const ok = await http(lageHandler, "/lage?tage=7&zeilen=25", { token: btTok });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ tage: 7 });
    expect(Array.isArray(ok.json.letzte)).toBe(true);
    expect(Array.isArray(ok.json.protokoll.zeilen)).toBe(true);
    expect(typeof ok.json.protokoll.treffer).toBe("number");
    expect(ok.json.verwalterablauf).toBeTruthy();
    expect(ok.json.betreibercodes).toBeTruthy();
    expect(ok.json.zugangsinventur).toBeTruthy();
    expect(ok.json.meldungen).toBeTruthy();

    vor(30);
    const fremdOrigin = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-anlegen", kenntnis: new Date(jetzt).toISOString(), zweifaktor: totp(btEin.geheimnis) },
      headers: { origin: "https://evil.example" },
    });
    expect(fremdOrigin.status).toBe(403);

    vor(30);
    const neu = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-anlegen", kenntnis: new Date(jetzt).toISOString(), zweifaktor: totp(btEin.geheimnis) },
    });
    expect(neu.status).toBe(200);
    expect(typeof neu.json.id).toBe("string");

    // Unzulässiger Übergang ("behoben" existiert in VORFALL_FOLGE nicht) -> 409.
    vor(30);
    const ungueltig = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-stand", id: neu.json.id, status: "behoben", zweifaktor: totp(btEin.geheimnis) },
    });
    expect(ungueltig.status).toBe(409);

    // Gültige Folge laut VORFALL_FOLGE: erfasst -> bewertet -> nicht-meldepflichtig -> abgeschlossen.
    vor(30);
    const bewertet = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-stand", id: neu.json.id, status: "bewertet", zweifaktor: totp(btEin.geheimnis) },
    });
    expect(bewertet.status).toBe(200);
    vor(30);
    const nichtMelde = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-stand", id: neu.json.id, status: "nicht-meldepflichtig", zweifaktor: totp(btEin.geheimnis) },
    });
    expect(nichtMelde.status).toBe(200);
    vor(30);
    const abgeschlossen = await http(lageHandler, "/lage", {
      method: "POST",
      token: btTok,
      body: { aktion: "vorfall-stand", id: neu.json.id, status: "abgeschlossen", zweifaktor: totp(btEin.geheimnis) },
    });
    expect(abgeschlossen.status).toBe(200);
  });

  it("FN:B10 Speicherlage/Bestandsgröße: Schwellen, Rollenabgrenzung, Raumanzahl ohne Klarnamen und SSR-Hinweis", () => {
    groesseLeeren();
    expect(BESTAND_GRENZE_BYTES).toBe(6 * 1024 * 1024);
    expect(FRUEHWARNUNG_BYTES).toBe(4_500_000);

    expect(bestandGroesse(3_000_000)).toEqual({ prozent: 48, warnung: false, ueberGrenze: false });
    expect(bestandGroesse(4_500_000)).toEqual({ prozent: 72, warnung: true, ueberGrenze: false });
    expect(bestandGroesse(7_000_000)).toEqual({ prozent: 111, warnung: true, ueberGrenze: true });

    expect(bestandGroesseFuer("leitung", 4_499_999)).toBeUndefined();
    expect(bestandGroesseFuer("leitung", 4_800_000)).toEqual({ prozent: 76, warnung: true });
    expect(bestandGroesseFuer("planer", 4_800_000)).toEqual({ prozent: 76, warnung: true });
    expect(bestandGroesseFuer("betreiber", 4_800_000)).toEqual({ prozent: 76, warnung: true });
    expect(bestandGroesseFuer("mitarbeiter", 6_000_000)).toBeUndefined();
    expect(bestandGroesseFuer("betriebsrat", 6_000_000)).toBeUndefined();
    expect(bestandGroesseFuer("subplaner", 6_000_000)).toBeUndefined();

    groesseVermerken("geheim-raum-alpha", 5_000_000);
    groesseVermerken("raum-klein", 1_000_000);
    const lage = raeumeUeberSchwelle();
    expect(lage.raeume).toBe(1);
    expect(lage.maxProzent).toBe(79);
    expect(JSON.stringify(lage)).not.toContain("geheim-raum-alpha");
    expect(groessterBestand()).toBe(5_000_000);

    expect(renderToStaticMarkup(React.createElement(BestandGroesseHinweis, { groesse: undefined }))).toBe("");
    const warnHtml = renderToStaticMarkup(React.createElement(BestandGroesseHinweis, { groesse: { prozent: 76, warnung: true } }));
    expect(warnHtml).toContain('role="status"');
    expect(warnHtml).toContain("76 %");
    expect(renderToStaticMarkup(React.createElement(BestandGroesseHinweis, { groesse: { prozent: 100, warnung: true } })))
      .toContain("hat die Speichergrenze erreicht");

    for (const k of ["abgemeldet", "netz", "zuGross", "eintragFest", "konfliktOffen", "neuLadenPflicht", "monatAbgeschlossen"]) {
      expect(SPEICHERLAGE[k]?.titel).toBeTruthy();
    }
  });

  it("FN:Z12 Einrichtung Verwalterschlüssel/Bindung: 90-Tage-Deckel, keine Schlüssel-Leaks, Sperre und 21-Tage-Warnung", async () => {
    const abgewiesen = await http(einrichtenHandler, "/einrichten/verwalter", { headers: { authorization: "Bearer falsch" } });
    expect(abgewiesen.status).toBe(401);

    const anlegen = await http(einrichtenHandler, "/einrichten/verwalter", {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN}` },
      body: { neuerName: "Tester Eins", tage: 365 },
    });
    expect(anlegen.status).toBe(200);
    expect(anlegen.json.schluessel).toMatch(/^V-/);
    const diffTage = Math.round((Date.parse(anlegen.json.laeuftAb) - jetzt) / TAG);
    expect(diffTage).toBe(90);

    const liste = await http(einrichtenHandler, "/einrichten/verwalter", {
      headers: { authorization: `Bearer ${ADMIN}` },
    });
    expect(liste.status).toBe(200);
    expect(JSON.stringify(liste.json)).not.toContain(anlegen.json.schluessel);

    const selbstsperre = await http(einrichtenHandler, "/einrichten/verwalter", {
      method: "DELETE",
      headers: { authorization: `Bearer ${anlegen.json.schluessel}` },
      body: { kennung: anlegen.json.kennung },
    });
    expect(selbstsperre.status).toBe(400);

    const gesperrt = await http(einrichtenHandler, "/einrichten/verwalter", {
      method: "DELETE",
      headers: { authorization: `Bearer ${ADMIN}` },
      body: { kennung: anlegen.json.kennung },
    });
    expect(gesperrt.status).toBe(200);
    expect(await V.verwalterPruefen(store, anlegen.json.schluessel)).toBeNull();

    const kurz = V.verwalterAblaufLage([{ kennung: "aaaaaaaa", laeuftAb: new Date(jetzt + 10 * TAG).toISOString(), gesperrt: false, abgelaufen: false }], { jetzt });
    expect(kurz.stufe).toBe("warnung");
    const unbefristet = V.verwalterAblaufLage([{ kennung: "bbbbbbbb", laeuftAb: null, gesperrt: false, abgelaufen: false }], { jetzt });
    expect(unbefristet.stufe).toBe("ok");

    await B.bestandSchreiben(store, "fn-z12-raum", { version: 1, stand: 1, mandanten: [basisMandant("m1")] }, { von: "test" });
    const bindung = await http(einrichtenHandler, "/einrichten/bindung?bestand=fn-z12-raum", {
      headers: { authorization: `Bearer ${ADMIN}` },
    });
    expect(bindung.status).toBe(200);
    expect(bindung.json.trockenlauf).toBe(true);
    expect(bindung.json.betriebe[0].id).toBe("m1");
  });

  it("FN:Z13 Umgebungsbericht (/einrichten/umgebung): nur Booleans ohne Geheimnisse, ehrliche betriebsbereit-Prüfung", async () => {
    const anon = await http(einrichtenHandler, "/einrichten/umgebung");
    expect(anon.status).toBe(401);

    const falschMeth = await http(einrichtenHandler, "/einrichten/umgebung", {
      method: "POST",
      headers: { authorization: `Bearer ${ADMIN}` },
      body: {},
    });
    expect(falschMeth.status).toBe(405);

    const rAus = await http(einrichtenHandler, "/einrichten/umgebung", {
      headers: { authorization: `Bearer ${ADMIN}` },
    });
    expect(rAus.status).toBe(200);
    expect(rAus.text).not.toContain(PFEFFER);
    expect(rAus.text).not.toContain(ADMIN);
    expect(rAus.json.betriebsbereit.mailweg).toBe(false);
    expect(rAus.json.betriebsbereit.registrierung.betriebsbereit).toBe(false);
    expect(rAus.json.betriebsbereit.kontowiederherstellung.betriebsbereit).toBe(false);
    expect(rAus.json.inOrdnung).toBe(false);

    // Auch mit gesetztem SMTP + PUBLIC_REGISTRATION bleibt Registrierung wegen FREIGEGEBENER_STAND=null nicht betriebsbereit.
    // (vite.config.js setupFiles setzt unter vitest "R3-test"; hier gezielt auf den realen Produktivwert null setzen.)
    expect(FREIGEGEBENER_STAND).toBeNull();
    standFuerPruefungen(FREIGEGEBENER_STAND);
    const smtpPass = "synthetisches-testpasswort-nie-im-bericht";
    try {
      const rSmtp = await mitEnv({
        CENTRIC_MAIL_WEG: "smtp",
        CENTRIC_SMTP_HOST: "smtp.example.invalid",
        CENTRIC_SMTP_BENUTZER: "user@example.invalid",
        CENTRIC_SMTP_PASSWORT: smtpPass,
        CENTRIC_SMTP_ABSENDER: "CENTRIC <noreply@example.invalid>",
        CENTRIC_PUBLIC_REGISTRATION: "true",
        CENTRIC_KONTOWIEDERHERSTELLUNG: "1",
      }, () => http(einrichtenHandler, "/einrichten/umgebung", {
        headers: { authorization: `Bearer ${ADMIN}` },
      }));
      expect(rSmtp.status).toBe(200);
      expect(rSmtp.text).not.toContain(smtpPass);
      expect(rSmtp.json.betriebsbereit.mailweg).toBe(true);
      expect(rSmtp.json.betriebsbereit.registrierung).toEqual({ schalterAn: true, betriebsbereit: false });
      expect(rSmtp.json.betriebsbereit.kontowiederherstellung).toEqual({ schalterAn: true, betriebsbereit: false });
    } finally {
      standFuerPruefungen("R3-test");
    }
  });
});

/* ==========================================================================
   KATEGORIE (b) — verifiziert hinter Schalter/Opt-in (Standard AUS)
   ========================================================================== */
describe("Kategorie (b): hinter Schalter/Opt-in (Standard AUS)", () => {
  it("FN:K1 Paket Sicherheit: Zustand 5 buchbar, Opt-in/Mitbestimmung fail-closed, Posten/Wachbuch/Objektbericht funktional", () => {
    expect(paketZustand("sicherheit")).toBe(5);
    expect(paketBuchbar("sicherheit")).toBe(true);
    expect(PAKET_FREIGABEN.sicherheit.stufe).toBe("buchbar");
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(optInBereitschaft().externBlockiert).toContain("buchungAktiv");
    expect(optInBereitschaft().externBlockiert).toContain("SELBSTBUCHUNG_FREIGEGEBEN");
    expect(pruefeModulStatus(BRANCHENMODULE.filter((x) => x.pakete.includes("sicherheit")))).toEqual([]);

    const aus = branchenbestand({ pakete: [], branchenmodule: {} }).mandanten[0];
    expect(modulAktiv(aus, "posten")).toBe(false);
    expect(modulAktiv(aus, "wachbuch")).toBe(false);
    expect(modulAktiv(aus, "objektbericht")).toBe(false);

    // Mitbestimmungspflicht (wachbuch, objektbericht) und Abhängigkeit (objektbericht -> posten).
    const ohneMitb = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an: true }, wachbuch: { an: true }, objektbericht: { an: true } } }).mandanten[0];
    expect(modulAktiv(ohneMitb, "posten")).toBe(true);
    expect(modulAktiv(ohneMitb, "wachbuch")).toBe(false);
    expect(modulAktiv(ohneMitb, "objektbericht")).toBe(false);

    const mitb = { grundlage: "BV Test § 87", bestaetigtAm: "2026-12-01T10:00:00Z", bestaetigtVon: "l1" };
    const ohnePosten = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an: false }, objektbericht: { an: true, mitbestimmung: mitb } } }).mandanten[0];
    expect(modulAktiv(ohnePosten, "objektbericht")).toBe(false);

    const aktiv = {
      ...basisMandant("m-sich", {
        pakete: ["sicherheit"],
        objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Tor 1", soll: { F: 2 }, alleinarbeit: true, gefaehrdungsbeurteilung: "GBU-1" }] }],
        postenPlan: { "a1|2026-12-20": "po1" },
        wachbuch: { w1: { id: "w1", datum: "2026-12-20", uhrzeit: "07:00", objektId: "o1", art: "kontrollgang", text: "VERTRAULICHER-FREITEXT-KLARTEXT", vonId: "a1", erfasst: "2026-12-20T06:00:00Z" } },
        einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { posten: { an: true }, wachbuch: { an: true, mitbestimmung: mitb }, objektbericht: { an: true, mitbestimmung: mitb } } },
      }),
    };
    const lage = postenLage(aktiv, "2026-12-20", "F", [{ id: "a1" }]);
    expect(lage).toHaveLength(1);
    expect(lage[0]).toMatchObject({ posten: "po1", soll: 2, fehlt: 1 });
    expect(lage[0].alleinarbeitHinweis).toBeTruthy();

    const wbMut = wachbuchZusammen(aktiv, { ...aktiv, wachbuch: {} }, { rolle: "leitung", person: "l1", heute: "2026-12-20" });
    expect(wbMut.grund).toBeTruthy();

    expect(objektberichtDaten(aktiv, { objektId: "o1", von: "2026-12-20", bis: "2026-12-20", zugriff: "eigene", dienstzeit: () => ["a1"] }).code).toBe("zugriff");
    const ungeklaert = objektberichtDaten(aktiv, { objektId: "o1", von: "2026-12-20", bis: "2026-12-20", zugriff: "voll", dienstzeit: () => null });
    expect(ungeklaert.tage[0].zeilen[0].status).toBe("ungeklärt");
    const bericht = objektberichtDaten(aktiv, { objektId: "o1", von: "2026-12-20", bis: "2026-12-20", zugriff: "voll", dienstzeit: () => ["a1"] });
    const csv = objektberichtCsv(bericht);
    expect(csv).toContain("kontrollgang");
    expect(csv).not.toContain("VERTRAULICHER-FREITEXT-KLARTEXT");
    expect(csv).not.toContain("Anna");
  });

  it("FN:K2 Paket Pflege: Zustand 5 buchbar, Opt-in fail-closed, Bereichsplan und § 43b-Trennung funktional", () => {
    expect(paketZustand("pflege")).toBe(5);
    expect(paketBuchbar("pflege")).toBe(true);
    expect(pruefeModulStatus(BRANCHENMODULE.filter((x) => x.pakete.includes("pflege")))).toEqual([]);

    const aus = branchenbestand({ pakete: [], branchenmodule: {} }).mandanten[0];
    expect(modulAktiv(aus, "bereichsplan")).toBe(false);
    expect(modulAktiv(aus, "pflegequal")).toBe(false);

    const an = basisMandant("m-pf", {
      pakete: ["pflege"],
      einheiten: [{ id: "e1", name: "Station A", versatzTage: 0, bereiche: [{ id: "b1", name: "Flur Ost", soll: { F: 2 } }] }],
      bereichsPlan: { "a1|2026-12-20": "b1" },
      qualifikationen: [
        { id: "q-fk", name: "Pflegefachkraft", fachkraft: true },
        { id: "q-betr", name: "Betreuungskraft § 43b SGB XI", fachkraft: false },
      ],
      pflegeNiveaus: [
        { id: "n1", name: "Fachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q-fk"] },
        { id: "n2", name: "Betreuung", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["q-betr"] },
      ],
      einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { bereichsplan: { an: true }, pflegequal: { an: true } } },
    });
    expect(modulAktiv(an, "bereichsplan")).toBe(true);
    expect(modulAktiv(an, "pflegequal")).toBe(true);
    expect(pruefeBereiche(an.einheiten)).toBeNull();
    expect(bereichsLage(an, "e1", "2026-12-20", "F", [{ id: "a1" }]).bereiche[0]).toMatchObject({ bereich: "b1", soll: 2, fehlt: 1 });

    expect(istBetreuungsQualifikation(an.qualifikationen[1])).toBe(true);
    expect(istBetreuungsQualifikation(an.qualifikationen[0])).toBe(false);
    // Fachkraft darf nicht als Betreuung eingeordnet werden, § 43b nicht außerhalb Betreuung.
    expect(pruefePflegeNiveaus([{ id: "x", name: "Falsch", gruppe: "betreuung", qualifikationen: ["q-fk"] }], an.qualifikationen)).toBeTruthy();
    expect(pruefePflegeNiveaus([{ id: "x", name: "Falsch", gruppe: "fachkraft", qualifikationen: ["q-betr"] }], an.qualifikationen)).toBeTruthy();
    const vert = pflegeVerteilung(an, [{ id: "p1", qualifikationen: ["q-fk"] }, { id: "p2", qualifikationen: ["q-betr"] }], { qualGueltig: () => true, heute: "2026-12-20" });
    expect(vert.fachkraefte).toBe(1);
    expect(vert.pflegekraefte).toBe(1);
    expect(vert.betreuung).toBe(1);
  });

  it("FN:K3 Paket Klinik: Zustand 5 buchbar, enthält Pflege ohne Doppelmodul, E-3-Grenzen fail-closed", () => {
    expect(paketZustand("klinik")).toBe(5);
    expect(paketBuchbar("klinik")).toBe(true);
    expect(pruefeModulStatus(BRANCHENMODULE.filter((x) => x.pakete.includes("klinik")))).toEqual([]);

    const klinik = basisMandant("m-kl", {
      pakete: ["klinik"],
      funktionsbereiche: [{ id: "op", name: "OP-Saal 1", soll: { F: 2 } }],
      funktionsPlan: { "a1|2026-12-20": "op" },
      rotationen: {
        "r1|2026-12-01": { id: "r1", art: "einsatz", personId: "a1", einheitId: "e1", von: "2026-12-01", bis: "2026-12-31" },
        "r2|2026-12-15": { id: "r2", art: "einsatz", personId: "a1", einheitId: "e2", von: "2026-12-15", bis: "2026-12-25" },
      },
      einstellungen: {
        ruhezeit: 11, maxFolge: 6,
        branchenmodule: {
          bereitschaftsdienst: { an: true }, geteilterdienst: { an: true }, funktionsdienst: { an: true }, rotation: { an: true },
          bereichsplan: { an: true }, pflegequal: { an: true },
        },
      },
    });
    expect(modulAktiv(klinik, "bereichsplan")).toBe(true);
    expect(modulAktiv(klinik, "pflegequal")).toBe(true);

    const anr = bereitschaftAnrechnung({ beginn: "18:00", ende: "06:00", inanspruchnahmen: [{ von: "22:00", bis: "00:00" }] }, { art: "rufbereitschaft", faktor: 0.25 });
    expect(anr).toMatchObject({ dauerMinuten: 720, arbeitszeitMinuten: 120, verguetungsMinuten: 180, status: "ok" });

    // E-3-Grenzen fail-closed: >48 h oder fehlende Grundlage wird abgewiesen.
    const illegalBereit = { version: 1, mandanten: [{ ...klinik, einstellungen: { branchenmodule: { bereitschaftsdienst: { an: true, parameter: { hoechstArbeitszeitStunden: 50 } } } } }] };
    expect(bestandGrenzenFehler({ version: 1, mandanten: [klinik] }, illegalBereit)).toBeTruthy();
    const ohneGrundlage = { version: 1, mandanten: [{ ...klinik, einstellungen: { branchenmodule: { geteilterdienst: { an: true, parameter: { hoechstSpanneStunden: 12 } } } } }] };
    expect(bestandGrenzenFehler({ version: 1, mandanten: [klinik] }, ohneGrundlage)).toBeTruthy();

    const geteilt = { id: "G", name: "Geteilt", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
    expect(geteilteZeiten(geteilt)).toMatchObject({ arbeitH: 8, lueckeH: 4, spanneH: 12 });
    expect(geteiltesFenster(geteilt)).toEqual({ von: 420, bis: 1140 });
    expect(funktionsLage(klinik, "2026-12-20", "F", [{ id: "a1" }])[0]).toMatchObject({ bereich: "op", soll: 2, fehlt: 1 });
    expect(rotationUeberschneidungen(klinik.rotationen).length).toBeGreaterThan(0);
  });

  it("FN:K4 Paket Industrie: Zustand 5 buchbar, Abhängigkeit maschinenqual→anlagen, Anlagenbedarf und Kontimodelle", () => {
    expect(paketZustand("industrie")).toBe(5);
    expect(paketBuchbar("industrie")).toBe(true);
    expect(pruefeModulStatus(BRANCHENMODULE.filter((x) => x.pakete.includes("industrie")))).toEqual([]);

    const ohneAnlagen = branchenbestand({ pakete: ["industrie"], branchenmodule: { anlagen: { an: false }, maschinenqual: { an: true } } }).mandanten[0];
    expect(modulAktiv(ohneAnlagen, "anlagen")).toBe(false);
    expect(modulAktiv(ohneAnlagen, "maschinenqual")).toBe(false);

    const an = basisMandant("m-ind", {
      pakete: ["industrie"],
      betriebsmittel: [{ id: "an1", name: "Presse 1", art: "anlage", mindestBesetzung: { F: 2 }, laufzeit: { wochentage: [true, true, true, true, true, false, false] } }],
      einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { anlagen: { an: true }, maschinenqual: { an: true }, kontimodelle: { an: true } } },
    });
    expect(modulAktiv(an, "maschinenqual")).toBe(true);
    expect(anlageLaeuft(an.betriebsmittel[0], "2026-12-21")).toEqual({ laeuft: true, offen: false });
    expect(anlageLaeuft(an.betriebsmittel[0], "2026-12-20")).toEqual({ laeuft: false, offen: false });
    expect(anlagenBedarf(an, "2026-12-21", "F").summe).toBe(2);

    const modell = { name: "3-Schicht", gruppen: 3, tage: ["F", "F", "S", "S", "N", "N", "-", "-"], versatzTage: 2 };
    expect(pruefeKontiModell(modell)).toBeNull();
    const kz = kontiKennzahlen(modell, {
      F: { start: "06:00", ende: "14:00", pause: 0 },
      S: { start: "14:00", ende: "22:00", pause: 0 },
      N: { start: "22:00", ende: "06:00", pause: 0 },
    });
    expect(kz.wochenstunden).toBe(42);
    const abgl = jahresabgleich(kz, 38, 8);
    expect(abgl.eingetragen).toBe(false);
    expect(abgl.freischichtenVorschlag).toBeGreaterThan(0);
  });

  it("FN:S3 Löschlauf (/api/loeschlauf): AUS=404 fail-closed; isoliert AN prüft Rolle, 2-Schritt-Vorschau, 409 und F23-Kategorien", async () => {
    const raum = "fn-s3-raum";
    const m = basisMandant("m1", {
      abweichungen: { "a1|2024-06-10": "F" },
      abwesenheiten: [{ id: "ab-alt", personId: "a1", art: "krank", von: "2025-01-01", bis: "2025-01-02", notiz: "Altgrund" }],
    });
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [m] }, { von: "test" });
    const ltTok = await sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "l1" });
    const plTok = await sitzungAnlegen({ bestand: raum, rolle: "planer", person: "p1" });

    // AUS-Fail-Closed (Standard): 404 vor jeder Wirkung.
    const aus = await mitEnv({ CENTRIC_TEILSPEICHERUNG: undefined, CENTRIC_LOESCHWEG_KONTROLLIERT: undefined },
      () => http(datenHandler, "/api/loeschlauf", { method: "POST", token: ltTok, body: { vorschau: true } }));
    expect(aus.status).toBe(404);

    // Isoliert AN: Nicht-Leitung 403, Leitung bekommt Vorschau, falsche Kennung 409, gültige Kennung löscht.
    await mitEnv({ CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_LOESCHWEG_KONTROLLIERT: "true" }, async () => {
      const verboten = await http(datenHandler, "/api/loeschlauf", { method: "POST", token: plTok, body: { vorschau: true } });
      expect(verboten.status).toBe(403);

      const vorschau = await http(datenHandler, "/api/loeschlauf", { method: "POST", token: ltTok, body: { vorschau: true, kategorien: ["plan"] } });
      expect(vorschau.status).toBe(200);
      expect(vorschau.json.kennung).toMatch(/^[0-9a-f]{32}$/);
      expect(vorschau.json.zahlen.gesamt).toBeGreaterThan(0);

      const veraltet = await http(datenHandler, "/api/loeschlauf", {
        method: "POST", token: ltTok, body: { bestaetigt: "0".repeat(32), kategorien: ["plan"] },
      });
      expect(veraltet.status).toBe(409);
      expect(veraltet.json.code).toBe("LOESCHLAUF_VORSCHAU_VERALTET");

      const durch = await http(datenHandler, "/api/loeschlauf", {
        method: "POST", token: ltTok, body: { bestaetigt: vorschau.json.kennung, kategorien: ["plan"] },
      });
      expect(durch.status).toBe(200);
      expect(durch.json.ausgefuehrt).toBe(true);
      const nach = (await B.bestandLesen(store, raum)).bestand.mandanten[0];
      expect(nach.abweichungen["a1|2024-06-10"]).toBeUndefined();
      // Kategorie "grund" war abgewählt -> Abwesenheitsgrund bleibt erhalten.
      expect(nach.abwesenheiten[0].notiz).toBe("Altgrund");
    });
  });

  it("FN:S5 Abschluss segmentweise/ohne Sperre: Schalter-Gating, 2027-Rückfall auf Vollweg und Parität über HTTP", async () => {
    expect(abschlussSegmentweiseAn()).toBe(false);
    expect(abschlussOhneSperreAn()).toBe(false);
    await mitEnv({ CENTRIC_ABSCHLUSS_SEGMENTWEISE: undefined, CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" }, () => {
      expect(abschlussOhneSperreAn()).toBe(false);
    });

    expect(jahrBisMonat("2026-03")).toEqual(["2026-01", "2026-02", "2026-03"]);
    const kern = { mandanten: [{ id: "m1" }] };
    expect(abschlussAuswahl({ rolle: "leitung", betrieb: 0, mandantId: "m1" }, "2026-03")(kern)).toEqual(["m1::2026-01", "m1::2026-02", "m1::2026-03"]);
    // Ab 2027 (ERSTES_UEBERTRAG_JAHR) fail-closed zurück auf den vollen Weg.
    expect(abschlussAuswahl({ rolle: "leitung", betrieb: 0, mandantId: "m1" }, "2027-01")(kern)).toBeNull();

    const altM = { id: "m1", erfassung: { "a1|2026-01-05": { start: "06:00", ende: "14:00" } } };
    const neuM = { ...altM, erfassung: { ...altM.erfassung, "a1|2026-02-05": { start: "06:00", ende: "14:00" } } };
    expect(abschlussTeile({ mandanten: [altM] }, altM, neuM, "2026-02")).not.toBeNull();
    expect(abschlussTeile({ mandanten: [altM] }, altM, neuM, "2026-03")).toBeNull();

    const raum = "fn-s5-raum";
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [basisMandant("m1")] }, { von: "test" });
    const ltTok = await sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "l1" });

    // Vollweg (AUS)
    const voll = await http(datenHandler, "/api/monatsabschluss", {
      method: "POST", token: ltTok, body: { aktion: "abschliessen", monat: "2026-10", bestaetigt: true },
    });
    expect(voll.status, voll.text).toBe(200);
    const nachVoll = (await B.bestandLesen(store, raum)).bestand.mandanten[0];
    const abschlussVoll = nachVoll.monatsabschluss["2026-10"];
    expect(abschlussVoll?.abgeschlossen).toBe(true);
    const istVoll = Object.fromEntries(Object.entries(nachVoll.istEingefroren || {}).filter(([k]) => k.endsWith("|2026-10")));

    // Isoliert AN (Stufe a + b): wiederöffnen und erneut abschließen, Endzustand exakt gleich zum Vollweg.
    await mitEnv({ CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true" }, async () => {
      expect(abschlussSegmentweiseAn()).toBe(true);
      expect(abschlussOhneSperreAn()).toBe(true);
      const wieder = await http(datenHandler, "/api/monatsabschluss", {
        method: "POST", token: ltTok, body: { aktion: "wiederoeffnen", monat: "2026-10", grund: "Prüflauf S5 Abschluss-Parität" },
      });
      expect(wieder.status, wieder.text).toBe(200);
      const offen = (await B.bestandLesen(store, raum)).bestand.mandanten[0].monatsabschluss["2026-10"];
      expect(offen?.abgeschlossen).toBe(false);
      const zu = await http(datenHandler, "/api/monatsabschluss", {
        method: "POST", token: ltTok, body: { aktion: "abschliessen", monat: "2026-10", bestaetigt: true },
      });
      expect(zu.status, zu.text).toBe(200);
      const nachSeg = (await B.bestandLesen(store, raum)).bestand.mandanten[0];
      const abschlussSeg = nachSeg.monatsabschluss["2026-10"];
      expect(abschlussSeg?.abgeschlossen).toBe(true);
      expect(abschlussSeg?.abdruck).toBe(abschlussVoll?.abdruck);
      expect(abschlussSeg?.wer).toEqual(abschlussVoll?.wer);
      const istSeg = Object.fromEntries(Object.entries(nachSeg.istEingefroren || {}).filter(([k]) => k.endsWith("|2026-10")));
      expect(istSeg).toEqual(istVoll);
    });
  });

  it("FN:Z10 Kontowiederherstellung (Vier-Augen): AUS=403, ohne Ablösebuch/Nachweis fail-closed, isoliert AN kompletter Vier-Augen-Zyklus", async () => {
    expect(verlustwegAn()).toBe(false);
    expect(vertretungswegAn()).toBe(false);

    const raum = "fn-z10-raum";
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [basisMandant("m1")] }, { von: "test" });
    const cL1 = "Z10F-LEIT-0001";
    const cL2 = "Z10F-LEIT-0002";
    const cL3 = "Z10F-LEIT-0003";
    const cBt = "Z10F-BETR-0009";
    await codeAnlegen(cL1, { bestand: raum, rolle: "leitung", person: "l1" });
    await codeAnlegen(cL2, { bestand: raum, rolle: "leitung", person: "l2" });
    await codeAnlegen(cL3, { bestand: raum, rolle: "leitung", person: "l3" });
    await codeAnlegen(cBt, { bestand: raum, rolle: "betreiber" });

    const faktoren = {};
    for (const c of [cL1, cL2, cL3]) {
      const b = await http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: c, zweifaktorAktion: "beginnen" } });
      expect(b.status).toBe(200);
      const f = await http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: c, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.json.geheimnis) } });
      expect(f.status).toBe(200);
      faktoren[c] = b.json.geheimnis;
    }

    // 1. Standard AUS -> 403 gesperrt.
    const rAus = await http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cL1, zweifaktorAktion: "verlust-melden" } });
    expect(rAus.status).toBe(403);
    expect(rAus.json.zweifaktor).toBe("gesperrt");

    // 2. Nur CENTRIC_KONTOWIEDERHERSTELLUNG=1 ohne Ablösebuch -> 403 gesperrt.
    const rOhneBuch = await mitEnv({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ABLOESEBUCH: undefined },
      () => http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cL1, zweifaktorAktion: "verlust-melden" } }));
    expect(rOhneBuch.status).toBe(403);
    expect(rOhneBuch.json.zweifaktor).toBe("gesperrt");

    // 3a. Beide Schalter an, aber Ablösebuch unter NODE_ENV=test nicht gebunden -> eindeutig 403 gesperrt.
    const rUngebunden = await mitEnv({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ABLOESEBUCH: "true", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: undefined },
      () => http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cL1, zweifaktorAktion: "verlust-melden" } }));
    expect(rUngebunden.status, rUngebunden.text).toBe(403);
    expect(rUngebunden.json.zweifaktor).toBe("gesperrt");

    // 3b. Beide Schalter an und Ablösebuch gebunden, aber ohne Sicherungsstatusdateien -> eindeutig 503 fail-closed.
    abloesebuchQuelle(ABLOESEBUCH_VORGABE);
    try {
      const rOhneNachweis = await mitEnv({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1", CENTRIC_ABLOESEBUCH: "true", CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: undefined },
        () => http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cL1, zweifaktorAktion: "verlust-melden" } }));
      expect(rOhneNachweis.status, rOhneNachweis.text).toBe(503);
    } finally {
      abloesebuchQuelle(undefined);
    }

    // 4. Isoliert AN mit wirksamem Ablösebuch & Sicherungsnachweis: Betreiber gesperrt, voller Vier-Augen-Zyklus ok.
    const buch = await abloesebuchWirksam({ laden: () => store, wurzel });
    try {
      await mitEnv({ CENTRIC_KONTOWIEDERHERSTELLUNG: "1" }, async () => {
        const btAbg = await http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cBt, zweifaktorAktion: "verlust-melden" } });
        expect(btAbg.status).toBe(403);

        // Vorlauf, damit alle Faktoren der Freigebenden vor Falleröffnung aktiv waren (H1-Regel).
        vor(300);
        const melden = await http(datenHandler, "/api/anmelden", { method: "POST", body: { zugangscode: cL1, zweifaktorAktion: "verlust-melden" } });
        expect(melden.status, melden.text).toBe(200);
        const fall = melden.json.fall;

        vor();
        const selbst = await http(datenHandler, "/api/anmelden", {
          method: "POST",
          body: { zugangscode: cL1, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(faktoren[cL1]), fall, verfahren: "persoenlich", personalnummer: "PN-L1" },
        });
        expect(selbst.status).toBe(403);

        vor();
        const f1 = await http(datenHandler, "/api/anmelden", {
          method: "POST",
          body: { zugangscode: cL2, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(faktoren[cL2]), fall, verfahren: "persoenlich", personalnummer: "PN-L1" },
        });
        expect(f1.status, f1.text).toBe(200);
        expect(f1.json.stand).toBe("teilfreigegeben");

        vor();
        const f2 = await http(datenHandler, "/api/anmelden", {
          method: "POST",
          body: { zugangscode: cL3, zweifaktorAktion: "verlust-freigeben", zweifaktor: totp(faktoren[cL3]), fall, verfahren: "persoenlich", personalnummer: "PN-L1" },
        });
        expect(f2.status, f2.text).toBe(200);
        expect(f2.json.stand).toBe("freigegeben");
        expect(typeof f2.json.freigabe).toBe("string");

        const ein = await http(datenHandler, "/api/anmelden", {
          method: "POST",
          body: { zugangscode: cL1, zweifaktorAktion: "verlust-einloesen", freigabe: f2.json.freigabe },
        });
        expect(ein.status).toBe(200);
        expect(typeof ein.json.geheimnis).toBe("string");
      });
    } finally {
      await buch.aufraeumen();
    }
  });

  it("FN:D3 Schichtübergabe: Paket-Opt-in pflege/klinik für UI/offeneUebergaben; Unveränderlichkeit am Server immer aktiv", () => {
    const ohnePaket = basisMandant("m-d3-aus", { pakete: [] });
    expect(kann(ohnePaket, "uebergabe")).toBe(false);
    expect(offeneUebergaben(ohnePaket, 3)).toEqual([]);

    const mitPflege = basisMandant("m-d3-pf", { pakete: ["pflege"] });
    expect(kann(mitPflege, "uebergabe")).toBe(true);
    expect(offeneUebergaben(mitPflege, 3).length).toBeGreaterThan(0);

    // Server-Schreibweg: immer unveränderlich, „an“/„von“/„zeit“ vom Server, nur Ergänzungen anhängen erlaubt.
    const gesamt = { version: 1, stand: 1, mandanten: [mitPflege] };
    const sitz = { rolle: "leitung", person: "l1", betrieb: 0 };
    const s1 = JSON.parse(JSON.stringify(bestandFuerRolle(gesamt, sitz)));
    s1.mandanten[0].uebergaben = [{ id: "u1", datum: "2026-12-20", dienstId: "F", einheitId: "e1", lage: "Ruhig", offen: "", vorkommnis: "", material: "", von: "Gefälscht", an: "Gefälscht", zeit: "1999", ergaenzungen: [] }];
    const nachErstellen = zusammenfuehren(gesamt, s1, sitz);
    expect(nachErstellen.verweigert).toBeUndefined();
    const u = nachErstellen.mandanten[0].uebergaben[0];
    expect(u.von).toBe("Lea Leitung");
    expect(u.an).toBe("Spät");
    expect(typeof u.zeit).toBe("string");
    expect(u.zeit.length).toBeGreaterThan(0);
    expect(u.zeit).not.toBe("1999");

    const sManip = JSON.parse(JSON.stringify(bestandFuerRolle(nachErstellen, sitz)));
    sManip.mandanten[0].uebergaben[0].lage = "Geändert";
    const verweigert = zusammenfuehren(nachErstellen, sManip, sitz);
    expect(verweigert.verweigert).toBe(UEBERGABE_UNVERAENDERLICH);
    expect(verweigert.code).toBe("UEBERGABE_UNVERAENDERLICH");

    const sErg = JSON.parse(JSON.stringify(bestandFuerRolle(nachErstellen, sitz)));
    sErg.mandanten[0].uebergaben[0].ergaenzungen.push({ text: "Nachtrag geprüft", von: "Fremd", zeit: "1999" });
    const nachErg = zusammenfuehren(nachErstellen, sErg, sitz);
    expect(nachErg.verweigert).toBeUndefined();
    const erg = nachErg.mandanten[0].uebergaben[0].ergaenzungen[0];
    expect(erg.von).toBe("Lea Leitung");
    expect(typeof erg.zeit).toBe("string");
    expect(erg.zeit.length).toBeGreaterThan(0);
    expect(erg.zeit).not.toBe("1999");
  });

  it("FN:T11 Schichtzyklus-Import: AUS=404 fail-closed; isoliert AN erkennt Zyklus rein lesend und erzwingt Stichtag/Freigabeliste", async () => {
    expect(importAn()).toBe(false);
    expect(planmusterAn()).toBe(false);
    expect(schichtmodellPflegeAn()).toBe(false);
    await mitEnv({ CENTRIC_SCHICHTMODELL_PFLEGE: "true" }, () => {
      expect(schichtmodellPflegeAn()).toBe(true);
    });

    const raum = "fn-t11-raum";
    const m = basisMandant("m1");
    await B.bestandSchreiben(store, raum, { version: 1, stand: 1, mandanten: [m] }, { von: "test" });
    const ltTok = await sitzungAnlegen({ bestand: raum, rolle: "leitung", person: "l1" });

    // AUS: /api/import/upload und POST /api/planhistorie speichern liefern 404.
    const impAus = await http(importHandler, "/api/import/upload", { method: "POST", token: ltTok, body: "a;b\n1;2" });
    expect(impAus.status).toBe(404);
    const histAus = await http(planhistorieHandler, "/api/planhistorie", {
      method: "POST", token: ltTok, body: { aktion: "speichern", vorgang: "v1", von: "2026-01-01", bis: "2026-01-31" },
    });
    expect(histAus.status).toBe(404);

    // Schichtmodell-Wirkung: fail-closed ohne Stichtag (>=2027-01-01, Erster des Monats) und ohne Freigabeliste.
    await mitEnv({ CENTRIC_SCHICHTMODELL_WIRKUNG: "an", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2026-12-01", CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: "" }, () => {
      expect(schichtmodellWirkungAb()).toBeNull();
      expect(schichtmodellWirkungWirksam()).toBe(false);
    });
    await mitEnv({ CENTRIC_SCHICHTMODELL_WIRKUNG: "an", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2027-01-15", CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: "" }, () => {
      expect(schichtmodellWirkungAb()).toBeNull();
    });
    await mitEnv({
      CENTRIC_SCHICHTMODELL_WIRKUNG: "an",
      CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2027-02-01",
      CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: `${raum}/m1=2027-02-01`,
    }, () => {
      expect(schichtmodellWirkungAb()).toBe("2027-02-01");
      expect(schichtmodellWirkungWirksam()).toBe(true);
      const fest = wirkungsbeginnFestschreiben({ mandanten: [m] }, { mandanten: [m] }, { raum, durch: "test", heute: "2026-12-20" });
      expect(wirkungsbeginnServer(fest.mandanten[0], "2027-02-01", { raum })).toBe("2027-02-01");
      expect(wirkungsbeginnServer(m, "2027-02-01", { raum: "fremdraum" })).toBe(false);
    });

    // Reine Zyklusanalyse erkennt Muster ohne Bestandsänderung.
    const zeilen = [["personalnummer", "datum", "dienst"]];
    const muster = ["F", "F", "S", "S", "-", "-"];
    for (let i = 0; i < 42; i += 1) {
      const tag = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
      zeilen.push(["PN-A1", tag, muster[i % muster.length]]);
    }
    const res = planhistorieAnalysieren({ zeilen, mandant: m, heute: "2026-12-20" });
    expect(res.ok).toBe(true);
    expect(res.ergebnis.zaehler.mitMuster).toBe(1);
    expect(res.ergebnis.gruppen).toHaveLength(1);
    expect(res.ergebnis.gruppen[0].laenge).toBe(6);
    expect(res.ergebnis.gruppen[0].kuerzel).toEqual(["F", "F", "S", "S", "-", "-"]);
    expect(m.zyklus.tage).toEqual(["F", "F", "F", "F", "F", "-", "-"]);
  });
});

/* ==========================================================================
   KATEGORIE (c) — extern blockiert / fehlt Live-Infrastruktur
   ========================================================================== */
describe("Kategorie (c): lokal verifizierte Kern-/Fail-Closed-Pfade; Live-Infrastruktur offen", () => {
  it("FN:P15 Krankmeldung/Lücke/Ersatzvorschlag: Zweistufen-Freigabe, Vier-Augen, neutrale Mitteilung lokal aktiv; Live-Mail offen", async () => {
    const m = basisMandant("m-p15");
    const jetztDate = new Date(jetzt);
    const meldung = krankmeldungMelden(m, { personId: "a1", rolle: "mitarbeiter" }, { von: "2026-12-21", bis: "2026-12-22", notiz: "Krank mit Fieber" }, jetztDate, "km-1");
    expect(meldung.fall.status).toBe(KRANK_STATUS.EINGEGANGEN);
    expect(diagnoseHinweis("Krank mit Fieber")).toBeTruthy();

    // Lückenmarkierung und Ersatzvorschlag vor endgültiger Bestätigung: neutral, ohne Änderung am Plan.
    const marker = klaerungsMarker(meldung.mandant, meldung.mandant.krankmeldungen);
    expect(marker.length).toBeGreaterThan(0);
    expect(marker[0].hinweis).toBe(KLAERUNG_HINWEIS);
    expect(JSON.stringify(marker)).not.toContain("Fieber");
    const ersatz = ersatzVorbereiten({ ...meldung.mandant, klaerung: marker }, { fallId: "km-1" });
    expect(ersatz.length).toBeGreaterThan(0);
    expect(VORSCHLAG_HINWEIS).toContain("Vorschlag");
    expect(meldung.mandant.abwesenheiten).toHaveLength(0);

    // Neutrale In-App-Benachrichtigung an Leitung/Planung/Schichtverantwortung (ohne Gesundheitsdetails).
    const mitNachr = krankmeldungMitteilungen(m, meldung.mandant, "a1", "2026-12-20");
    const krankNachr = mitNachr.nachrichten.filter((n) => n.art === KRANK_ART);
    expect(krankNachr.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(krankNachr)).not.toContain("Fieber");

    // Zweistufig + Vier-Augen: Schichtverantwortung vorläufig, Leitung endgültig -> legt Abwesenheit an.
    const vorl = krankmeldungSchritt(mitNachr, { personId: "s1", rolle: "subplaner" }, "vorlaeufig", { id: "km-1" }, jetztDate);
    expect(vorl.fall.status).toBe(KRANK_STATUS.VORLAEUFIG);
    expect(vorl.mandant.abwesenheiten).toHaveLength(0);
    const endg = krankmeldungSchritt(vorl.mandant, { personId: "l1", rolle: "leitung" }, "endgueltig", { id: "km-1" }, jetztDate);
    expect(endg.fall.status).toBe(KRANK_STATUS.ENDGUELTIG);
    expect(endg.mandant.abwesenheiten).toHaveLength(1);
    expect(endg.mandant.abwesenheiten[0].art).toBe("krank");

    // Live-Mail bleibt ohne Anbieter ein Trockenlauf (kein Beweis für reale SMTP-/Resend-Zustellung).
    const dry = await sendeMail("leitung@example.invalid", "Hinweis", "Bitte prüfen");
    expect(dry).toMatchObject({ ok: true, trocken: true });
  });

  it("FN:D5 Mailzustellung: Trockenlauf, SMTP-Konfig-Fail-Closed, Header-Injection-Schutz, Fehlerklassen (Live-SMTP offen)", async () => {
    expect(smtpStatus({})).toBe("aus");
    const trocken = await sendeMail("probe@example.invalid", "Betreff", "Text");
    expect(trocken).toMatchObject({ ok: true, trocken: true });

    const inj = await sendeMail("probe@example.invalid\r\nBcc:evil@example.invalid", "Betreff", "Text");
    expect(inj).toMatchObject({ ok: false, klasse: "dauerhaft", ursache: "empfaenger" });

    expect(smtpKonfig({ CENTRIC_MAIL_WEG: "smtp", RESEND_API_KEY: "re_test" }).zustand).toBe("fehler");
    expect(smtpKonfig({ CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "smtp.example.invalid" }).zustand).toBe("fehler");
    expect(smtpKonfig({ CENTRIC_MAIL_WEG: "unbekannt" }).zustand).toBe("fehler");

    expect(mailFehler(422, { name: "invalid_from_address", message: "from not verified" })).toEqual({ klasse: "konfiguration", ursache: "absender" });
    expect(mailFehler(422, { name: "invalid_to_address", message: "invalid `to` field" })).toEqual({ klasse: "dauerhaft", ursache: "empfaenger" });
    expect(mailFehler(503, null)).toEqual({ klasse: "temporaer" });

    await mitEnv({ NODE_ENV: "production", CENTRIC_PRUEFLINK: "ja" }, () => {
      expect(pruefLinkErlaubt()).toBe(false);
    });
    await mitEnv({ NODE_ENV: "test", CENTRIC_PRUEFLINK: "ja", CENTRIC_MAIL_WEG: "smtp" }, () => {
      expect(pruefLinkErlaubt()).toBe(false);
    });
  });

  it("FN:D6 Web-Push: Trockenlauf, Betriebssperren, SSRF-Abwehr und Fehlerklassen (Live-VAPID/Echtgeräte offen)", async () => {
    pushBetriebZuruecksetzenFuerPruefungen();
    expect(pushBetrieb()).toEqual({ zustand: "normal", anmeldungGesperrt: false, zustellungGesperrt: false });
    const trocken = await sendePush({ endpoint: "https://fcm.googleapis.com/fcm/send/demo" }, "Titel", "Text", "/");
    expect(trocken).toMatchObject({ ok: true, trocken: true });

    await mitEnv({ CENTRIC_PUSH_ANMELDUNG_SPERRE: "ja" }, () => {
      expect(pushBetrieb()).toEqual({ zustand: "eingeschraenkt", anmeldungGesperrt: true, zustellungGesperrt: false });
    });
    await mitEnv({ CENTRIC_PUSH_ZUSTELLUNG_SPERRE: "1" }, async () => {
      expect(pushBetrieb()).toEqual({ zustand: "sicherheitsabschaltung", anmeldungGesperrt: true, zustellungGesperrt: true });
      const gesperrt = await sendePush({ endpoint: "https://fcm.googleapis.com/fcm/send/demo" }, "Titel", "Text", "/");
      expect(gesperrt).toMatchObject({ ok: false, erloschen: false, klasse: "gesperrt", fehler: "push-gesperrt" });
    });

    await mitEnv({ VAPID_PUBLIC: "demo-pub", VAPID_PRIVATE: "demo-priv" }, async () => {
      const ssrf = await sendePush({ endpoint: "https://127.0.0.1/steal" }, "Titel", "Text", "/");
      expect(ssrf).toMatchObject({ ok: false, erloschen: true, klasse: "erloschen", fehler: "push-ziel-nicht-erlaubt" });
    });

    expect(pushKlasse(410)).toBe("erloschen");
    expect(pushKlasse(413)).toBe("dauerhaft");
    expect(pushKlasse(401)).toBe("konfiguration");
    expect(pushKlasse(503)).toBe("temporaer");
    pushBetriebZuruecksetzenFuerPruefungen();
  });
});
