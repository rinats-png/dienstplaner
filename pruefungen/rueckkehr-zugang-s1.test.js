/* ==========================================================================
   Rückkehr ausgeschiedener Personen (Stabilisierung S1): Der Personendatensatz darf zurückkommen, ein beendeter Zugang
   nicht. Geprüft wird jeder Weg, auf dem eine Person wieder gilt, über die echten Handler; danach der berechtigte Weg
   zurück (neue Einladung der Leitung). Synthetische Daten, feste Daten in der Vergangenheit.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { aufbauen, adresse, GUT } from "./hilfen/szenario.mjs";
import { pushSchluessel } from "../server/lib/versand.mjs";
import { austrittZugangText } from "../src/ansichten/personalakte.jsx";
import { BESTAETIGUNG } from "../src/sicherungen-ui.js";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const FORT = "2024-03-31";

let Z, einladung, kontoSchreiben, ablageSchluessel;
beforeAll(async () => {
  Z = await aufbauen("rueckkehr");
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });

const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];
const person = async (raum, id = "p_2") => (await gespeichert(raum)).personen.find((p) => p.id === id);

/** Speichern der Leitung über den echten Weg: laden, ändern, PUT. */
async function speichern(l, aendern) {
  const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
  expect(g.status, JSON.stringify(g.daten)).toBe(200);
  const b = kopie(g.daten.bestand);
  aendern(b.mandanten[0]);
  const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
  expect(w.status, JSON.stringify(w.daten)).toBe(200);
  return w;
}
const p2 = (m) => m.personen.find((p) => p.id === "p_2");

const codeAnmelden = async (code) => {
  await Z.taktLeeren();
  return Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: code } });
};

/** Arbeitsbereich mit p_2 und bestehenden Zugangswegen: Code, Sitzung aus dem Code, Konto, Push. */
async function lage(name) {
  const l = await Z.arbeitsbereich(name, { rolle: "leitung" });
  const code = `alt-${name}-zugang-1846`;
  await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "p_2", bestand: l.raum, rolle: "mitarbeiter", person: "p_2", betrieb: 0, mandantId: "m1" });
  const anm = await codeAnmelden(code);
  expect(anm.status, JSON.stringify(anm.daten)).toBe(200);
  const k = await Z.kontoAnlegen(adresse(`ma-${name}`));
  await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_2");
  await Z.laden().setJSON(pushSchluessel(l.raum, "m1", "p_2"), [{ endpoint: "https://push.example.org/x" }]);
  return { ...l, code, sitzung: anm.daten.token, konto: k };
}

/** Kein alter Weg der Person führt noch hinein. */
async function zugangBleibtZu(l) {
  expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt, "Zugangscode gesperrt").toBeTruthy();
  expect((await codeAnmelden(l.code)).status, "Anmeldung mit altem Code").not.toBe(200);
  expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status, "alte Sitzung").toBe(401);
  expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.konto.id, l.raum)).status, "Konto-Mitgliedschaft").toBe("entzogen");
  const a = await Z.anmelden(l.konto.email);
  if (a.status === 200) expect((await Z.betriebOeffnen(a.keks, l.raum)).status, "Betrieb mit altem Konto öffnen").not.toBe(200);
  expect(await Z.laden().get(pushSchluessel(l.raum, "m1", "p_2"), { type: "json" }), "Push-Anmeldung").toBeFalsy();
}

/** Der alte Zugang gilt unverändert. */
async function zugangBleibtOffen(l) {
  expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt).toBeFalsy();
  expect((await codeAnmelden(l.code)).status).toBe(200);
  expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.konto.id, l.raum)).status).toBe("aktiv");
}

/** Kein Zugriff, aber nichts endgültig beendet: Die Anmeldung wird abgewiesen, Code und Mitgliedschaft bestehen. */
async function zugangRuht(l) {
  const anm = await codeAnmelden(l.code);
  expect(anm.status, "Anmeldung mit ruhendem Code").toBe(403);
  expect(anm.daten.token).toBeUndefined();
  expect((await Z.bearer(Z.daten, "/api/bestand", l.sitzung)).status, "alte Sitzung").toBe(401);
  const a = await Z.anmelden(l.konto.email);
  expect(a.status, "Konto-Anmeldung selbst bleibt möglich").toBe(200);
  expect((await Z.betriebOeffnen(a.keks, l.raum)).status, "Betrieb mit Konto öffnen").not.toBe(200);
  expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt, "Code nicht endgültig gesperrt").toBeFalsy();
  expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.konto.id, l.raum)).status, "Mitgliedschaft nicht entzogen").toBe("aktiv");
  expect((await person(l.raum)).zugangRuht).toBe(true);
}

const austreten = (l) => speichern(l, (m) => { p2(m).austritt = FORT; });

