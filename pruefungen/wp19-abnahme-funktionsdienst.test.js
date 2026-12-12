/* ==========================================================================
   WP-19.13 — Abnahme des Moduls Funktionsdienst (WP-19.8) gegen die Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md,
   Abschnitt 8. Nur synthetische Daten.

   Eine Prüfung je Kriterium, im Namen die Kennung des Nachweises (docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 7).
   Server über den echten Handler server/funktionen/daten.mjs mit Dateiablage im Wegwerfordner. Die Registry bleibt
   unverändert („vorlaeufig“ wie ausgeliefert); der Betriebsschalter für das Modul steht nur in diesem Wegwerfbetrieb an.

     FD-1  OP-Saal mit Soll 3 im Frühdienst, zwei zugeordnet → Hinweis „2 von 3 besetzt“ (Einteilungsprüfung mit der Besetzung aus dem Funktionsplan; die Besetzung aus der echten Schichtzuweisung prüft FD-1b)
     FD-2  Qualifikation „Fachweiterbildung OP“ fehlt → Hinweis mit Regel-ID und Prüfstatus „vorläufig“; vorhanden → keiner
     FD-3  Tagesaufgaben unverändert: das Speichern der Zuordnung berührt nichts außerhalb der Modulfelder
     FD-4  Rollen: Beschäftigte sehen nur den eigenen Funktionsbereich, Betriebsrat keine Einzelzuordnung und keinen Schreibweg;
           Schichtverantwortung schreibt nichts (Rechte unverändert, vorläufig streng)
     FD-5  Negativ: Aufwertung auf „Achtung“ ohne Quelle und Prüfung unmöglich; nie eine Sperre
     FD-6  parallele Zuordnung zweier Planer: zweiter Schreiber 409, nichts überschrieben
     FD-7  Negativ: Zuordnung auf unbekannten Bereich, auf fremde Person und außerhalb des Tagesfensters → 403
     FD-1b Besetzung aus der echten Schichtzuweisung (hindernisBefunde → besetzung()): nur wer in der Schicht steht und dem Bereich
           zugeordnet ist, zählt; der Kandidat, der noch nicht in der Schicht steht, zählt mit
     FD-8  UI 360 px: nur Browser-Abnahme (e2e/wp19-abnahme-funktionsdienst.spec.mjs; modul-abnahme-oberflaeche.test.js rechnet zusätzlich alle zwölf Oberflächen aus den Stilregeln)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { REGELN_BRANCHEN } from "../server/lib/branchenkatalog.mjs";
import { sperrtBefund } from "../server/lib/bestaetigungen.mjs";
import { hindernisBefunde } from "../server/lib/engine/einsatz.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";

const JETZT = "2026-12-10T12:00:00.000Z";
const tagPlus = (n) => new Date(Date.parse(JETZT) + n * 86400000).toISOString().slice(0, 10);
const T1 = tagPlus(3), T2 = tagPlus(4);
const QUALS = [{ id: "q-op", name: "Fachweiterbildung OP", fachkraft: false, gueltigMonate: null, nachweisPflicht: false }];
const BEREICHE = [{ id: "op", name: "OP-Saal", soll: { F: 3 }, qualifikationen: ["q-op"] }, { id: "endo", name: "Endoskopie", soll: { F: 1 }, qualifikationen: [] }];
const FRUEH = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };

const WIRT = "127.0.0.1:3000", RAUM = "wp19abnahmefunktion", ADMIN = "wp19-abnahme-funktion-verwaltung-0123456789";
const CODES = { LT: "FUNK-LEIT-0001", PL: "FUNK-PLAN-0002", PL2: "FUNK-PLAN-0007", SV: "FUNK-SVER-0003", MA: "FUNK-BESC-0004", MA2: "FUNK-BESC-0006", BR: "FUNK-BETR-0005" };
const ROLLE = { LT: ["leitung", "el"], PL: ["planer", "ep"], PL2: ["planer", "ep2"], SV: ["subplaner", "es1"], MA: ["mitarbeiter", "w1"], MA2: ["mitarbeiter", "w3"], BR: ["betriebsrat", "eb"] };
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const T = {};
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.49.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, quals = []) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? "e1" : "ALLE",
  status: "aktiv", qualifikationen: quals, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const startBestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-a", name: "Klinik Abnahme", status: "aktiv", tarif: "pro", branche: "klinik",
  pakete: ["klinik"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { funktionsdienst: { an: true } } },
  einheiten: [{ id: "e1", versatzTage: 0 }], standorte: [], dienstarten: [FRUEH], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  qualifikationen: QUALS, kompetenzen: [], betriebsmittel: [], funktionsbereiche: BEREICHE, funktionsPlan: {},
  personen: [person("el", "leitung"), person("ep", "planer"), person("ep2", "planer"), person("es1", "subplaner"), person("eb", "betriebsrat"),
    person("w1", "mitarbeiter", ["q-op"]), person("w2", "mitarbeiter", []), person("w3", "mitarbeiter", ["q-op"])],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const sitzung = async (k) => {
  const [rolle, personId] = ROLLE[k];
  await kontoSchreiben(laden(), ablageSchluessel(CODES[k]), { name: `Test ${k}`, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: CODES[k] } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const aendern = (d, fn) => { const b = JSON.parse(JSON.stringify(d.bestand)); fn(b.mandanten[0]); return b; };
const speichern = (t, d, fn) => anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(d, fn), etag: d.etag } });
const planVon = async (k = "LT") => ((await lesen(T[k])).bestand.mandanten[0].funktionsPlan || {});
const ohneModul = (m) => {
  const { funktionsbereiche, funktionsPlan, einstellungen, ...rest } = m;
  const { modulprotokoll, branchenmodule, ...uebrig } = einstellungen || {};
  return { ...rest, einstellungen: uebrig };
};  

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp19-abnahme-funktion-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, startBestand(), { durch: "Pruefung" });
  for (const k of Object.keys(CODES)) T[k] = await sitzung(k);
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

/* Die Befunde so, wie die Oberfläche sie rechnet: gespeicherter Stand der Planung, Besetzung des Dienstes aus den zugeordneten Personen. */
const befundeFuer = async (personId, tag, k = "PL") => {
  const m = (await lesen(T[k])).bestand.mandanten[0];
  const imDienst = m.personen.filter((p) => m.funktionsPlan && m.funktionsPlan[`${p.id}|${tag}`]);
  const p = m.personen.find((x) => x.id === personId);
  const alle = einteilungsBefunde(m, p, FRUEH, tag, { dienstAm: () => null, alleinOhnePartner: () => false, heute: tag, branchen: { personenImDienst: () => imDienst } });
  return alle.filter((b) => b.regel === "branche" && /^FUNKTION-/.test(b.regelId));
};

