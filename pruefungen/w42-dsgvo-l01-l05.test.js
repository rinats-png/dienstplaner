/* ==========================================================================
   W42 — DSGVO, Löschprozesse & Vertragsstatus-Integrationslücken (L-01..L-05)

   Deckt ab:
   - Schutzschalter-Invarianten: LOESCHWIRKUNG_FREIGEGEBEN=false,
     REGELREGISTER_WIRKSAM=false, LOESCHUNG_DURCH_VERTRAGSENDE=false.
   - L-01 (04.04): loeschVorschau meldet pilotRichtlinie-Anforderung (ohne PII);
     POST /api/raum-loeschen setzt bestaetigtAm serverseitig und prüft
     Mehr-Mandanten-Räume über pilotFreigabeJeMandant; SP.raumLoeschen,
     pilotRaumFreigabeErfragen, betreiber.js & selbststarts.jsx reichen
     pilotFreigabe durch.
   - L-02 (04.04): VertragsdatenKarte blendet/sendet vertragsbeginn bei
     !detail.vertragsbeginn (entwurf/testbetrieb/pausiert → aktiv).
   - L-03 (70, 72): GET /api/bestand projiziert pilotRichtlinie ausschließlich
     für berechtigte Leitung auf den eigenen Betrieb (Datenschutz zeigt
     PilotLoeschfreigabe; PUT /api/bestand verwirft Client-pilotRichtlinie);
     SicherungAusserHaus rendert die Exportfreigabe-Felder und GET /api/vollausgabe
     verlangt eine serverseitig vom Betreiber hinterlegte Exportfreigabe (W35-31).
   - L-04 (70, 72): wirksameRegeln koppelt Produktivwirkung an
     LOESCHWIRKUNG_FREIGEGEBEN; datenschutzLauf & betriebWiederherstellen
     reichen regelnFuer(aktiveRegeln) und regelfristMonate durch (ohne
     m.aufbewahrung umzuschreiben) und bilden vermerk.regeln* aus aktiveRegeln.
   - L-05 (70, 72): loeschlaufVorbereiten wendet gesperrteArten(aktiveRegeln, heute)
     konsistent auf vorschau()/raeumen() an (S-8-Parität zu datenschutz.jsx).

   Rein synthetische Testdaten; keine Produktionspfade oder Kundendaten.
   ========================================================================== */
// zeit-ok: Feste Stichtage und vi.useFakeTimers({ toFake: ["Date"] }) für deterministische Serveruhr.

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  antragPruefen,
  auswirkungsvorschau,
  aenderungAnwenden,
  registerAnkerErzeugen,
  registerLeer,
  wirksameRegeln,
} from "../server/lib/regelregister.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
} from "../server/lib/vertragsstatus.mjs";
import { vertragSchreiben } from "../server/lib/vertragsstatus-ablage.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";
import { LOESCHREGELN, gesperrteArten, regelnFuer, mandantMitRegelfristen, aufbewahrungNachRaeumen } from "../server/lib/loeschregeln.mjs";
import { vorschau as aufbewahrungVorschau } from "../server/lib/aufbewahrung.mjs";
import { loeschlaufVorbereiten } from "../server/lib/loeschlauf.mjs";
import { loeschVorschau } from "../server/lib/loeschvorschau.mjs";
import { loeschFrage, pilotRaumFreigabeErfragen } from "../src/lib/raumloeschfrage.js";
import * as SP from "../src/speicher.js";
import { Datenschutz } from "../src/ansichten/datenschutz.jsx";
import { SicherungAusserHaus } from "../src/ansichten/sicherungausserhaus.jsx";
import { VertragsdatenKarte } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

vi.setConfig({ testTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const PFEFFER = "pfeffer-w42-dsgvo-l01-l05-nur-synthetisch-0123456789";
const FESTE_ZEIT = "2027-01-15T10:30:00.000Z";
const HEUTE = "2027-01-15";

let wurzel, zustandVerz, laden, daten, konten, B, G, D, S, sitzungAnlegen, ablage;
let altDaten, altZustand, altAblage, altPfeffer, altTeilspeicherung, altBetreiber2fa;
let nr = 0;

function pilotProfilBauen(mandantId, {
  loeschId = `del-${mandantId}`,
  exportId = `exp-${mandantId}`,
  zweiterKanal = "telefon",
} = {}) {
  return {
    mandantId,
    hauptkontakt: { id: `hk-${mandantId}`, kanal: "email", adresseRef: `hk-ref-${mandantId}` },
    vertretung: { id: `vt-${mandantId}`, kanal: "telefon", adresseRef: `vt-ref-${mandantId}` },
    vertragsempfaenger: {
      id: `ve-${mandantId}`,
      kanal: "email",
      adresseRef: `ve-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      getrenntVonRechnungsempfaenger: true,
      benanntAm: "2026-12-31",
      benanntDurch: "betreiber-synth-1",
    },
    exportberechtigte: [{
      id: exportId,
      kanal: "email",
      adresseRef: `exp-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      benanntAm: "2026-12-31",
      benanntDurch: "betreiber-synth-1",
    }],
    loeschberechtigte: [{
      id: loeschId,
      kanal: "email",
      adresseRef: `del-ref-${mandantId}`,
      ausdruecklichBenannt: true,
      benanntAm: "2026-12-31",
      benanntDurch: "betreiber-synth-1",
    }],
    zweiterKontaktwegKanal: zweiterKanal,
    exportUebergabe: { modus: "centric_download" },
  };
}

function synthPerson(id, rolle, bereich = "e1", extra = {}) {
  return {
    id,
    vorname: "Synth",
    nachname: `Person-${id}`,
    rolle,
    bereich,
    status: "aktiv",
    geburtstag: "1985-04-12",
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: bereich === "ALLE" ? "e1" : bereich }],
    telefon: "000",
    email: `${id}@synth.invalid`,
    ...extra,
  };
}

