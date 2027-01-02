import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

const HEUTE = "2026-11-04";
const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const aktStub = new Proxy({}, { get: () => () => undefined });

const sbHook = vi.hoisted(() => ({ aktiv: false, werte: [], idx: 0 }));
vi.mock("react", async (orig) => {
  const real = await orig();
  return {
    ...real,
    useState: (init) => {
      if (!sbHook.aktiv) return real.useState(init);
      const i = sbHook.idx++;
      if (!(i in sbHook.werte)) sbHook.werte[i] = typeof init === "function" ? init() : init;
      return [sbHook.werte[i], (v) => { sbHook.werte[i] = typeof v === "function" ? v(sbHook.werte[i]) : v; }];
    },
    useMemo: (fn, deps) => (sbHook.aktiv ? fn() : real.useMemo(fn, deps)),
  };
});

let F, SE, KV, SU, ZA, SB, APlan, AAss;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  SE = await import("../src/ansichten/sondereinsaetze.jsx");
  KV = await import("../src/ansichten/kapazitaetsvorschau.jsx");
  SU = await import("../src/ansichten/schichtuebergabe.jsx");
  ZA = await import("../src/ansichten/zeitachse.jsx");
  SB = await import("../src/ansichten/schnellbesetzung.jsx");
  APlan = await import("../src/app/aktionen/planung.js");
  AAss = await import("../src/app/aktionen/assistenz.js");
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle, extra = {}) => ({
  rolle: "kunde",
  mandant: m,
  person: { ...(m.personen.find((p) => p.rolle === rolle) || m.personen[0]), rolle, bereich: "ALLE", ...extra },
});