describe("S1: Rückkehr belebt keinen beendeten Zugang", () => {
  it("Austritt zurücknehmen (Speichern, auch als Rückgängig): Person da, alter Zugang zu", async () => {
    const l = await lage("zurueck");
    await austreten(l);
    /* Ausgeschieden trägt der Code nicht; gesperrt ist er dadurch noch nicht. */
    const dabei = await codeAnmelden(l.code);
    if (dabei.status === 200) expect((await Z.bearer(Z.daten, "/api/bestand", dabei.daten.token)).status).toBe(401);
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt).toBeFalsy();
    await speichern(l, (m) => { p2(m).austritt = null; });
    expect(await person(l.raum)).toMatchObject({ id: "p_2", austritt: null, rolle: "mitarbeiter" });
    await zugangBleibtZu(l);
  }, LIMIT);

  it("Austritt auf ein späteres Datum ändern", async () => {
    const l = await lage("spaeter");
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = "2099-12-31"; });
    await zugangBleibtZu(l);
  }, LIMIT);

  it("Stammdaten: Status wieder aktiv öffnet nichts (der Zugang ruht, beendet ist er nicht)", async () => {
    const l = await lage("status");
    await speichern(l, (m) => { p2(m).status = "inaktiv"; });
    await speichern(l, (m) => { p2(m).status = "aktiv"; });
    await zugangRuht(l);
  }, LIMIT);

  it("Sicherung von vor dem Austritt zurückspielen", async () => {
    const l = await lage("sicherung");
    const s = await Z.bearer(Z.daten, "/api/sicherung", l.token, { methode: "POST", rumpf: {} });
    expect(s.status, JSON.stringify(s.daten)).toBe(200);
    await austreten(l);
    const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
    const w = await Z.bearer(Z.daten, "/api/wiederherstellen", l.token, { methode: "POST", rumpf: { marke: s.daten.marke, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
    expect((await person(l.raum)).austritt ?? null).toBeNull();
    await zugangBleibtZu(l);
  }, LIMIT);

  it("Person entfernen und unter derselben Kennung neu anlegen", async () => {
    const l = await lage("neu");
    await austreten(l);
    let alt;
    await speichern(l, (m) => { alt = p2(m); m.personen = m.personen.filter((p) => p.id !== "p_2"); });
    await speichern(l, (m) => { m.personen.push({ ...alt, austritt: null }); });
    await zugangBleibtZu(l);
  }, LIMIT);

  it("Segmentschreiber (Teilweg) mit geändertem Kern", async () => {
    const l = await lage("teil");
    await austreten(l);
    const mit = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const epoche = (await Z.laden().getMetadata(`kern:${l.raum}`)).metadata.epoche;
    const kern = kopie(mit.bestand);
    p2(kern.mandanten[0]).austritt = null;
    const r = await Z.B.teileSchreiben(Z.laden(), l.raum, { kern }, { erwarteterStand: mit.stand, erwarteteEpoche: epoche, durch: "Pruefung" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    await zugangBleibtZu(l);
  }, LIMIT);

  it("eine vor dem Austritt ausgestellte Einladung lässt sich nach der Rückkehr nicht einlösen", async () => {
    const l = await Z.arbeitsbereich("einladung", { rolle: "leitung" });
    const e = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", rumpf: { personId: "p_2", bestaetigung: { passwort: GUT } } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = null; });
    await Z.taktLeeren();
    const an = await Z.bearer(einladung, "/api/einladung/annehmen", null, { methode: "POST", rumpf: { einladung: e.daten.einladung } });
    expect(an.status, JSON.stringify(an.daten)).not.toBe(200);
  }, LIMIT);

  it("lässt sich der Zugang nicht sperren, wird nichts gespeichert", async () => {
    const l = await lage("fehler");
    await austreten(l);
    const mit = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const b = kopie(mit.bestand);
    p2(b.mandanten[0]).austritt = null;
    const st = Z.laden();
    const kaputt = new Proxy(st, { get: (z, n) => (n === "delete" ? async (k) => { if (String(k).startsWith("mailbest")) throw new Error("Ablage"); return z.delete(k); }
      : typeof z[n] === "function" ? z[n].bind(z) : z[n]) });
    await expect(Z.B.bestandSchreiben(kaputt, l.raum, b, { erwarteterStand: mit.stand, durch: "Pruefung" })).rejects.toThrow();
    expect((await person(l.raum)).austritt).toBe(FORT);
  }, LIMIT);

  it("der berechtigte Weg zurück: neue Einladung der Leitung, neuer Code", async () => {
    const l = await lage("wieder");
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = null; });
    await Z.taktLeeren();
    const e = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", rumpf: { personId: "p_2", bestaetigung: { passwort: GUT } } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const an = await Z.bearer(einladung, "/api/einladung/annehmen", null, { methode: "POST", rumpf: { einladung: e.daten.einladung } });
    expect(an.status, JSON.stringify(an.daten)).toBe(200);
    expect((await codeAnmelden(an.daten.zugangscode)).status).toBe(200);
    /* Ein weiteres Speichern zieht den neuen Zugang nicht wieder ein. */
    await speichern(l, (m) => { p2(m).wochenstunden = 30; });
    expect((await codeAnmelden(an.daten.zugangscode)).status).toBe(200);
    expect((await codeAnmelden(l.code)).status).not.toBe(200);
  }, LIMIT);

  it("die Zugangsliste nennt den Zugang einer ausgeschiedenen Person ohne Wirkung", async () => {
    const l = await lage("liste");
    const eintraege = async () => (await Z.bearer(einladung, "/api/einladung/zugaenge", l.token, { methode: "POST", rumpf: {} }))
      .daten.zugaenge.filter((z) => z.person && z.person.id === "p_2");
    for (const z of await eintraege()) expect(z.ohneWirkung).toBeUndefined();
    await austreten(l);
    const fort = await eintraege();
    expect(fort.length).toBeGreaterThan(0);
    for (const z of fort) expect(z).toMatchObject({ ohneWirkung: true });
  }, LIMIT);

  it("die Oberfläche sagt, was mit dem Zugang geschieht", () => {
    expect(austrittZugangText(null, "2026-12-14")).toMatch(/lebt nicht wieder auf/);
    expect(austrittZugangText("2024-03-31", "2026-12-14")).toMatch(/bleibt es, auch nach einer Rücknahme/);
    expect(austrittZugangText("2026-12-14", "2026-12-14")).toMatch(/bis einschließlich/);
    expect(BESTAETIGUNG.hinweise.join(" ")).toMatch(/Zugänge leben dadurch nicht wieder auf/);
  });

  it("kein beendeter Zugang, kein Eingriff: künftiger oder heutiger Austritt zurückgenommen, gewöhnliches Speichern", async () => {
    const l = await lage("offen");
    // zeit-ok: Datum relativ zum heutigen Betriebstag, so wie der Server ihn bestimmt
    const heute = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
    for (const tag of ["2099-12-31", heute]) {
      await speichern(l, (m) => { p2(m).austritt = tag; });
      await speichern(l, (m) => { p2(m).austritt = null; });
    }
    await speichern(l, (m) => { p2(m).wochenstunden = 30; });
    await zugangBleibtOffen(l);
  }, LIMIT);
});

/* --- Nacharbeit (unabhängige Prüfung von 796958d9) ------------------------------------------------------------ */

const einladen = async (token, personId) => {
  await Z.taktLeeren();
  return Z.bearer(einladung, "/api/einladung", token, { methode: "POST", rumpf: { personId, bestaetigung: { passwort: GUT } } });
};

describe("S1: wer einen beendeten Zugang neu vergeben kann", () => {
  it("E-Mail-Konto: die Zuordnung zum Betrieb erneuert keine Handlung; neu entsteht nur ein Zugangscode", async () => {
    const l = await lage("konto");
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = null; });
    const e = await einladen(l.token, "p_2");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const an = await Z.bearer(einladung, "/api/einladung/annehmen", null, { methode: "POST", rumpf: { einladung: e.daten.einladung } });
    expect(an.status, JSON.stringify(an.daten)).toBe(200);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.konto.id, l.raum)).status).toBe("entzogen");
    const a = await Z.anmelden(l.konto.email);
    expect(a.status).toBe(200);
    expect((await Z.betriebOeffnen(a.keks, l.raum)).status).not.toBe(200);
    const neu = await Z.A.mitgliedschaftAnlegen(Z.laden(), { accountId: l.konto.id, raum: l.raum, betrieb: 0, mandantId: "m1", person: "p_2", rolle: "mitarbeiter", status: "aktiv" });
    expect(neu).toMatchObject({ ok: false, grund: "vorhanden" });
  }, LIMIT);

  it("Zugang einer Leitung: weder eine andere Leitung noch der Betreiber vergibt ihn neu", async () => {
    const l = await Z.arbeitsbereich("leitung2", { rolle: "leitung" });
    const kern = (await Z.B.bestandLesenStreng(Z.laden(), l.raum)).bestand;
    kern.mandanten[0].personen.find((p) => p.id === "p_2").rolle = "leitung";
    await Z.B.bestandSchreiben(Z.laden(), l.raum, kern, { durch: "Pruefung" });
    const code = "alt-leitung2-zugang-1846";
    await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "p_2", bestand: l.raum, rolle: "leitung", person: "p_2", betrieb: 0, mandantId: "m1" });
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = null; });
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(code))).gesperrt).toBeTruthy();
    const e = await einladen(l.token, "p_2");
    expect(e.status, JSON.stringify(e.daten)).toBe(403);
    await kontoSchreiben(Z.laden(), ablageSchluessel("betreiber-zugang-s1-1846"), { name: "Betreiber", bestand: "betreiber-raum", rolle: "betreiber", person: null, betrieb: 0, angelegt: new Date().toISOString() });
    const anm = await codeAnmelden("betreiber-zugang-s1-1846");
    expect(anm.status, JSON.stringify(anm.daten)).toBe(200);
    const betreiber = anm.daten.token;
    await Z.taktLeeren();
    const z = await Z.bearer(Z.daten, "/api/zugaenge", betreiber, { methode: "POST", rumpf: { bestand: l.raum, eintraege: [{ rolle: "leitung", personId: "p_2" }] } });
    expect(z.status, JSON.stringify(z.daten)).toBe(409);
    expect(z.daten.grund).toBe("kundenraum_gesperrt");
  }, LIMIT);

  it("die Texte nennen je Rolle und Zugangsart, wer neu vergibt", () => {
    const heute = "2026-12-14";
    expect(austrittZugangText(FORT, heute, "mitarbeiter")).toMatch(/Leitung einen Zugangscode/);
    expect(austrittZugangText(FORT, heute, "mitarbeiter")).toMatch(/E-Mail-Konto.*in der Anwendung nicht erneuern/);
    for (const tag of [null, FORT, heute]) expect(austrittZugangText(tag, heute, "leitung")).toMatch(/Leitung.*niemand neu vergeben/);
    expect(austrittZugangText(FORT, heute, "leitung")).not.toMatch(/Zugang einladen/);
    const h = BESTAETIGUNG.hinweise.join(" ");
    expect(h).toMatch(/unterhalb der Leitung/);
    expect(h).toMatch(/Leitung.*E-Mail-Konto.*niemand neu vergeben/);
  });
});