function synthBetrieb(id, extra = {}) {
  return {
    id,
    name: `Synth-Betrieb ${id}`,
    branche: "pflege",
    bundesland: "BE",
    status: "aktiv",
    einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    zyklus: ["-"],
    anker: "2026-01-05",
    zyklusLaenge: 1,
    gruppen: [],
    versatzTageVon: {},
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [
      synthPerson("l1", "leitung", "ALLE"),
      synthPerson("p1", "planer", "ALLE"),
      synthPerson("m1", "mitarbeiter", "e1"),
      synthPerson("r1", "betriebsrat", "ALLE"),
    ],
    abweichungen: {},
    erfassung: {},
    einstempeln: {},
    abwesenheiten: [],
    wuensche: [],
    anfragen: [],
    nachrichten: [],
    notrufe: [],
    uebergaben: [],
    dienstbuch: [],
    aenderungen: [],
    freigaben: {},
    bestaetigungen: [],
    protokoll: [],
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    ...extra,
  };
}

async function rufen(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.142.${Math.floor(nr / 250) % 250}.${nr % 250}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(
    new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf ?? {}) }),
    }),
    {},
  );
  let body = {};
  try { body = await res.json(); } catch { /* leer */ }
  return { status: res.status, headers: res.headers, d: body };
}

async function betreiberToken() {
  const code = `W42B-TRB0-${String(++nr).padStart(4, "0")}`;
  const eigen = `op-w42-${nr}`;
  await konten.kontoSchreiben(laden(), ablage(code), {
    name: "Betreiber-Konsole",
    bestand: eigen,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
  });
  const anm = await rufen("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  expect(anm.status).toBe(200);
  return anm.d.token;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FESTE_ZEIT));

  altDaten = process.env.CENTRIC_DATEN;
  altZustand = process.env.CENTRIC_ZUSTAND;
  altAblage = process.env.CENTRIC_ABLAGE;
  altPfeffer = process.env.CENTRIC_PFEFFER;
  altTeilspeicherung = process.env.CENTRIC_TEILSPEICHERUNG;
  altBetreiber2fa = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-dsgvo-"));
  zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-w42-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  konten = await import("../server/lib/konten.mjs");
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  D = await import("../server/lib/datenschutzlauf.mjs");
  S = await import("../server/lib/sicherungen.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ ablageSchluessel: ablage } = await import("../server/lib/codes.mjs"));
});

afterAll(async () => {
  vi.useRealTimers();
  if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
  if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZustand;
  if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
  if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
  if (altTeilspeicherung === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = altTeilspeicherung;
  if (altBetreiber2fa === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT; else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = altBetreiber2fa;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustandVerz) await rm(zustandVerz, { recursive: true, force: true });
});

describe("W42 DSGVO Schutzschalter", () => {
  it("hält LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM und LOESCHUNG_DURCH_VERTRAGSENDE strikt geschlossen", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
  });
});

