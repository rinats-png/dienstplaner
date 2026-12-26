/* ==========================================================================
   ANTRÄGE IM SEGMENTWEG — Oberfläche (E-K1, src/app/teilkonflikt.js und teilweg-steuerung.js)

   Die Oberfläche schickt Anträge je Eintrag (`eintraege`), sobald der Server die Fähigkeit `teile.eintraege` meldet, sonst wie bisher als
   ganze Liste (Kernfeld). Bei einem Konflikt gewinnt der Stand des Servers: Die eigene Änderung an diesem Eintrag fällt weg (nie wird
   eine Entscheidung der Planung überschrieben), die Person bekommt einen verständlichen Satz, der Rest geht von selbst hinaus.
   Reine Logik gegen einen nachgebauten Server; der Rumpf läuft zusätzlich durch Formprüfung und Anwendung des echten Servers.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import * as T from "../src/app/teilkonflikt.js";
import * as W from "../src/app/teilweg-steuerung.js";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const V = (c) => c.repeat(32);
let nr = 0;
const neueKennung = () => `pruef-${String(++nr).padStart(6, "0")}`;

const antrag = (id, personId, extra = {}) => ({ id, personId, status: "offen", typ: "abwesenheit", art: "urlaub", von: "2027-02-01", bis: "2027-02-05",
  erstellt: "03.12.2026, 09:00:00", antwort: "", ...extra });
const A0 = antrag("r-alt00001", "a1");
const betrieb = (anfragen = [A0]) => ({ id: "m1", name: "Haus", personen: [{ id: "a1", vorname: "Ana", nachname: "Alt" }], abwesenheiten: [],
  abweichungen: {}, erfassung: {}, anfragen });
const getAntwort = (m, mitFaehigkeit = true, rolle = "mitarbeiter") => ({ bestand: { session: { mandantId: "m1", rolle }, mandanten: [m] }, etag: 7,
  teile: { format: 1, epoche: "e0e0e0e0", versionen: { "kern:anfragen": V("a"), "kern:abwesenheiten": V("b"), "kern:personen": V("c") },
    ...(mitFaehigkeit ? { eintraege: ["anfragen"] } : {}) } });
const mitSitzung = (m) => ({ version: 9, session: { mandantId: "m1", personId: "a1" }, mandanten: [m] });
const start = (faehig = true) => T.teilwegStart(getAntwort(betrieb(), faehig), "m1");
const mitListe = (liste) => mitSitzung(betrieb(liste));

function attrappe({ posts = [], gets = [] } = {}) {
  const log = { posts: [], gets: 0 };
  return { log,
    senden: async (rumpf) => { log.posts.push(kopie(rumpf)); const a = posts.shift(); return typeof a === "function" ? a(rumpf) : a || { status: 200, daten: { ok: true } }; },
    holen: async () => { log.gets += 1; const g = gets.shift(); return typeof g === "function" ? g() : g || { status: 200, daten: getAntwort(betrieb()) }; } };
}
const lauf = (z, bestand, srv, mehr = {}) => W.teilSpeichern(z, { bestand, durch: "Ana Alt", sitzung: "s-eins", neueKennung,
  senden: srv.senden, holen: srv.holen, ...mehr });
const konflikt = (...eintraege) => ({ status: 409, daten: { code: "TEILE_KONFLIKT", konflikt: { kern: [], zellen: [], eintraege }, versionen: {} } });

describe("Delta und Rumpf", () => {
  it("ohne Fähigkeit: ganze Liste als Kernfeld, wie bisher", () => {
    const r = T.deltaBilden(start(false), betrieb([antrag("r-neu00001", "a1"), A0]));
    expect(r.delta.kern.anfragen.basis).toBe(V("a"));
    expect(r.delta.eintraege).toBeUndefined();
    expect(T.teilwegStart(getAntwort(betrieb(), false), "m1").eintraege).toBeUndefined();
  });
  it("mit Fähigkeit: je Eintrag — stellen, ändern, zurückziehen; kein Kernfeld", () => {
    const neu = antrag("r-neu00001", "a1");
    const entschieden = { ...A0, status: "abgelehnt" };
    const z = start();
    expect(z.eintraege).toEqual(["anfragen"]);
    expect(T.deltaBilden(z, betrieb([neu, A0])).delta).toEqual({ kern: {}, zellen: [], eintraege: [{ feld: "anfragen", id: neu.id, alt: null, neu }] });
    expect(T.deltaBilden(z, betrieb([entschieden])).delta.eintraege).toEqual([{ feld: "anfragen", id: A0.id, alt: A0, neu: entschieden }]);
    expect(T.deltaBilden(z, betrieb([])).delta.eintraege).toEqual([{ feld: "anfragen", id: A0.id, alt: A0, neu: null }]);
    expect(T.deltaBilden(z, betrieb([A0]))).toEqual({ leer: true });
  });
  it("mehrere neue Anträge: Reihenfolge so, dass sie vorn in der lokalen Reihenfolge landen", () => {
    const n1 = antrag("r-neu00001", "a1"), n2 = antrag("r-neu00002", "a1");
    const d = T.deltaBilden(start(), betrieb([n2, n1, A0])).delta;
    expect(d.eintraege.map((x) => x.id)).toEqual([n1.id, n2.id]);
    expect(T.segmente(d)).toEqual(["e:anfragen:r-neu00001", "e:anfragen:r-neu00002"]);
  });
  it("Eintrag ohne gültige Kennung oder doppelt: nicht darstellbar (Voll-PUT)", () => {
    expect(T.deltaBilden(start(), betrieb([{ ...A0, id: "a b" }]))).toEqual({ voll: "eintrag:anfragen" });
    expect(T.deltaBilden(start(), betrieb([A0, A0, antrag("r-x0000001", "a1")]))).toEqual({ voll: "eintrag:anfragen" });
    expect(T.deltaBilden(start(), { ...betrieb(), anfragen: "x" })).toEqual({ voll: "form:anfragen" });
  });
  it("ein anderes Kernfeld zusammen mit Einträgen: beides im Rumpf", () => {
    const neu = antrag("r-neu00001", "a1");
    const lokal = { ...betrieb([neu, A0]), abwesenheiten: [{ id: "ab1", personId: "a1", art: "urlaub", von: neu.von, bis: neu.bis }] };
    const d = T.deltaBilden(start(), lokal).delta;
    const r = T.rumpfBauen(start(), d, { durch: "Ana", neueKennung, sitzung: "s" }).rumpf;
    expect(Object.keys(r.kern)).toEqual(["abwesenheiten"]);
    expect(r.eintraege).toEqual({ anfragen: [{ id: neu.id, alt: null, neu }] });
  });
  it("der Rumpf besteht die Formprüfung des Servers und wird dort je Eintrag angewandt", async () => {
    const vorher = { s: process.env.CENTRIC_TEILSPEICHERUNG, a: process.env.CENTRIC_ANTRAG_SEGMENTWEISE };
    process.env.CENTRIC_TEILSPEICHERUNG = "true"; process.env.CENTRIC_ANTRAG_SEGMENTWEISE = "true";
    try {
      const S = await import("../server/lib/teilweg.mjs");
      const neu = antrag("r-neu00001", "a1");
      const r = T.rumpfBauen(start(), T.deltaBilden(start(), betrieb([neu, A0])).delta, { durch: "Ana", neueKennung, sitzung: "s" }).rumpf;
      expect(S.teileFormFehler(r, { rolle: "mitarbeiter", person: "a1" })).toBeNull();
      const a = S.teileAnwenden({ mandanten: [betrieb()] }, "m1", r);
      expect(a.virtuell.mandanten[0].anfragen.map((x) => x.id)).toEqual([neu.id, A0.id]);
    } finally { for (const [k, v] of [["CENTRIC_TEILSPEICHERUNG", vorher.s], ["CENTRIC_ANTRAG_SEGMENTWEISE", vorher.a]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
});

describe("L-01: lokaler Protokolleintrag der Oberfläche (App.jsx mUpd) zwingt nicht in den Voll-PUT", () => {
  const eintrag = { id: "l-1", zeit: "03.12.2026, 09:00:00", text: "Antrag gestellt" };
  const mitProtokoll = (liste) => { const b = mitListe(liste); b.mandanten[0] = { ...b.mandanten[0], protokoll: [eintrag] }; return b; };
  it("Beschäftigte (Protokoll nicht in der Sicht, Basis leer): Delta trägt nur den Antrag, kein Rückfall `feld:protokoll`", () => {
    const neu = antrag("r-neu00001", "a1");
    const r = T.deltaBilden(start(), T.mandantAus(mitProtokoll([neu, A0]), "m1"));
    expect(start().rolle).toBe("mitarbeiter");
    expect(r.voll).toBeUndefined();
    expect(r.delta).toEqual({ kern: {}, zellen: [], eintraege: [{ feld: "anfragen", id: neu.id, alt: null, neu }] });
    expect(JSON.stringify(r.delta)).not.toContain("protokoll");
  });
  it("wer das Protokoll sieht (Basis hat es): ein lokaler Protokolleintrag bleibt ein Rückfall, nie still verworfen", () => {
    const z = T.teilwegStart(getAntwort({ ...betrieb(), protokoll: [] }, true, "leitung"), "m1");
    expect(T.deltaBilden(z, { ...betrieb([A0]), protokoll: [eintrag] })).toEqual({ voll: "feld:protokoll" });
  });
  it("Antrag über den Teilweg (POST mit eintraege.anfragen, kein Voll-PUT) und 409 TEILE_KONFLIKT sauber behandelt", async () => {
    const neu = antrag("r-neu00001", "a1");
    const ok = attrappe();
    const r = await lauf(start(), mitProtokoll([neu, A0]), ok);
    expect(r.ergebnis).toBe("gespeichert");
    expect(ok.log.posts).toHaveLength(1);
    expect(ok.log.posts[0].eintraege.anfragen).toEqual([{ id: neu.id, alt: null, neu }]);
    expect(ok.log.posts[0].kern).toBeUndefined();
    const abgelehnt = { ...A0, status: "abgelehnt", antwort: "Nicht möglich", durch: "Lea Leitung", entschieden: "03.12.2026, 10:00:00" };
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: A0.id, aktuell: abgelehnt }), { status: 200, daten: { ok: true, versionen: {} } }] });
    const k = await lauf(start(), mitProtokoll([neu]), srv);   // neuer Antrag und Zurückziehen von A0, den die Leitung schon abgelehnt hat
    expect(k.ergebnis).toBe("gespeichert");
    expect(srv.log.posts).toHaveLength(2);
    expect(k.hinweise).toHaveLength(1);
    expect(k.bestand.mandanten[0].anfragen.find((x) => x.id === A0.id).status).toBe("abgelehnt");
    expect(k.bestand.mandanten[0].anfragen.some((x) => x.id === neu.id)).toBe(true);
  });
});

describe("Speichern: Fassung des Servers", () => {
  it("Basis und lokaler Stand übernehmen die normalisierte Fassung; die nächste Änderung trägt sie als Erwartungswert", async () => {
    const neu = antrag("r-neu00001", "a1");
    const norm = { ...neu }; delete norm.antwort;
    const srv = attrappe({ posts: [{ status: 200, daten: { ok: true, versionen: {}, epoche: "e0e0e0e0", eintraege: { anfragen: [{ id: neu.id, wert: norm }] } } }] });
    let uebernommen = null;
    const r = await lauf(start(), mitListe([neu, A0]), srv, { uebernehmen: (b) => { uebernommen = b; } });
    expect(r.ergebnis).toBe("gespeichert");
    expect(srv.log.posts[0].eintraege.anfragen).toEqual([{ id: neu.id, alt: null, neu }]);
    expect(uebernommen.mandanten[0].anfragen[0]).toEqual(norm);
    expect(r.teil.basis.anfragen.find((x) => x.id === neu.id)).toEqual(norm);
    /* Zurückziehen: Erwartungswert ist die Fassung des Servers, nicht das Gesendete. */
    const srv2 = attrappe();
    await lauf(r.teil, mitListe([A0]), srv2);
    expect(srv2.log.posts[0].eintraege.anfragen).toEqual([{ id: neu.id, alt: norm, neu: null }]);
  });
  it("hat die Person den Eintrag währenddessen weiter bearbeitet, bleibt ihre Fassung (Delta gegen die neue Basis)", () => {
    const neu = antrag("r-neu00001", "a1"), norm = { ...neu }; delete norm.antwort;
    const weiter = { ...neu, bis: "2027-02-09" };
    expect(T.eintraegeNachSpeichern({ anfragen: [weiter] }, [{ feld: "anfragen", id: neu.id, gesendet: neu, wert: norm }]).anfragen[0]).toEqual(weiter);
    expect(T.eintraegeNachSpeichern({ anfragen: [neu] }, [{ feld: "anfragen", id: neu.id, gesendet: neu, wert: norm }]).anfragen[0]).toEqual(norm);
  });
  it("ohne Antwortfeld `eintraege` (älterer Server) bleibt es bei dem Gesendeten", async () => {
    const neu = antrag("r-neu00001", "a1");
    const r = await lauf(start(), mitListe([neu, A0]), attrappe());
    expect(r.teil.basis.anfragen[0]).toEqual(neu);
  });
});

