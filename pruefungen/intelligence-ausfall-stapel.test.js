/* ==========================================================================
   AUSFALL-VORSCHLAG — STAPEL (Punkt 11 im Kopf von server/lib/intelligence/funktionen/ausfallvorschlag.mjs)

   Eine Grippewelle (z. B. 15 Ausfälle über je 5 Tage) wird in EINEM Aufruf ohne Fehler verarbeitet. Alle Ausfälle der Anfrage laufen auf einem
   gemeinsamen gedachten Stand: Geprüft mit erfundenen Daten über den echten serverseitigen Kern (ausfallVorschlag):
   1. Dieselbe Person wird für zwei Ausfälle am selben Tag nie zweimal vorgemerkt (kein doppelter Ersatz).
   2. Wer in der Anfrage selbst ausfällt, ist an seinen Tagen nie Kandidat für einen anderen Ausfall (auch ohne Dienst am Tag).
   3. Die Vormerkung gilt für die Folgetage: Ruhezeit (§ 5 ArbZG) und Dienste in Folge sehen die Vormerkung der früheren Tage.
   4. Eine Wiederholung derselben Person und desselben Tags ist dieselbe Antwort, keine zweite Vormerkung.
   5. Ein einzelner Ausfall bleibt wie zuvor (keine Vormerkung im Ergebnis); die Ausgabe hängt nicht von der Reihenfolge der Anfrage ab.
   6. Die Grippewelle (75 Personentage) läuft ohne Fehler durch, gibt zwischen den Tagen die Ereignisschleife frei und ändert nichts am Bestand.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { ausfallVorschlag, AUSFALL_GRENZEN } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";
import { deepFreeze } from "../server/lib/intelligence/felder.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const HEUTE = "2026-11-02";
/* Montag: die Folgetage berühren in den ersten Tagen keinen Sonntag. */
const TAG = "2026-11-09";
const T = (n) => addDays(TAG, n);
const P = (id, vn, nn, extra = {}) => ({ id, vorname: vn, nachname: nn, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (personen, abweichungen, extra = {}) => ({
  id: "m1", name: "Testheim", einheiten: [{ id: "e1", name: "Station" }], bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, qualifikationen: [],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  personen: [P("l1", "Lena", "Brandt", { rolle: "leitung", imSchichtdienst: false }), ...personen],
  abweichungen, abwesenheiten: [], krankmeldungen: [], klaerung: [], notizen: {}, ...extra,
});
const ruf = (b, ausfaelle, extra = {}) => ausfallVorschlag({ ausgeschlossenAm: () => [], sitzung: S.leitung, anfrage: { ausfaelle }, heute: HEUTE,
  ladeBestand: async () => bestand(b), schalter: AN, funktionenFreigegeben: ["F3"], ...extra });
const vorgemerkte = (r) => r.ergebnisse.flatMap((e) => [...e.direkt.filter((k) => k.vorgemerkt), ...e.wege.filter((w) => w.vorgemerkt).flatMap((w) => w.schritte)]
  .map((k) => `${k.personId}|${e.datum}`));

describe("Stapel: ein gemeinsamer Bestand", () => {
  /* x1, x2, x3 fallen am Montag aus (Früh); k1, k2 sind frei; z1 ist krank gemeldet ohne Dienst am Montag. */
  const b = () => betrieb([P("x1", "Xaver", "Eins"), P("x2", "Xenia", "Zwei"), P("x3", "Xaver", "Drei"), P("k1", "Karla", "Eins"), P("k2", "Kurt", "Zwei"), P("z1", "Zora", "Ohne")],
    { [`x1|${TAG}`]: "F", [`x2|${TAG}`]: "F", [`x3|${TAG}`]: "F" });

  it("zwei Ausfälle am selben Tag: niemand wird zweimal vorgemerkt, und der zweite Ausfall sieht die Vormerkung des ersten", async () => {
    const r = await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }]);
    const [e1, e2] = r.ergebnisse;
    expect(e1.status).toBe("ok"); expect(e2.status).toBe("ok");
    const erster = e1.direkt.find((k) => k.vorgemerkt);
    expect(erster).toBeTruthy();
    expect(e1.direkt.filter((k) => k.vorgemerkt)).toHaveLength(1);
    expect(e2.direkt.map((k) => k.personId)).not.toContain(erster.personId);
    const z = vorgemerkte(r);
    expect(new Set(z).size).toBe(z.length);
    expect(z).toHaveLength(2);
  });
  it("vier Ausfälle, drei freie Kräfte: die Listen schrumpfen 3, 2, 1, 0; jede freie Kraft wird genau einmal vorgemerkt", async () => {
    const bb = b(); bb.personen.push(P("x4", "Xaver", "Vier")); bb.abweichungen[`x4|${TAG}`] = "F";
    const r = await ruf(bb, ["x1", "x2", "x3", "x4"].map((personId) => ({ personId, von: TAG })));
    for (const e of r.ergebnisse) for (const k of [...e.direkt, ...e.nahe]) expect(["x1", "x2", "x3", "x4"], "ein Ausfall ist nie Kandidat").not.toContain(k.personId);
    expect(r.ergebnisse.map((e) => e.direkt.length)).toEqual([3, 2, 1, 0]);
    const z = vorgemerkte(r);
    expect(z.map((x) => x.split("|")[0]).sort()).toEqual(["k1", "k2", "z1"]);
    expect(r.ergebnisse[3].abweichung).toMatchObject({ aussage: "nicht_loesbar_ohne_regelabweichung" });
  });
  it("wer in der Anfrage ausfällt, ist auch ohne Dienst am Tag kein Kandidat für einen anderen Ausfall", async () => {
    const r = await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "z1", von: TAG }]);
    expect(r.ergebnisse[1].status).toBe("kein_dienst");
    for (const k of [...r.ergebnisse[0].direkt, ...r.ergebnisse[0].nahe]) expect(k.personId).not.toBe("z1");
    /* Gegenprobe: ohne die Nennung von z1 ist z1 ein Kandidat. */
    const ohne = await ruf(b(), [{ personId: "x1", von: TAG }]);
    expect([...ohne.ergebnisse[0].direkt, ...ohne.ergebnisse[0].nahe].map((k) => k.personId)).toContain("z1");
  });
  it("Wiederholung derselben Person und desselben Tags: dieselbe Antwort, keine zweite Vormerkung", async () => {
    const r = await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }, { personId: "x1", von: TAG }]);
    expect(r.ergebnisse[2]).toEqual(r.ergebnisse[0]);
    /* Der dritte Eintrag ist nur die Kopie des ersten: es gibt genau zwei verschiedene Vormerkungen, nicht drei. */
    expect(new Set(vorgemerkte(r)).size).toBe(2);
    expect(vorgemerkte({ ergebnisse: r.ergebnisse.slice(0, 2) })).toHaveLength(2);
  });
  it("ein einzelner Ausfall trägt keine Vormerkung (Ausgabe wie zuvor)", async () => {
    const r = await ruf(b(), [{ personId: "x1", von: TAG }]);
    expect(JSON.stringify(r)).not.toContain("vorgemerkt");
  });
  it("die Ausgabe hängt nicht von der Reihenfolge der Anfrage ab (nur die Reihenfolge der Einträge folgt der Anfrage)", async () => {
    const a = await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }, { personId: "x3", von: TAG }]);
    const c = await ruf(b(), [{ personId: "x3", von: TAG }, { personId: "x1", von: TAG }, { personId: "x2", von: TAG }]);
    const je = (r) => Object.fromEntries(r.ergebnisse.map((e) => [e.personId, e]));
    expect(je(c)).toEqual(je(a));
    expect(await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }])).toEqual(await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }]));
  });
  it("offene Fälle schließen wie zuvor aus (ein Aufruf je Tag, nicht je Person)", async () => {
    const ausgeschlossenAm = vi.fn((_sicht, tag) => (tag === TAG ? ["k1"] : []));
    const r = await ruf(b(), [{ personId: "x1", von: TAG }, { personId: "x2", von: TAG }, { personId: "x3", von: TAG }], { ausgeschlossenAm });
    for (const e of r.ergebnisse) for (const k of [...e.direkt, ...e.nahe]) expect(k.personId).not.toBe("k1");
    expect(ausgeschlossenAm.mock.calls.filter((c) => c[1] === TAG)).toHaveLength(1);
  });
});