describe("W42 L-01 (04.04): Raumlöschung mit Pilot-Richtlinie, Server-bestaetigtAm & Mehr-Mandanten-Map", () => {
  it("meldet pilotRichtlinie in loeschVorschau, prüft alle Betriebe fail-closed und setzt bestaetigtAm serverseitig", async () => {
    const raum = "r-w42-multi-pilot";
    const mAlpha = synthBetrieb("m-alpha");
    const mBeta = synthBetrieb("m-beta");
    await B.bestandSchreiben(
      laden(),
      raum,
      G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten: [mAlpha, mBeta] })),
      { durch: "Pruefung" },
    );

    const vAlpha = vertragAnlegen({
      raum,
      mandantId: "m-alpha",
      heute: "2027-01-01",
      durch: "betreiber-synth-1",
      pilotRichtlinie: pilotProfilBauen("m-alpha", { loeschId: "del-alpha", zweiterKanal: "signal" }),
    });
    const vBeta = vertragAnlegen({
      raum,
      mandantId: "m-beta",
      heute: "2027-01-01",
      durch: "betreiber-synth-1",
      pilotRichtlinie: pilotProfilBauen("m-beta", { loeschId: "del-beta", zweiterKanal: "telefon" }),
    });
    expect(vAlpha.ok && vBeta.ok).toBe(true);
    await vertragSchreiben(laden(), vAlpha.vertrag, { zustandVerz, pfeffer: PFEFFER });
    await vertragSchreiben(laden(), vBeta.vertrag, { zustandVerz, pfeffer: PFEFFER });

    const direktVorschau = await loeschVorschau(laden(), raum);
    expect(direktVorschau.pilotRichtlinie).toEqual({
      erforderlich: true,
      mandanten: [
        {
          mandantId: "m-alpha",
          loeschberechtigte: [{ id: "del-alpha", kanal: "email" }],
          zweiterKontaktwegKanal: "signal",
        },
        {
          mandantId: "m-beta",
          loeschberechtigte: [{ id: "del-beta", kanal: "email" }],
          zweiterKontaktwegKanal: "telefon",
        },
      ],
    });
    expect(JSON.stringify(direktVorschau)).not.toContain("Person-l1");
    expect(loeschFrage(direktVorschau, "Doppelbetrieb")).toContain("Pilot-Richtlinie (#30)");
    expect(loeschFrage(direktVorschau, "Doppelbetrieb")).toContain("m-alpha, m-beta");

    const t = await betreiberToken();
    const vorRes = await rufen(`/api/raum-loeschen-vorschau?bestand=${raum}`, { token: t });
    expect(vorRes.status).toBe(200);
    expect(vorRes.d.pilotRichtlinie.erforderlich).toBe(true);

    // 1) Ohne pilotFreigabe → 403 NICHT_LOESCHBERECHTIGT
    const ohne = await rufen("/api/raum-loeschen", {
      methode: "POST",
      token: t,
      rumpf: { bestand: raum, bestaetigung: vorRes.d.bestaetigung, vorschau: vorRes.d.stand },
    });
    expect(ohne.status).toBe(403);
    expect(ohne.d.code).toBe("NICHT_LOESCHBERECHTIGT");
    expect(await laden().get(`kern:${raum}`, { type: "json" })).toBeTruthy();

    // 2) Freigabe nur für m-alpha, fehlt für m-beta → 403, Raum bleibt unversehrt
    const halb = await rufen("/api/raum-loeschen", {
      methode: "POST",
      token: t,
      rumpf: {
        bestand: raum,
        bestaetigung: vorRes.d.bestaetigung,
        vorschau: vorRes.d.stand,
        pilotFreigabeJeMandant: {
          "m-alpha": {
            mandantId: "m-alpha",
            berechtigtePersonId: "del-alpha",
            primaerKanal: "centric_in_app",
            bestaetigungsKanal: "signal",
            bestaetigungsRef: "sig-alpha-01",
            zweiterKontaktwegBestaetigt: true,
          },
        },
      },
    });
    expect(halb.status).toBe(403);
    expect(halb.d.code).toBe("NICHT_LOESCHBERECHTIGT");
    expect(await laden().get(`kern:${raum}`, { type: "json" })).toBeTruthy();

    // 3) Interaktive Abfrage über pilotRaumFreigabeErfragen (ohne Client-bestaetigtAm) + Ausführung
    const Antworten = [
      "del-alpha", "signal", "sig-alpha-01",
      "del-beta", "telefon", "tel-beta-02",
    ];
    let idx = 0;
    const erfragt = await pilotRaumFreigabeErfragen(vorRes.d, undefined, {
      eingabeFn: async () => Antworten[idx++] ?? null,
    });
    expect(erfragt.ok).toBe(true);
    expect(erfragt.zusatz).toHaveProperty("pilotFreigabeJeMandant");
    expect(erfragt.zusatz.pilotFreigabeJeMandant["m-alpha"]).not.toHaveProperty("bestaetigtAm");

    const ok = await rufen("/api/raum-loeschen", {
      methode: "POST",
      token: t,
      rumpf: {
        bestand: raum,
        bestaetigung: vorRes.d.bestaetigung,
        vorschau: vorRes.d.stand,
        ...erfragt.zusatz,
      },
    });
    expect(ok.status).toBe(200);
    expect(ok.d.ok).toBe(true);
    expect(ok.d.bestaetigtAm).toBe(FESTE_ZEIT);
    expect(await laden().get(`kern:${raum}`, { type: "json" })).toBeNull();
  });

  it("weist Klartext-Geheimnisse in SP.raumLoeschen und pilotRaumFreigabeErfragen fail-closed ab und verdrahtet betreiber.js / selbststarts.jsx", async () => {
    await expect(
      SP.raumLoeschen("r-w42-test", "r-w42-test", "stand-1", {
        pilotFreigabe: { berechtigtePersonId: "del-1", passwort: "x" },
      }),
    ).rejects.toMatchObject({ status: 422, code: "KLARTEXT_PASSWORT_VERBOTEN" });

    const abgewiesen = await pilotRaumFreigabeErfragen(
      { pilotRichtlinie: { erforderlich: true, mandanten: [{ mandantId: "m1", loeschberechtigte: [{ id: "del-1" }] }] } },
      { pilotFreigabe: { berechtigtePersonId: "del-1", token: "x" } },
    );
    expect(abgewiesen.ok).toBe(false);

    const betreiberSrc = await readFile(path.join(import.meta.dirname, "..", "src/app/aktionen/betreiber.js"), "utf8");
    const selbststartsSrc = await readFile(path.join(import.meta.dirname, "..", "src/ansichten/selbststarts.jsx"), "utf8");
    expect(betreiberSrc).toContain("pilotRaumFreigabeErfragen(v, opt");
    expect(betreiberSrc).toContain("SP.raumLoeschen(m.raum, v.bestaetigung, v.stand, pf.zusatz)");
    expect(selbststartsSrc).toContain("pilotRaumFreigabeErfragen(v, opt)");
    expect(selbststartsSrc).toContain("SP.raumLoeschen(s.raum, v.bestaetigung, v.stand, pf.zusatz)");
  });
});