describe("B10 W-AUD-03 Fixes", () => {
  it("15.03 sondereinsaetze: controlled form, server ack, and zuteilen action wired", async () => {
    const m0 = lindenhof();
    const p1 = m0.personen[0];
    const st = {
      m: { ...m0, sondereinsaetze: [] },
      meldungen: [],
    };
    const ref = { current: { mandanten: [st.m], session: { mandantId: st.m.id } } };
    const k = {
      mUpd: (fn) => { st.m = fn(st.m); ref.current.mandanten = [st.m]; },
      melde: (t) => st.meldungen.push(t),
      ref,
      sitz: { mandant: st.m },
      upd: () => {},
      wer: () => "Test",
    };
    const akt = APlan.aktionenPlanung(k);

    const leerErg = await akt.sondereinsatzAnlegen({ bezeichnung: "   ", datum: "2026-11-10", start: "18:00", ende: "22:00" });
    expect(leerErg.ok).toBe(false);
    expect(st.m.sondereinsaetze).toHaveLength(0);

    const okErg = await akt.sondereinsatzAnlegen({ bezeichnung: " Stadtfest ", datum: "2026-11-10", start: "18:00", ende: "22:00" });
    expect(okErg.ok).toBe(true);
    expect(okErg.id).toBeTruthy();
    expect(st.m.sondereinsaetze[0].bezeichnung).toBe("Stadtfest");
    expect(st.m.sondereinsaetze[0].zugeteilt).toEqual([]);

    const fremdErg = await akt.sondereinsatzZuteilen(okErg.id, "nicht-vorhanden");
    expect(fremdErg.ok).toBe(false);
    expect(st.m.sondereinsaetze[0].zugeteilt).toEqual([]);

    const zuErg = await akt.sondereinsatzZuteilen(okErg.id, p1.id);
    expect(zuErg.ok).toBe(true);
    expect(st.m.sondereinsaetze[0].zugeteilt).toEqual([p1.id]);

    const abErg = await akt.sondereinsatzZuteilen(okErg.id, p1.id);
    expect(abErg.ok).toBe(true);
    expect(st.m.sondereinsaetze[0].zugeteilt).toEqual([]);

    const seHtmlLeitung = renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz: sitzVon(st.m, "leitung"), akt: aktStub }));
    expect(seHtmlLeitung).toContain('aria-label="Personen für „Stadtfest“ am 10.11.2026 zuteilen"');

    const seHtmlSub = renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz: sitzVon(st.m, "subplaner"), akt: aktStub }));
    expect(seHtmlSub).not.toContain("zuteilen\"");

    const q = lies("src/ansichten/sondereinsaetze.jsx");
    expect(q).not.toContain("document.getElementById");
    expect(q).toContain("await akt.sondereinsatzAnlegen(");
    expect(q).toContain("await akt.sondereinsatzZuteilen(");
  });

  it("14.02 kapazitaetsvorschau: renders healthy state and 4/8/12/26/52 horizon selector", () => {
    const gesundMandant = {
      personen: [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2020-01-01", status: "aktiv", einheitId: "e1", wochenstunden: 40, qualifikationen: [] }],
      einheiten: [{ id: "e1", name: "E1", versatz: 0 }],
      dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
      qualifikationen: [],
      zyklus: { tage: ["F", "F", "F", "F", "F", "F", "F"] },
      anker: "2026-01-05",
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      einstellungen: {},
    };
    const html = renderToStaticMarkup(h(KV.Kapazitaetsvorschau, { sitz: { mandant: gesundMandant } }));
    expect(html).toContain("Kapazität der nächsten acht Wochen");
    expect(html).toContain("Keine Engpässe in den nächsten acht Wochen");
    expect(html).toContain("keine offenen Anträge");
    for (const label of ["4 Wo.", "8 Wo.", "12 Wo.", "26 Wo.", "52 Wo."]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('aria-label="Vorschauhorizont"');
  });

  it("15.02 schichtuebergabe: darfSchreiben respects unit & pool, effect depends on einheitId", () => {
    const m0 = lindenhof();
    const normalE = m0.einheiten.find((e) => !e.pool);
    const m = {
      ...m0,
      einheiten: m0.einheiten.map((e, i) => (i === 0 ? { ...e, pool: true } : e)),
      uebergaben: [],
    };
    const poolE = m.einheiten[0];
    const okE = m.einheiten.find((e) => !e.pool) || normalE;

    const poolHtml = renderToStaticMarkup(h(SU.Schichtuebergabe, {
      sitz: sitzVon(m, "subplaner", { bereich: poolE.id }),
      akt: aktStub,
    }));
    expect(poolHtml).not.toContain("Übergabe abschließen");
    expect(poolHtml).toContain("Ohne eigenen Bereich (oder im Pool) ist keine Übergabe möglich.");

    const okHtml = renderToStaticMarkup(h(SU.Schichtuebergabe, {
      sitz: sitzVon(m, "subplaner", { bereich: okE.id }),
      akt: aktStub,
    }));
    expect(okHtml).toContain("Übergabe abschließen");

    const ohneHtml = renderToStaticMarkup(h(SU.Schichtuebergabe, {
      sitz: sitzVon(m, "subplaner", { bereich: null, zugehoerigkeit: [] }),
      akt: aktStub,
    }));
    expect(ohneHtml).not.toContain("Übergabe abschließen");

    const q = lies("src/ansichten/schichtuebergabe.jsx");
    expect(q).toContain("[datum, dienstId, einheitId, vorhanden]");
    expect(q).toContain("!istPoolEinheit && darfEinheit(sitz, zielEinheitId)");
  });

  it("13.01 monatsplan: Zurücksetzen clears filterQual and filterTeam", () => {
    const q = lies("src/ansichten/monatsplan.jsx");
    expect(q).toContain("setSuche(\"\"); setFilterDienst(\"\"); setNurKnapp(false); setFilterQual(\"\"); setFilterTeam(\"\");");
  });

  it("15.01 zeitachse: Schalter has accessible label and overnight bar is interactive", () => {
    const m = lindenhof();
    const html = renderToStaticMarkup(h(ZA.Zeitachse, { sitz: sitzVon(m, "leitung"), oeffneTag() {}, akt: aktStub }));
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="nur knappe Tage"');
    const q = lies("src/ansichten/zeitachse.jsx");
    expect(q).toContain("klickbar(() => oeffneTag(datum)");
    expect(q).toContain("(über Mitternacht)");
  });

  it("17.01 schnellbesetzung: treats window.open null return (noopener) neutrally, confirms only on explicit action", () => {
    const m = lindenhof();
    const dienstId = m.dienstarten[0].id;
    const datum = "2026-11-05";
    const anfrageVermerken = vi.fn();
    const openSpy = vi.fn(() => null);
    vi.stubGlobal("window", { open: openSpy });

    const sammleText = (node) => {
      if (node == null || typeof node === "boolean") return "";
      if (typeof node === "string" || typeof node === "number") return String(node);
      if (Array.isArray(node)) return node.map(sammleText).join(" ");
      return sammleText(node.props?.children);
    };
    const findeElement = (node, pred) => {
      if (!node || typeof node !== "object") return null;
      if (Array.isArray(node)) {
        for (const c of node) { const r = findeElement(c, pred); if (r) return r; }
        return null;
      }
      if (pred(node)) return node;
      return findeElement(node.props?.children, pred);
    };
    const render = () => {
      sbHook.idx = 0;
      sbHook.aktiv = true;
      try {
        return SB.Schnellbesetzung({
          sitz: sitzVon(m, "leitung"),
          datum,
          dienstId,
          akt: { ...aktStub, anfrageVermerken },
          onClose: () => {},
        });
      } finally {
        sbHook.aktiv = false;
      }
    };

    try {
      sbHook.werte = [];
      const baum1 = render();
      const waBtn = findeElement(baum1, (el) => typeof el.props?.onClick === "function" && sammleText(el.props.children).includes("Über WhatsApp"));
      expect(waBtn).toBeTruthy();
      waBtn.props.onClick();

      expect(openSpy).toHaveBeenCalledTimes(1);
      expect(openSpy.mock.calls[0][1]).toBe("_blank");
      expect(openSpy.mock.calls[0][2]).toBe("noopener,noreferrer");
      expect(anfrageVermerken).not.toHaveBeenCalled();

      const baum2 = render();
      const status = findeElement(baum2, (el) => el.props?.role === "status");
      expect(status).toBeTruthy();
      const statusText = sammleText(status);
      expect(statusText).not.toMatch(/Pop-up-Blocker/i);
      expect(statusText).toContain("Anfrage im gewählten Dienst geöffnet");
      const direktLink = findeElement(status, (el) => el.type === "a");
      expect(direktLink?.props?.rel).toBe("noopener noreferrer");

      const vermerkenBtn = findeElement(status, (el) => typeof el.props?.onClick === "function" && sammleText(el.props.children).includes("Als versandt vermerken"));
      expect(vermerkenBtn).toBeTruthy();
      vermerkenBtn.props.onClick();
      expect(anfrageVermerken).toHaveBeenCalledTimes(1);
      expect(anfrageVermerken).toHaveBeenCalledWith(datum, dienstId, "whatsapp");

      // Echter window.open-Fehler zeigt den Fehlerhinweis und das Kopierfeld ohne Auto-Vermerk
      sbHook.werte = [];
      anfrageVermerken.mockClear();
      vi.stubGlobal("window", { open: () => { throw new Error("blocked"); } });
      const baumErr1 = render();
      const smsBtn = findeElement(baumErr1, (el) => typeof el.props?.onClick === "function" && sammleText(el.props.children).includes("Als SMS"));
      smsBtn.props.onClick();
      expect(anfrageVermerken).not.toHaveBeenCalled();
      const baumErr2 = render();
      expect(sammleText(findeElement(baumErr2, (el) => el.props?.role === "status"))).toContain("Konnte den externen Dienst nicht automatisch öffnen");
      expect(findeElement(baumErr2, (el) => el.type === "textarea")).toBeTruthy();
    } finally {
      vi.unstubAllGlobals();
      sbHook.aktiv = false;
      sbHook.werte = [];
    }
  });

  it("17.03 lenkzeiten: debounces keystroke setzeFahrzeit and flushes on blur/unmount", () => {
    const q = lies("src/ansichten/lenkzeiten.jsx");
    expect(q).toContain("setTimeout(() => flusheKey(key), 500)");
    expect(q).toContain('onBlur={() => blurFeld(d, "kennzeichen")}');
    expect(q).toContain('onBlur={() => blurFeld(d, "lenkzeit")}');
    expect(q).toContain('onBlur={() => blurFeld(d, "unterbrechungen")}');
    expect(q).toContain('onBlur={() => blurFeld(d, "ruhezeitDavor")}');
    expect(q).not.toContain("akt.setzeFahrzeit(person.id, d, feld, wert)");
  });

  it("19.01 assistent: clamps max, wraps planeMonat in try/catch, awaits uebernehmeVorschlag ack", async () => {
    const q = lies("src/ansichten/assistent.jsx");
    expect(q).toContain("planeMonat(m, ym, { maxProPerson: max, abTag: heute() })");
    expect(q).toMatch(/try \{[\s\S]*berechneVorschlag\(m, ym, begrenzt\)[\s\S]*\} catch \(err\)/);
    expect(q).toContain("const r = await akt.uebernehmeVorschlag(ergebnis);");
    expect(q).toContain("Math.min(MAX_MAX, Math.max(MAX_MIN, Math.round(n)))");

    const m0 = lindenhof();
    const st = { m: { ...m0, abweichungen: { ...(m0.abweichungen || {}) } }, meldungen: [] };
    const ref = { current: { mandanten: [st.m], session: { mandantId: st.m.id } } };
    const akt = AAss.aktionenAssistenz({
      mUpd: (fn) => { st.m = fn(st.m); ref.current.mandanten = [st.m]; },
      melde: (t) => st.meldungen.push(t),
      ref,
      sitz: { mandant: st.m },
    });
    const key = `${m0.personen[0].id}|2026-11-10`;
    const res = await akt.uebernehmeVorschlag({ ym: "2026-11", abweichungen: { ...st.m.abweichungen, [key]: m0.dienstarten[0].id } });
    expect(res).toEqual({ ok: true });
    expect(st.m.abweichungen[key]).toBe(m0.dienstarten[0].id);
  });

  it("13.04 meineschichten: filters swap partners by imSchichtdienst at tausch.datum and sends dienstId", () => {
    const q = lies("src/ansichten/meineschichten.jsx");
    expect(q).toContain("p.imSchichtdienst !== false && imDienst(p, tausch.datum || heute())");
    expect(q).toContain("const meinDienstId = personTag(m, ich, tausch.datum).dienstId || \"\";");
    expect(q).toContain("...(meinDienstId ? { dienstId: meinDienstId } : {}),");
    expect(q).not.toContain("imDienst(p, heute())");
  });

  it("15.01–15.03 Edge-Cases: folgeDienst ohne start, Nachtdienst-Übertrag, Sondereinsatz-Validierung und Übergabe-Guards", async () => {
    const { folgeDienst, tagMitVortag, wochenBand } = await import("../src/komponenten/uebersichten-daten.js");
    const { sondereinsatzStunden } = await import("../src/lib/belastung.js");
    const { aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js");

    // 15.02: folgeDienst crasht nicht bei Dienstart ohne start
    expect(() => folgeDienst({
      dienstarten: [{ id: "o", name: "Ohne Zeit" }, { id: "f", name: "Früh", start: "06:00" }, { id: "s", name: "Spät", start: "14:00" }],
    }, "f")).not.toThrow();
    expect(folgeDienst({
      dienstarten: [{ id: "o", name: "Ohne Zeit" }, { id: "f", name: "Früh", start: "06:00" }, { id: "s", name: "Spät", start: "14:00" }],
    }, "f")?.id).toBe("s");

    // 15.02: Schichtübergabe schließt Rufdienste bei der Vorauswahl aus
    expect(lies("src/ansichten/schichtuebergabe.jsx")).toContain("!d.posten && d.form !== \"ruf\"");

    // 15.02: uebergabeSpeichern / uebergabeErgaenzen crashen nicht bei fehlender Dienstart, leerer Lage oder person=null
    const m0 = lindenhof();
    const st = { m: { ...m0, uebergaben: [] }, meldungen: [] };
    const aktSt = aktionenStammdaten({
      mUpd: (fn) => { st.m = fn(st.m); },
      melde: (t) => st.meldungen.push(t),
      sitz: { rolle: "kunde", mandant: st.m, person: null },
      setAusgabe: () => {},
    });
    expect(() => aktSt.uebergabeSpeichern("2026-11-04", "gibts-nicht", { lage: "Test" })).not.toThrow();
    expect(() => aktSt.uebergabeSpeichern("2026-11-04", m0.dienstarten[0].id, { lage: "   " })).not.toThrow();
    expect(() => aktSt.uebergabeErgaenzen("2026-11-04", m0.dienstarten[0].id, "   ")).not.toThrow();
    expect(st.m.uebergaben).toHaveLength(0);

    // 15.01: Nachtdienst-Übertrag über Mitternacht (auch Sonntagnacht -> Montag)
    const nacht = { da: { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }, von: 1320, bis: 1800, ueberNacht: true, status: "ok", anzahl: 2, soll: 2, personen: [] };
    const tagFort = tagMitVortag([], [nacht]);
    expect(tagFort).toHaveLength(1);
    expect(tagFort[0]).toMatchObject({ von: 0, bis: 360, fortsetzung: true });
    const wocheFort = wochenBand([{ d: "2026-11-09", b: [] }], [nacht]);
    expect(wocheFort[0].teile).toHaveLength(1);
    expect(wocheFort[0].teile[0]).toMatchObject({ von: 0, bis: 360, fortsetzung: true });

    // 15.03: sondereinsatzAnlegen weist unmögliches Datum / ungültige Uhrzeit ab; sondereinsatzStunden liefert nie NaN/negativ
    const seSt = { m: { ...m0, sondereinsaetze: [] }, meldungen: [] };
    const seRef = { current: { mandanten: [seSt.m], session: { mandantId: seSt.m.id } } };
    const aktSe = APlan.aktionenPlanung({
      mUpd: (fn) => { seSt.m = fn(seSt.m); seRef.current.mandanten = [seSt.m]; },
      melde: (t) => seSt.meldungen.push(t),
      ref: seRef,
      sitz: { mandant: seSt.m },
      upd: () => {},
      wer: () => "Test",
    });
    expect((await aktSe.sondereinsatzAnlegen({ bezeichnung: "Test", datum: "2026-02-30", start: "18:00", ende: "22:00" })).ok).toBe(false);
    expect((await aktSe.sondereinsatzAnlegen({ bezeichnung: "Test", datum: "2026-11-10", start: "25:00", ende: "22:00" })).ok).toBe(false);
    expect(sondereinsatzStunden({ sondereinsaetze: [{ id: "se1", start: "xx:yy", ende: "22:00", pause: 0, zugeteilt: ["p1"] }] }, "se1")).toEqual({ jePerson: 0, personen: 1, gesamt: 0 });
    expect(sondereinsatzStunden({ sondereinsaetze: [{ id: "se2", start: "18:00", ende: "19:00", pause: 120, zugeteilt: ["p1"] }] }, "se2")).toEqual({ jePerson: 0, personen: 1, gesamt: 0 });
    expect(sondereinsatzStunden({ sondereinsaetze: [{ id: "se3", start: "22:00", ende: "06:00", pause: -10, zugeteilt: ["p1"] }] }, "se3")).toEqual({ jePerson: 8, personen: 1, gesamt: 8 });
  });
});