describe("Stapel: Ruhezeit und Folgetage sehen die Vormerkung", () => {
  /* x1 fällt am Montag im Spätdienst aus und am Dienstag im Frühdienst. Wer Montag Spät vorgemerkt wird, hat am Dienstag vor dem Frühdienst nur 8 Stunden Ruhe. */
  const b = () => betrieb([P("x1", "Xaver", "Eins"), P("k1", "Karla", "Eins"), P("k2", "Kurt", "Zwei")], { [`x1|${TAG}`]: "S", [`x1|${T(1)}`]: "F" });

  it("wer am Montag für den Spätdienst vorgemerkt ist, ist am Dienstag für den Frühdienst nicht mehr direkt", async () => {
    const r = await ruf(b(), [{ personId: "x1", von: TAG, bis: T(1) }]);
    expect(r.ergebnisse.map((e) => e.dienst.id)).toEqual(["S", "F"]);
    const montag = r.ergebnisse[0].direkt.find((k) => k.vorgemerkt);
    expect(montag).toBeTruthy();
    expect(r.ergebnisse[1].direkt.map((k) => k.personId)).not.toContain(montag.personId);
    expect(r.ergebnisse[1].nahe.map((k) => k.personId)).toContain(montag.personId);
    const nahe = r.ergebnisse[1].nahe.find((k) => k.personId === montag.personId);
    expect(nahe.hinderung).toBe("ruhezeitGesetz");
    expect(nahe.spielraumMin).toBe(180);
  });
  it("einzeln gerechnet (ohne Stapel) ist derselbe Mensch am Dienstag noch direkt: der Unterschied kommt allein aus der Vormerkung", async () => {
    const einzeln = await ruf(b(), [{ personId: "x1", von: T(1) }]);
    expect(einzeln.ergebnisse[0].direkt.map((k) => k.personId)).toEqual(expect.arrayContaining(["k1", "k2"]));
  });
});