describe("W42 L-02 (04.04): VertragsdatenKarte vertragsbeginn bei !detail.vertragsbeginn", () => {
  it("erlaubt entwurf → aktiv und pausiert (ohne bisherigen vertragsbeginn) → aktiv mit Vertragsbeginn-Feld", async () => {
    const vEntwurf = vertragAnlegen({
      raum: "r-w42-entwurf",
      mandantId: "m-entwurf",
      heute: "2027-01-01",
      durch: "betreiber-synth-1",
      startStatus: "entwurf",
    }).vertrag;
    expect(vEntwurf.status).toBe("entwurf");
    expect(vEntwurf.vertragsbeginn).toBeNull();

    // Ohne vertragsbeginn weist statusWechseln mit 422 ANGABEN ab
    const ohneBeginn = statusWechseln(vEntwurf, {
      nach: "aktiv",
      am: "2027-01-10",
      heute: "2027-01-10",
      durch: "betreiber-synth-1",
      vermerk: "Vertrag aus Entwurf aktiviert",
    });
    expect(ohneBeginn).toMatchObject({ ok: false, code: "ANGABEN" });

    // Mit vertragsbeginn gelingt entwurf → aktiv
    const mitBeginn = statusWechseln(vEntwurf, {
      nach: "aktiv",
      am: "2027-01-10",
      heute: "2027-01-10",
      durch: "betreiber-synth-1",
      vertragsbeginn: "2027-01-15",
      vermerk: "Vertrag aus Entwurf aktiviert",
    });
    expect(mitBeginn.ok).toBe(true);
    expect(mitBeginn.vertrag.status).toBe("aktiv");
    expect(mitBeginn.vertrag.vertragsbeginn).toBe("2027-01-15");

    // Ebenso testbetrieb → pausiert (noch ohne vertragsbeginn) → aktiv
    const vTest = vertragAnlegen({
      raum: "r-w42-pausiert",
      mandantId: "m-pausiert",
      heute: "2027-01-01",
      durch: "betreiber-synth-1",
    }).vertrag;
    const vPausiert = statusWechseln(vTest, {
      nach: "pausiert",
      am: "2027-01-05",
      heute: "2027-01-05",
      durch: "betreiber-synth-1",
      vermerk: "Testphase vorübergehend pausiert",
    }).vertrag;
    expect(vPausiert.vertragsbeginn).toBeNull();
    expect(statusWechseln(vPausiert, {
      nach: "aktiv",
      am: "2027-01-12",
      heute: "2027-01-12",
      durch: "betreiber-synth-1",
      vermerk: "Aktivierung nach Pause",
    })).toMatchObject({ ok: false, code: "ANGABEN" });
    expect(statusWechseln(vPausiert, {
      nach: "aktiv",
      am: "2027-01-12",
      heute: "2027-01-12",
      durch: "betreiber-synth-1",
      vertragsbeginn: "2027-01-15",
      vermerk: "Aktivierung nach Pause",
    }).ok).toBe(true);

    // UI-Quelltext- & SSR-Prüfung der VertragsdatenKarte
    const karteSrc = await readFile(path.join(import.meta.dirname, "..", "src/ansichten/lohnfreigabe-freigaben.jsx"), "utf8");
    expect(karteSrc.match(/wechsel\.nach === "aktiv" && !detail\.vertragsbeginn/g)).toHaveLength(2);
    expect(karteSrc).not.toContain('wechsel.nach === "aktiv" && detail.status === "testbetrieb"');

    const htmlEntwurf = renderToStaticMarkup(h(VertragsdatenKarte, {
      vorgabe: { vertraege: [{ raum: "r-w42-entwurf", mandantId: "m-entwurf", status: "entwurf" }], unlesbar: 0 },
      detailVorgabe: vEntwurf,
    }));
    expect(htmlEntwurf).toContain("Aktiv</option>");
  });
});

