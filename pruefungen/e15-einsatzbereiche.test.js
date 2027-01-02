/* ==========================================================================
   E-15 SCHRITT 3 — Tageszuordnung zum Einsatzbereich (`einsatzbereiche`, server/lib/einsatzbereiche.mjs)

   { "Person|Tag": Einheit }: Springer und Aushilfen zählen am Tag in dieser Einheit (engine/bereich.mjs).
   - Form: Schlüssel mit echtem Tag (±2 Jahre), bekannte Person, bekannte Einheit; nur Neues/Geändertes streng.
   - Schreiben: Planung/Leitung/Kundenrolle; Schichtverantwortung nur in die eigene Einheit und nur Personen ihres
     Bereichs oder des Springerpools; Beschäftigte und Betriebsrat ohne Wirkung.
   - Sicht: Beschäftigte die eigenen, Schichtverantwortung die ihrer Einheit (und die eigenen), Betriebsrat wie Plan.
   - Personenbezug: Plandatenfrist im Löschlauf, Selbstauskunft, außerhalb des Entwurfsmodells (P18).

   Aufruf: npx vitest run pruefungen/e15-einsatzbereiche.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { einsatzbereicheFehler, einsatzbereicheSchicht, einsatzbereicheSchichtSicht, einsatzSchluessel, einsatzbereicheAngleichen }
  from "../server/lib/einsatzbereiche.mjs";
import { EINSATZ_ANDERE, besetzungEinheit, pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { raeumen, PLAN_FELDER } from "../server/lib/aufbewahrung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { version } from "../server/lib/teilweg.mjs";
import { umgebung, betrieb, S } from "./hilfen/e15-raum.mjs";

const HEUTE = heuteBerlin();
const T1 = tagePlus(HEUTE, 1);
const M = (extra) => betrieb({ extra }).mandanten[0];

describe("Form (rein)", () => {
  it("Schlüssel, Person, Einheit, Zeitfenster; Altstand unverändert nie geprüft", () => {
    expect(einsatzSchluessel(`sp|${T1}`)).toEqual({ pid: "sp", tag: T1 });
    expect(einsatzSchluessel("sp|2026-02-30")).toBeNull();
    expect(einsatzbereicheFehler(M({ einsatzbereiche: { [`sp|${T1}`]: "e1", [`b1|${T1}`]: "pool" } }))).toBeNull();
    expect(einsatzbereicheFehler(M({}))).toBeNull();
    for (const [w, text] of [[[], /erwartet/], [{ [`sp|${T1}`]: "e9" }, /Einheit ist unbekannt/], [{ [`xx|${T1}`]: "e1" }, /Person gehört nicht/],
      [{ "sp|2026-2-3": "e1" }, /Form/], [{ "sp|2019-01-01": "e1" }, /zwei Jahre/], [{ [`sp|${T1}`]: null }, /Einheit ist unbekannt/]])
      expect(einsatzbereicheFehler(M({ einsatzbereiche: w })), JSON.stringify(w)).toMatch(text);
    const alt = M({ einsatzbereiche: { "sp|2019-01-01": "e9" } });
    expect(einsatzbereicheFehler(alt, alt)).toBeNull();
    expect(pruefeGestalt({ mandanten: [M({ einsatzbereiche: { [`sp|${T1}`]: "e9" } })] }).feld).toBe("mandanten[0].einsatzbereiche");
  });
  it("Schichtverantwortung: nur eigene Einheit, nur erlaubte Personen, fremde Einträge unberührt", () => {
    const erlaubt = (pid) => pid !== "b1";
    const o = { eigene: "e1", personErlaubt: erlaubt };
    expect(einsatzbereicheSchicht({}, { [`sp|${T1}`]: "e1" }, o)).toMatchObject({ ok: true });
    expect(einsatzbereicheSchicht({ [`sp|${T1}`]: "e1" }, {}, o)).toMatchObject({ ok: true });
    expect(einsatzbereicheSchicht({}, { [`sp|${T1}`]: "e2" }, o).ok).toBe(false);
    expect(einsatzbereicheSchicht({ [`sp|${T1}`]: "e2" }, {}, o).ok).toBe(false);
    expect(einsatzbereicheSchicht({}, { [`b1|${T1}`]: "e1" }, o).ok).toBe(false);
    /* W13 Info: die Schichtverantwortung ab heute; gestern nicht (auch nicht löschen). */
    const gestern = tagePlus(HEUTE, -1);
    expect(einsatzbereicheSchicht({}, { [`sp|${gestern}`]: "e1" }, { ...o, ab: HEUTE }).ok).toBe(false);
    expect(einsatzbereicheSchicht({ [`sp|${gestern}`]: "e1" }, {}, { ...o, ab: HEUTE }).ok).toBe(false);
    expect(einsatzbereicheSchicht({}, { [`sp|${HEUTE}`]: "e1" }, { ...o, ab: HEUTE }).ok).toBe(true);
    expect(einsatzbereicheSchicht({ x: "e2" }, { x: "e2" }, o)).toMatchObject({ ok: true });
    /* W10 H-2: fehlt das Feld, bleibt der gespeicherte Stand — auch mit fremden Einträgen. */
    for (const leer of [undefined, null]) expect(einsatzbereicheSchicht({ [`b1|${T1}`]: "e2" }, leer, o)).toEqual({ ok: true, plan: { [`b1|${T1}`]: "e2" } });
  });
  it("Sicht der Schichtverantwortung: eigene, in die eigene Einheit, eigener Bereich anderswo nur als Marker", () => {
    const w = { [`sp|${T1}`]: "e1", [`b1|${T1}`]: "e2", [`s1|${T1}`]: "e2", [`m0|${T1}`]: "e2" };
    expect(einsatzbereicheSchichtSicht(w, { eigene: "e1", ich: "s1" })).toEqual({ [`sp|${T1}`]: "e1", [`s1|${T1}`]: "e2" });
    expect(einsatzbereicheSchichtSicht(w, { eigene: "e1", ich: "s1", zeigeAnders: (pid) => pid === "m0" }))
      .toEqual({ [`sp|${T1}`]: "e1", [`s1|${T1}`]: "e2", [`m0|${T1}`]: EINSATZ_ANDERE });
    expect(einsatzbereicheSchichtSicht(w, { eigene: null, ich: null })).toEqual({});
  });
  it("Löschlauf: Plandatenfrist wie abweichungen; ohne Feld entsteht keins; Selbstauskunft nennt die eigenen", () => {
    expect(PLAN_FELDER).toContain("einsatzbereiche");
    const m = M({ einsatzbereiche: { "sp|2020-01-01": "e1", [`sp|${T1}`]: "e2" }, aufbewahrung: { plandatenMonate: 24 } });
    const r = raeumen(m, HEUTE);
    expect(r.mandant.einsatzbereiche).toEqual({ [`sp|${T1}`]: "e2" });
    expect(raeumen(M({}), HEUTE).mandant).not.toHaveProperty("einsatzbereiche");
    const a = auskunftBauen(m, m.personen.find((p) => p.id === "sp"), { raum: "r", erstellt: HEUTE, umfang: "selbst" });
    expect(a.einsatzbereiche).toEqual([{ datum: "2020-01-01", einheit: "e1" }, { datum: T1, einheit: "e2" }]);
  });
});