describe("S1: nur wirklich Zurückkehrende durchlaufen die Beendigung", () => {
  const neuePerson = (id) => ({ id, vorname: "Neu", nachname: id, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const hinzufuegen = async (store, raum, id) => {
    const mit = await Z.B.bestandLesenStreng(Z.laden(), raum);
    const b = kopie(mit.bestand);
    b.mandanten[0].personen.push(neuePerson(id));
    await Z.B.bestandSchreiben(store, raum, b, { erwarteterStand: mit.stand, durch: "Pruefung" });
  };
  /** Ablage, die jedes Lesen von Zugängen mitschreibt; „kaputt“ wirft beim Lesen. */
  const beobachtet = (gelesen, kaputt = null) => {
    const st = Z.laden();
    return new Proxy(st, { get: (z, n) => (n === "get" ? async (k, o) => {
      if (/^(konto:|konten$|mitglied:|einladung:)/.test(String(k))) gelesen.push(String(k));
      if (k === kaputt) throw new Error("unlesbar");
      return z.get(k, o);
    } : typeof z[n] === "function" ? z[n].bind(z) : z[n]) });
  };

  it("neue Person ohne Vorgeschichte: kein fremder Zugang wird gelesen, ein unlesbarer stört nicht", async () => {
    const l = await lage("frisch");
    await kontoSchreiben(Z.laden(), "fremd-unlesbar", { bestand: "t-fremd", rolle: "mitarbeiter", person: "p_x", betrieb: 0 });
    await hinzufuegen(beobachtet([], "konto:fremd-unlesbar"), l.raum, "p_frisch1");
    const gelesen = [];
    await hinzufuegen(beobachtet(gelesen), l.raum, "p_frisch2");
    expect(gelesen).toEqual([]);
    await zugangBleibtOffen(l);
    await Z.laden().delete("konto:fremd-unlesbar");
  }, LIMIT);

  it("Kennung erst nach dem Erfassen vergeben, dann entfernt und neu angelegt: der Zugang bleibt zu", async () => {
    const l = await lage("spur");
    await hinzufuegen(Z.laden(), l.raum, "p_3");
    const code = "alt-spur-p3-zugang-1846";
    await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "p_3", bestand: l.raum, rolle: "mitarbeiter", person: "p_3", betrieb: 0, mandantId: "m1" });
    await speichern(l, (m) => { m.personen = m.personen.filter((p) => p.id !== "p_3"); });
    await hinzufuegen(Z.laden(), l.raum, "p_3");
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(code))).gesperrt).toBeTruthy();
  }, LIMIT);

  it("Altbestand: eine vor dieser Fassung entfernte Kennung wird an ihrem Zugang erkannt", async () => {
    const l = await lage("altbestand");
    const code = "alt-altbestand-p9-zugang-1846";
    await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "p_9", bestand: l.raum, rolle: "mitarbeiter", person: "p_9", betrieb: 0, mandantId: "m1" });
    const k = await Z.kontoAnlegen(adresse("alt-p8"));
    await Z.mitgliedAnlegen(k.id, l.raum, "mitarbeiter", "p_8");
    const { fruehereKennungenErfassen } = await import("../server/lib/fruehere-kennungen.mjs");
    await fruehereKennungenErfassen(Z.laden());
    await hinzufuegen(Z.laden(), l.raum, "p_9");
    await hinzufuegen(Z.laden(), l.raum, "p_8");
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(code))).gesperrt).toBeTruthy();
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), k.id, l.raum)).status).toBe("entzogen");
  }, LIMIT);

  const MARKE = "fruehere-kennungen-erfasst";
  /** Ablage, in der das erste Lesen dieses Schlüssels scheitert (vorübergehender Fehler). */
  const einmalUnlesbar = (schluessel) => {
    const st = Z.laden();
    let offen = true;
    return new Proxy(st, { get: (z, n) => (n === "get" ? async (k, o) => {
      if (k === schluessel && offen) { offen = false; throw Object.assign(new Error("zu viele Dateien"), { code: "EMFILE" }); }
      return z.get(k, o);
    } : typeof z[n] === "function" ? z[n].bind(z) : z[n]) });
  };
  const altZugang = async (raum, id, code) => kontoSchreiben(Z.laden(), ablageSchluessel(code),
    { name: id, bestand: raum, rolle: "mitarbeiter", person: id, betrieb: 0, mandantId: "m1" });
  const gesperrt = async (code) => !!(await Z.K.kontoLesen(Z.laden(), ablageSchluessel(code))).gesperrt;

  it("Lesefehler beim Erfassen: keine Marke, eine unbekannte Kennung gilt im Zweifel als Rückkehr", async () => {
    const F = await import("../server/lib/fruehere-kennungen.mjs");
    const l = await lage("lesefehler");
    const code = "alt-lesefehler-p9-zugang-1846";
    await altZugang(l.raum, "p_9", code);
    for (const schluessel of ["konten", `konto:${ablageSchluessel(code)}`]) {
      await F.fruehereKennungenErfassen(Z.laden());
      expect(await Z.laden().get(MARKE, { type: "json" })).toBeTruthy();
      expect((await F.fruehereKennungenErfassen(einmalUnlesbar(schluessel))).unlesbar).toBe(1);
      expect(await Z.laden().get(MARKE, { type: "json" }), `Marke nach Lesefehler (${schluessel.split(":")[0]})`).toBeFalsy();
    }
    /* Auch das Nachholen beim Anlegen stößt auf den Fehler: das Verzeichnis kennt p_9 womöglich nicht. */
    await Z.laden().delete(`fruehere-kennungen:${encodeURIComponent(l.raum)}:liste`);
    await hinzufuegen(einmalUnlesbar(`konto:${ablageSchluessel(code)}`), l.raum, "p_9");
    expect(await gesperrt(code)).toBe(true);
  }, LIMIT);

  /** Überschreibt die Datei eines Ablageschlüssels mit Unlesbarem. */
  const beschaedigen = async (muster) => {
    const { readdir, writeFile } = await import("node:fs/promises");
    const treffer = (await readdir(process.env.CENTRIC_DATEN, { recursive: true })).filter((n) => muster.test(n) && !n.endsWith(".tmp"));
    expect(treffer.length, `Datei zu ${muster}`).toBe(1);
    await writeFile(`${process.env.CENTRIC_DATEN}/${treffer[0]}`, "{kaputt");
  };

  it("beschädigtes Verzeichnis oder beschädigte Marke: nichts bleibt blockiert, das Verzeichnis entsteht neu", async () => {
    const F = await import("../server/lib/fruehere-kennungen.mjs");
    const l = await lage("beschaedigt");
    const anderer = await lage("unberuehrt");
    const code = "alt-beschaedigt-p9-zugang-1846";
    await altZugang(l.raum, "p_9", code);
    await F.fruehereKennungenErfassen(Z.laden());
    const datei = new RegExp(`fruehere-kennungen.*${l.raum}.*liste`);

    await beschaedigen(datei);
    await hinzufuegen(Z.laden(), anderer.raum, "p_anders");
    await hinzufuegen(Z.laden(), l.raum, "p_neu1");
    await hinzufuegen(Z.laden(), l.raum, "p_9");
    expect(await gesperrt(code), "früher vergebene Kennung trotz Schaden erkannt").toBe(true);

    await beschaedigen(datei);
    await speichern(l, (m) => { m.personen = m.personen.filter((p) => p.id !== "p_neu1"); });
    await beschaedigen(datei);
    expect((await F.fruehereKennungenErfassen(Z.laden())).unlesbar).toBe(0);

    await beschaedigen(/fruehere-kennungen-erfasst/);
    await hinzufuegen(Z.laden(), l.raum, "p_neu2");
    expect(await Z.laden().get(MARKE, { type: "json" })).toBeTruthy();
    await zugangBleibtOffen(anderer);
  }, LIMIT);

  const dateiZu = async (schluessel) => {
    const { dateiname } = await import("../server/lib/ablage.mjs");
    const { readdir } = await import("node:fs/promises");
    const name = dateiname(schluessel);
    const treffer = (await readdir(process.env.CENTRIC_DATEN, { recursive: true })).filter((n) => n === name || n.endsWith(`/${name}`));
    expect(treffer.length, `Datei zu ${schluessel.split(":")[0]}`).toBe(1);
    return `${process.env.CENTRIC_DATEN}/${treffer[0]}`;
  };

  it("dauerhaft beschädigte fremde Zugangseinträge: neue Personen und Rückkehr gehen weiter, Gemeldetes endet nach der Reparatur", async () => {
    const { readFile, writeFile } = await import("node:fs/promises");
    const F = await import("../server/lib/fruehere-kennungen.mjs");
    const { sitzungsSpeicher } = await import("../server/lib/sitzungen.mjs");
    const fremd = await lage("fremdschaden");
    const l = await lage("eigen");
    /* p_7 hat nur noch Zugänge (früher entfernt), deren Einträge beschädigt sind: erst nach der Reparatur erkennbar. */
    const code7 = "alt-eigen-p7-zugang-1846";
    await altZugang(l.raum, "p_7", code7);
    const k7 = await Z.kontoAnlegen(adresse("alt-eigen-p7"));
    await Z.mitgliedAnlegen(k7.id, l.raum, "mitarbeiter", "p_7");

    const einladungId = "vorbehalt-einladung-p7-1846";
    const { createHash } = await import("node:crypto");
    /* Schlüsselform wie einladungen.mjs: Kürzel des Betriebs. */
    const einladungKey = `einladung:${createHash("sha256").update(JSON.stringify([l.raum, "m1"])).digest("hex").slice(0, 24)}:${einladungId}`;
    await Z.laden().setJSON(einladungKey, { id: einladungId, raum: l.raum, mandantId: "m1", person: "p_7" });
    const schluessel = [einladungKey, `konto:${ablageSchluessel(code7)}`, `konto:${ablageSchluessel(fremd.code)}`,
      (await Z.laden().list({ prefix: "mitglied:" })).blobs.map((b) => b.key).find((k) => k.includes(k7.id))];
    const dateien = await Promise.all(schluessel.map(dateiZu));
    const inhalte = await Promise.all(dateien.map((d) => readFile(d, "utf8")));
    for (const d of dateien) await writeFile(d, "{kaputt");

    const start = await F.fruehereKennungenErfassen(Z.laden());
    expect(start.unlesbar).toBe(0);
    expect(start.beschaedigt.sort()).toEqual([...schluessel].sort());
    expect(F.zugangseintraegeLage()).toMatchObject({ stufe: "ok", nichtLesbar: 4 });

    /* Neue Personen: kein Raum bleibt stehen, und nichts wird erneut erfasst. */
    const gelesen = [];
    await hinzufuegen(beobachtet(gelesen), l.raum, "p_neu1");
    await hinzufuegen(beobachtet(gelesen), l.raum, "p_neu2");
    expect(gelesen).toEqual([]);
    await hinzufuegen(Z.laden(), l.raum, "p_7");

    /* Rückkehr in einem dritten Raum trotz beschädigter Einträge anderer, auch einer fremden Sitzung. */
    const dritt = await lage("dritter");
    const sp = sitzungsSpeicher();
    let fremdeSitzung = null;
    for (const b of (await sp.list({ prefix: "t:" })).blobs)
      if ((await sp.get(b.key, { type: "json" }))?.bestand === fremd.raum) { fremdeSitzung = b.key; break; }
    expect(fremdeSitzung).toBeTruthy();
    await writeFile(await dateiZu(fremdeSitzung), "{kaputt");
    await speichern(dritt, (m) => { p2(m).austritt = FORT; });
    await speichern(dritt, (m) => { p2(m).austritt = ""; });
    await zugangBleibtZu(dritt);

    /* Reparatur, dann Start: Was zur zurückgekehrten Kennung gehört, endet; der fremde Zugang bleibt, wie er war. */
    for (const [i, d] of dateien.entries()) await writeFile(d, inhalte[i]);
    expect(await F.vorbehaltAnwenden(Z.laden())).toEqual({ beendet: 3, offen: 0 });
    expect(await Z.laden().get(`einladungsstatus:${einladungId}`, { type: "json" })).toMatchObject({ status: "widerrufen", grund: "rueckkehr" });
    expect(await gesperrt(code7), "Code der neu angelegten Kennung").toBe(true);
    expect((await codeAnmelden(code7)).status).not.toBe(200);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), k7.id, l.raum)).status).toBe("entzogen");
    await zugangBleibtOffen(fremd);
    expect((await F.fruehereKennungenErfassen(Z.laden())).beschaedigt).toEqual([]);
    expect(F.zugangseintraegeLage()).toEqual({ stufe: "ok", nichtLesbar: 0 });
  }, LIMIT);

  it("eine durch Rückkehr beendete Einladung nennt die Rückkehr als Grund", async () => {
    const l = await Z.arbeitsbereich("einladungsgrund", { rolle: "leitung" });
    const e = await Z.bearer(einladung, "/api/einladung", l.token, { methode: "POST", rumpf: { personId: "p_2", bestaetigung: { passwort: GUT } } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    await austreten(l);
    await speichern(l, (m) => { p2(m).austritt = null; });
    const vermerk = await Z.laden().get(`einladungsstatus:${e.daten.id}`, { type: "json" });
    expect(vermerk).toMatchObject({ status: "widerrufen", grund: "rueckkehr" });
  }, LIMIT);

  /* Das Auslieferungstor verlangt genau „ok“: Der Hinweis steht in den Einzelheiten, nicht in der Stufe. */
  it("ein unlesbarer Zugangseintrag ändert den Gesamtstatus von /gesund nicht; die Anzahl steht in den Einzelheiten", async () => {
    const F = await import("../server/lib/fruehere-kennungen.mjs");
    const G = await import("../server/lib/gesund.mjs");
    const { writeFile, readFile } = await import("node:fs/promises");
    const nichtOk = (e) => Object.entries(e.pruefungen).filter(([, v]) => v.stufe !== "ok").map(([n]) => n).sort();
    await F.fruehereKennungenErfassen(Z.laden());
    const vorher = await G.zustand({ frisch: true });
    const key = "einladung:gesund:einzeln-1846";
    await Z.laden().setJSON(key, { id: "einzeln-1846", raum: "t-gesund", mandantId: "m1", person: "p_1" });
    const datei = await dateiZu(key);
    const heil = await readFile(datei, "utf8");
    await writeFile(datei, "{kaputt");
    expect((await F.fruehereKennungenErfassen(Z.laden())).beschaedigt).toEqual([key]);
    const e = await G.zustand({ frisch: true });
    expect(e.pruefungen.zugangseintraege).toMatchObject({ stufe: "ok", nichtLesbar: 1 });
    expect(nichtOk(e)).toEqual(nichtOk(vorher));
    expect(G.oeffentlich(e).inhalt.status).toBe(G.oeffentlich(vorher).inhalt.status);
    await writeFile(datei, heil);
    await Z.laden().delete(key);
  }, LIMIT);
});