describe("W42 L-03 (70, 72): Pilot-Richtlinie in GET /api/bestand, Datenschutz & SicherungAusserHaus / Vollausgabe", () => {
  it("projiziert pilotRichtlinie nur für berechtigte Leitung auf den eigenen Mandanten und schützt PUT /api/bestand + Vollausgabe", async () => {
    const raum = "r-w42-bestand-pilot";
    const m1 = synthBetrieb("m-pilot-1");
    const m2 = synthBetrieb("m-pilot-2");
    await B.bestandSchreiben(
      laden(),
      raum,
      G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten: [m1, m2] })),
      { durch: "Pruefung" },
    );

    const vt1 = vertragAnlegen({
      raum,
      mandantId: "m-pilot-1",
      heute: "2027-01-02",
      durch: "betreiber-synth-1",
      pilotRichtlinie: pilotProfilBauen("m-pilot-1", {
        loeschId: "loesch-person-1",
        exportId: "export-person-1",
        zweiterKanal: "signal",
      }),
    });
    expect(vt1.ok).toBe(true);
    await vertragSchreiben(laden(), vt1.vertrag, { zustandVerz, pfeffer: PFEFFER });

    const tokLeitung = (await sitzungAnlegen({
      bestand: raum, name: "Leitung 1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-pilot-1", einheit: null,
    }, 2 * 3600 * 1000)).token;
    const tokPlaner = (await sitzungAnlegen({
      bestand: raum, name: "Planer 1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m-pilot-1", einheit: null,
    }, 2 * 3600 * 1000)).token;
    const tokMa = (await sitzungAnlegen({
      bestand: raum, name: "MA 1", rolle: "mitarbeiter", person: "m1", betrieb: 0, mandantId: "m-pilot-1", einheit: "e1",
    }, 2 * 3600 * 1000)).token;
    const tokBr = (await sitzungAnlegen({
      bestand: raum, name: "BR 1", rolle: "betriebsrat", person: "r1", betrieb: 0, mandantId: "m-pilot-1", einheit: null,
    }, 2 * 3600 * 1000)).token;
    const tokDemoLeitung = (await sitzungAnlegen({
      bestand: raum, name: "Demo-Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-pilot-1", einheit: null, demo: true,
    }, 2 * 3600 * 1000)).token;
    const tokSupportLeitung = (await sitzungAnlegen({
      bestand: raum, name: "Support-Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-pilot-1", einheit: null, support: true,
    }, 2 * 3600 * 1000)).token;

    // 1) Berechtigte Leitung sieht pilotRichtlinie auf m-pilot-1, nicht auf m-pilot-2
    const getLt = await rufen("/api/bestand", { token: tokLeitung });
    expect(getLt.status).toBe(200);
    const m1Lt = getLt.d.bestand.mandanten.find((x) => x.id === "m-pilot-1");
    const m2Lt = getLt.d.bestand.mandanten.find((x) => x.id === "m-pilot-2");
    expect(m1Lt.pilotRichtlinie).toMatchObject({
      mandantId: "m-pilot-1",
      zweiterKontaktwegKanal: "signal",
      loeschberechtigte: [expect.objectContaining({ id: "loesch-person-1" })],
      exportberechtigte: [expect.objectContaining({ id: "export-person-1" })],
    });
    expect(m2Lt).toBeUndefined();

    // 2) Nicht-Leitung, Demo-Leitung und Support-Leitung erhalten keine pilotRichtlinie
    for (const [label, tok] of [
      ["planer", tokPlaner],
      ["mitarbeiter", tokMa],
      ["betriebsrat", tokBr],
      ["demo-leitung", tokDemoLeitung],
      ["support-leitung", tokSupportLeitung],
    ]) {
      const r = await rufen("/api/bestand", { token: tok });
      expect(r.status, label).toBe(200);
      const eigen = (r.d.bestand.mandanten || []).find((x) => x && x.id === "m-pilot-1");
      expect(eigen && eigen.pilotRichtlinie, label).toBeUndefined();
    }

    // 3) PUT /api/bestand persistiert mitgeschicktes pilotRichtlinie niemals in kern:<raum>
    const manipBestand = structuredClone(getLt.d.bestand);
    manipBestand.mandanten[0].pilotRichtlinie = { manipuliert: true };
    manipBestand.mandanten[0].tagesnotizen = { "2027-01-15": "Synthetische Notiz" };
    const putRes = await rufen("/api/bestand", {
      methode: "PUT",
      token: tokLeitung,
      rumpf: { bestand: manipBestand, etag: getLt.d.etag, durch: "Leitung 1" },
    });
    expect(putRes.status).toBe(200);
    const gespeichertKern = await B.bestandLesenStreng(laden(), raum);
    expect(gespeichertKern.bestand.mandanten[0].pilotRichtlinie).toBeUndefined();

    // 4) Datenschutz & SicherungAusserHaus rendern mit dem projizierten Mandanten die Freigabemasken
    const sitzLt = {
      rolle: "kunde",
      zugangRolle: "leitung",
      mandant: m1Lt,
      person: m1Lt.personen.find((p) => p.id === "l1"),
      demo: false,
    };
    const aktStub = new Proxy({}, { get: () => () => undefined });
    const htmlDs = renderToStaticMarkup(h(Datenschutz, { sitz: sitzLt, akt: aktStub }));
    expect(htmlDs).toContain("data-pilot-loeschfreigabe=");
    expect(htmlDs).toContain("loesch-person-1");

    const htmlSk = renderToStaticMarkup(h(SicherungAusserHaus, { sitz: sitzLt, melde: () => {}, demo: false }));
    expect(htmlSk).toContain("data-pilot-vollausgabe-freigabe=");
    expect(htmlSk).toContain("export-person-1");
    expect(htmlSk).toContain("Betreiber-Abwicklungsreferenz");
    expect(htmlSk).toContain("Nachweiskennung des zweiten Kontaktwegs");
    expect(htmlSk).toContain("Solange diese Angaben unvollständig sind, bleibt „Vollausgabe herunterladen“ deaktiviert.");

    // 5) GET /api/vollausgabe ohne serverseitige Betreiberfreigabe → 403 (auch mit Client-Parametern, keine Selbstfreigabe).
    const vaOhne = await rufen("/api/vollausgabe", { token: tokLeitung });
    expect(vaOhne.status).toBe(403);
    expect(vaOhne.d.code).toBe("BETREIBER_FREIGABE_FEHLT");

    const qs = new URLSearchParams({
      betreiberAbwicklung: "true",
      betreiberRef: "export-ticket-2027-01",
      berechtigtePersonId: "export-person-1",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: "signal",
      bestaetigungsRef: "sig-export-01",
      zweiterKontaktwegBestaetigt: "true",
    }).toString();
    const vaSelbst = await rufen(`/api/vollausgabe?${qs}`, { token: tokLeitung });
    expect(vaSelbst.status).toBe(403);
    expect(vaSelbst.d.code).toBe("BETREIBER_FREIGABE_FEHLT");

    // Erst mit serverseitig vom Betreiber gespeicherter Freigabe und echtem bestaetigtAm → 200.
    const { bestaetigtAm: echtBestaetigtAm } = await vollausgabeFreigabeEinrichten(laden(), {
      raum,
      mandantId: "m-pilot-1",
      berechtigtePersonId: "export-person-1",
      betreiberRef: "export-ticket-2027-01",
      bestaetigungsRef: "sig-export-01",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: "signal",
      mitBestaetigtAm: false,
      nurFreigabe: true,
    });
    const vaMit = await rufen(`/api/vollausgabe?${qs}`, { token: tokLeitung });
    expect(vaMit.status).toBe(200);
    expect(vaMit.d.centric).toBe("vollausgabe");
    expect(vaMit.d.mandantId).toBe("m-pilot-1");
    expect(vaMit.d.bestand.mandanten.map((x) => x.id)).toEqual(["m-pilot-1"]);
    // Abweichendes Client-bestaetigtAm wird fail-closed abgewiesen (keine stille Synthese).
    const vaAbw = await rufen(`/api/vollausgabe?${qs}&bestaetigtAm=${encodeURIComponent("2020-01-01T00:00:00.000Z")}`, { token: tokLeitung });
    expect(vaAbw.status).toBe(403);
    expect(vaAbw.d.code).toBe("BETREIBER_FREIGABE_ABWEICHUNG");
    expect((await rufen(`/api/vollausgabe?${qs}&bestaetigtAm=${encodeURIComponent(echtBestaetigtAm)}`, { token: tokLeitung })).status).toBe(200);
  });
});