/* W13 M-1: Die Schichtverantwortung rechnet ihre Einheit aus ihrer eigenen Sicht genauso wie die Planung. */
describe("Sicht der Schichtverantwortung trägt die Bereichsrechnung (W13 M-1, L-1)", () => {
  const svSicht = (b) => bestandFuerRolle(personenAngleichen(b), { rolle: "subplaner", person: "s1", betrieb: 0, einheit: "e1" }).mandanten[0];
  const ids = (m, eid) => (besetzungEinheit(m, eid, T1).F || { personen: [] }).personen.map((p) => p.id).sort();
  it("abgeordnet nach e2 zählt nicht in e1; aus e2 nach e1 gezogen zählt in e1 — wie in der vollen Sicht", () => {
    const b = betrieb({ extra: { abweichungen: { [`m0|${T1}`]: "F", [`b1|${T1}`]: "F", [`s1|${T1}`]: "F" },
      einsatzbereiche: { [`m0|${T1}`]: "e2", [`b1|${T1}`]: "e1" } } });
    const voll = personenAngleichen(b).mandanten[0];
    expect(ids(voll, "e1")).toEqual(["b1", "s1"]);
    expect(ids(svSicht(b), "e1")).toEqual(ids(voll, "e1"));
  });
  /* Koordinatorentscheidung Fall B (W13 zu 0935dafa): auch Springer und Pool-Personen, die am Tag anderswo eingesetzt
     sind, erscheinen als Marker — die SV erfährt nur „anderswo“, nicht wo. Bisher blieb der Springer ganz verborgen. */
  it("die fremde Einheit bleibt verborgen; eigener Bereich und Springer anderswo als Marker; fremde Personen gar nicht", () => {
    const b = betrieb({ extra: { einsatzbereiche: { [`m0|${T1}`]: "e2", [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e2" } } });
    const w = svSicht(b).einsatzbereiche;
    expect(Object.keys(w).sort()).toEqual([`m0|${T1}`, `sp|${T1}`]);
    expect(w[`m0|${T1}`]).toBe(EINSATZ_ANDERE);
    expect(w[`sp|${T1}`]).toBe(EINSATZ_ANDERE);
    expect(JSON.stringify(w)).not.toContain('"e2"');
  });
  it("Rundweg: die Schichtverantwortung schickt den Marker unverändert zurück — keine Wirkung, kein 403", () => {
    const alt = { [`m0|${T1}`]: "e2" };
    /* W13 L-1 (Rest): angenommen nur, wo die Sicht ihn zeigt — Person im eigenen Bereich am Tag (imBereich). */
    const o = { eigene: "e1", personErlaubt: () => true, zeigeAnders: (pid) => pid === "m0" };
    expect(einsatzbereicheSchicht(alt, { [`m0|${T1}`]: EINSATZ_ANDERE }, o)).toEqual({ ok: true, plan: alt });
    expect(einsatzbereicheSchicht(alt, {}, o).ok).toBe(false);
    expect(einsatzbereicheSchicht(alt, { [`m0|${T1}`]: "e1" }, o).ok).toBe(false);
  });
  it("W13 L-1 (Rest): kein Existenzorakel — Marker außerhalb der Sicht ist überall gleich „unbekannt“", () => {
    const o = { eigene: "e1", personErlaubt: (pid) => pid !== "b1", zeigeAnders: (pid) => pid !== "b1",
      bekannt: (e) => ["e1", "e2", "pool"].includes(e) };
    const k = (pid) => `${pid}|${T1}`;
    /* Fall B: Der Springer mit Fremdeintrag ist jetzt sichtbar (Marker) — sein Rundweg ist keine Änderung. */
    expect(einsatzbereicheSchicht({ [k("sp")]: "e2" }, { [k("sp")]: EINSATZ_ANDERE }, o)).toEqual({ ok: true, plan: { [k("sp")]: "e2" } });
    /* Ein Springer-Eintrag in die eigene Einheit überschreibt den Fremdeintrag nicht. */
    expect(einsatzbereicheSchicht({ [k("sp")]: "e2" }, { [k("sp")]: "e1" }, o).ok).toBe(false);
    const antworten = [
      einsatzbereicheSchicht({}, { [k("sp")]: EINSATZ_ANDERE }, o),                     // Springer ohne Eintrag
      einsatzbereicheSchicht({ [k("b1")]: "e2" }, { [k("b1")]: EINSATZ_ANDERE }, o),   // fremde Person mit Eintrag (B)
      einsatzbereicheSchicht({}, { [k("b1")]: EINSATZ_ANDERE }, o),                     // fremde Person ohne Eintrag
      einsatzbereicheSchicht({}, { [k("m0")]: EINSATZ_ANDERE }, o),                     // eigener Bereich ohne gespeicherten Fremdwert
      einsatzbereicheSchicht({}, { [k("sp")]: "e9" }, o),                                // wirklich unbekannte Einheit
    ];
    for (const a of antworten) expect(a).toEqual(antworten.at(-1));
    expect(antworten.at(-1).ok).toBe(false);
  });
  /* W13 L-1-Rest D/E: Ein verborgener Schlüssel, mitgeschickt mit dem gespeicherten Wert, wurde als „unverändert“
     übersprungen (200), ohne Eintrag abgewiesen (403) — ein Orakel. Verborgene Schlüssel zählen wie nicht gespeichert. */
  it("W13 L-1-Rest D/E: verborgener Schlüssel mit gespeichertem Wert — dieselbe Antwort wie ohne Eintrag", () => {
    const o = { eigene: "e1", personErlaubt: (pid) => pid !== "b1", zeigeAnders: (pid) => pid !== "b1",
      bekannt: (e) => ["e1", "e2", "pool"].includes(e) };
    const k = `b1|${T1}`;
    for (const wert of ["e2", "e1", "pool"]) {
      const mit = einsatzbereicheSchicht({ [k]: "e2" }, { [k]: wert }, { ...o, verborgen: new Set([k]) });
      const ohne = einsatzbereicheSchicht({}, { [k]: wert }, o);
      expect(mit, wert).toEqual(ohne);
      expect(mit.ok, wert).toBe(false);
    }
    /* Nicht mitgeschickt (Rückfüllung): bleibt, kein Fehler. */
    expect(einsatzbereicheSchicht({ [k]: "e2" }, { [k]: "e2" }, o)).toEqual({ ok: true, plan: { [k]: "e2" } });
  });
  it("W13 L-2: pruefenEinheit ist in der Sicht der Schichtverantwortung und in der vollen Sicht gleich", () => {
    const b = betrieb({ extra: { abweichungen: { [`m0|${T1}`]: "F", [`s1|${T1}`]: "F" },
      abwesenheiten: [{ id: "u1", personId: "m0", art: "urlaub", von: T1, bis: T1 }],
      einsatzbereiche: { [`m0|${T1}`]: "e2" } } });
    const voll = personenAngleichen(b).mandanten[0];
    const nurPerson = (l) => l.filter((x) => x.personId).map((x) => `${x.art}|${x.personId}|${x.datum}`).sort();
    const vollE1 = nurPerson(pruefenEinheit(voll, "e1", T1, T1));
    expect(nurPerson(pruefenEinheit(voll, "e2", T1, T1))).toContain(`abwesend|m0|${T1}`);
    expect(vollE1).not.toContain(`abwesend|m0|${T1}`);
    expect(nurPerson(pruefenEinheit(svSicht(b), "e1", T1, T1))).toEqual(vollE1);
  });
});

describe("W13 L-5 und Wiederherstellen (rein)", () => {
  it("Einheiten-Kennungen mit führendem „~“ werden neu nicht angenommen; ein gespeicherter Altstand bleibt", () => {
    const neu = { mandanten: [M({})] };
    neu.mandanten[0].einheiten = [...neu.mandanten[0].einheiten, { id: "~andere-einheit", name: "X", versatzTage: 0 }];
    const f = pruefeGestalt(neu);
    expect(f.ok).toBe(false);
    expect(f.feld).toBe("mandanten[0].einheiten[3].id");
    expect(pruefeGestalt(neu, { vorher: neu }).ok).toBe(true);
    expect(einsatzbereicheFehler(M({ einsatzbereiche: { [`sp|${T1}`]: EINSATZ_ANDERE } }))).toMatch(/Einheit ist unbekannt/);
  });
  it("Angleichen beim Wiederherstellen übernimmt nur Schlüssel, deren Person und Einheit es im Bestand gibt", () => {
    const vorher = { mandanten: [M({ einsatzbereiche: { [`sp|${T1}`]: "e1", [`weg|${T1}`]: "e1", [`m0|${T1}`]: "e-weg" } })] };
    const b = { mandanten: [M({})] };
    delete b.mandanten[0].einsatzbereiche;
    einsatzbereicheAngleichen(b, vorher, { nurBekannte: true });
    expect(b.mandanten[0].einsatzbereiche).toEqual({ [`sp|${T1}`]: "e1" });
    const voll = { mandanten: [M({})] };
    delete voll.mandanten[0].einsatzbereiche;
    einsatzbereicheAngleichen(voll, vorher);
    expect(voll.mandanten[0].einsatzbereiche).toEqual(vorher.mandanten[0].einsatzbereiche);
  });
});

let U;
beforeAll(async () => { U = await umgebung("e15-einsatz"); });
afterAll(async () => { if (U) await U.ende(); });

describe("Handler", { timeout: 180000 }, () => {
  const eb = async (raum) => JSON.stringify((await U.roh(raum)).mandanten[0].einsatzbereiche || {});
  it("Planung, Leitung, Kundenrolle setzen und löschen; ungültig 422 mit Feld, nichts geändert", async () => {
    for (const k of ["PL", "LT", "KU"]) {
      const { raum, token } = await U.neuerRaum();
      const r = await U.putMit(token[k], (m) => { m.einsatzbereiche = { [`sp|${T1}`]: "e2", [`m0|${T1}`]: "e2" }; });
      expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`sp|${T1}`]: "e2", [`m0|${T1}`]: "e2" }));
      const vorher = await eb(raum);
      const f = await U.putMit(token[k], (m) => { m.einsatzbereiche[`sp|${T1}`] = "e9"; });
      expect(f.status, k).toBe(422);
      expect(await eb(raum), k).toBe(vorher);
      const weg = await U.putMit(token[k], (m) => { delete m.einsatzbereiche[`sp|${T1}`]; });
      expect(weg.status, k).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`m0|${T1}`]: "e2" }));
    }
  });
  it("Entfällt der Dienst einer Person, entfällt ihre Tageszuordnung im selben Schreiben; Zuordnungen anderer Tage und ältere Bestände bleiben (einsatz-waisen.mjs)", async () => {
    const T2 = tagePlus(HEUTE, 2);
    /* Ohne Mindestbesetzung, damit der Wegfall des Diensts keine Bestätigung der Fachprüfung braucht. */
    const dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: S(0) }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: S(0) }];
    for (const k of ["PL", "LT"]) {
      const { raum, token } = await U.neuerRaum({ extra: { dienstarten, abweichungen: { [`sp|${T1}`]: "F", [`sp|${T2}`]: "F" }, einsatzbereiche: { [`sp|${T1}`]: "e2", [`sp|${T2}`]: "e2" } } });
      const r = await U.putMit(token[k], (m) => { m.abweichungen = { [`sp|${T2}`]: "F" }; });
      expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`sp|${T2}`]: "e2" }));
      /* Ohne Änderung an `abweichungen` bleibt der Rest stehen; ein Bestand ohne Tageszuordnung bekommt keine. */
      const gleich = await U.putMit(token[k], (m) => { m.name = "Haus"; });
      expect(gleich.status, k).toBe(200);
      expect(await eb(raum), k).toBe(JSON.stringify({ [`sp|${T2}`]: "e2" }));
    }
    const { raum, token } = await U.neuerRaum({ extra: { dienstarten, abweichungen: { [`sp|${T1}`]: "F" } } });
    const ohne = await U.putMit(token.PL, (m) => { m.abweichungen = {}; });
    expect(ohne.status, JSON.stringify(ohne).slice(0, 200)).toBe(200);
    expect(await U.roh(raum)).not.toHaveProperty("mandanten.0.einsatzbereiche");
  });
  it("Schichtverantwortung: Springer und eigene Leute in die eigene Einheit — ja; fremde Einheit, fremde Person — nein", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`b1|${T1}`]: "e2" } } });
    const ok = await U.putMit(token.SV, (m) => { m.einsatzbereiche = { ...m.einsatzbereiche, [`sp|${T1}`]: "e1", [`m0|${T1}`]: "e1" }; });
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    /* Der fremde Eintrag (b1 → e2) war unsichtbar und bleibt. */
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1", [`m0|${T1}`]: "e1" });
    const vorher = await eb(raum);
    for (const fn of [(m) => { m.einsatzbereiche[`sp|${T1}`] = "e2"; }, (m) => { m.einsatzbereiche[`b1|${tagePlus(HEUTE, 2)}`] = "e1"; },
      (m) => { m.einsatzbereiche[`p1|${T1}`] = "e1"; }]) {
      const r = await U.putMit(token.SV, fn);
      expect(r.status, JSON.stringify(r).slice(0, 200)).toBe(403);
      expect(await eb(raum)).toBe(vorher);
    }
    const weg = await U.putMit(token.SV, (m) => { delete m.einsatzbereiche[`sp|${T1}`]; });
    expect(weg.status).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`m0|${T1}`]: "e1" });
  });
  /* W10 H-2 (E-11): Eine Oberfläche ohne das Feld darf nichts still löschen. Löschen nur ausdrücklich ({} oder Eintrag weg). */
  it("fehlt einsatzbereiche ganz (oder null), bleibt der gespeicherte Stand — alle Schreibrollen", async () => {
    const stand = { [`m0|${T1}`]: "e1", [`b1|${T1}`]: "e2" };
    for (const k of ["PL", "LT", "KU", "SV"]) {
      for (const weg of [(m) => { delete m.einsatzbereiche; }, (m) => { m.einsatzbereiche = null; }]) {
        const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: stand } });
        const r = await U.putMit(token[k], (m) => { weg(m); m.name = "Haus"; });
        expect(r.status, `${k} ${JSON.stringify(r).slice(0, 200)}`).toBe(200);
        expect(JSON.parse(await eb(raum)), k).toEqual(stand);
      }
    }
    /* Ausdrücklich leeren bleibt möglich (Planung). */
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: stand } });
    expect((await U.putMit(token.PL, (m) => { m.einsatzbereiche = {}; })).status).toBe(200);
    expect(await eb(raum)).toBe("{}");
  });
  it("fehlt bedarf an einer Einheit oder fehlen alle Einheiten-Bedarfe, bleibt der gespeicherte Stand", async () => {
    const { raum, token } = await U.neuerRaum();
    const vorher = JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null));
    const r = await U.putMit(token.PL, (m) => { for (const e of m.einheiten) delete e.bedarf; });
    expect(r.status).toBe(200);
    expect(JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null))).toBe(vorher);
  });
  it("Teilweg (kern:einsatzbereiche): setzen wie der Vollweg, null lässt den Stand, SV fremde Einheit 403", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`b1|${T1}`]: "e2" } } });
    const kern = async (k, wert) => {
      const g = await U.anfrage("/api/bestand", { token: token[k] });
      const m = g.bestand.mandanten[0];
      return U.teile(token[k], { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        kern: { einsatzbereiche: { basis: g.teile.versionen["kern:einsatzbereiche"] ?? version(m.einsatzbereiche), wert } } });
    };
    const ok = await kern("PL", { [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1" });
    expect(ok.status, JSON.stringify(ok).slice(0, 200)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`b1|${T1}`]: "e2", [`sp|${T1}`]: "e1" });
    const vorher = await eb(raum);
    const nul = await kern("PL", null);
    expect(nul.status, JSON.stringify(nul).slice(0, 200)).not.toBe(500);
    expect(await eb(raum)).toBe(vorher);
    expect((await kern("PL", { [`sp|${T1}`]: "e9" })).status).toBe(422);
    const sv = await kern("SV", { [`sp|${T1}`]: "e2" });
    expect(sv.status, JSON.stringify(sv).slice(0, 200)).toBe(403);
    expect(await eb(raum)).toBe(vorher);
  });
  it("Wiederherstellen: Zuordnungen der Sicherung kommen zurück; eine Sicherung ohne das Feld löscht nichts", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`sp|${T1}`]: "e1" } } });
    const zurueck = async (marke) => {
      const g = await U.anfrage("/api/bestand", { token: token.LT });
      return U.anfrage("/api/wiederherstellen", { methode: "POST", token: token.LT, rumpf: { marke, etag: g.etag } });
    };
    const marke = await U.sicherungAblegen(raum);
    expect((await U.putMit(token.PL, (m) => { m.einsatzbereiche = { [`sp|${T1}`]: "e2" }; })).status).toBe(200);
    const w = await zurueck(marke);
    expect(w.status, JSON.stringify(w).slice(0, 300)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`sp|${T1}`]: "e1" });
    const alt = await U.sicherungAblegen(raum, (m) => { delete m.einsatzbereiche; for (const e of m.einheiten) delete e.bedarf; });
    const bedarfVorher = JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null));
    const w2 = await zurueck(alt);
    expect(w2.status, JSON.stringify(w2).slice(0, 300)).toBe(200);
    expect(JSON.parse(await eb(raum))).toEqual({ [`sp|${T1}`]: "e1" });
    expect(JSON.stringify((await U.roh(raum)).mandanten[0].einheiten.map((e) => e.bedarf ?? null))).toBe(bedarfVorher);
  });
  it("W13 L-1 Repro A/B nach Fall B: Springer anderswo ist als Marker sichtbar; Rundweg 200, ohne Eintrag 403", async () => {
    const antwort = async (extra) => {
      const { raum, token } = await U.neuerRaum({ extra });
      const vorher = await eb(raum);
      const r = await U.putMit(token.SV, (m) => { m.einsatzbereiche = { ...(m.einsatzbereiche || {}), [`sp|${T1}`]: EINSATZ_ANDERE }; });
      expect(await eb(raum)).toBe(vorher);
      return { status: r.status, text: r.text, fehler: r.fehler };
    };
    /* Fall B: Mit Fremdeintrag zeigt die Sicht den Marker — zurückgeschickt ist er keine Änderung (200, nichts
       geändert); ohne Eintrag zeigt sie nichts, der Marker ist dann „unbekannt“ (403). Das verrät nichts, was die Sicht
       nicht schon zeigt; vorher (verborgen) waren beide Antworten 403. */
    const mit = await antwort({ einsatzbereiche: { [`sp|${T1}`]: "e2" } });
    const ohne = await antwort({});
    expect(mit.status, JSON.stringify(mit).slice(0, 200)).toBe(200);
    expect(ohne.status).toBe(403);
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`sp|${T1}`]: "e2" } } });
    const sicht = (await U.anfrage("/api/bestand", { token: token.SV })).bestand.mandanten[0].einsatzbereiche;
    expect(sicht).toEqual({ [`sp|${T1}`]: EINSATZ_ANDERE });
    const vorher = await eb(raum);
    const ueber = await U.putMit(token.SV, (m) => { m.einsatzbereiche[`sp|${T1}`] = "e1"; });
    expect(ueber.status, "Springer-Eintrag in die eigene Einheit überschreibt den Fremdeintrag nicht").toBe(403);
    expect(await eb(raum)).toBe(vorher);
  });
  it("W13 L-1-Rest D/E: verborgener Eintrag einer fremden Person, mit gespeichertem Wert geschickt — wie ohne Eintrag", async () => {
    const antwort = async (extra, wert) => {
      const { raum, token } = await U.neuerRaum({ extra });
      const vorher = await eb(raum);
      const r = await U.putMit(token.SV, (m) => { m.einsatzbereiche = { ...(m.einsatzbereiche || {}), [`b1|${T1}`]: wert }; });
      expect(await eb(raum)).toBe(vorher);
      return { status: r.status, text: r.text, fehler: r.fehler };
    };
    for (const wert of ["e2", "e1"]) {
      const mit = await antwort({ einsatzbereiche: { [`b1|${T1}`]: "e2" } }, wert);
      const ohne = await antwort({}, wert);
      expect(mit.status, wert).toBe(403);
      expect(mit, wert).toEqual(ohne);
    }
  });
  it("Beschäftigte und Betriebsrat: keine Wirkung", async () => {
    const { raum, token } = await U.neuerRaum({ extra: { einsatzbereiche: { [`m0|${T1}`]: "e2" } } });
    const vorher = await eb(raum);
    for (const k of ["MA", "BR"]) {
      const r = await U.putMit(token[k], (m) => { m.einsatzbereiche = { [`m0|${T1}`]: "e1", [`sp|${T1}`]: "e1" }; });
      expect(r.status, k).not.toBe(422);
      expect(await eb(raum), k).toBe(vorher);
    }
  });
  it("Sicht: Beschäftigte die eigenen, Schichtverantwortung die ihrer Einheit, Betriebsrat und Planung alle", async () => {
    const alle = { [`m0|${T1}`]: "e2", [`sp|${T1}`]: "e1", [`b1|${T1}`]: "e2" };
    const { token } = await U.neuerRaum({ extra: { einsatzbereiche: alle } });
    const sicht = async (k) => (await U.anfrage("/api/bestand", { token: token[k] })).bestand.mandanten[0].einsatzbereiche;
    expect(await sicht("MA")).toEqual({ [`m0|${T1}`]: "e2" });
    /* W13 M-1: m0 (eigener Bereich) ist nach e2 abgeordnet — die SV sieht das als Marker, ohne die Einheit e2. */
    const sv = await sicht("SV");
    expect(sv).toEqual({ [`sp|${T1}`]: "e1", [`m0|${T1}`]: EINSATZ_ANDERE });
    expect(JSON.stringify(sv)).not.toContain('"e2"');
    for (const k of ["BR", "PL", "LT", "KU"]) expect(await sicht(k), k).toEqual(alle);
  });
});
