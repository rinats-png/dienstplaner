/* ==========================================================================
   V4-03-A / Kat. A: gruendungInVorbereitung-Gate, Statuswerte „entwurf“ &
   „pausiert“ sowie validierte, eindeutige Kennungen (kaufmaennischeRef,
   kundenId, vertragsId) inkl. Audit-Protokollierung und Hashketten-Integrität.
   Echte Handler, synthetische Wegwerfablage, feste Uhr.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const T0 = "2026-12-06";
const JETZT = `${T0}T09:00:00Z`;
const PFEFFER = "pfeffer-v4-kata-gruendung-id-0123456789";
const VERMERK = "Fachlich geprüft und dokumentiert.";

let wurzel, zustand, laden, spurLaden, daten, B, sitzungAnlegen, A, K, ZF, BZ, VS, VA, SB;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-v4-kata-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-v4-kata-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spurLaden = () => getStore({ name: "centric-spur", consistency: "strong" });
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
  SB = await import("../server/lib/selbstbuchung.mjs");
}, 120000);

afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

afterEach(async () => {
  delete process.env.CENTRIC_VERTRAGSDATEN;
  SB.selbstbuchungFuerPruefungen(false);
  vi.setSystemTime(new Date(JETZT));
  for (const b of (await laden().list({ prefix: "vertrag:" })).blobs) await laden().delete(b.key);
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
});

const kanonisch = (x) => {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
};
const hashEintrag = (e) => {
  const { hash: _h, ...rest } = e;
  void _h;
  return createHash("sha256").update(kanonisch(rest)).digest("hex");
};

const neu = (o = {}) => VS.vertragAnlegen({ raum: "kata-r1", mandantId: "m1", heute: T0, durch: "betreiber-ab12", ...o });
const schritt = (v, nach, o = {}) => VS.statusWechseln(v, { nach, am: T0, heute: T0, durch: "betreiber-ab12", ...o });
const ok = (r) => { expect(r.ok, JSON.stringify(r)).toBe(true); return r.vertrag; };

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.243.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await a.text();
  let d = {};
  try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const betreiber = async (raum) => {
  nr += 1;
  const schluessel = `pruef-kata-betreiber-${raum}-${nr}`;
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

const leitung = async (raum, mandantId = "m1") => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum, name: "Lena Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId, einheit: null,
    konto: `pruef-kata-leitung-${nr}`, zweifaktor: true,
  }, 3600000)).token;
};

const raumAnlegen = async (raum, mandantIds = ["m1"]) => {
  const mandanten = mandantIds.map((id) => {
    const m = A.leererMandant(`Haus ${id}`, "pflege");
    m.id = id;
    m.status = "aktiv";
    m.personen = [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }];
    return m;
  });
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten }, { durch: "Pruefung" });
};

const aendern = (b, rumpf, code) => anfrage("/api/vertrag-aendern", {
  token: b.t,
  rumpf: { raum: "kata-r1", mandantId: "m1", ...rumpf, ...(code === false ? {} : { zweifaktor: code ?? b.code() }) },
});

const liste = (t, q = "") => anfrage(`/api/vertraege${q}`, { methode: "GET", token: t });

describe("V4-03-A: gruendungInVorbereitung Server-Gate (fail-closed)", () => {
  it("legt bei gruendungInVorbereitung: true im Format 2 als entwurf an und lehnt ungültige Startstatus/Typen ab", () => {
    const v = ok(neu({ gruendungInVorbereitung: true }));
    expect(v.format).toBe(VS.VERTRAG_FORMAT_ERWEITERT);
    expect(v.status).toBe("entwurf");
    expect(v.gruendungInVorbereitung).toBe(true);
    expect(v.pausiertAm).toBeNull();
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });

    const vt = ok(neu({ gruendungInVorbereitung: true, startStatus: "testbetrieb" }));
    expect(vt.status).toBe("testbetrieb");
    expect(vt.gruendungInVorbereitung).toBe(true);

    for (const schlecht of ["true", "false", 1, 0, null, {}]) {
      expect(neu({ gruendungInVorbereitung: schlecht }), String(schlecht)).toMatchObject({ ok: false, code: "GRUENDUNG_STATUS", status: 400 });
    }
    for (const s of ["aktiv", "pausiert", "gekuendigt", "vertragsende", "abwicklung", "pruefung", "abgeschlossen", "unbekannt", ""]) {
      expect(neu({ startStatus: s }), s).toMatchObject({ ok: false, code: "STATUS", status: 400 });
    }
  });

  it("sperrt Produktiv-Aktivierung und Abrechnung solange gruendungInVorbereitung aktiv ist (auch per transientem Server-Gate)", () => {
    const vEntwurf = ok(neu({ gruendungInVorbereitung: true }));
    const blockEntwurf = schritt(vEntwurf, "aktiv", { vertragsbeginn: T0 });
    expect(blockEntwurf).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(VS.abrechnungPruefen(vEntwurf)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    const vTest = ok(schritt(vEntwurf, "testbetrieb"));
    expect(schritt(vTest, "aktiv", { vertragsbeginn: T0 })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(VS.abrechnungPruefen(vTest)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    const vPause = ok(schritt(vTest, "pausiert"));
    expect(schritt(vPause, "aktiv", { vertragsbeginn: T0 })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(VS.abrechnungPruefen(vPause)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    // Format-1-Bestandsvertrag wird über transientes Server-Gate fail-closed blockiert
    const v1 = ok(neu());
    expect(v1.format).toBe(VS.VERTRAG_FORMAT);
    expect(schritt(v1, "aktiv", { vertragsbeginn: T0, gruendungInVorbereitung: true })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(schritt(v1, "aktiv", { vertragsbeginn: T0, gruendungInVorbereitung: "ja" })).toMatchObject({ ok: false, code: "GRUENDUNG_STATUS", status: 400 });
    const v1Aktiv = ok(schritt(v1, "aktiv", { vertragsbeginn: T0 }));
    expect(VS.abrechnungPruefen(v1Aktiv)).toEqual({ ok: true });
    expect(VS.abrechnungPruefen(v1Aktiv, { gruendungInVorbereitung: true })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });
    expect(VS.abrechnungPruefen(v1Aktiv, { gruendungInVorbereitung: "nein" })).toMatchObject({ ok: false, code: "GRUENDUNG_STATUS", status: 400 });
    expect(VS.abrechnungPruefen(null)).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG", status: 409 });
    expect(VS.abrechnungPruefen({ ...v1Aktiv, status: "abgeschlossen" })).toMatchObject({ ok: false, code: "VERTRAG_UNGUELTIG", status: 503 });
  });

  it("gruendungSetzen erlaubt Freigabe mit Vermerk, sperrt Aktivierung der Sperre auf aktivem Vertrag und erkennt Manipulation", () => {
    const v0 = ok(neu({ gruendungInVorbereitung: true }));
    expect(VS.gruendungSetzen(v0, { gruendungInVorbereitung: "false", am: T0, heute: T0, durch: "betreiber-ab12", vermerk: VERMERK }))
      .toMatchObject({ ok: false, code: "GRUENDUNG_STATUS", status: 400 });
    expect(VS.gruendungSetzen(v0, { gruendungInVorbereitung: false, am: T0, heute: T0, durch: "betreiber-ab12", vermerk: "x" }))
      .toMatchObject({ ok: false, code: "VERMERK", status: 422 });
    expect(VS.gruendungSetzen(v0, { gruendungInVorbereitung: true, am: T0, heute: T0, durch: "betreiber-ab12", vermerk: VERMERK }))
      .toMatchObject({ ok: false, code: "UNVERAENDERT", status: 422 });

    const frei = ok(VS.gruendungSetzen(v0, { gruendungInVorbereitung: false, am: T0, heute: T0, durch: "betreiber-ab12", vermerk: "Handelsregistereintrag bestätigt." }));
    expect(frei.gruendungInVorbereitung).toBe(false);
    expect(frei.historie).toHaveLength(2);
    expect(frei.historie[1]).toMatchObject({ art: "gruendung", von: "entwurf", nach: "entwurf", gruendungInVorbereitung: false });

    const aktiv = ok(schritt(frei, "aktiv", { vertragsbeginn: T0 }));
    expect(VS.abrechnungPruefen(aktiv)).toEqual({ ok: true });
    expect(VS.gruendungSetzen(aktiv, { gruendungInVorbereitung: true, am: T0, heute: T0, durch: "betreiber-ab12", vermerk: VERMERK }))
      .toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    // Manipulation: selbst neu gehashter Datensatz mit status=aktiv & gruendungInVorbereitung=true scheitert fail-closed
    const gefaelscht = structuredClone(v0);
    const e1 = {
      nr: 2, art: "status", von: "entwurf", nach: "aktiv", am: T0, durch: "betreiber-ab12",
      vermerk: VERMERK, beginn: T0, ende: null, ref: null, kundenId: null, vertragsId: null,
      gruendungInVorbereitung: true, vorher: gefaelscht.historie[0].hash,
    };
    gefaelscht.historie.push({ ...e1, hash: hashEintrag(e1) });
    gefaelscht.status = "aktiv";
    gefaelscht.vertragsbeginn = T0;
    expect(VS.vertragPruefen(gefaelscht).ok).toBe(false);
  });
});

describe("V4-03-A: Zustandsautomat „entwurf“ und „pausiert“", () => {
  it("erlaubt alle vorgesehenen Vorwärts- und Pause/Resume-Übergänge und führt pausiertAm konsistent", () => {
    let v = ok(neu({ startStatus: "entwurf" }));
    expect(v.status).toBe("entwurf");
    expect(VS.abrechnungPruefen(v)).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG", status: 409 });

    v = ok(schritt(v, "testbetrieb"));
    v = ok(schritt(v, "pausiert"));
    expect(v.status).toBe("pausiert");
    expect(v.pausiertAm).toBe(T0);
    expect(VS.abrechnungPruefen(v)).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG", status: 409 });

    // Aus Pause nach testbetrieb fehlt vertragsbeginn -> 422 ANGABEN
    expect(schritt(v, "aktiv")).toMatchObject({ ok: false, code: "ANGABEN", status: 422 });

    v = ok(schritt(v, "aktiv", { vertragsbeginn: "2026-12-01" }));
    expect(v.pausiertAm).toBeNull();
    expect(v.vertragsbeginn).toBe("2026-12-01");
    expect(VS.abrechnungPruefen(v)).toEqual({ ok: true });

    // Erneute Pause aus aktiv heraus und Fortsetzung behält vertragsbeginn ohne Neuangabe
    v = ok(schritt(v, "pausiert", { am: "2026-12-06", heute: "2026-12-06", vermerk: "Wartungspause vereinbart." }));
    expect(v.pausiertAm).toBe("2026-12-06");
    v = ok(schritt(v, "aktiv", { vermerk: "Wartungspause beendet." }));
    expect(v.pausiertAm).toBeNull();
    expect(v.vertragsbeginn).toBe("2026-12-01");

    // Pause -> Kündigung -> Vertragsende -> Abwicklung -> Prüfung -> abgeschlossen
    v = ok(schritt(v, "pausiert"));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: T0 }));
    expect(v.pausiertAm).toBeNull();
    v = ok(schritt(v, "vertragsende"));
    v = ok(schritt(v, "abwicklung"));
    v = ok(schritt(v, "pruefung"));
    v = ok(schritt(v, "abgeschlossen", { vermerk: "Aufbewahrungs- und Löschprüfung abgeschlossen." }));
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });
    expect(schritt(v, "pausiert")).toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
    expect(schritt(v, "entwurf")).toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });

    // Direktwege: entwurf -> abwicklung, entwurf -> aktiv, pausiert -> abwicklung
    expect(schritt(ok(neu({ startStatus: "entwurf" })), "abwicklung").ok).toBe(true);
    expect(schritt(ok(neu({ startStatus: "entwurf" })), "aktiv", { vertragsbeginn: T0 }).ok).toBe(true);
    expect(schritt(ok(schritt(ok(neu()), "pausiert")), "abwicklung").ok).toBe(true);

    // P2: testbetrieb -> pausiert -> gekuendigt -> aktiv verlangt weiterhin vertragsbeginn
    let tg = ok(neu());
    tg = ok(schritt(tg, "pausiert"));
    tg = ok(schritt(tg, "gekuendigt", { vertragsendeAm: T0 }));
    expect(tg.vertragsbeginn).toBeNull();
    expect(schritt(tg, "aktiv")).toMatchObject({ ok: false, code: "ANGABEN", status: 422 });
    expect(schritt(tg, "aktiv", { vertragsbeginn: "1999-12-31" })).toMatchObject({ ok: false, code: "DATUM_UNPLAUSIBEL", status: 422 });
    const tgAktiv = ok(schritt(tg, "aktiv", { vertragsbeginn: T0 }));
    expect(tgAktiv.vertragsbeginn).toBe(T0);
    expect(tgAktiv.kuendigungAm).toBeNull();
    expect(tgAktiv.vertragsendeAm).toBeNull();
    expect(tgAktiv.pausiertAm).toBeNull();
    expect(VS.vertragPruefen(tgAktiv)).toEqual({ ok: true });
  });

  it("weist unerlaubte Übergänge rund um entwurf und pausiert fail-closed ab", () => {
    const entwurf = ok(neu({ startStatus: "entwurf" }));
    for (const ziel of ["pausiert", "gekuendigt", "vertragsende", "pruefung", "abgeschlossen", "entwurf"]) {
      expect(schritt(entwurf, ziel), `entwurf->${ziel}`).toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
    }
    const aktiv = ok(schritt(ok(neu()), "aktiv", { vertragsbeginn: T0 }));
    expect(schritt(aktiv, "entwurf")).toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });

    const pausiert = ok(schritt(aktiv, "pausiert"));
    for (const ziel of ["entwurf", "testbetrieb", "pausiert", "vertragsende", "pruefung", "abgeschlossen"]) {
      expect(schritt(pausiert, ziel), `pausiert->${ziel}`).toMatchObject({ ok: false, code: "UEBERGANG", status: 409 });
    }
    // Format-1-Vertrag darf nicht ohne V2-Eintrag auf format:2 umgeschrieben werden
    expect(VS.vertragPruefen({
      ...ok(neu()),
      format: 2,
      pausiertAm: null,
      gruendungInVorbereitung: false,
      kundenId: null,
      vertragsId: null,
    }).ok).toBe(false);
    // Format-1-Historie darf keinen Status „entwurf“ oder „pausiert“ tragen
    const f1 = ok(neu());
    f1.historie[0].nach = "entwurf";
    f1.historie[0].hash = hashEintrag(f1.historie[0]);
    f1.status = "entwurf";
    expect(VS.vertragPruefen(f1).ok).toBe(false);
  });
});

describe("V4-03-A: Validierte Kennungen (kaufmaennischeRef, kundenId, vertragsId) & Eindeutigkeit", () => {
  it("prüft Formate streng und erhält Datumsfelder bei Kennungsänderungen sowie Format-1-Ankerkompatibilität", async () => {
    for (const schlecht of ["", "a", "-KD1", ".KD1", "_KD1", "a@b.de", "KD 1", "KD/1", "KD:1", "K".repeat(65)]) {
      expect(neu({ kundenId: schlecht }), `kundenId=${schlecht}`).toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
      expect(neu({ vertragsId: schlecht }), `vertragsId=${schlecht}`).toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
    }
    for (const schlechtRef of ["", ".", "..", "a@b.de", "ref mit leer", "R".repeat(81)]) {
      expect(neu({ kaufmaennischeRef: schlechtRef }), `ref=${schlechtRef}`).toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
    }

    // Format-1-Upgrade behält Eintrag-1-Hash exakt bei (Anker bleibt gültig)
    const v1 = ok(neu({ kaufmaennischeRef: "K-2026:17" }));
    await VA.vertragSchreiben(laden(), v1, { mitAnker: true });
    let v = ok(schritt(v1, "aktiv", { vertragsbeginn: "2026-12-01" }));
    v = ok(schritt(v, "gekuendigt", { vertragsendeAm: "2026-12-31" }));
    const res = VS.kennungenAktualisieren(v, {
      kaufmaennischeRef: "K-2026:18", kundenId: "KD-1001", vertragsId: "VT-2026-0001",
      am: T0, heute: T0, durch: "betreiber-ab12", vermerk: "Kennungen aus Auftrag übernommen.",
    });
    expect(res.ok).toBe(true);
    expect(res.geaendert).toEqual(["kaufmaennischeRef", "kundenId", "vertragsId"]);
    v = res.vertrag;
    expect(v.format).toBe(2);
    expect(v.historie[0].hash).toBe(v1.historie[0].hash);
    expect(v.kuendigungAm).toBe(T0);
    expect(v.vertragsendeAm).toBe("2026-12-31");
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });
    await VA.vertragSchreiben(laden(), v, { mitAnker: true });
    expect((await VA.vertragLesen(laden(), "kata-r1", "m1", { mitAnker: true })).verankert).toBe(true);

    // Negativfälle: keine Änderung, fehlender Vermerk, kein Feld, Löschen per null
    expect(VS.kennungenAktualisieren(v, { kundenId: "KD-1001", am: T0, heute: T0, durch: "betreiber-ab12", vermerk: VERMERK }))
      .toMatchObject({ ok: false, code: "UNVERAENDERT", status: 422 });
    expect(VS.kennungenAktualisieren(v, { kundenId: "KD-1002", am: T0, heute: T0, durch: "betreiber-ab12", vermerk: "a@b.de" }))
      .toMatchObject({ ok: false, code: "VERMERK", status: 422 });
    expect(VS.kennungenAktualisieren(v, { am: T0, heute: T0, durch: "betreiber-ab12", vermerk: VERMERK }))
      .toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
    const geleert = ok(VS.kennungenAktualisieren(v, { kaufmaennischeRef: null, am: T0, heute: T0, durch: "betreiber-ab12", vermerk: "Referenz bewusst geleert." }));
    expect(geleert.kaufmaennischeRef).toBeNull();
    expect(geleert.kundenId).toBe("KD-1001");
  });

  it("HTTP: Gründungssperre, Selbstbuchung, doppelte vertragsId/kundenId (case-insensitive), kein Code-Verbrauch, Fail-Closed bei defektem Datensatz, Audit ohne Rohwerte", async () => {
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    await raumAnlegen("kata-r1", ["m1", "m2"]);
    const b = await betreiber("kata-r1");

    // 1. Anlegen mit gruendungInVorbereitung: true + Kennungen
    const a1 = await aendern(b, {
      aktion: "anlegen", kaufmaennischeRef: "REF-GEHEIM-1", kundenId: "KD-1001", vertragsId: "VT-2026-0001",
      gruendungInVorbereitung: true,
    });
    expect(a1.status, a1.roh).toBe(200);
    expect(a1.vertrag.status).toBe("entwurf");
    expect(a1.abrechnung).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG" });

    // Selbstbuchung blockiert bei gruendungInVorbereitung === true
    SB.selbstbuchungFuerPruefungen(true);
    const sbBlock = await anfrage("/api/selbstbuchung", { methode: "GET", token: await leitung("kata-r1", "m1") });
    expect(sbBlock.status).toBe(409);
    expect(sbBlock.code).toBe("GRUENDUNG_IN_VORBEREITUNG");

    // Aktivierung blockiert solange gruendungInVorbereitung === true (Code darf nicht verbraucht werden)
    const cFrei = b.code();
    const aktBlock = await aendern(b, { aktion: "wechseln", nach: "aktiv", am: T0, vertragsbeginn: T0, vermerk: VERMERK }, cFrei);
    expect(aktBlock.status).toBe(409);
    expect(aktBlock.code).toBe("GRUENDUNG_IN_VORBEREITUNG");

    // Doppelte vertragsId & kundenId (auch anderer Groß-/Kleinschreibung) bei m2 -> 409 ohne Tenant-Leak und ohne Code-Verbrauch
    const dupV = await aendern(b, { aktion: "anlegen", mandantId: "m2", vertragsId: "vt-2026-0001" }, cFrei);
    expect(dupV.status).toBe(409);
    expect(dupV.code).toBe("VERTRAGS_ID_VERGEBEN");
    expect(dupV.feld).toBe("vertragsId");
    expect(dupV.roh).not.toContain("m1"); // kollision-ok: deterministische Fehlermeldung ohne Fremdmandanten-ID

    const dupK = await aendern(b, { aktion: "anlegen", mandantId: "m2", kundenId: "kd-1001" }, cFrei);
    expect(dupK.status).toBe(409);
    expect(dupK.code).toBe("KUNDEN_ID_VERGEBEN");
    expect(dupK.feld).toBe("kundenId");
    expect(dupK.roh).not.toContain("m1"); // kollision-ok: deterministische Fehlermeldung ohne Fremdmandanten-ID

    // Unerlaubte Feld-/Aktionskombinationen -> 400
    expect((await aendern(b, { aktion: "wechseln", nach: "testbetrieb", am: T0, vermerk: VERMERK, kundenId: "KD-9999" }, cFrei)).status).toBe(400);
    expect((await aendern(b, { aktion: "constructor" }, cFrei)).status).toBe(400);

    // Derselbe Code funktioniert noch für legitimes Anlegen von m2 mit eigenen Kennungen
    const a2 = await aendern(b, { aktion: "anlegen", mandantId: "m2", kundenId: "KD-1002", vertragsId: "VT-2026-0002" }, cFrei);
    expect(a2.status, a2.roh).toBe(200);

    // Kennungsänderung auf demselben Vertrag (Groß-/Kleinschreibung) erlaubt; Duplikat zu m1 blockiert
    const dupUpd = await aendern(b, { aktion: "kennungen", mandantId: "m2", kundenId: "KD-1001", vermerk: VERMERK });
    expect(dupUpd.status).toBe(409);
    expect(dupUpd.code).toBe("KUNDEN_ID_VERGEBEN");

    const eigenUpd = await aendern(b, { aktion: "kennungen", mandantId: "m2", kundenId: "kd-1002", vermerk: "Schreibweise vereinheitlicht." });
    expect(eigenUpd.status, eigenUpd.roh).toBe(200);
    expect(eigenUpd.vertrag.kundenId).toBe("kd-1002");

    // Gründungssperre aufheben -> Aktivierung -> Pause -> Aktivierung -> GET liefert abrechnung
    const gFrei = await aendern(b, { aktion: "gruendung", gruendungInVorbereitung: false, vermerk: "Gründung abgeschlossen." });
    expect(gFrei.status, gFrei.roh).toBe(200);
    expect(gFrei.abrechnung).toMatchObject({ ok: false, code: "KEIN_LAUFENDER_VERTRAG" });

    const aktiv = await aendern(b, { aktion: "wechseln", nach: "aktiv", am: T0, vertragsbeginn: T0, vermerk: "Produktiv geschaltet." });
    expect(aktiv.status, aktiv.roh).toBe(200);
    expect(aktiv.abrechnung).toEqual({ ok: true });

    const einzel = await liste(b.t, "?raum=kata-r1&mandantId=m1");
    expect(einzel.status).toBe(200);
    expect(einzel.abrechnung).toEqual({ ok: true });
    expect(einzel.vertrag.kundenId).toBe("KD-1001");
    expect(einzel.vertrag.vertragsId).toBe("VT-2026-0001");

    // Beschädigter Datensatz blockiert Eindeutigkeitsprüfung fail-closed (503)
    await laden().setJSON("vertrag:kata-r1:kaputt", { format: 1, status: "aktiv" });
    const blockKaputt = await aendern(b, { aktion: "kennungen", mandantId: "m2", vertragsId: "VT-2026-9999", vermerk: VERMERK });
    expect(blockKaputt.status).toBe(503);
    expect(blockKaputt.code).toBe("BESTAND_UNLESBAR");
    await laden().delete("vertrag:kata-r1:kaputt");

    // P3: Whitespace/leere oder nicht-stringige Kennungen werden bei vertragsKennungenPruefen fail-closed abgewiesen
    for (const leer of ["", "   ", "\t\n", 123, {}]) {
      expect(await VA.vertragsKennungenPruefen(laden(), { raum: "kata-r1", mandantId: "m1", kundenId: leer }))
        .toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
      expect(await VA.vertragsKennungenPruefen(laden(), { raum: "kata-r1", mandantId: "m1", vertragsId: leer }))
        .toMatchObject({ ok: false, code: "ANGABEN", status: 400 });
    }

    // Audit-Protokoll im Store „centric-spur“: nicht leer, enthält erwartete Aktionsspuren, keine Rohwerte/PII/raum/mandantId/vermerk
    const spurStore = spurLaden();
    const spur = await spurStore.list();
    expect(spur.blobs.length).toBeGreaterThan(0);
    const eintraege = [];
    let spurText = "";
    for (const blob of spur.blobs) {
      const e = await spurStore.get(blob.key, { type: "json" });
      eintraege.push(e);
      spurText += JSON.stringify(e);
    }
    const vertragsSpur = eintraege.filter((e) => e && typeof e.zusatz === "string" && e.zusatz.startsWith("Vertragsdaten "));
    expect(vertragsSpur.length).toBeGreaterThan(0);
    const zusatzText = vertragsSpur.map((e) => e.zusatz).join("\n");
    expect(zusatzText).toContain("Vertragsdaten anlegen · Status entwurf");
    expect(zusatzText).toContain("Vertragsdaten kennungen · Felder kundenId");
    expect(zusatzText).toContain("Vertragsdaten gruendung · aktiv=false");
    expect(zusatzText).toContain("Vertragsdaten wechseln · Status aktiv");
    expect(zusatzText).toContain("Vertragsdaten anlegen: VERTRAGS_ID_VERGEBEN");
    expect(zusatzText).toContain("Vertragsdaten anlegen: KUNDEN_ID_VERGEBEN");
    for (const e of vertragsSpur) {
      expect(e.mandantId).toBeUndefined();
      expect(e.zusatz).not.toMatch(/\bm[12]\b/);
    }
    for (const geheim of [
      "REF-GEHEIM-1", "KD-1001", "KD-1002", "kd-1002", "VT-2026-0001", "VT-2026-0002",
      "kata-r1", "Gründung abgeschlossen.", "Schreibweise vereinheitlicht.", "Produktiv geschaltet.", VERMERK,
    ]) {
      expect(spurText).not.toContain(geheim);
    }
  });
});