describe("Konflikt: der Stand des Servers gewinnt, ein Satz, der Rest geht hinaus", () => {
  const abgelehnt = { ...A0, status: "abgelehnt", antwort: "Nicht möglich", durch: "Lea Leitung", entschieden: "03.12.2026, 10:00:00" };
  it("Zurückziehen eines inzwischen entschiedenen Antrags: lokal wieder da, Satz nennt Entscheidung und Person, nichts überschrieben", async () => {
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: A0.id, aktuell: abgelehnt })] });
    let lokalSpaeter = null;
    const r = await lauf(start(), mitListe([]), srv, { uebernehmen: (b) => { lokalSpaeter = b; } });
    expect(srv.log.posts).toHaveLength(1);                       // kein zweiter Versuch: nach dem Verwerfen ist nichts mehr zu senden
    expect(r.ergebnis).toBe("nichts");
    expect(lokalSpaeter.mandanten[0].anfragen).toEqual([abgelehnt]);
    expect(r.hinweise).toHaveLength(1);
    expect(r.hinweise[0]).toContain("inzwischen abgelehnt (Lea Leitung)");
    expect(r.hinweise[0]).toContain("nicht gespeichert");
    expect(r.teil.basis.anfragen).toEqual([abgelehnt]);
    expect(r.teil.phase).toBe("bereit");
    expect(r.teil.unklar).toEqual([]);
  });
  it("der Rest der Anfrage geht in der nächsten Runde hinaus (eigene Anträge bleiben)", async () => {
    const neu = antrag("r-neu00001", "a1");
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: A0.id, aktuell: abgelehnt }), { status: 200, daten: { ok: true, versionen: {} } }] });
    const r = await lauf(start(), mitListe([neu]), srv);   // neu stellen und A0 zurückziehen
    expect(r.ergebnis).toBe("gespeichert");
    expect(srv.log.posts).toHaveLength(2);
    expect(srv.log.posts[0].eintraege.anfragen.map((x) => x.id).sort()).toEqual([A0.id, neu.id].sort());
    expect(srv.log.posts[1].eintraege.anfragen).toEqual([{ id: neu.id, alt: null, neu }]);
    expect(srv.log.posts[1].anfrage).not.toBe(srv.log.posts[0].anfrage);
    expect(r.hinweise).toHaveLength(1);
    expect(r.bestand.mandanten[0].anfragen.map((x) => x.id).sort()).toEqual([neu.id, A0.id].sort());
    expect(r.bestand.mandanten[0].anfragen.find((x) => x.id === A0.id).status).toBe("abgelehnt");
  });
  it("Entscheiden (Ablehnen) eines Antrags, den eine andere Leitung schon genehmigt hat", async () => {
    const genehmigt = { ...A0, status: "genehmigt", durch: "Lea Leitung" };
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: A0.id, aktuell: genehmigt })] });
    const r = await lauf(start(), mitListe([{ ...A0, status: "abgelehnt" }]), srv);
    expect(r.hinweise[0]).toContain("inzwischen genehmigt (Lea Leitung)");
    expect(r.bestand.mandanten[0].anfragen[0].status).toBe("genehmigt");
  });
  it("der Eintrag ist inzwischen entfernt (zurückgezogen): verschwindet lokal, Satz sagt es", async () => {
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: A0.id, aktuell: null })] });
    const r = await lauf(start(), mitListe([{ ...A0, status: "abgelehnt" }]), srv);
    expect(r.hinweise[0]).toContain("zurückgezogen oder entfernt");
    expect(r.bestand.mandanten[0].anfragen).toEqual([]);
  });
  it("Anlegen, obwohl es den Antrag schon gibt (zweites Gerät, Wiederholung): Hinweis „bereits gespeichert“, kein Doppel", async () => {
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: "r-neu00001", aktuell: antrag("r-neu00001", "a1") })] });
    const r = await lauf(start(), mitListe([antrag("r-neu00001", "a1", { notiz: "x" }), A0]), srv);
    expect(r.hinweise[0]).toContain("bereits gespeichert");
    expect(r.bestand.mandanten[0].anfragen.filter((x) => x.id === "r-neu00001")).toHaveLength(1);
  });
  it("ein Konflikt, der keinen eigenen Eintrag nennt, ist nicht deutbar: neu laden wie bisher", async () => {
    const srv = attrappe({ posts: [konflikt({ feld: "anfragen", id: "r-fremd001", aktuell: null })] });
    const r = await lauf(start(), mitListe([]), srv);
    expect(r.ergebnis).toBe("neuLaden");
    expect(r.hinweise).toBeUndefined();
  });
  it("zugleich ein Konflikt auf einer Zelle: die Frage bleibt, der Eintrag ist trotzdem schon auf dem Stand des Servers", async () => {
    const lokal = { ...betrieb([]), abweichungen: { "a1|2026-12-15": "F" } };
    const srv = attrappe({ posts: [{ status: 409, daten: { code: "TEILE_KONFLIKT", versionen: {},
      konflikt: { kern: [], zellen: [{ feld: "abweichungen", k: "a1|2026-12-15", aktuell: "N" }], eintraege: [{ feld: "anfragen", id: A0.id, aktuell: abgelehnt }] } } }] });
    const r = await lauf(start(), mitSitzung(lokal), srv);
    expect(r.ergebnis).toBe("konflikt");
    expect(r.teil.konflikte.map((f) => f.id)).toEqual(["z:abweichungen:a1|2026-12-15"]);
    expect(r.hinweise).toHaveLength(1);
    expect(r.bestand.mandanten[0].anfragen).toEqual([abgelehnt]);
  });
});

