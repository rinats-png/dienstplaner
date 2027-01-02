/* ==========================================================================
   EGM Target-A Härtung — gezielte Regressionsprüfungen:
     1. Externer Hash-Anker (`{ mitAnker: true }`) auf allen Live-Vertragsrouten
        in `server/funktionen/daten.mjs` (/api/vertraege, /api/vertrag-aendern,
        /api/vertragsunterlagen, /api/selbstbuchung) inkl. Rollback-, Lösch- und
        Rückwärtskompatibilitätsprüfung ohne CENTRIC_ZUSTAND.
     2. Fail-Closed bei fehlendem/leerem CENTRIC_PFEFFER, sobald der Ankerpfad
        über process.env.CENTRIC_ZUSTAND aufgelöst wird (kein stiller Fallback
        auf ""; vertraegeAuflisten leakt keine ungeprüften Verträge).
     3. `vertragsannahme.mjs:kuendigen()` prüft `vertragPruefen(vertrag)` analog
        `kuendigungZuruecknehmen()` (beschädigte/manipulierte Verträge -> 503).
     4. `server/lib/preise.mjs`:
        - Dynamische aktive Preisversion (`aktivePreisversionId()`) in
          `versionWechseln`, `preisfelderNeu`, `buchungPreisversionPruefen`,
          `tarifwechselAngabenFehler`, `tarifWechseln`, `tarifPutPruefen`.
        - `preisCacheAktualisieren` akzeptiert `aktivVersionId` strikt nur bei
          `status === "aktiv"` (niemals `abgeloest` oder historische Code-Version).
        - `passenderTarif` nutzt `t.wachstumsschutzMaxMitarbeiter` statt hartem 550.
        - `rabattKandidaten` unterdrückt `sonderrabattProzent` nicht bei
          `rabattProzent === 0` (höchster Rabatt gewinnt, nicht kumuliert).
   Rein synthetische Testdaten, Wegwerfablage.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-egm-ziel-a-nur-zum-pruefen-0123456789";
const VERMERK = "Aktivierung fuer Testraum dokumentiert.";
const FREI = {
  fassung: "EGM-1",
  dokumente: [{ id: "agb", sha256: "a".repeat(64) }, { id: "avv", sha256: "b".repeat(64) }],
};

let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, K, ZF, BZ, VS, VA, VM, SB, P, EINW, RR;
let nr = 0;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-egm-a-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-egm-a-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  VS = await import("../server/lib/vertragsstatus.mjs");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  VM = await import("../server/lib/vertragsannahme.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  P = await import("../server/lib/preise.mjs");
  EINW = await import("../server/lib/einwilligung.mjs");
  RR = await import("../server/lib/regelregister.mjs");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(async () => {
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_PFEFFER = PFEFFER;
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  VM.unterlagenFuerPruefungen(null);
  SB.selbstbuchungFuerPruefungen(false);
  P.preisCacheInvalidieren();
  vi.setSystemTime(new Date(JETZT));
  for (const praefix of ["vertrag", "selbstbuchung:"]) {
    for (const b of (await laden().list({ prefix: praefix })).blobs) await laden().delete(b.key);
  }
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
});

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.220.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...d };
};

const betreiber = async (raum) => {
  nr += 1;
  const schluessel = `pruef-egm-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({
    bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  return { t, code };
};

const leitung = async (raum) => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "egm-mandant-01",
    einheit: null, konto: `pruef-egm-leitung-${nr}`, zweifaktor: true,
  }, 3600_000)).token;
};

const raumAnlegen = async (raum) => {
  const m = A.leererMandant("EGM Betrieb (synthetisch)", "pflege");
  Object.assign(m, {
    id: "egm-mandant-01", status: "aktiv", tarif: "basis", preisversion: P.AKTUELLE_PREISVERSION, preisversionZustimmungen: [], pakete: [],
    personen: [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }],
  });
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
};

describe("EGM Ziel A — 1. Live-Hash-Anker auf allen Vertragsrouten (daten.mjs)", () => {
  it("Erstschreibung legt Anker (0600, ohne Klartext) an; Rollback, gelöschter Anker und gelöschter Vertrag führen fail-closed zu 503", async () => {
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    VM.unterlagenFuerPruefungen(FREI);
    SB.selbstbuchungFuerPruefungen(true);

    const raum = "egm-anker-r";
    await raumAnlegen(raum);
    const b = await betreiber(raum);
    const l = await leitung(raum);
    const ankerPfad = path.join(zustand, VA.VERTRAG_ANKER_DATEI);

    expect(await readdir(zustand)).not.toContain(VA.VERTRAG_ANKER_DATEI);

    // 1. Erstschreibung über POST /api/vertrag-aendern legt Anker sofort an
    const r1 = await anfrage("/api/vertrag-aendern", {
      token: b.t,
      rumpf: { aktion: "anlegen", raum, mandantId: "egm-mandant-01", zweifaktor: b.code() },
    });
    expect(r1.status, r1.roh).toBe(200);
    expect(await readdir(zustand)).toContain(VA.VERTRAG_ANKER_DATEI);
    const ankerRoh = await readFile(ankerPfad, "utf8");
    expect(ankerRoh).not.toContain(raum);
    expect(ankerRoh).not.toContain("egm-mandant-01");
    if (process.platform !== "win32") {
      expect((await stat(ankerPfad)).mode & 0o777).toBe(0o600);
    }
    const v1 = await laden().get(VA.vertragSchluessel(raum, "egm-mandant-01"), { type: "json" });
    const a1 = await VA.vertragAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    const k = VA.vertragAnkerKennung(raum, "egm-mandant-01", PFEFFER);
    expect(a1.vertraege[k].anzahl).toBe(1);

    // 2. Übergang auf aktiv schreibt Anker monoton fort
    const r2 = await anfrage("/api/vertrag-aendern", {
      token: b.t,
      rumpf: { aktion: "wechseln", raum, mandantId: "egm-mandant-01", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK, zweifaktor: b.code() },
    });
    expect(r2.status, r2.roh).toBe(200);
    const a2 = await VA.vertragAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(a2.id).toBe(a1.id);
    expect(a2.vertraege[k].anzahl).toBe(2);

    // Reguläre Lesewege auf allen 4 Routen -> 200
    expect((await anfrage(`/api/vertraege`, { methode: "GET", token: b.t })).vertraege).toHaveLength(1);
    expect((await anfrage(`/api/vertraege?raum=${raum}&mandantId=egm-mandant-01`, { methode: "GET", token: b.t })).status).toBe(200);
    expect((await anfrage("/api/vertragsunterlagen", { methode: "GET", token: l })).status).toBe(200);
    expect((await anfrage("/api/selbstbuchung", { methode: "GET", token: l })).status).toBe(200);

    // 3. Rollback im Store (v1 statt v2) -> fail-closed 503 auf allen Routen, Liste zählt unlesbar: 1
    await laden().setJSON(VA.vertragSchluessel(raum, "egm-mandant-01"), v1);
    const rbListe = await anfrage("/api/vertraege", { methode: "GET", token: b.t });
    expect(rbListe.vertraege).toEqual([]);
    expect(rbListe.unlesbar).toBe(1);
    expect((await anfrage(`/api/vertraege?raum=${raum}&mandantId=egm-mandant-01`, { methode: "GET", token: b.t })).status).toBe(503);
    expect((await anfrage("/api/vertrag-aendern", {
      token: b.t,
      rumpf: { aktion: "wechseln", raum, mandantId: "egm-mandant-01", nach: "aktiv", am: "2026-12-06", vertragsbeginn: "2026-12-06", vermerk: VERMERK, zweifaktor: b.code() },
    })).status).toBe(503);
    expect((await anfrage("/api/vertragsunterlagen", { methode: "GET", token: l })).status).toBe(503);
    expect((await anfrage("/api/vertragsunterlagen", { token: l, rumpf: { aktion: "kuendigen", vertretungsberechtigt: true } })).status).toBe(503);
    expect((await anfrage("/api/selbstbuchung", { methode: "GET", token: l })).status).toBe(503);

    // 4. Gelöschte Ankerdatei bei vorhandenem Vertrag -> fail-closed 503 (kein stilles Neuverankern)
    await laden().setJSON(VA.vertragSchluessel(raum, "egm-mandant-01"), r2.vertrag);
    await rm(ankerPfad, { force: true });
    expect((await anfrage(`/api/vertraege?raum=${raum}&mandantId=egm-mandant-01`, { methode: "GET", token: b.t })).status).toBe(503);
    expect((await anfrage("/api/vertraege", { methode: "GET", token: b.t })).unlesbar).toBe(1);
    expect((await anfrage("/api/vertragsunterlagen", { methode: "GET", token: l })).status).toBe(503);
    expect((await anfrage("/api/selbstbuchung", { methode: "GET", token: l })).status).toBe(503);
    expect(await readdir(zustand)).not.toContain(VA.VERTRAG_ANKER_DATEI);

    // 5. Gelöschter Vertrag bei vorhandenem Anker -> fail-closed 503
    await VA.vertragAnkerSchreiben(r2.vertrag, { zustandVerz: zustand, pfeffer: PFEFFER });
    await laden().delete(VA.vertragSchluessel(raum, "egm-mandant-01"));
    expect((await anfrage(`/api/vertraege?raum=${raum}&mandantId=egm-mandant-01`, { methode: "GET", token: b.t })).status).toBe(503);
    expect((await anfrage("/api/vertragsunterlagen", { methode: "GET", token: l })).status).toBe(503);
    expect((await anfrage("/api/selbstbuchung", { methode: "GET", token: l })).status).toBe(503);
  });

  it("ohne CENTRIC_ZUSTAND strikt rückwärtskompatibel (keine Ankerdatei erzeugt, verankert: false)", async () => {
    const v = VS.vertragAnlegen({ raum: "egm-ohne-z", mandantId: "egm-mandant-01", heute: "2026-12-06", durch: "betreiber-1" }).vertrag;
    delete process.env.CENTRIC_ZUSTAND;
    try {
      await VA.vertragSchreiben(laden(), v, { mitAnker: true });
      const res = await VA.vertragLesen(laden(), "egm-ohne-z", "egm-mandant-01", { mitAnker: true });
      expect(res).toMatchObject({ ok: true, verankert: false });
      expect((await VA.vertraegeAuflisten(laden(), { mitAnker: true })).vertraege).toHaveLength(1);
      expect(await readdir(zustand)).not.toContain(VA.VERTRAG_ANKER_DATEI);
    } finally {
      process.env.CENTRIC_ZUSTAND = zustand;
    }
  });
});

describe("EGM Ziel A — 2. Fail-Closed bei fehlendem/leerem CENTRIC_PFEFFER mit CENTRIC_ZUSTAND", () => {
  it("verweigert Schreiben, Lesen und Auflisten ohne stillen Leer-Pfeffer-Fallback; explizites opt.pfeffer funktioniert weiterhin", async () => {
    const v = VS.vertragAnlegen({ raum: "egm-pf-r", mandantId: "egm-mandant-01", heute: "2026-12-06", durch: "betreiber-1" }).vertrag;
    await VA.vertragSchreiben(laden(), v, { mitAnker: true, pfeffer: PFEFFER });

    for (const leer of [undefined, "", "   "]) {
      if (leer === undefined) delete process.env.CENTRIC_PFEFFER;
      else process.env.CENTRIC_PFEFFER = leer;
      try {
        await expect(VA.vertragAnkerPfad({ mitAnker: true })).rejects.toThrow(VA.VertragAnkerFehler);
        await expect(VA.vertragSchreiben(laden(), v, { mitAnker: true })).rejects.toThrow(VA.VertragAnkerFehler);
        const lesenVorhanden = await VA.vertragLesen(laden(), "egm-pf-r", "egm-mandant-01", { mitAnker: true });
        expect(lesenVorhanden.ok).toBe(false);
        expect(lesenVorhanden.grund).toMatch(/CENTRIC_PFEFFER/);
        const lesenLeer = await VA.vertragLesen(laden(), "egm-pf-leer", "egm-mandant-01", { mitAnker: true });
        expect(lesenLeer.ok).toBe(false);
        expect(lesenLeer.grund).toMatch(/CENTRIC_PFEFFER/);
        const liste = await VA.vertraegeAuflisten(laden(), { mitAnker: true });
        expect(liste.vertraege).toEqual([]);
        expect(liste.unlesbar).toBe(1);

        // Schreiben eines neuen Vertrags darf nichts in den Store legen
        const vNeu = VS.vertragAnlegen({ raum: "egm-pf-neu", mandantId: "m2", heute: "2026-12-06", durch: "betreiber-1" }).vertrag;
        await expect(VA.vertragSchreiben(laden(), vNeu, { mitAnker: true })).rejects.toThrow(VA.VertragAnkerFehler);
        expect(await laden().get(VA.vertragSchluessel("egm-pf-neu", "m2"), { type: "json" })).toBeNull();

        // Explizites Test-opt.pfeffer bleibt nutzbar
        const mitOpt = await VA.vertragLesen(laden(), "egm-pf-r", "egm-mandant-01", { mitAnker: true, pfeffer: PFEFFER });
        expect(mitOpt).toMatchObject({ ok: true, verankert: true });
      } finally {
        process.env.CENTRIC_PFEFFER = PFEFFER;
      }
    }
  });
});

describe("EGM Ziel A — 3. vertragsannahme.kuendigen prüft vertragPruefen(vertrag)", () => {
  it("lehnt beschädigte, manipulierte oder unvollständige Verträge fail-closed mit 503 VERTRAG_UNGUELTIG ab", () => {
    let v = VS.vertragAnlegen({ raum: "egm-k-r", mandantId: "egm-mandant-01", heute: "2026-11-01", durch: "betreiber-1" }).vertrag;
    const basisOpt = { person: "l1", am: JETZT, heute: "2026-12-06", jahresAb: null, vertretungsberechtigt: true };

    // Gültiger testbetrieb -> KEIN_LAUFENDER_VERTRAG (409)
    expect(VM.kuendigen([], { ...basisOpt, vertrag: v })).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG", status: 409 });
    expect(VM.kuendigen([], { ...basisOpt, vertrag: null })).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG", status: 409 });

    v = VS.statusWechseln(v, { nach: "aktiv", am: "2026-11-01", heute: "2026-12-06", durch: "betreiber-1", vertragsbeginn: "2026-11-01" }).vertrag;
    const kaputtVarianten = [
      { ...v, status: "gekuendigt" },
      { ...v, status: "aktiv", extraFeld: "fremd" },
      { ...v, historie: [{ ...v.historie[0], am: "2020-01-01" }, v.historie[1]] },
      { status: "aktiv", vertragsbeginn: "2026-11-01", historie: [] },
    ];
    for (const kaputt of kaputtVarianten) {
      expect(VM.kuendigen([], { ...basisOpt, vertrag: kaputt })).toMatchObject({ ok: false, code: "VERTRAG_UNGUELTIG", status: 503 });
    }
    expect(VM.kuendigen([], { ...basisOpt, vertrag: v }).ok).toBe(true);
  });
});

describe("EGM Ziel A — 4. preise.mjs: dynamische aktive Preisversion, status === \"aktiv\", passenderTarif, rabattKandidaten", () => {
  const baueDynVersion = (anpassen = () => {}) => {
    const d = JSON.parse(JSON.stringify(P.preisversion(P.PREISVERSION_2027)));
    d.tarife.push({
      id: "studio", name: "Studio", grund: 149, grundCent: 14900,
      maxMitarbeiter: 80, wachstumsschutzToleranzProzent: 10, wachstumsschutzMaxMitarbeiter: 88,
      planerInklusive: 3, standorteInklusive: 1, kostenloseBetriebsleiter: 1,
      paketeInklusive: 0, standortuebergreifend: true,
      testTage: 30, wachstumsschutzTage: 69, selbsteinrichtungKostenlos: true,
      oeffentlich: true, buchbarInStandard: true,
    });
    d.pakete.pflege = 55;
    anpassen(d);
    return d;
  };

  it("alle 6 Vertrags-/Tarifwechselwege nutzen aktivePreisversionId() unter Erhalt des Bestandsschutzes", () => {
    const dynId = "2027-07-01-egm";
    P.preisCacheAktualisieren({
      versionen: { [dynId]: { status: "aktiv", gueltigAb: "2027-07-01", daten: baueDynVersion() } },
      aktivVersionId: dynId,
    });
    expect(P.aktivePreisversionId()).toBe(dynId);

    // 1. versionWechseln
    const altM = { id: "egm-mandant-01", tarif: "basis", preisversion: P.PREISVERSION_2027, preisversionZustimmungen: [] };
    const w = P.versionWechseln(altM, "Leitung", "2026-12-06");
    expect(w.ok).toBe(true);
    expect(w.felder.preisversion).toBe(dynId);
    expect(w.felder.preisversionZustimmungen[0]).toMatchObject({ von_version: P.PREISVERSION_2027, zu_version: dynId });
    expect(P.versionWechseln({ ...altM, ...w.felder }, "Leitung", "2026-12-06").ok).toBe(false);

    // 2. preisfelderNeu
    expect(P.preisfelderNeu({ id: "m2", tarif: "basis" }).preisversion).toBe(dynId);

    // 3. buchungPreisversionPruefen
    const neuM = { id: "m3", tarif: "basis", preisversion: dynId, preisversionZustimmungen: [], paketZustimmungen: [] };
    const buchungAltPreis = { paket: "pflege", datum: "2026-12-06", preis: 49, intervall: "monatlich", von: "Kunde" };
    const buchungNeuPreis = { paket: "pflege", datum: "2026-12-06", preis: 55, intervall: "monatlich", von: "Kunde" };
    expect(P.buchungPreisversionPruefen({ ...neuM, paketZustimmungen: [buchungNeuPreis] }, neuM, "2026-12-06")).toBeNull();
    expect(P.buchungPreisversionPruefen({ ...neuM, paketZustimmungen: [buchungAltPreis] }, neuM, "2026-12-06")).toMatchObject({ code: P.PREISVERSION_CODE });
    expect(P.buchungPreisversionPruefen({ ...altM, paketZustimmungen: [buchungNeuPreis] }, altM, "2026-12-06").grund).toContain(dynId);

    // 4. tarifwechselAngabenFehler
    expect(P.tarifwechselAngabenFehler({ zu: "studio", zustimmung: "AZ-EGM-1" }, "2026-12-06")).toBeNull();

    // 5. tarifWechseln
    const twOk = P.tarifWechseln(neuM, { zu: "studio", zustimmung: "AZ-EGM-1" }, { heute: "2026-12-06", von: "Betreiber" });
    expect(twOk.ok).toBe(true);
    expect(twOk.eintrag).toMatchObject({ zu_tarif: "studio", preisversion: dynId });
    expect(P.tarifWechseln(altM, { zu: "studio", zustimmung: "AZ-EGM-1" }, { heute: "2026-12-06", von: "Betreiber" })).toMatchObject({ ok: false, code: P.PREISVERSION_CODE });

    // 6. tarifPutPruefen
    expect(P.tarifPutPruefen({ tarif: "studio" }, null)).toBeNull();
    expect(P.tarifPutPruefen({ tarif: "gibt_es_nicht" }, null)).toMatchObject({ code: P.TARIFWECHSEL_CODE.UNBEKANNT });

    // Bestandsschutz: Altversionen und Verträge ohne Versionsangabe bleiben unverändert
    expect(P.preisversionFuer({})).toBe(P.ALTE_PREISVERSION);
    expect(P.preisversion(P.PREISVERSION_1219).tarife[0].grund).toBe(79);
    expect(P.preisversion(P.PREISVERSION_2027).pakete.pflege).toBe(49);
  });

  it("preisCacheAktualisieren stuft abgeloest, entwurf und historische Code-Versionen niemals als aktiv hoch", () => {
    const abgId = "2027-02-01-alt";
    P.preisCacheAktualisieren({
      versionen: {
        [abgId]: { status: "abgeloest", gueltigAb: "2027-02-01", daten: baueDynVersion() },
        "2027-03-01-entwurf": { status: "entwurf", gueltigAb: "2027-03-01", daten: baueDynVersion() },
      },
      aktivVersionId: abgId,
    });
    expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);
    expect(P.preisversion(abgId).pakete.pflege).toBe(55); // weiterhin für historische Verträge auflösbar

    P.preisCacheAktualisieren({ versionen: {}, aktivVersionId: P.PREISVERSION_1219 });
    expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);

    P.preisCacheAktualisieren({ versionen: {}, aktivVersionId: P.ALTE_PREISVERSION });
    expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);

    P.preisCacheAktualisieren({
      versionen: { "2027-03-01-entwurf": { status: "entwurf", gueltigAb: "2027-03-01", daten: baueDynVersion() } },
      aktivVersionId: "2027-03-01-entwurf",
    });
    expect(P.aktivePreisversionId()).toBe(P.AKTUELLE_PREISVERSION);
  });

  it("passenderTarif liest t.wachstumsschutzMaxMitarbeiter statt hartem 550", () => {
    const dynId = "2027-08-01-ws";
    P.preisCacheAktualisieren({
      versionen: {
        [dynId]: {
          status: "aktiv",
          gueltigAb: "2027-08-01",
          daten: baueDynVersion((d) => {
            const corp = d.tarife.find((t) => t.id === "corporate");
            corp.wachstumsschutzMaxMitarbeiter = 520;
          }),
        },
      },
      aktivVersionId: dynId,
    });

    expect(P.passenderTarif(dynId, { aktiveMitarbeiter: 520, standorte: 2, planer: 5, bestandsschutz: true })).toMatchObject({ tarif: "corporate", individuellesAngebot: false });
    expect(P.passenderTarif(dynId, { aktiveMitarbeiter: 521, standorte: 2, planer: 5, bestandsschutz: true })).toMatchObject({ tarif: "individual", individuellesAngebot: true });
    expect(P.passenderTarif(dynId, { aktiveMitarbeiter: 501, standorte: 2, planer: 5, bestandsschutz: false })).toMatchObject({ tarif: "individual", individuellesAngebot: true });

    expect(P.passenderTarif(P.PREISVERSION_2027, { aktiveMitarbeiter: 550, standorte: 2, planer: 5, bestandsschutz: true })).toMatchObject({ tarif: "corporate", individuellesAngebot: false });
    expect(P.passenderTarif(P.PREISVERSION_2027, { aktiveMitarbeiter: 551, standorte: 2, planer: 5, bestandsschutz: true })).toMatchObject({ tarif: "individual", individuellesAngebot: true });
    expect(P.passenderTarif(P.PREISVERSION_2027, { aktiveMitarbeiter: 55, standorte: 1, planer: 1, bestandsschutz: true })).toMatchObject({ tarif: "basis", individuellesAngebot: false });
    expect(P.passenderTarif(P.PREISVERSION_2027, { aktiveMitarbeiter: 55, standorte: 1, planer: 1 })).toMatchObject({ tarif: "pro", individuellesAngebot: false });
  });

  it("rabattKandidaten unterdrückt sonderrabattProzent nicht bei rabattProzent === 0 und kumuliert nie", () => {
    const r0 = P.preisRechnen(P.PREISVERSION_2027, {
      tarif: "basis", planer: 1, override: { rabattProzent: 0, sonderrabattProzent: 20 },
    });
    expect(r0.rabatt).toMatchObject({ art: "individuell", prozent: 20 });
    expect(r0.gesamt).toBe(71.2);

    const rHoch = P.preisRechnen(P.PREISVERSION_2027, {
      tarif: "basis", planer: 1, override: { rabattProzent: 10, sonderrabattProzent: 25 },
    });
    expect(rHoch.rabatt).toMatchObject({ art: "individuell", prozent: 25 });
    expect(rHoch.gesamt).toBe(66.75);

    const rUmgekehrt = P.preisRechnen(P.PREISVERSION_2027, {
      tarif: "basis", planer: 1, override: { rabattProzent: 25, sonderrabattProzent: 10 },
    });
    expect(rUmgekehrt.rabatt).toMatchObject({ art: "individuell", prozent: 25 });
    expect(rUmgekehrt.gesamt).toBe(66.75);
  });

  it("alle kommerziellen und rechtlichen Schalter bleiben strikt geschlossen", () => {
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(EINW.FREIGEGEBENER_STAND).toBeNull();
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(P.PREISVERSIONEN[P.PREISVERSION_2027].intelligence.every((i) => i.apiBudget === null)).toBe(true);
    expect(P.PREISVERSIONEN[P.PREISVERSION_2027].creditZusatzpaket.apiBudgetErhoehung).toBeNull();
    expect(P.PREISVERSIONEN[P.PREISVERSION_2027].support.find((s) => s.id === "priority").aktiv).toBe(false);
  });
});