describe("S1: eine Statussperre ruht, bis sie ausdrücklich aufgehoben wird", () => {
  const sperren = (l) => speichern(l, (m) => { p2(m).status = "gesperrt"; });
  const aktivieren = (l) => speichern(l, (m) => { p2(m).status = "aktiv"; });
  const feed = async (geheim) => (await Z.kalender(new Request(`http://127.0.0.1:3000/kalender/feed/${geheim}.ics`), {})).status;

  it("während der Sperre nichts: Sitzung endet, Feed 404, Push weg; auch danach öffnet keine Datenänderung", async () => {
    const l = await lage("ruhe");
    const f = await Z.bearer(Z.kalender, "/kalender/einrichten", l.sitzung, { methode: "POST", rumpf: {} });
    expect(f.status, JSON.stringify(f.daten)).toBe(200);
    await Z.bearer(Z.kalender, "/kalender/daten", l.sitzung, { methode: "POST", rumpf: { geheim: f.daten.geheim, name: "J", betrieb: "H", termine: [] } });
    expect(await feed(f.daten.geheim)).toBe(200);
    await sperren(l);
    expect(await feed(f.daten.geheim)).toBe(404);
    expect(await Z.laden().get(pushSchluessel(l.raum, "m1", "p_2"), { type: "json" })).toBeFalsy();
    await zugangRuht(l);
    await aktivieren(l);
    await zugangRuht(l);
    expect(await feed(f.daten.geheim)).toBe(404);
    /* Die Leitung bekommt das Merkmal nicht, und was sie übermittelt, entfernt es nicht. */
    const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
    expect(p2(g.daten.bestand.mandanten[0]).zugangRuht).toBeUndefined();
    await speichern(l, (m) => { p2(m).zugangRuht = false; p2(m).wochenstunden = 30; });
    await zugangRuht(l);
  }, LIMIT);

  it("Teilweg, Rücksicherung in der Anwendung und ein Schreiben ohne Merkmal (Import, Lauf) heben nichts auf", async () => {
    const l = await lage("wege");
    const s = await Z.bearer(Z.daten, "/api/sicherung", l.token, { methode: "POST", rumpf: {} });
    expect(s.status, JSON.stringify(s.daten)).toBe(200);
    await sperren(l);

    const mit = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const epoche = (await Z.laden().getMetadata(`kern:${l.raum}`)).metadata.epoche;
    const kern = kopie(mit.bestand);
    delete p2(kern.mandanten[0]).zugangRuht;
    p2(kern.mandanten[0]).status = "aktiv";
    const r = await Z.B.teileSchreiben(Z.laden(), l.raum, { kern }, { erwarteterStand: mit.stand, erwarteteEpoche: epoche, durch: "Pruefung" });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    await zugangRuht(l);

    const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
    const w = await Z.bearer(Z.daten, "/api/wiederherstellen", l.token, { methode: "POST", rumpf: { marke: s.daten.marke, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
    expect((await person(l.raum)).status).toBe("aktiv");
    await zugangRuht(l);

    const ohne = kopie((await Z.B.bestandLesenStreng(Z.laden(), l.raum)).bestand);
    delete p2(ohne.mandanten[0]).zugangRuht;
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, ohne, { durch: "Pruefung" })).ok).toBe(true);
    await zugangRuht(l);
  }, LIMIT);

  it("Altbestand: eine vor dieser Fassung gesperrte Person ruht, sobald sie wieder aktiv wird", async () => {
    const l = await lage("altsperre");
    const roh = await Z.laden().getWithMetadata(`kern:${l.raum}`, { type: "json" });
    p2(roh.data.mandanten[0]).status = "inaktiv";
    await Z.laden().setJSON(`kern:${l.raum}`, roh.data, { metadata: roh.metadata });
    await aktivieren(l);
    await zugangRuht(l);
  }, LIMIT);

  it("konkurrierend: ein älterer Stand, der „aktiv“ mitschickt, hebt die Sperre nicht auf", async () => {
    const l = await lage("rennen");
    const alt = await Z.bearer(Z.daten, "/api/bestand", l.token);
    await sperren(l);
    const b = kopie(alt.daten.bestand);
    p2(b.mandanten[0]).wochenstunden = 12;
    const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: alt.daten.etag } });
    expect([200, 409, 412]).toContain(w.status);
    expect((await person(l.raum)).zugangRuht).toBe(true);
    await aktivieren(l);
    await zugangRuht(l);
  }, LIMIT);

  it("Austritt während der Sperre und seine Rücknahme enden endgültig, auch über den Umweg „gesperrt“", async () => {
    const l = await lage("umweg");
    await austreten(l);
    await speichern(l, (m) => { p2(m).status = "gesperrt"; p2(m).austritt = null; });
    await aktivieren(l);
    await zugangBleibtZu(l);

    const l2 = await lage("gesperrtaus");
    await sperren(l2);
    await austreten(l2);
    await speichern(l2, (m) => { p2(m).austritt = null; p2(m).status = "aktiv"; });
    await zugangBleibtZu(l2);
  }, LIMIT);

  it("gesperrte Person entfernen und unter derselben Kennung neu anlegen: endgültig", async () => {
    const l = await lage("sperrweg");
    await sperren(l);
    let alt;
    await speichern(l, (m) => { alt = p2(m); m.personen = m.personen.filter((p) => p.id !== "p_2"); });
    await speichern(l, (m) => { m.personen.push({ ...alt, status: "aktiv" }); });
    await zugangBleibtZu(l);
  }, LIMIT);

  it("neue Einladung der Leitung: die alten Zugänge enden endgültig, nur der neue gilt", async () => {
    const l = await lage("neuein");
    const offen = await einladen(l.token, "p_1");
    expect(offen.status, "eigene Person lässt sich nicht einladen").not.toBe(200);
    await sperren(l);
    expect((await einladen(l.token, "p_2")).status, "gesperrt: keine Einladung").toBe(404);
    await aktivieren(l);
    await zugangRuht(l);
    const e = await einladen(l.token, "p_2");
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await person(l.raum)).zugangRuht).toBeUndefined();
    const an = await Z.bearer(einladung, "/api/einladung/annehmen", null, { methode: "POST", rumpf: { einladung: e.daten.einladung } });
    expect(an.status, JSON.stringify(an.daten)).toBe(200);
    expect((await codeAnmelden(an.daten.zugangscode)).status).toBe(200);
    await zugangBleibtZu({ ...l, raum: l.raum });
  }, LIMIT);

  it("eine ruhende Leitung zählt nicht als letzte aktive Leitung", async () => {
    const { letzteLeitungFehler } = await import("../server/lib/austritt.mjs");
    const L = (id, extra = {}) => ({ id, rolle: "leitung", status: "aktiv", ...extra });
    const stand = (personen) => ({ mandanten: [{ id: "m1", personen }] });
    const alt = stand([L("a"), L("b", { zugangRuht: true })]);
    /* Die Übermittlung trägt das Merkmal nicht. */
    expect(letzteLeitungFehler(alt, stand([L("a", { status: "gesperrt" }), L("b")]))).toMatchObject({ code: "LETZTE_LEITUNG" });
    expect(letzteLeitungFehler(alt, stand([L("a", { austritt: "2099-01-01" }), L("b")]))).toMatchObject({ code: "LETZTE_LEITUNG" });
    expect(letzteLeitungFehler(stand([L("a"), L("b")]), stand([L("a", { status: "gesperrt" }), L("b")]))).toBeNull();
  });

  it("mit einer ruhenden Person speichern auch andere Rollen weiter", async () => {
    const l = await Z.arbeitsbereich("planung", { rolle: "planer" });
    for (const status of ["gesperrt", "aktiv"]) {
      const g = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
      const b = kopie(g.bestand);
      p2(b.mandanten[0]).status = status;
      expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    }
    await speichern(l, () => {});
    expect((await person(l.raum)).zugangRuht).toBe(true);
  }, LIMIT);

  it("Mandantentrennung: die Sperre trifft nur diesen Betrieb, nicht dieselbe Kennung nebenan", async () => {
    const l = await lage("zwei");
    const g = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const b = kopie(g.bestand);
    b.mandanten.push({ ...kopie(b.mandanten[0]), id: "m2", name: "Haus Zwei" });
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: g.stand, durch: "Pruefung" })).ok).toBe(true);
    const nebenan = "nebenan-zwei-zugang-1846";
    await kontoSchreiben(Z.laden(), ablageSchluessel(nebenan), { name: "p_2", bestand: l.raum, rolle: "mitarbeiter", person: "p_2", betrieb: 1, mandantId: "m2" });
    const anm = await codeAnmelden(nebenan);
    const fremd = await lage("fremd");
    const g2 = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
    const c = kopie(g2.bestand);
    p2(c.mandanten[0]).status = "gesperrt";
    expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, c, { erwarteterStand: g2.stand, durch: "Pruefung" })).ok).toBe(true);
    expect((await codeAnmelden(l.code)).status).toBe(403);
    expect((await Z.bearer(Z.daten, "/api/bestand", anm.daten.token)).status, "Sitzung im Nachbarbetrieb").toBe(200);
    expect((await codeAnmelden(nebenan)).status).toBe(200);
    expect((await codeAnmelden(fremd.code)).status).toBe(200);
    expect((await Z.bearer(Z.daten, "/api/bestand", fremd.sitzung)).status).toBe(200);
  }, LIMIT);
});

describe("S1: Austritt im Statusfeld ist keine bloße Sperre", () => {
  it.each(["ausgeschieden", "ausgetreten"])("Status „%s“ und zurück auf „aktiv“: endgültig", async (status) => {
    const l = await lage(`statusaus-${status}`);
    await speichern(l, (m) => { p2(m).status = status; });
    await speichern(l, (m) => { p2(m).status = "gesperrt"; });
    await speichern(l, (m) => { p2(m).status = "aktiv"; });
    await zugangBleibtZu(l);
  }, LIMIT);
});