describe("Stapel: Grippewelle 15 Ausfälle über je 5 Tage", () => {
  const PERSONEN = Array.from({ length: 15 }, (_, i) => `a${String(i).padStart(2, "0")}`);
  const welle = () => {
    const abw = {};
    for (const [i, id] of PERSONEN.entries()) for (let n = 0; n < 5; n++) abw[`${id}|${T(n)}`] = i % 2 ? "S" : "F";
    const frei = Array.from({ length: 40 }, (_, i) => P(`f${String(i).padStart(2, "0")}`, "Frei", `K${i}`));
    return betrieb([...PERSONEN.map((id) => P(id, "Aus", id)), ...frei], abw);
  };
  const ausfaelle = PERSONEN.map((personId) => ({ personId, von: TAG, bis: T(4) }));

  it("ein Aufruf mit 75 Personentagen liefert alle 75 Einträge ohne Fehler, ohne Doppelvergabe, ohne Ausgefallene als Ersatz", async () => {
    expect(PERSONEN.length * 5).toBeLessThanOrEqual(AUSFALL_GRENZEN.tageGesamt);
    const r = await ruf(deepFreeze(welle()), ausfaelle);
    expect(r.ergebnisse).toHaveLength(75);
    expect(r.ergebnisse.every((e) => e.status === "ok")).toBe(true);
    const z = vorgemerkte(r);
    expect(z).toHaveLength(75);
    expect(new Set(z).size).toBe(75);
    for (const e of r.ergebnisse) for (const k of [...e.direkt, ...e.nahe]) expect(PERSONEN, "ein Ausfall ist nie Ersatz").not.toContain(k.personId);
    /* Je Tag: jede vorgemerkte Person genau einmal (nie zwei Dienste am selben Tag). */
    for (let n = 0; n < 5; n++) {
      const tag = z.filter((x) => x.endsWith(`|${T(n)}`)).map((x) => x.split("|")[0]);
      expect(new Set(tag).size).toBe(tag.length);
    }
  });
  it("gibt zwischen den Ausfalltagen die Ereignisschleife frei (andere Anfragen warten nicht auf die ganze Rechnung)", async () => {
    let ticks = 0, fertig = false;
    const tick = () => { if (!fertig) { ticks++; setImmediate(tick); } };
    setImmediate(tick);
    await ruf(welle(), ausfaelle.slice(0, 3));
    fertig = true;
    expect(ticks).toBeGreaterThanOrEqual(10);
  });
  it("zu viel in einem Aufruf bleibt ein klarer Fehler (nicht still gekürzt)", async () => {
    const zuViel = Array.from({ length: 21 }, (_, i) => ({ personId: PERSONEN[i % 15], von: T(i % 5), bis: T(i % 5 + 4) }));
    await expect(ruf(welle(), zuViel)).rejects.toMatchObject({ code: "KI_EINGABE" });
  });
});