describe("Hinweistexte", () => {
  it("je Lage ein klarer Satz", () => {
    const t = (v) => T.eintragHinweisText({ feld: "anfragen", ...v });
    expect(t({ alt: A0, meins: null, aktuell: null })).toMatch(/zurückgezogen oder entfernt/);
    expect(t({ alt: null, meins: A0, aktuell: A0 })).toMatch(/bereits gespeichert/);
    expect(t({ alt: A0, meins: null, aktuell: { ...A0, status: "abgelehnt" } })).toMatch(/inzwischen abgelehnt\./);
    expect(t({ alt: A0, meins: null, aktuell: { ...A0, von: "2027-03-01" } })).toMatch(/inzwischen geändert.*noch einmal/);
    expect(t({ alt: A0, meins: null, aktuell: { ...A0, status: "abgelehnt" } })).toMatch(/Stand des Servers ist übernommen/);
  });
});

describe("Neu aufsetzen mit ausstehenden Einträgen", () => {
  const neu = antrag("r-neu00001", "a1");
  const ausstehend = () => { const z = start(); return { z, lokal: betrieb([neu, A0]) }; };
  it("frischer Stand unverändert: die Anlage bleibt ausstehend", () => {
    const { z, lokal } = ausstehend();
    const n = T.neuAufsetzen(z, getAntwort(betrieb()), lokal);
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.anfragen.map((x) => x.id)).toEqual([neu.id, A0.id]);
    expect(n.hinweise).toBeUndefined();
  });
  it("fremde Änderung an einem anderen Antrag stört nicht und bleibt erhalten", () => {
    const { z, lokal } = ausstehend();
    const fremd = { ...A0, status: "genehmigt", durch: "Lea" };
    const n = T.neuAufsetzen(z, getAntwort(betrieb([fremd])), lokal);
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.anfragen).toEqual([neu, fremd]);
  });
  it("der ausstehende Eintrag wurde inzwischen vom Server geändert: Stand des Servers, Satz, keine Frage", () => {
    const z = start();
    const lokal = betrieb([{ ...A0, status: "abgelehnt" }]);
    const fremd = { ...A0, status: "genehmigt", durch: "Lea" };
    const n = T.neuAufsetzen(z, getAntwort(betrieb([fremd])), lokal);
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.lokal.anfragen).toEqual([fremd]);
    expect(n.hinweise).toHaveLength(1);
  });
  it("war der Ausgang unklar und steht der Antrag nun da: erledigt, ohne Frage und ohne Satz", () => {
    const z = { ...start(), unklar: ["e:anfragen:r-neu00001"] };
    const norm = { ...neu }; delete norm.antwort;
    const n = T.neuAufsetzen(z, getAntwort(betrieb([norm, A0])), betrieb([neu, A0]));
    expect(n.ergebnis).toBe("aufgesetzt");
    expect(n.hinweise).toBeUndefined();
    expect(n.lokal.anfragen).toEqual([norm, A0]);
  });
});
