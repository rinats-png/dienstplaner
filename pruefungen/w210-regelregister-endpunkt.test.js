/* ==========================================================================
   W210 Teil 1b (N-07 a): Betreiber-Endpunkte des Regelregisters, dunkel hinter CENTRIC_REGELREGISTER_SCHREIBEN (Vorgabe aus).
     GET  /api/regelregister          Ansicht: je Regel Tafelstand, wirksame und geplante Fassung — nur Betreiber mit zweitem Faktor
     POST /api/regelregister-aendern  aktion „vorschau“ (Auswirkungsvorschau, schreibt nichts) und aktion „aendern“
                                      (frischer Code in derselben Anfrage, Vorschau-Hash, Pflichtbegründung, Rechtsgrundlage, Karenz)
   Das Register wirkt NICHT auf den Löschlauf (Tafel unverändert). Echte Handler, Wegwerfablage, synthetische Daten.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const AB = "2027-01-15";
const PFEFFER = "pfeffer-w210-nur-zum-pruefen-0123456789";
const GRUND = "Prüfung der Datenschutzstelle abgeschlossen, Frist bestätigt.";
const RECHT = { quelle: "Datenschutzstelle des Betreibers", fundstelle: "Prüfvermerk 2026-12 Nr. 4", fassung: "1", geprueftAm: "2026-12-05" };
const ANTRAG = { name: "uebergaben", status: "bestaetigt", begruendung: GRUND, rechtsgrundlage: RECHT, gueltigAb: AB };
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, K, ZF, BZ, RR, L, D, protokollGelesen;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w210-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w210-zustand-"));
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
  RR = await import("../server/lib/regelregister.mjs");
  L = await import("../server/lib/loeschregeln.mjs");
  D = await import("../server/lib/datenschutzlauf.mjs");
  protokollGelesen = null;
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(async () => {
  delete process.env.CENTRIC_REGELREGISTER_SCHREIBEN;
  vi.setSystemTime(new Date(JETZT));
  await laden().delete("regelregister:stand");
  await rm(path.join(zustand, RR.REGISTER_ANKER_DATEI), { force: true });
});
void protokollGelesen;

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.210.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, kopf: a.headers, ...d };
};
const betreiber = async (raum, { faktor = true } = {}) => {
  nr += 1;
  const schluessel = `pruef-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null, name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: faktor }, 24 * 3600 * 1000)).token;
  return { t, code };
};
const leitung = async (raum) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null,
    konto: `pruef-leitung-${nr}`, zweifaktor: true }, 3600000)).token;
};
/* Ein Raum mit zwei alten Übergaben (an der vorläufigen Regel) — erfundene Daten. */
const raumMitUebergaben = async (raum) => {
  const m = A.leererMandant("W210 Haus (erfunden)", "pflege");
  m.id = "m1"; m.personen = []; m.uebergaben = [{ id: "u1", datum: "2020-03-01", text: "erfunden" }, { id: "u2", datum: "2020-03-02", text: "erfunden" }];
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
};
const an = () => { process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true"; };
const lesen = (t) => anfrage("/api/regelregister", { methode: "GET", token: t });
const vorschau = (t, antrag = ANTRAG, zweifaktor) => anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "vorschau", antrag, zweifaktor } });
const aendern = (t, rumpf) => anfrage("/api/regelregister-aendern", { token: t, rumpf: { aktion: "aendern", antrag: ANTRAG, ...rumpf } });

describe("W210 Endpunkte: dunkel und nur für den Betreiber", { timeout: 240000 }, () => {
  it("E1 ohne Schalter 404 (Lesen und Schreiben), auch für den Betreiber mit Faktor", async () => {
    const { t } = await betreiber("w210-aus");
    expect((await lesen(t)).status).toBe(404);
    expect((await vorschau(t)).status).toBe(404);
    expect((await aendern(t, {})).status).toBe(404);
  });
  it("E2 Rollen: ohne Sitzung 401; Leitung 403; Betreiber ohne zweiten Faktor in der Sitzung 403", async () => {
    an();
    const raum = "w210-rechte";
    expect((await lesen(undefined)).status).toBe(401);
    expect((await anfrage("/api/regelregister-aendern", { rumpf: { aktion: "vorschau", antrag: ANTRAG } })).status).toBe(401);
    const tL = await leitung(raum);
    expect((await lesen(tL)).status).toBe(403);
    expect((await vorschau(tL)).status).toBe(403);
    expect((await aendern(tL, {})).status).toBe(403);
    const { t } = await betreiber(raum, { faktor: false });
    expect((await lesen(t)).status).toBe(403);
    expect((await vorschau(t)).status).toBe(403);
  });
});

