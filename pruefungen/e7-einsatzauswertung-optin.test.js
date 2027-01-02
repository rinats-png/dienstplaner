/* ==========================================================================
   E7.3 — PB-37-Analoges 2-Schritt-2FA-Opt-in für `einsatzauswertung` (20.03 & 22.02)

   Prüft am echten lokalen Server (`daten.mjs` + `einsatzauswertung.mjs`):
     1. Fail-closed ohne Opt-in: GET ?person=&monat=, GET ?nachweise=1 und POST
        liefern 403 `EINSATZAUSWERTUNG_NICHT_AKTIVIERT`, ohne Nachweis-Ablage zu lesen;
        GET /api/bestand lässt `einsatzAuswertung` & `einsatzNachweis` weg und meldet
        nur der Leitung `einsatzAuswertungSchalter: true`.
     2. `mit_vertretung` (`betriebsrat`, `personalrat`, `mav`):
        2-Schritt-Ablauf über `POST /api/mitbestimmungsnachweis` + `POST /api/einsatzauswertung-aktivierung`
        mit `dokumentationRef` + `rechtsgrundlage` + 2FA + frischer Sitzung.
     3. `ohne_vertretung` (`keine`):
        explizite Erklärung (`ohneVertretungBestaetigt: true`) + `keineVertretungGrund` + `rechtsgrundlage`.
     4. RBAC, 2FA, Frische, Sonder-Sitzungen, Env-Schalter aus (404), Stand-Wechsel
        (automatisches fail-closed!), Deaktivierung jederzeit ohne 14-Tage-Sperre.
     5. Serverfeld-Schutz in `PUT /api/bestand`, `sicherungen.mjs` und `sicht.mjs`.
     6. Oberfläche (`EinsatzAuswertungAktivierung`): Crystal 1.5 Tokens (0 Farb-/Form-Literale),
        320px-sichere CSS-Regeln, Rollen-/Flag-Gates, Wortzustände.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  einsatzAuswertungFreigegeben,
  einsatzAuswertungAktivierungAktion,
  nachweisAktion,
  sitzungFehler,
  EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT,
} from "../server/lib/entwurfsmodell-aktivierung.mjs";
import { zusammenfuehren, entwurfsmodellVerwerfen } from "../server/lib/rechte.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";
import { betriebSicht, betriebSichtSchicht } from "../server/lib/sicht.mjs";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import {
  EinsatzAuswertungAktivierung,
  EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE,
  einsatzAuswertungLage,
} from "../src/komponenten/einsatz-auswertung-aktivierung.jsx";
import { einsatzOptInEinstellungen } from "./hilfen/einsatzauswertung-optin.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const JETZT_ISO = "2026-12-20T10:00:00.000Z";
const SCHALTER = "CENTRIC_EINSATZ_AUSWERTUNG";
const LIMIT = 120000;

let wurzel, laden, daten, auswertung, B, G, sitzungAnlegen, raumNr = 0, ipNr = 0;

const person = (id, rolle) => ({
  id,
  rolle,
  vorname: `V${id}`,
  nachname: `N${id}`,
  status: "aktiv",
  eintritt: "2020-01-01",
  austritt: null,
  bereich: "ALLE",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  qualifikationen: [],
});

const betrieb = (einstellungen = {}) => ({
  id: "m1",
  name: "Haus E7",
  branche: "pflege",
  bundesland: "BE",
  status: "aktiv",
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["F", "-"],
  anker: "2026-01-05",
  personen: [
    person("l1", "leitung"),
    person("p1", "planer"),
    person("s1", "subplaner"),
    person("a1", "mitarbeiter"),
    person("br1", "betriebsrat"),
  ],
  abweichungen: {},
  abwesenheiten: [],
  anfragen: [],
  erfassung: { "a1|2026-12-03": { start: "06:00", ende: "14:30", pause: 30, bestaetigt: true } },
  einstempeln: {},
  nachrichten: [],
  protokoll: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, ...einstellungen },
});

const BR_NACHWEIS = {
  vertretung: "betriebsrat",
  vereinbarungen: [{
    art: "betriebsvereinbarung",
    bezeichnung: "BV Zeitauswertung 2026",
    abgeschlossenAm: "2026-12-01",
    gegenstand: "Regelung zu Einsatzauswertung und Einsatznachweisen (§ 87 Abs. 1 Nr. 6 BetrVG)",
    fundstelle: "Ordner BV-2026/06",
  }],
  hinweisGelesen: true,
};
const KEINE_NACHWEIS = {
  vertretung: "keine",
  vereinbarungen: [],
  keineVertretungGrund: "Im Betrieb besteht derzeit keine gewählte Arbeitnehmervertretung.",
  hinweisGelesen: true,
};
const RG = "Arbeitsvertragliche Regelung und § 106 GewO / § 87 Abs. 1 Nr. 6 BetrVG";
const DOKU_REF = "BV-2026/06 Protokoll vom 01.12.2026";

async function neuerRaum(einstellungen = {}) {
  const raum = `e7-optin-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen({ version: 9, mandanten: [betrieb(einstellungen)] })), { durch: "Pruefung" });
  return raum;
}

async function tokenFuer(raum, id, rolle, extra = {}) {
  return (await sitzungAnlegen({
    bestand: raum,
    name: `V${id} N${id}`,
    rolle,
    person: id,
    betrieb: 0,
    mandantId: "m1",
    einheit: rolle === "subplaner" ? "e1" : null,
    zweifaktor: true,
    ...extra,
  }, 3600 * 1000)).token;
}

async function ruf(handler, pfad, { methode = "GET", rumpf, token } = {}) {
  ipNr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.227.${Math.floor(ipNr / 250) % 250}.${ipNr % 250}`,
    ...(methode !== "GET" ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const a = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await a.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, daten: d, roh };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7-optin-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-e7-0123456789";
  process.env[SCHALTER] = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  auswertung = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, LIMIT);

afterEach(() => {
  process.env[SCHALTER] = "true";
  auswertungSchalterSetzen({});
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env[SCHALTER];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("E7.3 Fail-closed ohne Opt-in & Env-Notaus", () => {
  it("ohne Betriebs-Opt-in: GET Auswertung, GET ?nachweise=1 und POST -> 403; /api/bestand zeigt nur einsatzAuswertungSchalter für Leitung", async () => {
    const raum = await neuerRaum();
    const lt = await tokenFuer(raum, "l1", "leitung");
    const ma = await tokenFuer(raum, "a1", "mitarbeiter");
    const br = await tokenFuer(raum, "br1", "betriebsrat");

    const r1 = await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt });
    expect([r1.status, r1.daten.code]).toEqual([403, EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT]);

    const r2 = await ruf(auswertung, "/api/einsatzauswertung?nachweise=1", { token: ma });
    expect([r2.status, r2.daten.code]).toEqual([403, EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT]);

    const r3 = await ruf(auswertung, "/api/einsatzauswertung", {
      methode: "POST",
      token: ma,
      rumpf: { aktion: "erfassen", person: "a1", beginn: "2026-12-05T06:00", ende: "2026-12-05T16:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Test ohne Opt-in" },
    });
    expect([r3.status, r3.daten.code]).toEqual([403, EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT]);

    const bLt = await ruf(daten, "/api/bestand", { token: lt });
    expect(bLt.status).toBe(200);
    expect(bLt.daten.einsatzAuswertungSchalter).toBe(true);
    expect(bLt.daten.einsatzAuswertung).toBeUndefined();
    expect(bLt.daten.einsatzNachweis).toBeUndefined();

    const bMa = await ruf(daten, "/api/bestand", { token: ma });
    expect(bMa.daten.einsatzAuswertungSchalter).toBeUndefined();
    expect(bMa.daten.einsatzNachweis).toBeUndefined();

    const bBr = await ruf(daten, "/api/bestand", { token: br });
    expect(bBr.daten.einsatzAuswertungSchalter).toBeUndefined();
    expect(bBr.daten.einsatzNachweis).toBeUndefined();
  }, LIMIT);

  it("CENTRIC_EINSATZ_AUSWERTUNG aus: POST /api/einsatzauswertung-aktivierung -> 404", async () => {
    delete process.env[SCHALTER];
    const raum = await neuerRaum();
    const lt = await tokenFuer(raum, "l1", "leitung");
    const r = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST",
      token: lt,
      rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect(r.status).toBe(404);
  }, LIMIT);
});

describe("E7.3 2-Schritt-2FA-Opt-in: mit_vertretung & ohne_vertretung", () => {
  it("mit_vertretung (BR/Personalrat/MAV): Nachweis -> Aktivierung mit dokumentationRef -> Auswertung & Nachweise 200", async () => {
    const raum = await neuerRaum();
    const lt = await tokenFuer(raum, "l1", "leitung");
    const ma = await tokenFuer(raum, "a1", "mitarbeiter");

    // Ohne Nachweis: nachweis-fehlt
    const ohneNw = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST",
      token: lt,
      rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([ohneNw.status, ohneNw.daten.code]).toEqual([409, "nachweis-fehlt"]);

    // Schritt 1: PB-37 Mitbestimmungsnachweis (wiederverwendet!)
    const nw = await ruf(daten, "/api/mitbestimmungsnachweis", { methode: "POST", token: lt, rumpf: BR_NACHWEIS });
    expect([nw.status, nw.daten]).toEqual([200, { ok: true, stand: 1 }]);

    // Validierung: falsche Standnummer, fehlende dokumentationRef, falsches Modus-Feld
    const standFalsch = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 2, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([standFalsch.status, standFalsch.daten.code]).toEqual([409, "nachweis-geaendert"]);

    const ohneRef = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: "  ", rechtsgrundlage: RG },
    });
    expect([ohneRef.status, ohneRef.daten.code]).toEqual([422, "dokumentation-fehlt"]);

    const kreuzFeld = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, ohneVertretungBestaetigt: true, rechtsgrundlage: RG },
    });
    expect([kreuzFeld.status, kreuzFeld.daten.code]).toEqual([400, "anfrage-ungueltig"]);

    // Schritt 2: Freischalten
    const akt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([akt.status, akt.daten]).toEqual([200, { ok: true, aktiv: true, vertretungsModus: "mit_vertretung", nachweisStand: 1 }]);

    // Erneutes Aktivieren am selben Stand: schon-aktiv
    const doppelt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([doppelt.status, doppelt.daten.code]).toEqual([409, "schon-aktiv"]);

    // Jetzt offen in /api/bestand und /api/einsatzauswertung
    const bLt = await ruf(daten, "/api/bestand", { token: lt });
    expect(bLt.daten.einsatzAuswertung).toBe(true);
    expect(bLt.daten.einsatzNachweis).toBe(true);
    expect((await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt })).status).toBe(200);
    expect((await ruf(auswertung, "/api/einsatzauswertung?nachweise=1", { token: ma })).status).toBe(200);
    expect((await ruf(auswertung, "/api/einsatzauswertung", {
      methode: "POST",
      token: ma,
      rumpf: { aktion: "erfassen", person: "a1", beginn: "2026-12-05T06:00", ende: "2026-12-05T16:00", pauseMin: 30, anlass: "sonstiges", begruendung: "Ablösung verspätet eingetroffen" },
    })).status).toBe(200);

    // Auch personalrat & mav funktionieren identisch
    for (const v of ["personalrat", "mav"]) {
      const m = betrieb(einsatzOptInEinstellungen({ vertretung: v }));
      expect(einsatzAuswertungFreigegeben(m, true), v).toBe(true);
    }
    // Manipulierter Nachweis ohne fundstelle -> fail-closed
    const manip = betrieb(einsatzOptInEinstellungen());
    manip.einstellungen.mitbestimmungsnachweis.vereinbarungen[0].fundstelle = "";
    expect(einsatzAuswertungFreigegeben(manip, true)).toBe(false);
  }, LIMIT);

  it("ohne_vertretung (keine): ausdrückliche Erklärung Pflicht; Wechsel zu Betriebsrat sperrt sofort bis Neubestätigung", async () => {
    const raum = await neuerRaum();
    const lt = await tokenFuer(raum, "l1", "leitung");

    const nw1 = await ruf(daten, "/api/mitbestimmungsnachweis", { methode: "POST", token: lt, rumpf: KEINE_NACHWEIS });
    expect([nw1.status, nw1.daten.stand]).toEqual([200, 1]);

    // Ohne explizite Erklärung -> 422 erklaerung-fehlt
    const ohneErkl = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, rechtsgrundlage: RG },
    });
    expect([ohneErkl.status, ohneErkl.daten.code]).toEqual([422, "erklaerung-fehlt"]);

    // Mit dokumentationRef im ohne_vertretung-Modus -> 400
    const mitRef = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, ohneVertretungBestaetigt: true, rechtsgrundlage: RG },
    });
    expect([mitRef.status, mitRef.daten.code]).toEqual([400, "anfrage-ungueltig"]);

    // Korrekt aktivieren
    const akt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 1, ohneVertretungBestaetigt: true, rechtsgrundlage: RG },
    });
    expect([akt.status, akt.daten]).toEqual([200, { ok: true, aktiv: true, vertretungsModus: "ohne_vertretung", nachweisStand: 1 }]);
    expect((await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt })).status).toBe(200);

    // Neuer Nachweis (z. B. Betriebsrat wurde gewählt -> stand 2): sofort fail-closed!
    const nw2 = await ruf(daten, "/api/mitbestimmungsnachweis", { methode: "POST", token: lt, rumpf: BR_NACHWEIS });
    expect([nw2.status, nw2.daten.stand]).toEqual([200, 2]);
    const gesperrt = await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt });
    expect([gesperrt.status, gesperrt.daten.code]).toEqual([403, EINSATZ_AUSWERTUNG_NICHT_AKTIVIERT]);

    // Neubestätigung auf Stand 2 mit dokumentationRef hebt die Sperre sauber auf, Verlauf bleibt vollständig
    const reAkt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt, rumpf: { aktion: "aktivieren", nachweisStand: 2, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([reAkt.status, reAkt.daten]).toEqual([200, { ok: true, aktiv: true, vertretungsModus: "mit_vertretung", nachweisStand: 2 }]);
    expect((await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt })).status).toBe(200);

    // Deaktivierung jederzeit möglich (auch > 14 Tage später), Verlauf bleibt erhalten
    vi.setSystemTime(new Date("2027-02-01T10:00:00.000Z"));
    const lt2 = await tokenFuer(raum, "l1", "leitung");
    const deakt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: lt2, rumpf: { aktion: "deaktivieren", grund: "Betriebliche Neuprüfung" },
    });
    expect([deakt.status, deakt.daten]).toEqual([200, { ok: true, aktiv: false }]);
    const gespeichert = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].einstellungen.einsatzAuswertung;
    expect(gespeichert.aktiv).toBe(false);
    expect(gespeichert.verlauf.map((e) => e.aktion)).toEqual(["aktiviert", "aktiviert", "deaktiviert"]);
    expect((await ruf(auswertung, "/api/einsatzauswertung?person=a1&monat=2026-12", { token: lt2 })).status).toBe(403);
    vi.setSystemTime(new Date(JETZT_ISO));
  }, LIMIT);
});

describe("E7.3 RBAC, 2FA, Frische & Serverfeld-Schutz", () => {
  it("nur Leitung mit 2FA und frischer Sitzung; alle anderen Rollen/Flags abgewiesen", async () => {
    const raum = await neuerRaum();
    const ltOhne2fa = await tokenFuer(raum, "l1", "leitung", { zweifaktor: false });
    const r2fa = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: ltOhne2fa, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([r2fa.status, r2fa.daten.code]).toEqual([403, "zweiter-faktor-noetig"]);

    const { sitzungsSpeicher } = await import("../server/lib/sitzungen.mjs");
    const ltAlt = await tokenFuer(raum, "l1", "leitung");
    const sid = `t:${createHash("sha256").update(ltAlt).digest("hex")}`;
    const altRec = await sitzungsSpeicher().get(sid, { type: "json" });
    await sitzungsSpeicher().setJSON(sid, { ...altRec, seit: Date.now() - 25 * 60 * 1000 });
    const rAlt = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
      methode: "POST", token: ltAlt, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
    });
    expect([rAlt.status, rAlt.daten.neuAnmelden]).toEqual([403, true]);

    for (const [id, rolle, extra] of [
      ["p1", "planer", {}],
      ["s1", "subplaner", {}],
      ["a1", "mitarbeiter", {}],
      ["br1", "betriebsrat", {}],
      ["l1", "leitung", { demo: true }],
      ["l1", "leitung", { intelligence: true }],
      ["l1", "leitung", { platzhalter: true }],
      ["l1", "leitung", { support: true }],
    ]) {
      const tok = await tokenFuer(raum, id, rolle, extra);
      const r = await ruf(daten, "/api/einsatzauswertung-aktivierung", {
        methode: "POST", token: tok, rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
      });
      expect(r.status, `${rolle} ${JSON.stringify(extra)}`).toBe(403);
    }

    const direkterSupport = await einsatzAuswertungAktivierungAktion({
      store: laden(),
      sitzung: { rolle: "leitung", person: "l1", bestand: raum, betrieb: 0, mandantId: "m1", zweifaktor: true, support: true },
      rumpf: { aktion: "aktivieren", nachweisStand: 1, dokumentationRef: DOKU_REF, rechtsgrundlage: RG },
      jetzt: new Date(JETZT_ISO),
    }, true);
    expect([direkterSupport.status, direkterSupport.daten.code]).toEqual([403, "keine-berechtigung"]);

    const supportSitz = { rolle: "leitung", person: "l1", bestand: raum, betrieb: 0, mandantId: "m1", zweifaktor: true, support: true };
    expect(sitzungFehler(supportSitz)).toBe("keine-berechtigung");
    const supportNachweis = await nachweisAktion({ store: laden(), sitzung: supportSitz, rumpf: BR_NACHWEIS, jetzt: new Date(JETZT_ISO) }, true);
    expect([supportNachweis.status, supportNachweis.daten.code]).toEqual([403, "keine-berechtigung"]);
    const supportTok = await tokenFuer(raum, "l1", "leitung", { support: true });
    const httpSupportNachweis = await ruf(daten, "/api/mitbestimmungsnachweis", { methode: "POST", token: supportTok, rumpf: BR_NACHWEIS });
    expect([httpSupportNachweis.status, httpSupportNachweis.daten.code]).toEqual([403, "keine-berechtigung"]);
  }, LIMIT);

  it("PUT, Sicherung-Restore und Sicht schützen einstellungen.einsatzAuswertung", () => {
    const optIn = einsatzOptInEinstellungen();
    const ohne = { version: 9, stand: 1, mandanten: [betrieb()] };
    const unterschoben = { version: 9, stand: 1, mandanten: [betrieb(optIn)] };
    expect(zusammenfuehren(ohne, unterschoben, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" })
      .mandanten[0].einstellungen.einsatzAuswertung).toBeUndefined();
    expect(entwurfsmodellVerwerfen(betrieb(optIn)).einstellungen.einsatzAuswertung).toBeUndefined();

    const sitz = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
    const w1 = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, mandanten: [betrieb(optIn)] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: betrieb({}) },
      sitz,
      { marke: "2026-12-20-08-00-00", heute: new Date(JETZT_ISO), datenschutz: "aus" },
    );
    expect(w1.bestand.mandanten[0].einstellungen.einsatzAuswertung).toEqual(optIn.einsatzAuswertung);

    const w2 = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, mandanten: [betrieb({})] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: betrieb(optIn) },
      sitz,
      { marke: "2026-12-20-08-00-00", heute: new Date(JETZT_ISO), datenschutz: "aus" },
    );
    expect(w2.bestand.mandanten[0].einstellungen.einsatzAuswertung).toBeUndefined();

    const mVoll = betrieb(optIn);
    expect(betriebSicht(mVoll, { rolle: "mitarbeiter", ich: "a1" }).einstellungen.einsatzAuswertung).toEqual({ aktiv: true });
    expect(betriebSichtSchicht(mVoll, { rolle: "subplaner", ich: "s1", eigene: new Set(["e1"]), pool: new Set(), heute: "2026-12-20" }).einstellungen.einsatzAuswertung).toEqual({ aktiv: true });
    expect(betriebSicht(mVoll, { rolle: "betriebsrat", ich: "br1" }).einstellungen.einsatzAuswertung).toEqual({ aktiv: true, vertretungsModus: "mit_vertretung" });
  });
});

describe("E7.3 UI-Karte & Crystal-1.5-Token-Reinheit (320px-sicher)", () => {
  it("rendert nur für Leitung mit einsatzAuswertungSchalter und zeigt alle 3 Zustände als Wort", () => {
    const akt = { entwurfKontext: () => ({ melde: () => {}, serverstandNachladen: async () => {} }) };
    const sitzLeit = (m, extra = {}) => ({ mandant: m, rolle: "leitung", person: m.personen[0], ...extra });

    // Ohne Schalter: verborgen
    expect(renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(betrieb()), akt }))).toBe("");

    auswertungSchalterSetzen({ einsatzAuswertungSchalter: true });
    // Nicht-Leitung / Demo / Support / Betreiber: verborgen
    expect(renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: { mandant: betrieb(), rolle: "planer", person: betrieb().personen[1] }, akt }))).toBe("");
    expect(renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(betrieb(), { demo: true }), akt }))).toBe("");
    expect(renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(betrieb(), { support: true }), akt }))).toBe("");
    expect(renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(betrieb(), { rolle: "betreiber" }), akt }))).toBe("");

    // Aus (ohne Nachweis)
    const htmlAus = renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(betrieb()), akt }));
    expect(htmlAus).toContain("Einsatzauswertung &amp; Nachweise freischalten");
    expect(htmlAus).toContain(">aus<");
    expect(htmlAus).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.erstNachweis);

    // Ohne Vertretung (ausdrückliche Erklärung)
    const mOhne = betrieb({ mitbestimmungsnachweis: { stand: 1, vertretung: "keine", vereinbarungen: [], keineVertretungGrund: "Keine Vertretung gewählt.", am: JETZT_ISO, von: "l1", verlauf: [] } });
    const htmlOhne = renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(mOhne), akt }));
    expect(htmlOhne).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.modusOhne);
    expect(htmlOhne).toContain("Ich erkläre ausdrücklich");

    // Aktiv mit Vertretung
    const mAktiv = betrieb(einsatzOptInEinstellungen());
    const htmlAktiv = renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(mAktiv), akt }));
    expect(htmlAktiv).toContain(">an<");
    expect(htmlAktiv).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.modusMit);
    expect(htmlAktiv).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.deaktivieren);

    // Mandantenwechsel setzt lokale Formularzustände per key={String(m.id)} zurück
    const m2 = { ...betrieb(), id: "m2" };
    expect(EinsatzAuswertungAktivierung({ sitz: sitzLeit(mAktiv), akt })?.key).toBe("m1");
    expect(EinsatzAuswertungAktivierung({ sitz: sitzLeit(m2), akt })?.key).toBe("m2");

    // Nachweis geändert -> neu zu bestätigen (auch direkt deaktivierbar)
    const mAlt = betrieb(einsatzOptInEinstellungen());
    mAlt.einstellungen.mitbestimmungsnachweis.stand = 2;
    expect(einsatzAuswertungLage(mAlt).neuZuBestaetigen).toBe(true);
    const htmlNeu = renderToStaticMarkup(h(EinsatzAuswertungAktivierung, { sitz: sitzLeit(mAlt), akt }));
    expect(htmlNeu).toContain(">neu zu bestätigen<");
    expect(htmlNeu).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.standGeaendert);
    expect(htmlNeu).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.deaktivierenGrund);
    expect(htmlNeu).toContain(EINSATZ_AUSWERTUNG_AKTIVIERUNG_TEXTE.deaktivieren);
  });

  it("CSS nutzt nur --v4-* Tokens (0 Farb-/Form-Literale), 44px Tap-Ziele und kein unsicheres DOM/fetch", () => {
    const css = readFileSync(path.join(WURZEL, "src/crystal15/einsatz-auswertung-aktivierung.css"), "utf8");
    const jsx = readFileSync(path.join(WURZEL, "src/komponenten/einsatz-auswertung-aktivierung.jsx"), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).not.toMatch(/border-radius:\s*\d|box-shadow:/);
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("overflow-wrap: anywhere");
    expect(jsx).not.toMatch(/dangerouslySetInnerHTML|innerHTML|console\.|\bfetch\(|XMLHttpRequest/);
  });
});