describe("W42 L-04 (70, 72): wirksameRegeln-Gate, regelnFuer & regelfristMonate in datenschutzLauf und betriebWiederherstellen", () => {
  const RECHT = {
    quelle: "Datenschutzstelle Betreiber",
    fundstelle: "Prüfvermerk 2026-12 Nr. 12",
    fassung: "1",
    geprueftAm: "2026-12-01",
  };
  const BESCHLUSS_TAG = "2026-12-02";
  const BESCHLUSS_TAG_2 = "2026-12-03";
  const GUELTIG_AB = "2027-01-10";

  function baueVerankertesRegister() {
    const a1 = antragPruefen(
      {
        name: "uebergaben",
        status: "bestaetigt",
        monate: null,
        begruendung: "Rechtsprüfung für Übergaben abgeschlossen und bestätigt.",
        rechtsgrundlage: RECHT,
        gueltigAb: GUELTIG_AB,
      },
      { register: registerLeer(), regeln: LOESCHREGELN, heute: BESCHLUSS_TAG },
    );
    expect(a1.ok).toBe(true);
    const v1 = auswirkungsvorschau([], a1.antrag, { regeln: LOESCHREGELN, heute: BESCHLUSS_TAG });
    const r1 = aenderungAnwenden(registerLeer(), a1.antrag, v1, {
      regeln: LOESCHREGELN,
      heute: BESCHLUSS_TAG,
      durch: "betreiber-w42",
    });
    expect(r1.ok).toBe(true);

    const a2 = antragPruefen(
      {
        name: "stammdaten",
        status: "bestaetigt",
        monate: 24,
        begruendung: "Mindestaufbewahrung für Stammdaten auf 24 Monate angehoben.",
        rechtsgrundlage: RECHT,
        gueltigAb: GUELTIG_AB,
      },
      { register: r1.register, regeln: LOESCHREGELN, heute: BESCHLUSS_TAG_2 },
    );
    expect(a2.ok).toBe(true);
    const v2 = auswirkungsvorschau([], a2.antrag, { regeln: LOESCHREGELN, heute: BESCHLUSS_TAG_2 });
    const r2 = aenderungAnwenden(r1.register, a2.antrag, v2, {
      regeln: LOESCHREGELN,
      heute: BESCHLUSS_TAG_2,
      durch: "betreiber-w42",
    });
    expect(r2.ok).toBe(true);

    const anker1 = registerAnkerErzeugen(r1.register, { pfeffer: PFEFFER });
    const anker2 = registerAnkerErzeugen(r2.register, { alt: anker1, pfeffer: PFEFFER });
    return { register: r2.register, anker: anker2 };
  }

  it("blockiert wirksameRegeln bei loeschwirkungFreigegeben=false und reicht bei Freigabe alle 15/15 Regeln durch", async () => {
    const { register, anker } = baueVerankertesRegister();

    // Ohne Freigabe der Löschwirkung bleibt wirksameRegeln strikt die Originaltafel
    expect(
      wirksameRegeln(LOESCHREGELN, register, HEUTE, {
        wirksam: true,
        loeschwirkungFreigegeben: false,
        anker,
        pfeffer: PFEFFER,
      }),
    ).toBe(LOESCHREGELN);

    const aktiv = wirksameRegeln(LOESCHREGELN, register, HEUTE, {
      wirksam: true,
      loeschwirkungFreigegeben: true,
      anker,
      pfeffer: PFEFFER,
    });
    expect(aktiv).not.toBe(LOESCHREGELN);
    expect(aktiv.stammdaten.regelfristMonate).toBe(24);
    expect(regelnFuer(aktiv).uebergaben.pruefstatus).toBe("geprueft");

    // Reine Helfer: mandantMitRegelfristen hebt nur für die Rechnung an, aufbewahrungNachRaeumen bewahrt Betriebseinstellung
    const mRoh = synthBetrieb("m-frist", { aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 } });
    const mRechnung = mandantMitRegelfristen(mRoh, aktiv);
    expect(mRechnung.aufbewahrung.stammdatenMonate).toBe(24);
    const mNachher = aufbewahrungNachRaeumen({ ...mRechnung, aufbewahrung: { ...mRechnung.aufbewahrung, zuletztGeraeumt: HEUTE } }, mRoh);
    expect(mNachher.aufbewahrung.stammdatenMonate).toBe(6);
    expect(mNachher.aufbewahrung.zuletztGeraeumt).toBe(HEUTE);

    // 1) datenschutzLauf mit registerWirksam=true, aber loeschwirkungFreigegeben=false → Tafel gilt weiter
    const raumGesperrt = "r-w42-l04-gesperrt";
    const betriebVorlage = () => synthBetrieb("m-l04", {
      personen: [
        synthPerson("l1", "leitung", "ALLE"),
        synthPerson("aus-12m", "mitarbeiter", "e1", { status: "ausgeschieden", austritt: "2026-01-01" }),
      ],
      uebergaben: [{ id: "u-alt", datum: "2023-05-01", text: "Alte Übergabe" }],
      aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
    });
    await B.bestandSchreiben(
      laden(),
      raumGesperrt,
      G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten: [betriebVorlage()] })),
      { durch: "Pruefung" },
    );
    const vermerkGesperrt = await D.datenschutzLauf(laden(), {
      jetzt: new Date(FESTE_ZEIT),
      spur: false,
      modus: "an",
      register,
      anker,
      registerWirksam: true,
      loeschwirkungFreigegeben: false,
      pfeffer: PFEFFER,
    });
    expect(vermerkGesperrt.regelnVorlaeufig).toContain("uebergaben");
    const mGesperrt = (await B.bestandLesenStreng(laden(), raumGesperrt)).bestand.mandanten[0];
    expect(mGesperrt.uebergaben).toHaveLength(1);
    expect(mGesperrt.personen.find((p) => p.id === "aus-12m").anonym).toBe(true);

    // 2) datenschutzLauf mit registerWirksam=true UND loeschwirkungFreigegeben=true (isolierter Raum)
    const isolationWurzel = await mkdtemp(path.join(tmpdir(), "centric-w42-l04-aktiv-"));
    const altEnvDaten = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = isolationWurzel;
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const isoStore = getStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(
        isoStore,
        "r-w42-l04-aktiv",
        G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 1, mandanten: [betriebVorlage()] })),
        { durch: "Pruefung" },
      );
      const vermerkAktiv = await D.datenschutzLauf(isoStore, {
        jetzt: new Date(FESTE_ZEIT),
        spur: false,
        modus: "an",
        register,
        anker,
        registerWirksam: true,
        loeschwirkungFreigegeben: true,
        pfeffer: PFEFFER,
      });
      expect(vermerkAktiv.regelnVorlaeufig).not.toContain("uebergaben");
      expect(vermerkAktiv.regelnStand.find((r) => r.name === "uebergaben").status).toBe("bestaetigt");
      expect(vermerkAktiv.regelRegister.find((r) => r.name === "uebergaben").status).toBe("bestaetigt");

      const mAktiv = (await B.bestandLesenStreng(isoStore, "r-w42-l04-aktiv")).bestand.mandanten[0];
      expect(mAktiv.uebergaben).toHaveLength(0);
      // Stammdaten-Untergrenze 24 Monate aus dem Register schützt die vor 12 Monaten ausgeschiedene Person!
      expect(mAktiv.personen.find((p) => p.id === "aus-12m").anonym).not.toBe(true);
      // Betriebseinstellung bleibt unverändert bei 6 Monaten!
      expect(mAktiv.aufbewahrung.stammdatenMonate).toBe(6);
    } finally {
      process.env.CENTRIC_DATEN = altEnvDaten;
      await rm(isolationWurzel, { recursive: true, force: true });
    }

    // 3) betriebWiederherstellen reicht regelnFuer & regelfristMonate ebenfalls durch
    const jetztBestand = G.personenAngleichen(G.uebergabenAngleichen({ version: 9, stand: 2, mandanten: [betriebVorlage()] }));
    const sichPaket = S.betriebsSicherung(jetztBestand, { betrieb: jetztBestand.mandanten[0] }, { stand: "s1", jetzt: new Date(FESTE_ZEIT) });
    const sitzungLt = { rolle: "leitung", person: "l1", mandantId: "m-l04", betrieb: 0 };
    const wieder = S.betriebWiederherstellen(jetztBestand, sichPaket, sitzungLt, {
      marke: "2027-01-15T10-00-00",
      heute: new Date(FESTE_ZEIT),
      datenschutz: "an",
      register,
      anker,
      pfeffer: PFEFFER,
      registerWirksam: true,
      loeschwirkungFreigegeben: true,
    });
    expect(wieder.verweigert).toBeUndefined();
    const mWieder = wieder.bestand.mandanten[0];
    expect(mWieder.uebergaben).toHaveLength(0);
    expect(mWieder.personen.find((p) => p.id === "aus-12m").anonym).not.toBe(true);
    expect(mWieder.aufbewahrung.stammdatenMonate).toBe(6);
  });
});