describe("FD-1 Besetzung: OP-Saal mit Soll 3, zwei zugeordnet", () => {
  it("die Planung ordnet zwei Personen dem OP-Saal zu (200, genau diese Zuordnung im Stand)", async () => {
    const g = await lesen(T.PL);
    const w = await speichern(T.PL, g, (m) => { m.funktionsPlan = { [`w1|${T1}`]: "op", [`w2|${T1}`]: "op" }; });
    expect(w.status, w.roh).toBe(200);
    expect(await planVon("LT")).toEqual({ [`w1|${T1}`]: "op", [`w2|${T1}`]: "op" });
  });
  it("Hinweis „2 von 3 besetzt“ (Regel FUNKTION-BESETZUNG-01, Stufe hinweis, Befundart branche), sperrt nie, nennt keine Person", async () => {
    for (const id of ["w1", "w2"]) {
      const b = (await befundeFuer(id, T1)).filter((x) => x.regelId === "FUNKTION-BESETZUNG-01");
      expect(b, id).toHaveLength(1);
      expect(b[0]).toMatchObject({ stufe: "hinweis", art: "branche", text: "Funktionsbereich OP-Saal: 2 von 3 besetzt" });
      expect(sperrtBefund(b[0].regel)).toBe(false);
      expect(JSON.stringify(b[0])).not.toMatch(/Nw1|Nw2|Vw1|Vw2/);
    }
  });
  it("Bereich ohne Soll im Dienst und Person ohne Zuordnung: kein Hinweis", async () => {
    expect(await befundeFuer("w3", T1)).toEqual([]);
    expect(await befundeFuer("w1", T2)).toEqual([]);
  });
});

