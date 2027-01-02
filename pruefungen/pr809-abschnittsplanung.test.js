/* ==========================================================================
   PR #809 — Verlustfreie abschnittsweise Planung (> 2.000 Einteilungen je Monat)

   Die Übernahme nimmt höchstens 2.000 Einteilungen an (UEBERNAHME_GRENZE.eintraege, unverändert). Braucht ein Monat mehr, liefert der
   Planer einen ausdrücklich gekennzeichneten Teilvorschlag (`teilvorschlag`, `fortsetzungMoeglich`, `abschnitt`); nach der bestätigten
   Übernahme plant der nächste Vorschlag auf dem übernommenen Stand weiter. Geprüft wird:

   A. Kern (Engine, deterministisch, ohne Server):
      1. einheitenbündig: der Abschnitt endet VOR der Einheit, die nicht mehr ganz hineinpasst; im nächsten Abschnitt wird genau diese
         Einheit vollständig geplant — Einteilung für Einteilung gleich der Planung ohne Kappe (keine Benachteiligung, kein Verhungern);
      2. bereits geplante Einheiten liefern im nächsten Abschnitt keine Einteilung (keine Doppelbelegung, kein Wiedereintritt);
      3. die Vereinigung aller Abschnitte ist exakt die Planung ohne Kappe (verlustfrei);
      4. eine Einheit allein über der Höchstzahl wird im Kern geschnitten und ausdrücklich als Teilvorschlag gekennzeichnet;
      5. offene Stellen und Besetzungsrang werden betriebsweit abgeglichen; jede offene Stelle trägt Grund oder Ursache.
   B. Ende zu Ende über den echten Handler (daten.mjs, POST /api/planer-vorschlag → Übernahme prüfen → bestätigen → …) für 75, 150 und
      499 Beschäftigte sowie 1.000 als interner Stresstest (keine kommerzielle Staffel über 500):
      Abschnitt 1 → übernehmen → Abschnitt 2 → … bis `teilvorschlag === false`; keine Doppelbelegung über Abschnittsgrenzen; angeheftete
      und manuell gesetzte Dienste bleiben unverändert; Nachprüfung (ArbZG, Ruhezeit, Ersatzruhe, Qualifikationen, Anheften, Verdrängen)
      ohne Befund auf dem fertigen Gesamtstand; der Stand übersteht das Neuladen; Rücknahme in umgekehrter Reihenfolge stellt den Stand
      vor der Planung exakt wieder her (höchstens RUECKGAENGIG_GRENZE.saetze = 10 Datensätze, unverändert).

   Gerechnet wird im Prüfprozess (Ersatz des Pools wie in den übrigen Prüfungen der Aktionen, pruefungen/hilfen/planer-auftrag-pruefung.mjs);
   die echten Fadengrenzen 192/24 MB prüft pruefungen/intelligence-planer-speicher-kappe.test.js. Nur synthetische Daten, Uhr fest (nur Date).
   Aufruf: TZ=UTC npx vitest run pruefungen/pr809-abschnittsplanung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, planerEinstieg, nachpruefen, PLANER_EINTEILUNGEN_HOECHST, PLANER_STANDARD } from "../server/lib/engine/planer.mjs";
import { einheitenPartitionPruefen, teilBetriebBauen } from "../server/lib/engine/planer-partition.mjs";
import { UEBERNAHME_GRENZE, uebernahmePruefen, vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { RUECKGAENGIG_GRENZE } from "../server/lib/planer-rueckgaengig.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { abschnittAus } from "../server/lib/planer-aktion.mjs";
import { abschnittAnzeige, ABSCHNITT_TEXTE } from "../src/lib/planer-oberflaeche.js";
import { baueAbschnittBetrieb, abschnittBetriebMitSperren } from "./hilfen/abschnitt-betrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const HEUTE = "2026-12-22";
const T0 = Date.parse(`${HEUTE}T10:00:00.000Z`);
const YM = "2027-01";
const WIRT = "127.0.0.1:3000";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const OPT = Object.freeze({ freigabe: true, sollOrientiert: true, heuteTag: HEUTE });
const plane = (m, extra = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { ...OPT, ...extra }));
const schl = (g) => `${g.personId}|${g.datum}`;
const imMonat = (ab) => Object.fromEntries(Object.entries(ab).filter(([k]) => k.slice(-10, -3) === YM).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

let wurzel, S, nr = 0, raumNr = 0;
beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-pr809-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen };
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/* ------------------------------------------------------------------ A. Kern ------------------------------------------------------------------ */
describe("A. Kern: einheitenbündige, verlustfreie Abschnitte", () => {
  for (const [ma, st] of [[150, 15], [499, 30]]) {
    it(`${ma} MA: Abschnitte sind einheitenbündig, die übersprungene Einheit wird im nächsten Abschnitt vollständig geplant, die Vereinigung ist exakt die Planung ohne Kappe`, { timeout: 600000 }, () => {
      const m0 = baueAbschnittBetrieb(ma, st);
      const ohneKappe = plane(m0);                                   // Referenz: ohne Obergrenze (nur je Einheit die Kern-Höchstzahl)
      expect(ohneKappe.status).toBe("ok");
      expect(ohneKappe.gesetzt.length).toBeGreaterThan(PLANER_EINTEILUNGEN_HOECHST);   // sonst prüfte der Fall nichts
      expect(ohneKappe.teilvorschlag).toBeUndefined();               // ohne Obergrenze byteweise wie bisher
      const part = einheitenPartitionPruefen(m0, YM, TAGE, { einheitenPartition: true }, m0.dienstarten, PLANER_STANDARD.aufwand);
      expect(part).not.toBeNull();
      const einheitVon = new Map();
      part.teile.forEach((t, i) => { for (const p of t.personen) einheitVon.set(String(p.id), i); });
      const refJeEinheit = part.teile.map(() => []);
      for (const g of ohneKappe.gesetzt) refJeEinheit[einheitVon.get(String(g.personId))].push(g);

      let m = m0;
      const alle = new Map();
      let geplantBis = 0;
      for (let k = 1; k <= 12; k++) {
        const r = plane(m, { maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
        expect(r.status).toBe("ok");
        expect(r.gesetzt.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
        expect(typeof r.teilvorschlag).toBe("boolean");
        expect(r.fortsetzungMoeglich).toBe(r.teilvorschlag);
        expect(r.abschnitt).toEqual({ einheitenGeplant: r.abschnitt.einheitenGeplant, einheitenGesamt: part.teile.length,
          einheitenOffen: part.teile.length - r.abschnitt.einheitenGeplant, einteilungen: r.gesetzt.length });
        /* Jede offene Stelle trägt Grund oder Ursache (nie still), die Zahl der unvollständigen Ursachen stimmt. */
        for (const o of r.offen) expect(!!(o.grund || o.ursache), JSON.stringify(o)).toBe(true);
        expect(r.ursachenUnvollstaendig).toBe(r.offen.filter((o) => o.ursache === "unvollstaendig" || o.vorgabenUnvollstaendig).length);
        const jeEinheit = part.teile.map(() => []);
        for (const g of r.gesetzt) jeEinheit[einheitVon.get(String(g.personId))].push(g);
        /* Bereits geplante Einheiten (vor geplantBis) liefern nichts mehr; jede aufgenommene Einheit ganz und genau wie ohne Kappe. */
        for (let i = 0; i < geplantBis; i++) expect(jeEinheit[i], `Einheit ${i} in Abschnitt ${k}`).toEqual([]);
        const bis = r.teilvorschlag ? r.partition.abschnittEndeVor : part.teile.length;
        expect(r.abschnitt.einheitenGeplant).toBe(bis);
        for (let i = geplantBis; i < bis; i++) expect(jeEinheit[i], `Einheit ${i} ganz in Abschnitt ${k}`).toEqual(refJeEinheit[i]);
        for (let i = bis; i < part.teile.length; i++) expect(jeEinheit[i], `Einheit ${i} erst später`).toEqual([]);
        if (r.teilvorschlag) {
          expect(bis).toBeGreaterThan(geplantBis);                                       // Fortschritt in jedem Abschnitt
          /* Die nächste Einheit hätte nicht mehr ganz hineingepasst (sonst endete der Abschnitt zu früh). */
          expect(r.gesetzt.length + refJeEinheit[bis].length).toBeGreaterThan(PLANER_EINTEILUNGEN_HOECHST);
        }
        for (const g of r.gesetzt) { expect(alle.has(schl(g)), `doppelt ${schl(g)}`).toBe(false); alle.set(schl(g), g.dienstId); }
        geplantBis = bis;
        m = { ...m, abweichungen: { ...m.abweichungen, ...Object.fromEntries(r.gesetzt.map((g) => [schl(g), g.dienstId])) } };
        if (!r.teilvorschlag) break;
      }
      expect(geplantBis).toBe(part.teile.length);
      /* Verlustfrei: die Vereinigung aller Abschnitte ist exakt die Planung ohne Kappe. */
      expect(new Map([...alle].sort())).toEqual(new Map(ohneKappe.gesetzt.map((g) => [schl(g), g.dienstId]).sort()));
      /* Danach: nichts mehr zu planen, vollständig. */
      const rest = plane(m, { maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
      expect([rest.gesetzt.length, rest.teilvorschlag]).toEqual([0, false]);
      expect(rest.rang.besetzung).toBe(ohneKappe.rang.besetzung);
    });
  }

  it("Einheit allein über der Höchstzahl: im Kern geschnitten und ausdrücklich Teilvorschlag; monolithisch ebenso; ohne Kappe keine Felder", { timeout: 300000 }, () => {
    const m = baueAbschnittBetrieb(150, 15);
    const r = plane(m, { maxEinteilungen: 50 });
    expect(r.gesetzt.length).toBe(50);
    expect(r).toMatchObject({ teilvorschlag: true, fortsetzungMoeglich: true, abschnitt: { einheitenGeplant: 0, einheitenGesamt: 15, einheitenOffen: 15, einteilungen: 50 } });
    expect(new Set(r.gesetzt.map((g) => g.personId)).size).toBeGreaterThan(0);
    /* Monolithisch (unter der Schwelle): Höchstzahl erreicht → Teilvorschlag mit Abschnittsangaben. */
    const m75 = baueAbschnittBetrieb(75, 5);
    const r75 = plane(m75, { maxEinteilungen: 100 });
    expect(r75.partition).toBeUndefined();
    expect(r75).toMatchObject({ teilvorschlag: true, fortsetzungMoeglich: true, abschnitt: { einheitenGeplant: 0, einheitenGesamt: 1, einheitenOffen: 1, einteilungen: 100 } });
    expect(r75.offen.some((o) => o.grund === "aufwand")).toBe(true);
    const voll75 = plane(m75, { maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
    expect(voll75.gesetzt.length).toBeLessThan(PLANER_EINTEILUNGEN_HOECHST);
    expect(voll75.teilvorschlag).toBeUndefined();
  });

  it("Server: abschnittAus lässt die drei Felder im vollständigen Lauf weg (abwärtskompatibel) und setzt sie bei Teilvorschlag (auch partition.gekappt), nur Zahlen; Oberfläche: Text nie „vollständig“", () => {
    expect(abschnittAus({ gesetzt: [1, 2] })).toEqual({});
    expect(abschnittAus({ gesetzt: [], partition: { gekappt: true } })).toMatchObject({ teilvorschlag: true, fortsetzungMoeglich: true });
    expect(abschnittAus({ gesetzt: [1], teilvorschlag: true, fortsetzungMoeglich: true, abschnitt: { einheitenGeplant: 7, einheitenGesamt: 30, einheitenOffen: 99, einteilungen: "x", fremd: "y" } }))
      .toEqual({ teilvorschlag: true, fortsetzungMoeglich: true, abschnitt: { einheitenGeplant: 7, einheitenGesamt: 30, einheitenOffen: 23, einteilungen: 1 } });
    expect(abschnittAnzeige({})).toBeNull();
    expect(abschnittAnzeige({ teilvorschlag: false })).toBeNull();
    const a = abschnittAnzeige({ teilvorschlag: true, fortsetzungMoeglich: true, eintraege: new Array(1895).fill({}), abschnitt: { einheitenGeplant: 7, einheitenGesamt: 30 } });
    expect(a).toMatchObject({ einheitenGeplant: 7, einheitenGesamt: 30, einheitenOffen: 23, einteilungen: 1895, fortsetzungMoeglich: true });
    expect(a.text).toContain("1.895 Einteilungen");
    expect(a.text).toContain("7 von 30 Einheiten");
    expect(a.text).toContain("23 Einheiten");
    expect(a.text).toContain(ABSCHNITT_TEXTE.naechster);
    expect(a.text).not.toMatch(/vollständig geplant\.|alle Einheiten/i);
  });

  it("PR #809 Übernahme: zwei gegenseitig überflüssige Einträge auf derselben Schicht → genau einer abgelehnt (nie beide), danach diff = 0 (status ok)", () => {
    const m = baueAbschnittBetrieb(75, 5);
    const d = "2027-01-28";
    const r1 = plane(m, { maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST });
    const vs = { status: "ok", ym: YM, gesetzt: r1.gesetzt, basis: vorschlagBasis(m, YM), ...(r1.tageszuordnungen ? { tageszuordnungen: r1.tageszuordnungen } : {}) };
    const ausw = r1.gesetzt.map((g) => ({ personId: g.personId, datum: g.datum, dienstId: g.dienstId }));
    const pr = mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, vs, ausw, { rolle: "leitung", demo: false, jetzt: `${HEUTE}T10:00:00.000Z`, freigabe: true, bestaetigt: false }));
    expect(pr.ok).toBe(false);
    expect(pr.grund).toBe("eintrag-abgelehnt");
    const abgAmTag = pr.abgelehnt.filter((x) => r1.gesetzt[x.index].datum === d && r1.gesetzt[x.index].dienstId === "S");
    expect(abgAmTag.length).toBe(1);
    expect(abgAmTag[0].grund).toBe("keine-luecke");
    const weg = new Set(pr.abgelehnt.map((x) => x.index));
    const auswRest = ausw.filter((_, i) => !weg.has(i));
    const pr2 = mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, vs, auswRest, { rolle: "leitung", demo: false, jetzt: `${HEUTE}T10:00:00.000Z`, freigabe: true, bestaetigt: false }));
    expect(pr2.ok).toBe(true);
    const abw = { ...m.abweichungen };
    for (const e of auswRest) abw[`${e.personId}|${e.datum}`] = e.dienstId;
    const b = besetzung({ ...m, abweichungen: abw }, d).S;
    expect([b.diff, b.status]).toEqual([0, "ok"]);
  });
});

/* -------------------------------------------------------------- B. Ende zu Ende -------------------------------------------------------------- */
async function anfrage(pfad, { methode = "POST", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf === undefined ? {} : rumpf) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text.slice(0, 400), ...d };
}
const lesen = async (raum) => (await S.B.bestandLesenStreng(S.laden(), raum)).bestand.mandanten[0];

/**
 * Der Nutzerweg je Abschnitt: Vorschlag erstellen → alle auswählen → prüfen (vom Server als „keine Lücke“ abgelehnte Einträge abwählen,
 * nie andere Gründe) → Übernahme bestätigen; bis der Server keinen Teilvorschlag mehr meldet.
 */
async function abschnittsweise(raum, token) {
  const abschnitte = [];
  const angewandt = new Map();
  for (let k = 1; k <= RUECKGAENGIG_GRENZE.saetze + 2; k++) {
    vi.setSystemTime(new Date(T0 + k * 60000));   // „neueste zuerst“ der Rücknahme-Liste ist dann eindeutig
    const v = await nachAuftrag((p, o) => anfrage(p, { ...o, methode: "GET" }), await anfrage("/api/planer-vorschlag", { rumpf: { ym: YM }, token }), token, { hoechstMs: 1800000 });
    expect([200, 201], v.roh).toContain(v.status);
    const tv = v.teilvorschlag === true;
    if (tv) {
      expect(typeof v.fortsetzungMoeglich).toBe("boolean");
      expect(Object.keys(v.abschnitt).sort()).toEqual(["einheitenGeplant", "einheitenGesamt", "einheitenOffen", "einteilungen"]);
      expect(v.abschnitt.einteilungen).toBe(v.eintraege.length);
    } else {
      expect(v.teilvorschlag).toBeUndefined();
      expect(v.fortsetzungMoeglich).toBeUndefined();
      expect(v.abschnitt).toBeUndefined();
    }
    expect(v.eintraege.length).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    const a = { k, eintraege: v.eintraege.length, teilvorschlag: tv, abschnitt: v.abschnitt || null, abgelehnt: 0, uebernommen: 0, uebernahme: null };
    abschnitte.push(a);
    if (!v.vorschlag) break;
    let auswahl = v.eintraege.map((e) => e.index);
    let p = await anfrage("/api/planer-uebernahme", { rumpf: { vorschlag: v.vorschlag, auswahl }, token });
    if (p.status !== 200) {
      expect(p.code, p.roh).toBe("eintrag-abgelehnt");
      /* Nur „keine Lücke“ (Überbesetzung aus Sicht der Übernahme), nie eine Regelverletzung. */
      expect([...new Set(p.abgelehnt.map((x) => x.grund))]).toEqual(["keine-luecke"]);
      const weg = new Set(p.abgelehnt.map((x) => auswahl[x.index]));
      a.abgelehnt = weg.size;
      auswahl = auswahl.filter((i) => !weg.has(i));
      if (!auswahl.length) break;
      p = await anfrage("/api/planer-uebernahme", { rumpf: { vorschlag: v.vorschlag, auswahl }, token });
      expect(p.status, p.roh).toBe(200);
    }
    const u = await anfrage("/api/planer-uebernahme", { rumpf: { vorschlag: v.vorschlag, auswahl, bestaetigt: true }, token });
    expect(u.status, u.roh).toBe(200);
    expect(u.rueckgaengigVerdraengt).toBe(0);
    a.uebernommen = u.anzahl;
    a.uebernahme = u.uebernahme;
    const nachIndex = new Map(v.eintraege.map((e) => [e.index, e]));
    for (const i of auswahl) {
      const e = nachIndex.get(i);
      expect(angewandt.has(schl(e)), `Doppelbelegung über Abschnitte: ${schl(e)}`).toBe(false);
      angewandt.set(schl(e), e.dienstId);
    }
    if (!tv) break;
  }
  return { abschnitte, angewandt };
}

describe("B. Ende zu Ende über den echten Handler", () => {
  /* [MA, Standorte, erwartete Mindestzahl an Abschnitten]; 1.000 MA nur als interner Stresstest. */
  for (const [ma, st, mind] of [[75, 5, 1], [150, 15, 2], [499, 30, 4], [1000, 75, 7]]) {
    it(`${ma} MA${ma > 500 ? " (interner Stresstest)" : ""}: Abschnitt für Abschnitt bis vollständig, ohne Doppelbelegung, Sperren erhalten, Regeln ohne Befund, dauerhaft gespeichert, Rücknahme exakt`, { timeout: 3600000 }, async () => {
      vi.setSystemTime(new Date(T0));
      const { m, angeheftet, manuell } = abschnittBetriebMitSperren(ma, st, YM);
      const g = baueLeerenBetrieb({ name: `Abschnitt ${ma}`, branche: "pflege", email: `ab-${ma}@example.invalid`, land: "HE", raum: "r" });
      g.mandanten = [m];
      g.version = 9;
      const raum = `pr809-${++raumNr}`;
      await S.B.bestandSchreiben(S.laden(), raum, S.G.personenAngleichen(g), { durch: "Pruefung" });
      const token = (await S.sitzungAnlegen({ bestand: raum, name: "Synth Leitung", rolle: "leitung", person: "LT01", betrieb: 0, mandantId: m.id, einheit: null }, 30 * 24 * 3600 * 1000)).token;
      const vorher = await lesen(raum);
      const vorherMonat = imMonat(vorher.abweichungen);

      const { abschnitte, angewandt } = await abschnittsweise(raum, token);
      const letzter = abschnitte[abschnitte.length - 1];
      expect(letzter.teilvorschlag, JSON.stringify(abschnitte)).toBe(false);
      expect(abschnitte.length).toBeGreaterThanOrEqual(mind);
      expect(abschnitte.filter((a) => a.uebernahme).length).toBeLessThanOrEqual(RUECKGAENGIG_GRENZE.saetze);
      for (let i = 1; i < abschnitte.length; i++) if (abschnitte[i - 1].teilvorschlag && abschnitte[i].abschnitt)
        expect(abschnitte[i].abschnitt.einheitenGeplant, "Fortschritt je Abschnitt").toBeGreaterThan(abschnitte[i - 1].abschnitt.einheitenGeplant);
      expect(letzter.abschnitt).toBeNull();
      if (ma >= 150) expect(angewandt.size).toBeGreaterThan(UEBERNAHME_GRENZE.eintraege);   // wirklich mehr als eine Übernahme fasst

      /* Gespeichert, auch nach dem Neuladen (frisch gelesen und über GET /api/bestand). */
      const nachher = await lesen(raum);
      for (const [k, d] of angewandt) expect(nachher.abweichungen[k], k).toBe(d);
      const gl = await anfrage("/api/bestand", { methode: "GET", token });
      expect(gl.status).toBe(200);
      const glM = gl.bestand.mandanten.find((x) => x.id === m.id);
      expect(imMonat(glM.abweichungen)).toEqual(imMonat(nachher.abweichungen));
      /* Angeheftete und manuell gesetzte Dienste unverändert; nichts außerhalb der Übernahmen geändert. */
      for (const [k, w] of Object.entries({ ...angeheftet, ...manuell })) expect(nachher.abweichungen[k], k).toBe(w);
      expect(Object.keys(nachher.angeheftet).sort()).toEqual(Object.keys(angeheftet).sort());
      const geaendert = Object.keys(imMonat(nachher.abweichungen)).filter((k) => vorherMonat[k] !== nachher.abweichungen[k]).sort();
      expect(geaendert).toEqual([...angewandt.keys()].sort());

      /* Nachprüfung auf dem fertigen Gesamtstand (je entkoppelter Einheit bzw. monolithisch): keine Regelverletzung über Abschnittsgrenzen. */
      const eigene = [...angewandt].map(([k, dienstId]) => ({ personId: k.slice(0, -11), datum: k.slice(-10), dienstId }));
      const part = einheitenPartitionPruefen(vorher, YM, TAGE, { einheitenPartition: true }, vorher.dienstarten, PLANER_STANDARD.aufwand);
      const pruef = mitTagesdatum(HEUTE, () => {
        const ergebnisse = [];
        if (part && ma >= 120) {
          part.teile.forEach((t, i) => {
            const mTeil = teilBetriebBauen(vorher, part, i);
            const pids = new Set(t.personen.map((p) => String(p.id)));
            const standTeil = { ...mTeil, abweichungen: Object.fromEntries(Object.entries(nachher.abweichungen).filter(([k]) => pids.has(k.slice(0, -11)))) };
            const e = eigene.filter((x) => pids.has(String(x.personId)));
            if (e.length) ergebnisse.push(nachpruefen(mTeil, standTeil, e, neuesVorgabenBudget(), { heuteTag: HEUTE }));
          });
        } else ergebnisse.push(nachpruefen(vorher, { ...vorher, abweichungen: nachher.abweichungen }, eigene, neuesVorgabenBudget(), { heuteTag: HEUTE }));
        return ergebnisse;
      });
      for (const n of pruef) expect([n.durch, n.gesetz, n.muss]).toEqual([true, 0, 0]);
      /* Vollständig: ein weiterer Lauf auf dem fertigen Stand ist kein Teilvorschlag mehr und liefert 0 weitere Einteilungen; offene Stellen tragen Grund oder Ursache. */
      const rest = mitTagesdatum(HEUTE, () => planerEinstieg(nachher, YM, { ...OPT, knopf: true, heute: HEUTE, maxEinteilungen: PLANER_EINTEILUNGEN_HOECHST }));
      expect(rest.teilvorschlag === true).toBe(false);
      expect(rest.gesetzt).toEqual([]);
      for (const o of rest.offen) expect(!!(o.grund || o.ursache), JSON.stringify(o)).toBe(true);

      /* Rücknahme in umgekehrter Reihenfolge (neueste zuerst) → exakt der Stand vor der Planung. */
      const liste = await anfrage("/api/planer-rueckgaengig-liste", { rumpf: { ym: YM }, token });
      expect(liste.status).toBe(200);
      const ids = abschnitte.filter((a) => a.uebernahme).map((a) => a.uebernahme);
      expect(liste.eintraege.map((e) => e.uebernahme)).toEqual([...ids].reverse());
      for (const e of liste.eintraege) {
        const p = await anfrage("/api/planer-rueckgaengig", { rumpf: { uebernahme: e.uebernahme }, token });
        expect(p.status, p.roh).toBe(200);
        const z = await anfrage("/api/planer-rueckgaengig", { rumpf: { uebernahme: e.uebernahme, bestaetigt: true }, token });
        expect(z.status, z.roh).toBe(200);
      }
      const zurueck = await lesen(raum);
      expect(imMonat(zurueck.abweichungen)).toEqual(vorherMonat);
      expect(zurueck.abweichungen).toEqual(vorher.abweichungen);
      expect(zurueck.angeheftet).toEqual(vorher.angeheftet);
      expect((await anfrage("/api/planer-rueckgaengig-liste", { rumpf: { ym: YM }, token })).eintraege).toEqual([]);
      // Kennzahlen für den Bericht (nur Zahlen)
      console.log(`[PR809-E2E] ${ma} MA: ${JSON.stringify({ abschnitte: abschnitte.map((a) => ({ k: a.k, n: a.eintraege, tv: a.teilvorschlag, geplant: a.abschnitt ? a.abschnitt.einheitenGeplant : null, gesamt: a.abschnitt ? a.abschnitt.einheitenGesamt : null, abgelehnt: a.abgelehnt, uebernommen: a.uebernommen })), gesamt: angewandt.size })}`);
    });
  }
});