describe("W42 L-05 (70, 72): loeschlaufVorbereiten S-8-Parität für vorläufige Regeln (planerRueckgaengig)", () => {
  it("hält planerRueckgaengig in Vorschau und Ausführung (regulär & teilweise) zurück wie datenschutz.jsx", () => {
    const m = synthBetrieb("m-s8", {
      abweichungen: { "m1|2023-05-01": "F", "m1|2027-01-10": "F" },
      planerRueckgaengig: [{ id: `pu-${"c".repeat(32)}`, ym: "2026-06", daten: {} }],
    });
    const sicht = { version: 9, stand: 1, mandanten: [m] };
    const clientVorschau = aufbewahrungVorschau(m, HEUTE, { gesperrt: gesperrteArten(LOESCHREGELN, HEUTE) });
    expect(clientVorschau.planerRueckgaengig).toBe(0);
    expect(clientVorschau.planSumme).toBe(1);

    // 1) Regulärer Pfad
    const vor = loeschlaufVorbereiten(sicht, "m-s8", HEUTE, { vorschau: true });
    expect(vor.vorschau).toBe(true);
    expect(vor.zahlen.planerRueckgaengig).toBe(0);
    expect(vor.zahlen.planSumme).toBe(clientVorschau.planSumme);
    expect(vor.bericht).not.toContain("Rückgängig-Datensatz");

    const ausf = loeschlaufVorbereiten(sicht, "m-s8", HEUTE, { bestaetigt: vor.kennung });
    expect(ausf.virtuell).toBeTruthy();
    const mNach = ausf.virtuell.mandanten[0];
    expect(mNach.abweichungen["m1|2023-05-01"]).toBeUndefined();
    expect(mNach.abweichungen["m1|2027-01-10"]).toBe("F");
    expect(mNach.planerRueckgaengig).toHaveLength(1);

    // 2) Teilausführungs-Pfad (mit Kategorienwahl)
    const vorTeil = loeschlaufVorbereiten(sicht, "m-s8", HEUTE, { vorschau: true, kategorien: ["plan"] }, {}, { teilweise: true });
    expect(vorTeil.vorschau).toBe(true);
    expect(vorTeil.zahlen.planerRueckgaengig).toBe(0);
    const ausfTeil = loeschlaufVorbereiten(sicht, "m-s8", HEUTE, { bestaetigt: vorTeil.kennung, kategorien: ["plan"] }, {}, { teilweise: true });
    expect(ausfTeil.virtuell.mandanten[0].planerRueckgaengig).toHaveLength(1);
    expect(ausfTeil.sperrmenge).toEqual(["grund", "stamm"]);

    // 3) Ist ausschließlich planerRueckgaengig abgelaufen, meldet loeschlaufVorbereiten ehrlich nichts: true
    const mNurRueck = synthBetrieb("m-s8-nur", {
      planerRueckgaengig: [{ id: `pu-${"d".repeat(32)}`, ym: "2026-06", daten: {} }],
    });
    const nurRueckVor = loeschlaufVorbereiten({ version: 9, stand: 1, mandanten: [mNurRueck] }, "m-s8-nur", HEUTE, { vorschau: true });
    expect(nurRueckVor.nichts).toBe(true);
    expect(nurRueckVor.zahlen.planerRueckgaengig).toBe(0);
  });
});