describe("FD-1b Besetzung aus der echten Schichtzuweisung (hindernisBefunde → besetzung())", () => {
  /* Der Weg der Oberfläche und der Ersatzsuche: die Besetzung des Dienstes kommt aus Schichtfolge und Abweichungen, nicht aus dem Funktionsplan. */
  const kandidat = async (personId, schicht, plan) => {
    const m = JSON.parse(JSON.stringify((await lesen(T.PL)).bestand.mandanten[0]));
    m.abweichungen = Object.fromEntries(schicht.map((id) => [`${id}|${T1}`, "F"]));
    m.funktionsPlan = Object.fromEntries(plan.map((id) => [`${id}|${T1}`, "op"]));
    const p = m.personen.find((x) => x.id === personId);
    return hindernisBefunde(m, p, T1, m.dienstarten.find((d) => d.id === "F"), undefined).filter((b) => /^FUNKTION-/.test(b.regelId || ""));
  };
  it("Kandidat w2 (noch nicht in der Schicht) kommt zu w1 (Schicht, Bereich OP): 2 von 3 besetzt; w3 mit Planeintrag, aber ohne Schicht, zählt nicht", async () => {
    const b = await kandidat("w2", ["w1"], ["w1", "w2", "w3"]);
    const bes = b.filter((x) => x.regelId === "FUNKTION-BESETZUNG-01");
    expect(bes).toHaveLength(1);
    expect(bes[0]).toMatchObject({ stufe: "hinweis", art: "branche", sperrt: false });
    expect(bes[0].text).toBe("Funktionsbereich OP-Saal: 2 von 3 besetzt");
  });
  it("mit w3 in der Schicht und im Bereich: 3 von 3, kein Besetzungshinweis; die fehlende Qualifikation des Kandidaten w2 bleibt ein Hinweis", async () => {
    const b = await kandidat("w2", ["w1", "w3"], ["w1", "w2", "w3"]);
    expect(b.filter((x) => x.regelId === "FUNKTION-BESETZUNG-01")).toEqual([]);
    const q = b.filter((x) => x.regelId === "FUNKTION-QUAL-01");
    expect(q).toHaveLength(1);
    expect(q[0].text).toMatch(/Fachweiterbildung OP/);
    expect(q[0].sperrt).toBe(false);
  });
  it("in der Schicht, aber einem anderen Bereich zugeordnet (oder keinem): zählt nicht", async () => {
    const m = JSON.parse(JSON.stringify((await lesen(T.PL)).bestand.mandanten[0]));
    m.abweichungen = { [`w1|${T1}`]: "F", [`w3|${T1}`]: "F" };
    m.funktionsPlan = { [`w1|${T1}`]: "op", [`w2|${T1}`]: "op", [`w3|${T1}`]: "endo" };
    const p = m.personen.find((x) => x.id === "w2");
    const bes = hindernisBefunde(m, p, T1, m.dienstarten.find((d) => d.id === "F"), undefined).filter((x) => x.regelId === "FUNKTION-BESETZUNG-01");
    expect(bes.map((x) => x.text)).toEqual(["Funktionsbereich OP-Saal: 2 von 3 besetzt"]);
  });
  it("Die Anbindung zählt die geprüfte Person auch dann, wenn die Besetzung des Aufrufers sie nicht enthält (branchenBefunde direkt)", async () => {
    const m = (await lesen(T.PL)).bestand.mandanten[0];
    const p = m.personen.find((x) => x.id === "w1");
    const b = branchenBefunde({ ...m, funktionsPlan: { [`w1|${T1}`]: "op" } }, m.dienstarten.find((d) => d.id === "F"), T1,
      { personenImDienst: () => [], person: p, qualGueltig: () => true, heute: T1 }).filter((x) => /^FUNKTION-/.test(x.regelId || ""));
    expect(b.map((x) => x.text)).toEqual(["Funktionsbereich OP-Saal: 1 von 3 besetzt"]);
  });
});