describe("Stapel: die Übernahme der Zwischenergebnisse je Person ändert kein Ergebnis", () => {
  afterEach(() => { vi.doUnmock("../server/lib/engine/plan.mjs"); vi.resetModules(); });
  const heute = "2026-12-17";
  const jeden = async (kern, bestandsdaten, mandant) => {
    const von = addDays(heute, 1);
    const ids = mandant.personen.filter((p) => p.rolle === "mitarbeiter" && mandant.abweichungen[`${p.id}|${von}`]).slice(0, 8).map((p) => p.id);
    return kern.ausfallVorschlag({ ausgeschlossenAm: () => [], sitzung: { rolle: "planer", person: "PLA001", bestand: "raum", betrieb: 0 }, heute, schalter: AN,
      funktionenFreigegeben: ["F3"], ladeBestand: async () => bestandsdaten, anfrage: { ausfaelle: ids.map((personId) => ({ personId, von, bis: addDays(von, 2) })) } });
  };
  it("synthetischer Pflegebetrieb mit 200 Personen: 8 Ausfälle über je 3 Tage, mit Tauschwegen, gleich mit und ohne Übernahme", async () => {
    const { pflegebetriebBauen } = await import("../werkzeug/pflegebetrieb-synthetisch.mjs");
    const b = pflegebetriebBauen({ n: 200, heute });
    const mit = await jeden(await import("../server/lib/intelligence/funktionen/ausfallvorschlag.mjs"), b.bestand, b.mandant);
    expect(mit.ergebnisse).toHaveLength(24);
    expect(mit.ergebnisse.some((e) => e.wege.length > 0), "die Probe muss einen Tauschweg enthalten").toBe(true);
    expect(vorgemerkte(mit).length).toBeGreaterThan(10);
    vi.resetModules();
    const uebernahmen = vi.fn(() => 0);
    vi.doMock("../server/lib/engine/plan.mjs", async (orig) => ({ ...(await orig()), personenSpeicherUebernehmen: uebernahmen }));
    const ohne = await jeden(await import("../server/lib/intelligence/funktionen/ausfallvorschlag.mjs"), b.bestand, b.mandant);
    expect(uebernahmen).toHaveBeenCalled();
    expect(ohne).toEqual(mit);
  }, 120000);
  it("mit einer Dienstart „Posten“ (Besetzung hängt von anderen Personen ab) wird nichts übernommen", async () => {
    const { personenSpeicherUebernehmen, kontoPrognose, cache } = await import("../server/lib/engine/plan.mjs");
    const m = { ...betrieb([P("x1", "Xaver", "Eins"), P("k1", "Karla", "Eins")], {}), abwesenheiten: [] };
    const a = { ...m }, c = { ...m };
    kontoPrognose(a, a.personen[1], "2026-11");
    expect(cache(a).map.size).toBeGreaterThan(0);
    expect(personenSpeicherUebernehmen(a, c, new Set())).toBeGreaterThan(0);
    const d = { ...m }, e = { ...m, dienstarten: [...m.dienstarten, { id: "P", kurz: "P", name: "Posten", start: "06:00", ende: "14:00", posten: true, quelle: "F" }] };
    kontoPrognose(e, e.personen[1], "2026-11");
    expect(personenSpeicherUebernehmen(e, d, new Set())).toBe(0);
    expect(personenSpeicherUebernehmen(a, { ...m }, new Set(["x1", "k1", "l1"]))).toBe(0);
  });
});