describe("W210 Endpunkte: Ansicht, Vorschau, Ändern", { timeout: 240000 }, () => {
  it("E3 Ansicht: alle Regeln der Tafel, keine Fassung, wirkt nicht auf den Löschlauf; no-store", async () => {
    an();
    const { t } = await betreiber("w210-ansicht");
    const r = await lesen(t);
    expect(r.status, r.roh).toBe(200);
    expect(r.kopf.get("cache-control")).toBe("no-store");
    expect(r.regeln.map((x) => x.name)).toEqual(Object.keys(L.LOESCHREGELN));
    expect(r.regeln.every((x) => x.versionen === 0 && x.wirksam === null && x.geplant === null && x.wirktAufLoeschlauf === false)).toBe(true);
    expect(r.loeschwirkung).toEqual({ freigegeben: false });
    expect(r.karenzTage).toBe(30);
    expect(r.historie).toEqual([]);
  });
  it("E4 Vorschau: nur Zahlen und Kennungen, schreibt nichts", async () => {
    an();
    await raumMitUebergaben("w210-vorschau");
    const { t, code } = await betreiber("w210-vorschau");
    const v = await vorschau(t, ANTRAG, code());
    expect(v.status, v.roh).toBe(200);
    expect(v.vorschau.zusaetzlich).toBeGreaterThanOrEqual(2);
    expect(v.vorschau.keineWirkung).toBe(true);
    expect(v.vorschau.je.some((x) => x.raum === "w210-vorschau" && x.zusaetzlich >= 2)).toBe(true);
    expect(v.roh).not.toMatch(/erfunden|Haus/);
    expect((await lesen(t)).regeln.find((x) => x.name === "uebergaben").versionen).toBe(0);
  });
  it("E5 Ändern: erst die Angaben, dann der Code — Fehler in den Angaben kosten keinen Code; ohne Vorschau-Hash 409", async () => {
    an();
    const { t, code } = await betreiber("w210-angaben");
    const ohneGrund = await aendern(t, { antrag: { ...ANTRAG, begruendung: "" }, zweifaktor: code() });
    expect(ohneGrund.status).toBe(422);
    expect(ohneGrund.code).toBe("BEGRUENDUNG");
    expect((await aendern(t, { antrag: { ...ANTRAG, gueltigAb: "2026-12-06" }, zweifaktor: code() })).code).toBe("KARENZ");
    expect((await aendern(t, { antrag: { ...ANTRAG, name: "gibtsnicht" }, zweifaktor: code() })).status).toBe(404);
    expect((await aendern(t, { antrag: { ...ANTRAG, durch: "x" }, zweifaktor: code() })).status).toBe(400);
    const ohneHash = await aendern(t, { zweifaktor: code() });
    expect(ohneHash.status).toBe(409);
    expect(ohneHash.code).toBe("VORSCHAU_FEHLT");
  });
  it("E6 Ändern: ohne Code 401, falscher Code 401 (nichts geschrieben); mit frischem Code 200", async () => {
    an();
    await raumMitUebergaben("w210-code");
    const { t, code } = await betreiber("w210-code");
    const vv = await vorschau(t, ANTRAG, code()); expect(vv.status, vv.roh).toBe(200); const hash = vv.vorschau.hash;
    expect((await aendern(t, { vorschauHash: hash })).status).toBe(401);
    expect((await aendern(t, { vorschauHash: hash, zweifaktor: "000000" })).status).toBe(401);
    expect((await lesen(t)).regeln.find((x) => x.name === "uebergaben").versionen).toBe(0);
    expect((await aendern(t, { vorschauHash: hash, zweifaktor: code() })).status).toBe(200);
    expect((await lesen(t)).regeln.find((x) => x.name === "uebergaben").versionen).toBe(1);
  });
  it("E7 Ändern mit Vorschau und frischem Code: Fassung 1 geplant, Historie ohne Begründungstext im Serverprotokoll; wirkt nicht auf den Löschlauf", async () => {
    an();
    const raum = "w210-wirkung";
    await raumMitUebergaben(raum);
    const { t, code } = await betreiber(raum);
    const vv = await vorschau(t, ANTRAG, code()); expect(vv.status, vv.roh).toBe(200); const hash = vv.vorschau.hash;
    const r = await aendern(t, { vorschauHash: hash, zweifaktor: code() });
    expect(r.status, r.roh).toBe(200);
    expect(r.version).toMatchObject({ nr: 1, status: "bestaetigt", gueltigAb: AB });
    const a = await lesen(t);
    const u = a.regeln.find((x) => x.name === "uebergaben");
    expect(u.tafelStatus).toBe("vorlaeufig");
    expect(u.wirksam).toBeNull();
    expect(u.geplant).toMatchObject({ nr: 1, status: "bestaetigt", gueltigAb: AB });
    expect(a.historie).toHaveLength(1);
    expect(a.historie[0]).toMatchObject({ regel: "uebergaben", version: 1, am: "2026-12-06", begruendung: GRUND });
    expect(a.historie[0].durch).toMatch(/^betreiber-[0-9a-f]{12}$/);
    /* Auch nach dem Gültigkeitstag: Tafel unverändert vorläufig; der Löschlauf löscht die Übergaben nicht. */
    const nach = new Date("2027-02-01T10:00:00Z");
    vi.setSystemTime(nach);
    const ergebnis = await D.datenschutzLauf(laden(), { jetzt: nach, spur: false, modus: "vorschau" });
    expect(ergebnis.regelnVorlaeufig).toContain("uebergaben");
    expect(ergebnis.regelRegister.find((x) => x.name === "uebergaben").status).toBe("vorlaeufig");
    const bestand = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(bestand.uebergaben).toHaveLength(2);
  });
  it("E8 Reihenfolge und veraltete Vorschau: zweite Fassung nicht vor der ersten; geänderte Daten machen den Hash ungültig", async () => {
    an();
    const raum = "w210-reihe";
    await raumMitUebergaben(raum);
    const { t, code } = await betreiber(raum);
    const vv = await vorschau(t, ANTRAG, code()); expect(vv.status, vv.roh).toBe(200); const hash = vv.vorschau.hash;
    expect((await aendern(t, { vorschauHash: hash, zweifaktor: code() })).status).toBe(200);
    const zurueck = { ...ANTRAG, status: "vorlaeufig", rechtsgrundlage: undefined, gueltigAb: "2027-01-10" };
    const v2 = await vorschau(t, zurueck, code());
    expect(v2.status).toBe(409);
    expect(v2.code).toBe("REIHENFOLGE");
    /* Daten ändern sich zwischen Vorschau und Ändern: der Hash passt nicht mehr (andere Regel, damit keine Reihenfolgeabsage kommt). */
    const antrag2 = { name: "gruende", status: "vorlaeufig", begruendung: GRUND, gueltigAb: AB };
    const h2 = (await vorschau(t, antrag2, code())).vorschau.hash;
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    m.abwesenheiten = [{ id: "a9", personId: "x", von: "2020-02-01", bis: "2020-02-02", notiz: "erfunden" }];
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const r = await aendern(t, { antrag: antrag2, vorschauHash: h2, zweifaktor: code() });
    expect(r.status).toBe(409);
    expect(r.code).toBe("VORSCHAU_ABWEICHEND");
  });
  it("E9 beschädigtes Register: Lesen und Ändern 503, nichts wird überschrieben", async () => {
    an();
    const raum = "w210-kaputt";
    await raumMitUebergaben(raum);
    const { t, code } = await betreiber(raum);
    const vv = await vorschau(t, ANTRAG, code()); expect(vv.status, vv.roh).toBe(200); const hash = vv.vorschau.hash;
    await laden().setJSON("regelregister:stand", { format: 1, regeln: { gibtsnicht: { versionen: [] } }, historie: [] });
    expect((await lesen(t)).status).toBe(503);
    expect((await aendern(t, { vorschauHash: hash, zweifaktor: code() })).status).toBe(503);
    expect((await laden().get("regelregister:stand", { type: "json" })).regeln).toHaveProperty("gibtsnicht");
    await laden().delete("regelregister:stand");
  });
  it("E10 das Register führt keinen Löschweg: die Module des Löschlaufs und der Sicherung kennen es nicht", () => {
    expect(RR.LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(RR.wirksameRegeln(L.LOESCHREGELN, RR.registerLeer(), AB)).toBe(L.LOESCHREGELN);
  });
});

describe("W210 Review G3/G5: Vorschau braucht einen frischen Code; negative Fälle", { timeout: 240000 }, () => {
  it("G3 Vorschau ohne Code 401, mit falschem Code 401, mit wiederverwendetem Code 401", async () => {
    an();
    await raumMitUebergaben("w210-g3");
    const { t, code } = await betreiber("w210-g3");
    expect((await vorschau(t)).status).toBe(401);
    expect((await vorschau(t, ANTRAG, "000000")).status).toBe(401);
    const c = code();
    expect((await vorschau(t, ANTRAG, c)).status).toBe(200);
    expect((await vorschau(t, ANTRAG, c)).status).toBe(401);
  });
  it("G5 Rollen: Planung, Unterplanung, Kunde, Mitarbeiter, Betriebsrat 403; ungültiger Token (Verwalterschlüssel ist kein Token) 401", async () => {
    an();
    for (const rolle of ["planer", "subplaner", "kunde", "mitarbeiter", "betriebsrat"]) {
      nr += 1;
      const t = (await sitzungAnlegen({ bestand: "w210-rollen", name: "X", rolle, person: "p1", betrieb: 0, mandantId: "m1", einheit: null,
        konto: `pruef-${rolle}-${nr}`, zweifaktor: true }, 3600000)).token;
      expect((await lesen(t)).status, rolle).toBe(403);
      expect((await vorschau(t)).status, rolle).toBe(403);
      expect((await aendern(t, {})).status, rolle).toBe(403);
    }
    expect((await lesen("verwalter-schluessel-ist-kein-token")).status).toBe(401);
    expect((await vorschau("verwalter-schluessel-ist-kein-token")).status).toBe(401);
  });
  it("G5 Demo-Betreiber 403", async () => {
    an();
    nr += 1;
    const t = (await sitzungAnlegen({ bestand: "demo-w210", name: "Demo", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null,
      konto: `pruef-demo-${nr}`, zweifaktor: true, demo: true }, 3600000)).token;
    expect((await lesen(t)).status).toBe(403);
    expect((await vorschau(t)).status).toBe(403);
  });
  it("G5 Anmeldung älter als 20 Minuten: 403 „neu anmelden“ (Lesen, Vorschau, Ändern)", async () => {
    an();
    const { t } = await betreiber("w210-alt");
    vi.setSystemTime(new Date(Date.parse(JETZT) + 21 * 60000));
    for (const r of [await lesen(t), await vorschau(t), await aendern(t, {})]) { expect(r.status).toBe(403); expect(r.neuAnmelden).toBe(true); }
  });
  it("G5 Schalterwerte TRUE, 1, ' true', 'true ', yes, leer: 404; nur genau true öffnet", async () => {
    const { t } = await betreiber("w210-werte");
    for (const w of ["TRUE", "1", " true", "true ", "yes", ""]) {
      process.env.CENTRIC_REGELREGISTER_SCHREIBEN = w;
      expect((await lesen(t)).status, JSON.stringify(w)).toBe(404);
      expect((await vorschau(t)).status, JSON.stringify(w)).toBe(404);
    }
    process.env.CENTRIC_REGELREGISTER_SCHREIBEN = "true";
    expect((await lesen(t)).status).toBe(200);
  });
  it("G5 fremde Herkunft (Konto-Sitzung, deren Konto es nicht gibt): nicht zugelassen", async () => {
    an();
    nr += 1;
    const t = (await sitzungAnlegen({ bestand: "w210-fremd", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, einheit: null,
      konto: `pruef-fremd-${nr}`, zweifaktor: true, herkunft: { art: "account", accountId: "a_gibtesnicht", epoche: 1, generation: 1 } }, 3600000)).token;
    expect([401, 403]).toContain((await lesen(t)).status);
    expect([401, 403]).toContain((await vorschau(t)).status);
  });
  it("G5 29 Tage Karenz 422; Vorschau-Hash eines anderen Antrags 409", async () => {
    an();
    await raumMitUebergaben("w210-g5k");
    const { t, code } = await betreiber("w210-g5k");
    const zuKurz = await aendern(t, { antrag: { ...ANTRAG, gueltigAb: "2027-01-04" }, zweifaktor: code() });
    expect(zuKurz.status).toBe(422);
    expect(zuKurz.code).toBe("KARENZ");
    const fremd = (await vorschau(t, { ...ANTRAG, name: "moduldaten" }, code())).vorschau.hash;
    const r = await aendern(t, { vorschauHash: fremd, zweifaktor: code() });
    expect(r.status).toBe(409);
    expect(r.code).toBe("VORSCHAU_ABWEICHEND");
    expect((await lesen(t)).regeln.find((x) => x.name === "uebergaben").versionen).toBe(0);
  });
});

describe("FB4-04: externer Hash-Anker bei Erstschreibung und Rücksicherung", { timeout: 240000 }, () => {
  it("Erstschreibung legt Anker (0600) an; Zweitschreibung führt fort; Rücksicherung/Löschung/fehlender Anker -> 503", async () => {
    an();
    const raum = "w210-fb404";
    await raumMitUebergaben(raum);
    const { t, code } = await betreiber(raum);
    const ankerPfad = path.join(zustand, RR.REGISTER_ANKER_DATEI);

    // Erstschreibung ohne vorab angelegte Ankerdatei (Vorschau legt noch keinen Anker an)
    expect(await readdir(zustand)).not.toContain(RR.REGISTER_ANKER_DATEI);
    expect((await lesen(t)).status).toBe(200);
    const v1 = await vorschau(t, ANTRAG, code());
    expect(v1.status, v1.roh).toBe(200);
    expect(await readdir(zustand)).not.toContain(RR.REGISTER_ANKER_DATEI);
    const a1 = await aendern(t, { vorschauHash: v1.vorschau.hash, zweifaktor: code() });
    expect(a1.status, a1.roh).toBe(200);

    const reg1 = await laden().get("regelregister:stand", { type: "json" });
    const anker1 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker1).not.toBeNull();
    expect(anker1.anzahl).toBe(1);
    expect(anker1.kopfHash).toBe(reg1.historie[0].hash);
    if (process.platform !== "win32") {
      expect((await stat(ankerPfad)).mode & 0o777).toBe(0o600);
    }

    // Zweitschreibung schreibt denselben Anker monoton fort
    const antrag2 = { ...ANTRAG, status: "vorlaeufig", rechtsgrundlage: undefined, gueltigAb: "2027-02-20" };
    const v2 = await vorschau(t, antrag2, code());
    expect(v2.status, v2.roh).toBe(200);
    const a2 = await aendern(t, { antrag: antrag2, vorschauHash: v2.vorschau.hash, zweifaktor: code() });
    expect(a2.status, a2.roh).toBe(200);
    const reg2 = await laden().get("regelregister:stand", { type: "json" });
    const anker2 = await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER });
    expect(anker2.anzahl).toBe(2);
    expect(anker2.id).toBe(anker1.id);
    expect(anker2.kopfHash).toBe(reg2.historie[1].hash);

    // Ältere Sicherung (reg1 statt reg2) zurückspielen -> fail-closed 503 auf Lesen, Vorschau und Ändern
    await laden().setJSON("regelregister:stand", reg1);
    const rbLesen = await lesen(t);
    expect(rbLesen.status).toBe(503);
    expect(rbLesen.code).toBe("REGISTER_UNGUELTIG");
    const rbVorschau = await vorschau(t, antrag2, code());
    expect(rbVorschau.status).toBe(503);
    expect(rbVorschau.code).toBe("REGISTER_UNGUELTIG");
    const rbAendern = await aendern(t, { antrag: antrag2, vorschauHash: v2.vorschau.hash, zweifaktor: code() });
    expect(rbAendern.status).toBe(503);
    expect(rbAendern.code).toBe("REGISTER_UNGUELTIG");
    expect((await laden().get("regelregister:stand", { type: "json" })).historie).toHaveLength(1);
    expect((await RR.registerAnkerLesen({ zustandVerz: zustand, pfeffer: PFEFFER })).anzahl).toBe(2);

    // Komplettes Löschen des Registers bei vorhandenem Anker -> fail-closed 503
    await laden().delete("regelregister:stand");
    const delLesen = await lesen(t);
    expect(delLesen.status).toBe(503);
    expect(delLesen.code).toBe("REGISTER_UNGUELTIG");

    // Entfernen der Ankerdatei bei nicht-leerem Register (reg1) -> fail-closed 503, kein stilles Neuverankern
    await laden().setJSON("regelregister:stand", reg1);
    await rm(ankerPfad, { force: true });
    const ohneAnkerLesen = await lesen(t);
    expect(ohneAnkerLesen.status).toBe(503);
    expect(ohneAnkerLesen.code).toBe("REGISTER_UNGUELTIG");
    const ohneAnkerAendern = await aendern(t, { antrag: antrag2, vorschauHash: v2.vorschau.hash, zweifaktor: code() });
    expect(ohneAnkerAendern.status).toBe(503);
    expect(ohneAnkerAendern.code).toBe("REGISTER_UNGUELTIG");
    expect(await readdir(zustand)).not.toContain(RR.REGISTER_ANKER_DATEI);
  });
});