describe("FD-2 Qualifikation „Fachweiterbildung OP“", () => {
  it("w2 ohne die Qualifikation: Hinweis mit Regel-ID FUNKTION-QUAL-01 und Prüfstatus „vorläufig“ (Quelle: Vorgabe des Betriebs, vorläufig); w1 mit ihr: keiner", async () => {
    const q2 = (await befundeFuer("w2", T1)).filter((x) => x.regelId === "FUNKTION-QUAL-01");
    expect(q2).toHaveLength(1);
    expect(q2[0]).toMatchObject({ stufe: "hinweis", art: "branche" });
    expect(q2[0].text).toMatch(/Fachweiterbildung OP/);
    expect(q2[0].quelle).toMatch(/vorläufig/);
    expect(REGELN_BRANCHEN.find((r) => r.id === "FUNKTION-QUAL-01").pruefstatus, "Katalog: provisional").toBe("provisional");
    expect(REGELN_BRANCHEN.find((r) => r.id === "FUNKTION-BESETZUNG-01").pruefstatus).toBe("provisional");
    expect(sperrtBefund(q2[0].regel)).toBe(false);
    expect((await befundeFuer("w1", T1)).filter((x) => x.regelId === "FUNKTION-QUAL-01")).toEqual([]);
  });
  it("vollständig besetzt und qualifiziert (drei Personen mit Qualifikation): kein Funktionsbefund; danach Ausgangsstand wiederhergestellt", async () => {
    const g = await lesen(T.PL);
    const w = await speichern(T.PL, g, (m) => { m.personen.find((p) => p.id === "w2").qualifikationen = ["q-op"]; m.funktionsPlan = { ...m.funktionsPlan, [`w3|${T1}`]: "op" }; });
    try {
      expect(w.status, w.roh).toBe(200);
      for (const id of ["w1", "w2", "w3"]) expect(await befundeFuer(id, T1), id).toEqual([]);
    } finally {
      const g2 = await lesen(T.PL);
      const z = await speichern(T.PL, g2, (x) => { x.personen.find((p) => p.id === "w2").qualifikationen = []; x.funktionsPlan = { [`w1|${T1}`]: "op", [`w2|${T1}`]: "op" }; });
      expect(z.status, z.roh).toBe(200);
    }
  });
});

describe("FD-3 Tagesaufgaben und übrige Daten unverändert", () => {
  it("das Speichern der Zuordnung ändert außer den Modulfeldern und dem Modulprotokoll nichts im Betrieb (übrige Einstellungen eingeschlossen)", async () => {
    const vorher = (await lesen(T.LT)).bestand.mandanten[0];
    const g = await lesen(T.PL);
    expect((await speichern(T.PL, g, (m) => { m.funktionsPlan = { ...m.funktionsPlan, [`w3|${T2}`]: "endo" }; })).status).toBe(200);
    const nachher = (await lesen(T.LT)).bestand.mandanten[0];
    expect(ohneModul(nachher)).toEqual(ohneModul(vorher));
    expect(nachher.funktionsPlan[`w3|${T2}`]).toBe("endo");
    const g2 = await lesen(T.PL);
    expect((await speichern(T.PL, g2, (m) => { delete m.funktionsPlan[`w3|${T2}`]; })).status).toBe(200);
  });
});

