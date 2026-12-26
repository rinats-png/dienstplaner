/* ==========================================================================
   W19-A — P3 UX, Barrierefreiheit (ARIA/Tastatur) & Fehlerwiederherstellung
   für die sechs zentralen Kundenansichten:
     1. Monatsplan (monatsplan.jsx, wochenliste.jsx)
     2. Tagesdetail (tagesdetail.jsx, ersatzliste.jsx)
     3. Stempeluhr (stempeluhr.jsx, stempelpuffer.jsx, stempelvorgang.js)
     4. Anträge (antraege.jsx, antraegegeteilt.jsx)
     5. Einladungen (einladungen.jsx, einladungen-stapel.jsx, speicher.js)
     6. Import (import.jsx, import-schicht.jsx, import-schnittstelle.js,
                import-ablauf.js, import-schicht-ablauf.js, speicher.js)
   Synthetische Daten, kein Netz, keine Uhr.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Monatsplan } from "../src/ansichten/monatsplan.jsx";
import { Wochenliste } from "../src/ansichten/wochenliste.jsx";
import { Tagesdetail, RegelsperreHinweis } from "../src/ansichten/tagesdetail.jsx";
import { Ersatzliste } from "../src/ansichten/ersatzliste.jsx";
import { positionHolen } from "../src/stempelvorgang.js";
import { Stempeluhr } from "../src/ansichten/stempeluhr.jsx";
import { stempelHinweisText } from "../src/ansichten/stempelpuffer.jsx";
import { Antraege } from "../src/ansichten/antraege.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { EinladungAnnehmen, EinladungEinstieg, OffeneKlaerungen } from "../src/ansichten/einladungen.jsx";
import { StapelAnzeige, StapelAuswahl } from "../src/ansichten/einladungen-stapel.jsx";
import { Import } from "../src/ansichten/import.jsx";
import { ImportSchichtAnsicht, PlanhistorieListe } from "../src/ansichten/import-schicht.jsx";
import { erzeugeImportSchnittstelle } from "../src/lib/import-schnittstelle.js";
import { erzeugeAblauf, fehlerText } from "../src/lib/import-ablauf.js";
import { erzeugeSchichtAblauf } from "../src/lib/import-schicht-ablauf.js";
import * as SP from "../src/speicher.js";

const aktLeer = new Proxy({}, { get: () => () => {} });
const antwort = (status, d) => ({ ok: status >= 200 && status < 300, status, json: async () => d, headers: new Headers() });

function basisSitz() {
  const db = demobestand();
  const m = db.mandanten[0];
  const leitung = m.personen.find((p) => p.rolle === "leitung");
  return { rolle: "kunde", db, mandant: m, person: { ...leitung, bereich: "ALLE" } };
}

function findeAlle(knoten, test, aus = []) {
  if (!knoten || typeof knoten !== "object") return aus;
  if (Array.isArray(knoten)) { knoten.forEach((k) => findeAlle(k, test, aus)); return aus; }
  if (test(knoten)) aus.push(knoten);
  if (knoten.props && knoten.props.children) findeAlle(knoten.props.children, test, aus);
  return aus;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("react");
  vi.resetModules();
  SP.ausstehendVerwerfen();
});

describe("1. Monatsplan: Leerzustand, ARIA-Schalter, Null-Sicherheit", () => {
  it("Schalter haben ausdrückliche aria-label; leere Einheiten/Dienstarten zeigen Leerzustand ohne Absturz", () => {
    const s = basisSitz();
    const html = renderToStaticMarkup(h(Monatsplan, { sitz: s, ym: "2026-12", setYm() {}, oeffneTag() {}, akt: aktLeer }));
    expect(html).toContain('aria-label="nur knappe Tage"');
    expect(html).toContain('aria-label="Personen zeigen"');

    const leerM = { ...s.mandant, dienstarten: [], einheiten: [], personen: [] };
    const leerHtml = renderToStaticMarkup(h(Monatsplan, { sitz: { ...s, mandant: leerM }, ym: "2026-12", setYm() {}, oeffneTag() {}, akt: aktLeer }));
    expect(leerHtml).toContain("Keine Einträge");
    expect(leerHtml).toContain("Mit diesem Filter wurden keine Einträge gefunden.");
  });

  it("Wochenliste stürzt bei fehlenden Dienstarten oder ungültigem Monat nicht ab", () => {
    const s = basisSitz();
    const leerM = { ...s.mandant, dienstarten: null };
    expect(() => renderToStaticMarkup(h(Wochenliste, {
      sitz: { ...s, mandant: leerM }, ym: "2026-12", oeffneTag() {}, bes: {}, lage: { tage: [] },
    }))).not.toThrow();
    expect(renderToStaticMarkup(h(Wochenliste, {
      sitz: s, ym: "ungueltig", oeffneTag() {}, bes: {}, lage: { tage: [] },
    }))).toBe("");
  });
});

describe("2. Tagesdetail & Ersatzliste: Tastaturattribute, Alert, Leerzustände", () => {
  it("Schichtreiter tragen type=button und aria-pressed; Ersatz-Knopf trägt aria-expanded", () => {
    const s = basisSitz();
    const knappM = {
      ...s.mandant,
      dienstarten: s.mandant.dienstarten.map((d, i) => (i === 0 ? { ...d, mindest: { mo_do: 99, fr: 99, sa: 99, so: 99 } } : d)),
    };
    const html = renderToStaticMarkup(h(Tagesdetail, { sitz: { ...s, mandant: knappM }, datum: "2026-12-10", onClose() {}, akt: aktLeer }));
    expect(html).toMatch(/<button type="button" aria-pressed="true" class="btn"/);
    expect(html).toMatch(/aria-expanded="false"/);
  });

  it("Tagesdetail ohne Dienstarten zeigt sauberen Leerzustand statt Absturz", () => {
    const s = basisSitz();
    const leerM = { ...s.mandant, dienstarten: [], personen: [], qualifikationen: null };
    const html = renderToStaticMarkup(h(Tagesdetail, { sitz: { ...s, mandant: leerM }, datum: "2026-12-10", onClose() {}, akt: aktLeer }));
    expect(html).toContain("Keine Dienstarten angelegt");
  });

  it("RegelsperreHinweis trägt role=alert und verträgt fehlende Personenliste", async () => {
    const s = basisSitz();
    vi.stubGlobal("fetch", async () => antwort(403, {
      fehler: "Einteilung abgelehnt.", code: "REGEL_SPERRE", text: "Ruhezeit unter 11 Stunden.", ziel: { personId: "p1", datum: "2026-12-10" },
    }));
    await SP.schreib({ version: 9, mandanten: [{ id: "m1" }] }, { durch: "Test", sofort: true });
    const html = renderToStaticMarkup(h(RegelsperreHinweis, { m: { ...s.mandant, personen: null }, oeffneTag() {} }));
    expect(html).toContain('role="alert"');
    expect(html).toContain("Ruhezeit unter 11 Stunden.");
  });

  it("Ersatzliste fängt unbekannte dienstId ab und setzt type=button/aria-expanded auf „warum?“", () => {
    const s = basisSitz();
    expect(renderToStaticMarkup(h(Ersatzliste, { sitz: s, datum: "2026-12-10", dienstId: "unbekannt", akt: aktLeer })))
      .toContain("Für diesen Dienst liegen keine Daten vor.");
    const ersteDa = s.mandant.dienstarten[0].id;
    const html = renderToStaticMarkup(h(Ersatzliste, { sitz: s, datum: "2026-12-10", dienstId: ersteDa, akt: aktLeer }));
    if (html.includes("Warum steht diese Person hier?")) {
      expect(html).toMatch(/<button type="button" aria-expanded="false"[^>]*aria-label="Warum steht diese Person hier\?"/);
    }
  });
});

describe("3. Stempeluhr & Stempelpuffer: Geo-Ausfall, Status-Live-Region, Null-Sicherheit", () => {
  it("positionHolen ruft fertig auch bei synchronem Fehler oder unvollständiger Position auf", () => {
    const erg = [];
    positionHolen(true, (k, g) => erg.push([k, g]), { getCurrentPosition: () => { throw new Error("blocked"); } });
    positionHolen(true, (k, g) => erg.push([k, g]), { getCurrentPosition: (ok) => ok({}) });
    positionHolen(true, (k, g) => erg.push([k, g]), {});
    expect(erg).toEqual([[null, "nicht_verfuegbar"], [null, "nicht_verfuegbar"], [null, "nicht_verfuegbar"]]);
  });

  it("Stempeluhr gibt bei fehlendem Mandanten null zurück und markiert laufenden/abgeschlossenen Zustand als role=status", () => {
    expect(renderToStaticMarkup(h(Stempeluhr, { sitz: {}, akt: aktLeer }))).toBe("");
    const s = basisSitz();
    const offen = renderToStaticMarkup(h(Stempeluhr, {
      sitz: s, akt: aktLeer, vorgang: { datum: "2026-12-10", st: { start: "06:00" }, vortag: false, veraltet: false, nachtEnde: false },
    }));
    expect(offen).toContain('role="status"');
    const fertig = renderToStaticMarkup(h(Stempeluhr, {
      sitz: s, akt: aktLeer, vorgang: { datum: "2026-12-10", st: { start: "06:00", ende: "14:00" }, vortag: false, veraltet: false, nachtEnde: false },
    }));
    expect(fertig).toContain('role="status"');
  });

  it("stempelHinweisText verträgt null und undefined", () => {
    expect(stempelHinweisText(null)).toBe("");
    expect(stempelHinweisText(undefined)).toBe("");
  });
});

describe("4. Anträge: Null-Sicherheit, Bereichszähler, Tastaturschutz", () => {
  it("Antraege und AntraegeGeteilt stürzen bei fehlenden Listen oder Daten nicht ab", () => {
    const s = basisSitz();
    const leerM = { ...s.mandant, anfragen: null, personen: null, einheiten: null, dienstarten: null };
    expect(renderToStaticMarkup(h(Antraege, { sitz: { ...s, mandant: leerM }, akt: aktLeer }))).toContain("Nichts zu entscheiden");
    expect(renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { ...s, mandant: leerM }, akt: aktLeer }))).toContain("Keine Anträge");
  });

  it("offeneZahl zählt in AntraegeGeteilt nur im eigenen Entscheidungsbereich", () => {
    const s = basisSitz();
    const e0 = s.mandant.einheiten[0].id;
    const e1 = s.mandant.einheiten[1].id;
    const p0 = s.mandant.personen.find((p) => p.rolle === "mitarbeiter");
    const p1 = s.mandant.personen.find((p) => p.rolle === "mitarbeiter" && p.id !== p0.id);
    const m = {
      ...s.mandant,
      personen: [
        { ...p0, bereich: e0, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e0 }] },
        { ...p1, bereich: e1, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }] },
      ],
      anfragen: [
        { id: "a1", typ: "abwesenheit", art: "urlaub", personId: p0.id, von: "2026-12-10", bis: "2026-12-11", status: "offen", erstellt: "2026-12-01" },
        { id: "a2", typ: "abwesenheit", art: "urlaub", personId: p1.id, von: "2026-12-10", bis: "2026-12-11", status: "offen", erstellt: "2026-12-01" },
      ],
    };
    const sub = { id: "sub1", rolle: "subplaner", bereich: e0 };
    const html = renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { rolle: "kunde", mandant: m, person: sub }, akt: aktLeer }));
    expect(html).toContain("Offen · 1");
    expect(html).not.toContain("Offen · 2");
  });

  it("Taste G genehmigt keinen Tausch ohne Zustimmung/Partner; Leertaste wählt keine Einsatzanfrage", async () => {
    const hoerer = [];
    const gewaehltCalls = [];
    vi.stubGlobal("window", {
      addEventListener: (typ, fn) => { if (typ === "keydown") hoerer.push(fn); },
      removeEventListener: () => {},
    });
    vi.stubGlobal("document", { querySelector: () => null });
    vi.doMock("react", async (orig) => {
      const R = await orig();
      let i = 0;
      return {
        ...R,
        useState: (v) => {
          const idx = i++ % 6;
          const val = typeof v === "function" ? v() : v;
          return [val, idx === 1 ? (fn) => gewaehltCalls.push(typeof fn === "function" ? fn([]) : fn) : () => {}];
        },
        useEffect: (fn) => fn(),
        useMemo: (fn) => fn(),
        useRef: (v) => ({ current: v }),
      };
    });
    const { AntraegeGeteilt: AG } = await import("../src/ansichten/antraegegeteilt.jsx");
    const s = basisSitz();
    const p0 = s.mandant.personen.find((p) => p.rolle === "mitarbeiter");
    const entscheideAntrag = vi.fn();
    const mTausch = {
      ...s.mandant,
      anfragen: [{ id: "t1", typ: "tausch", personId: p0.id, partnerId: "p-anderer", partnerAntwort: "offen", von: "2026-12-10", bis: "2026-12-10", status: "offen" }],
    };
    AG({ sitz: { ...s, mandant: mTausch }, akt: { entscheideAntrag } });
    hoerer.at(-1)({ key: "g", target: { tagName: "DIV" }, preventDefault() {} });
    expect(entscheideAntrag).not.toHaveBeenCalled();

    hoerer.length = 0;
    const mEinsatz = {
      ...s.mandant,
      anfragen: [{ id: "e1", typ: "einsatz", personId: p0.id, dienstId: s.mandant.dienstarten[0].id, von: "2026-12-10", bis: "2026-12-10", status: "offen" }],
    };
    AG({ sitz: { ...s, mandant: mEinsatz }, akt: { entscheideAntrag } });
    gewaehltCalls.length = 0;
    hoerer.at(-1)({ key: " ", target: { tagName: "DIV" }, preventDefault() {} });
    expect(gewaehltCalls).toHaveLength(0);
  });
});

describe("5. Einladungen: 401-Sitzungsende, 503/409-Texte, ARIA, Null-Sicherheit", () => {
  it("einladungenListe, zugangsliste und einladungAusstellen melden 503/409 vollständig und Netzfehler auf Deutsch", async () => {
    const s503 = { fehler: "Datenraum unlesbar.", text: "Bitte den Betreiber verständigen.", code: "RAUM_UNLESBAR" };
    vi.stubGlobal("fetch", async () => antwort(503, s503));
    for (const fn of [SP.einladungenListe, SP.zugangsliste, () => SP.einladungAusstellen("p1")]) {
      await expect(fn()).rejects.toThrow("Datenraum unlesbar. Bitte den Betreiber verständigen.");
    }
    const s409 = { fehler: "Stand veraltet.", text: "Bitte neu laden." };
    vi.stubGlobal("fetch", async () => antwort(409, s409));
    for (const fn of [SP.einladungenListe, SP.zugangsliste, () => SP.einladungAusstellen("p1")]) {
      await expect(fn()).rejects.toThrow("Stand veraltet. Bitte neu laden.");
    }
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(SP.einladungenListe()).rejects.toThrow(/Keine Verbindung zum Server/);
    await expect(SP.zugangsliste()).rejects.toThrow(/Keine Verbindung zum Server/);
  });

  it("401 auf einladungenListe/zugangsliste/einladungAusstellen löst sitzungEndet aus", async () => {
    const speicher = () => { const d = new Map(); return { getItem: (k) => d.get(k) ?? null, setItem: (k, v) => d.set(k, v), removeItem: (k) => d.delete(k) }; };
    vi.stubGlobal("localStorage", speicher());
    vi.stubGlobal("sessionStorage", speicher());
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, location: { reload() {} } });
    vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {}, visibilityState: "visible" });
    vi.stubGlobal("fetch", async () => antwort(200, { token: "t-test-401", name: "L", rolle: "leitung" }));
    const spMod = await import("../src/speicher.js");
    await spMod.anmelden("code-test", false);
    const gemeldet = vi.fn();
    spMod.beiSitzungsende(gemeldet);
    vi.stubGlobal("fetch", async () => antwort(401, { fehler: "Nicht angemeldet." }));
    await expect(spMod.einladungenListe()).rejects.toThrow();
    expect(gemeldet).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", async () => antwort(200, { token: "t-test-402", name: "L", rolle: "leitung" }));
    await spMod.anmelden("code-test-2", false);
    vi.stubGlobal("fetch", async () => antwort(401, { fehler: "Nicht angemeldet." }));
    await expect(spMod.einladungAusstellen("p1")).rejects.toThrow();
    expect(gemeldet).toHaveBeenCalledTimes(2);
    vi.stubGlobal("fetch", async () => antwort(200, { token: "t-test-403", name: "L", rolle: "leitung" }));
    await spMod.anmelden("code-test-3", false);
    vi.stubGlobal("fetch", async () => antwort(401, { fehler: "Nicht angemeldet." }));
    await expect(spMod.zugangsliste()).rejects.toThrow();
    expect(gemeldet).toHaveBeenCalledTimes(3);
  });

  it("EinladungEinstieg/EinladungAnnehmen setzen type=button; OffeneKlaerungen & Stapel vertragen fehlende Felder", () => {
    expect(renderToStaticMarkup(h(EinladungEinstieg, { api: {} }))).toContain('<button type="button" aria-expanded="false"');
    expect(renderToStaticMarkup(h(EinladungAnnehmen, { api: {} }))).toContain('<button type="button" disabled=""');
    expect(renderToStaticMarkup(h(OffeneKlaerungen, { klaerungen: [{ stand: "offen", grund: "fehlt", person: null }] }))).toContain("Unbekannt: fehlt");
    expect(renderToStaticMarkup(h(StapelAnzeige, { stapel: { status: "laeuft", gesamt: 2, bearbeitet: 1 } }))).toContain("0 gesendet");
    const auswahl = renderToStaticMarkup(h(StapelAuswahl, { vorschau: {}, gewaehlt: new Set(), ersetzen: false, frage: "passwort" }));
    expect(auswahl).toContain("Zur Bestätigung bitte Passwort eingeben.");
  });
});

describe("6. Import: 503/409-Texte, Ablauf-Wiederherstellung, ARIA, Null-Sicherheit", () => {
  it("erzeugeImportSchnittstelle behält fehler+text bei 503 (z. B. BESTAND_UNLESBAR, WIEDERHOLSCHUTZ_UNLESBAR) und 409", async () => {
    const s503 = { code: "WIEDERHOLSCHUTZ_UNLESBAR", fehler: "Schutz unlesbar.", text: "Es wurde nichts übernommen." };
    const sn = erzeugeImportSchnittstelle({ fetchFn: async () => antwort(503, s503) });
    expect(await sn.vorschau({ vorgang: "v1" })).toMatchObject({ ok: false, status: 503, code: "WIEDERHOLSCHUTZ_UNLESBAR", fehler: "Schutz unlesbar. Es wurde nichts übernommen." });
    expect(fehlerText(await sn.vorschau({ vorgang: "v1" }))).toBe("Schutz unlesbar. Es wurde nichts übernommen.");
    const sn409 = erzeugeImportSchnittstelle({ fetchFn: async () => antwort(409, { code: "VORSCHAU_VERALTET", fehler: "Veraltet.", text: "Neu prüfen." }) });
    expect(await sn409.vorschau({ vorgang: "v1" })).toMatchObject({ ok: false, status: 409, fehler: "Veraltet. Neu prüfen." });
    expect(fehlerText({ status: 401, code: "ANDERS" })).toMatch(/Sitzung ist abgelaufen/);
  });

  it("erzeugeAblauf und erzeugeSchichtAblauf kehren bei NICHT_GEFUNDEN auf „wahl“ zurück", async () => {
    const weg = async () => ({ ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Abgelaufen." });
    const a = erzeugeAblauf({
      upload: async () => ({ ok: true, daten: { vorgang: "v1", blaetter: [] } }),
      analyse: async () => ({ ok: true, daten: { datensaetze: [] } }),
      vorschau: weg,
      uebernahme: weg,
    });
    await a.hochladen({ name: "test.csv" });
    expect(a.zustand().schritt).toBe("pruefen");
    await a.vorschauErstellen();
    expect(a.zustand()).toMatchObject({ schritt: "wahl", vorgang: null, fehlercode: "NICHT_GEFUNDEN" });

    const sa = erzeugeSchichtAblauf({
      upload: async () => ({ ok: true, daten: { vorgang: "v2" } }),
      analyse: async () => ({ ok: true, daten: { zyklen: [], zyklenGesamt: 0 } }),
      schichtVorschau: async () => ({ ok: true, daten: { bereit: true, bestaetigung: "b", vorschau: { pruefung: { modelle: [], zuordnungen: [] } } } }),
      uebernahme: async () => ({ ok: false, status: 409, code: "VORSCHAU_FEHLT", fehler: "Vorschau fehlt." }),
    });
    await sa.hochladen({ name: "s.csv" });
    await sa.pruefen();
    sa.bestaetigtSetzen(true);
    await sa.uebernehmen();
    expect(sa.zustand()).toMatchObject({ schritt: "zeitraum", vorschau: null, bestaetigt: false });
  });

  it("SP.planhistorie behält 503-Hinweis und meldet Verbindungsabbruch auf Deutsch", async () => {
    vi.stubGlobal("fetch", async () => antwort(503, { fehler: "Archiv gesperrt.", text: "Bitte später erneut versuchen." }));
    await expect(SP.planhistorie()).rejects.toThrow("Archiv gesperrt. Bitte später erneut versuchen.");
    vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
    await expect(SP.planhistorie()).rejects.toThrow(/Keine Verbindung zum Server/);
  });

  it("Import-Textfeld ist beschriftet; ImportSchichtAnsicht & PlanhistorieListe sind null-sicher", () => {
    const html = renderToStaticMarkup(h(Import, { sitz: basisSitz(), akt: aktLeer, onClose() {} }));
    expect(html).toContain('aria-label="Tabelleninhalt für den Personalimport"');
    const schichtHtml = renderToStaticMarkup(h(ImportSchichtAnsicht, {
      z: { schritt: "vorschau", vorschau: { vorschau: { pruefung: {} } } }, a: {}, onClose() {},
    }));
    expect(schichtHtml).toContain("Schichtmodelle");
    expect(renderToStaticMarkup(h(PlanhistorieListe, { eintraege: null, personen: null }))).toContain("Noch keine historischen Pläne gespeichert.");
  });

  it("Import-Spaltenauswahl trägt aria-label je Feld und meldet fehlende Datenzeilen", async () => {
    const gesetzte = [];
    const nurKopf = "Nachname;Vorname";
    vi.doMock("react", async (orig) => {
      const R = await orig();
      let i = 0;
      const werte = [nurKopf, null, null, false, false, false];
      return {
        ...R,
        useState: (v) => { const idx = i++ % 6; return [werte[idx], (x) => gesetzte.push([idx, x])]; },
        useMemo: (fn) => fn(),
      };
    });
    const { Import: Imp } = await import("../src/ansichten/import.jsx");
    const baum = Imp({ sitz: basisSitz(), akt: aktLeer, onClose() {} });
    const pruefenBtn = findeAlle(baum, (k) => k.props && k.props.children === "Prüfen")[0];
    pruefenBtn.props.onClick();
    expect(gesetzte).toContainEqual([1, "Bitte mindestens eine Datenzeile unterhalb der Überschrift einfügen."]);

    vi.resetModules();
    vi.doUnmock("react");
    const pruefFake = { kopf: ["Nachname", "Vorname"], zu: { nachname: 0, vorname: 1 }, herkunft: { nachname: "genau", vorname: "genau" },
      gut: 0, fehlerhaft: 0, doppelt: 0, neueEinheiten: [], neueQuals: [], zeilen: [], daten: [] };
    vi.doMock("react", async (orig) => {
      const R = await orig();
      let i = 0;
      const werte = ["", null, pruefFake, false, false, false];
      return {
        ...R,
        useState: (v) => { const idx = i++ % 6; return [werte[idx], () => {}]; },
        useMemo: (fn) => fn(),
      };
    });
    const { Import: Imp2 } = await import("../src/ansichten/import.jsx");
    const baum2 = Imp2({ sitz: basisSitz(), akt: aktLeer, onClose() {} });
    const selects = findeAlle(baum2, (k) => k.props && typeof k.props["aria-label"] === "string" && k.props["aria-label"].startsWith("Spalte für "));
    expect(selects.length).toBe(11);
  });

  it("EinladungAnnehmen verknüpft Fehler über aria-invalid und aria-describedby", async () => {
    vi.doMock("react", async (orig) => {
      const R = await orig();
      let i = 0;
      const werte = ["abc", false, "Serverfehler 503", null];
      return {
        ...R,
        useState: (v) => { const idx = i++ % 4; return [werte[idx], () => {}]; },
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
        useMemo: (fn) => fn(),
      };
    });
    const { EinladungAnnehmen: EA } = await import("../src/ansichten/einladungen.jsx");
    const baum = EA({ api: {} });
    const inp = findeAlle(baum, (k) => k.type === "input" && k.props && k.props.id === "einladung")[0];
    expect(inp.props["aria-invalid"]).toBe(true);
    expect(inp.props["aria-describedby"]).toBe("einladung-fehler");
    const err = findeAlle(baum, (k) => k.props && k.props.id === "einladung-fehler")[0];
    expect(err.props.role).toBe("alert");
  });
});