describe("FD-4 Rollen", () => {
  it("Beschäftigte (w1) erhalten die Bereiche und nur den eigenen Eintrag, keine Zuordnung anderer Personen", async () => {
    const d = await lesen(T.MA);
    const m = d.bestand.mandanten[0];
    expect(Object.keys(m.funktionsPlan || {})).toEqual([`w1|${T1}`]);
    expect(m.funktionsbereiche || [], "die Bereichsliste (Namen, Soll) erhalten Beschäftigte nicht (Matrix: nichts); nur die Kennung des eigenen Bereichs steht im Plan").toEqual([]);
    expect((await lesen(T.LT)).bestand.mandanten[0].funktionsbereiche.map((b) => b.id), "Gegenprobe: die Leitung sieht die Bereiche").toEqual(["op", "endo"]);
    expect(JSON.stringify(d.bestand)).not.toContain(`w2|${T1}`);
  });
  it("Betriebsrat: keine Einzelzuordnung und kein Schreibweg (403), der Stand bleibt", async () => {
    const vorher = await planVon();
    const d = await lesen(T.BR);
    expect(d.bestand.mandanten[0].funktionsPlan || {}).toEqual({});
    expect((await speichern(T.BR, d, (x) => { x.funktionsPlan = { [`w3|${T1}`]: "op" }; })).status).toBe(403);
    expect(await planVon()).toEqual(vorher);
  });
  it("Schichtverantwortung und Beschäftigte: Schreibversuch an der Zuordnung wirkungslos oder abgewiesen, der Stand bleibt", async () => {
    const vorher = await planVon();
    const sv = await speichern(T.SV, await lesen(T.SV), (x) => { x.funktionsPlan = { ...x.funktionsPlan, [`w3|${T1}`]: "op" }; });
    expect([200, 403], sv.roh).toContain(sv.status);
    const ma = await speichern(T.MA, await lesen(T.MA), (x) => { x.funktionsPlan = { [`w1|${T1}`]: "endo" }; });
    expect([200, 403], ma.roh).toContain(ma.status);
    expect(await planVon()).toEqual(vorher);
  });
  it("Planung ändert die Funktionsbereiche nicht (nur Leitung), die Leitung darf sie ändern", async () => {
    const pl = await speichern(T.PL, await lesen(T.PL), (x) => { x.funktionsbereiche = [...x.funktionsbereiche, { id: "neu", name: "Neu", soll: { F: 1 } }]; });
    expect(pl.status, pl.roh).toBe(403);
    const lt = await speichern(T.LT, await lesen(T.LT), (x) => { x.funktionsbereiche = [...x.funktionsbereiche, { id: "neu", name: "Neu", soll: { F: 1 } }]; });
    expect(lt.status, lt.roh).toBe(200);
    const lt2 = await speichern(T.LT, await lesen(T.LT), (x) => { x.funktionsbereiche = x.funktionsbereiche.filter((b) => b.id !== "neu"); });
    expect(lt2.status, lt2.roh).toBe(200);
  });
});

describe("FD-5 Aufwertung ohne Quelle ist unmöglich", () => {
  const GEPRUEFT = { stufe: "achtung", pruefstatus: "geprueft", quelle: "Betriebsvereinbarung OP 2026", fundstelle: "Abschnitt 4", version: "1", gueltigAb: "2026-01-01", geprueftAm: "2026-11-30" };
  const besetzung = async (regelwert) => {
    const m = (await lesen(T.PL)).bestand.mandanten[0];
    const mit = { ...m, einstellungen: { ...m.einstellungen, regelwerte: regelwert ? { "FUNKTION-BESETZUNG-01": regelwert } : {} } };
    const p = mit.personen.find((x) => x.id === "w1");
    const imDienst = mit.personen.filter((x) => mit.funktionsPlan[`${x.id}|${T1}`]);
    return einteilungsBefunde(mit, p, FRUEH, T1, { dienstAm: () => null, alleinOhnePartner: () => false, heute: T1, branchen: { personenImDienst: () => imDienst } })
      .filter((x) => x.regelId === "FUNKTION-BESETZUNG-01");
  };
  it("Kontrolle: ohne Regelwert Hinweis; mit geprüftem Wert (Quelle, Fundstelle, Fassung, gültig ab) „Achtung“ mit der Quelle im Befund — nie eine Sperre", async () => {
    const [h] = await besetzung(null);
    expect(h).toMatchObject({ stufe: "hinweis" });
    expect(h.quelle).toMatch(/vorläufig/);
    const [a] = await besetzung(GEPRUEFT);
    expect(a.stufe).toBe("achtung");
    expect(a.quelle).toMatch(/Betriebsvereinbarung OP 2026/);
    expect(sperrtBefund(a.regel)).toBe(false);
  });
  it("„Achtung“ ohne Prüfung, ohne Quelle, ohne Fundstelle, ohne Fassung, ohne Gültigkeit, vor Gültigkeit, zurückgezogen oder als „recht“: bleibt Hinweis", async () => {
    const faelle = {
      "nur vorläufig": { ...GEPRUEFT, pruefstatus: "vorlaeufig" },
      "ohne Quelle": { ...GEPRUEFT, quelle: "" },
      "ohne Fundstelle": { ...GEPRUEFT, fundstelle: undefined },
      "ohne Fassung": { ...GEPRUEFT, version: null },
      "ohne gültig ab": { ...GEPRUEFT, gueltigAb: null },
      "ohne Prüfzeitpunkt": { ...GEPRUEFT, geprueftAm: undefined },
      "noch nicht gültig": { ...GEPRUEFT, gueltigAb: "2027-01-01" },
      "zurückgezogen": { ...GEPRUEFT, pruefstatus: "zurueckgezogen" },
      "Stufe recht": { ...GEPRUEFT, stufe: "recht" },
    };
    for (const [name, rw] of Object.entries(faelle)) {
      const [b] = await besetzung(rw);
      expect(b.stufe, name).toBe("hinweis");
      expect(b.quelle, name).toMatch(/vorläufig/);
    }
  });
});

describe("FD-6 Parallele Zuordnung zweier Planer", () => {
  it("beide lesen denselben Stand; der erste speichert (200), der zweite mit altem Stand bekommt 409; nach neuem Lesen gehen beide Änderungen durch, nichts wird überschrieben", async () => {
    const a = await lesen(T.PL), b = await lesen(T.PL2);
    const wa = await speichern(T.PL, a, (m) => { m.funktionsPlan = { ...m.funktionsPlan, [`w3|${T2}`]: "op" }; });
    expect(wa.status, wa.roh).toBe(200);
    const wb = await speichern(T.PL2, b, (m) => { m.funktionsPlan = { ...m.funktionsPlan, [`w2|${T2}`]: "endo" }; });
    expect(wb.status).toBe(409);
    expect(wb.fehler).toBe("konflikt");
    expect((await planVon())[`w2|${T2}`], "der Stand des zweiten ist nicht stillschweigend übernommen").toBeUndefined();
    const b2 = await lesen(T.PL2);
    const wb2 = await speichern(T.PL2, b2, (m) => { m.funktionsPlan = { ...m.funktionsPlan, [`w2|${T2}`]: "endo" }; });
    expect(wb2.status, wb2.roh).toBe(200);
    const p = await planVon();
    expect(p[`w3|${T2}`], "Eintrag des ersten Planers bleibt").toBe("op");
    expect(p[`w2|${T2}`]).toBe("endo");
    expect(p[`w1|${T1}`] && p[`w2|${T1}`], "Zuordnungen vom ersten Tag unverändert").toBe("op");
    const g = await lesen(T.PL);
    expect((await speichern(T.PL, g, (m) => { delete m.funktionsPlan[`w3|${T2}`]; delete m.funktionsPlan[`w2|${T2}`]; })).status).toBe(200);
  });
});

describe("FD-7 Negativfälle des Schreibwegs", () => {
  it("unbekannter Bereich, Person außerhalb des Betriebs, Tag außerhalb des Fensters (±731 Tage): 403, der Stand bleibt", async () => {
    const vorher = await planVon();
    for (const [schluessel, bereich] of [[`w1|${T2}`, "gibt-es-nicht"], [`fremd|${T2}`, "op"], [`w1|${tagPlus(5000)}`, "op"], [`w1|kein-tag`, "op"]]) {
      const w = await speichern(T.PL, await lesen(T.PL), (m) => { m.funktionsPlan = { ...m.funktionsPlan, [schluessel]: bereich }; });
      expect(w.status, `${schluessel}: ${w.roh}`).toBe(403);
    }
    expect(await planVon()).toEqual(vorher);
  });
  it("Bereich löschen, solange Personen zugeordnet sind: abgewiesen (Waisenschutz)", async () => {
    const w = await speichern(T.LT, await lesen(T.LT), (m) => { m.funktionsbereiche = m.funktionsbereiche.filter((b) => b.id !== "op"); });
    expect(w.status, w.roh).toBe(403);
    expect(w.roh).toMatch(/noch Personen eingeteilt/);
  });
});
