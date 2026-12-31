/* ==========================================================================
   WAVE 25Z — PROD-39 #16: 2026→2027 Tarif-Rollover-UI in tarifwerk.jsx

   Prüft ohne Netz und ohne Browser/jsdom:
     1. Anzeige aller 5 regionalen Entwürfe (TARIFVORLAGEN_REGIONAL_ENTWUERFE)
        mit ehrlicher Kennzeichnung (vorläufig / Entwurf / Grundgerüst / wert: null).
     2. REGELREGISTER_WIRKSAM bleibt false; keine Mutation eingefrorener Vorlagen.
     3. Stichtagsbezogene Ablauf-Badges (läuft aus / abgelaufen) für 2026-12-31
        an 2026-12-26, 2026-12-31 und 2027-01-01 via mitTagesdatum().
     4. Nachfolge-Entwurf-Erstellung über tarifvorlageNeueVersion (direkt und
        über den echten Formularweg in Tarifwerk) inkl. Fehlerpfaden und SHA-256-Kette.
     5. SSR- und Komponentenlauf ohne jeden Netzwerkaufruf (fetch gesperrt).
   ========================================================================== */
// zeit-ok: Deterministische Stichtagsprüfung 2026-12-26 / 2026-12-31 / 2027-01-01 über mitTagesdatum().
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  GRUNDGERUEST_LABEL,
  UNBESTIMMT_WERT_LABEL,
  istGrundgeruest,
  pruefeTarifvorlage,
  pruefeTarifvorlagenHistorie,
} from "../server/lib/tarifvorlagen.mjs";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const hookSpeicher = new Map();
let aktiverPfad = "root";
let hookIdx = 0;

function resetHookSpeicher() {
  hookSpeicher.clear();
  aktiverPfad = "root";
  hookIdx = 0;
}

function slot() {
  if (!hookSpeicher.has(aktiverPfad)) hookSpeicher.set(aktiverPfad, []);
  const arr = hookSpeicher.get(aktiverPfad);
  const i = hookIdx++;
  return { arr, i };
}

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useState(init) {
      const { arr, i } = slot();
      if (!(i in arr)) arr[i] = typeof init === "function" ? init() : init;
      const set = (v) => {
        arr[i] = typeof v === "function" ? v(arr[i]) : v;
      };
      return [arr[i], set];
    },
    useRef(init) {
      const { arr, i } = slot();
      if (!(i in arr)) arr[i] = { current: init };
      return arr[i];
    },
    useMemo(fn) {
      return fn();
    },
    useId() {
      const { arr, i } = slot();
      if (!(i in arr)) arr[i] = `id-${aktiverPfad}-${i}`.replace(/[^a-zA-Z0-9_-]/g, "_");
      return arr[i];
    },
    useEffect() {},
  };
});

let Tarifwerk, GeruestVorschau, tarifvorlageAblaufStatus, vorschlagFolgeVersion, nachfolgeEntwurfErstellen;
beforeAll(async () => {
  ({
    Tarifwerk,
    GeruestVorschau,
    tarifvorlageAblaufStatus,
    vorschlagFolgeVersion,
    nachfolgeEntwurfErstellen,
  } = await import("../src/ansichten/tarifwerk.jsx"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function mandantBasis(extra = {}) {
  return {
    id: "m-w25z",
    name: "Testbetrieb W25Z",
    branche: "sicherheit",
    einstellungen: {
      wochenstunden: 40,
      urlaubsanspruch: 24,
      ruhezeit: 11,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      pausen: { ab6h: 30, ab9h: 45 },
      nachtVon: "23:00",
      nachtBis: "06:00",
    },
    zuschlaege: [{ id: "z1", name: "Nacht", art: "nacht", prozent: 25, aktiv: true }],
    bereitschaftStufen: [{ id: "st-1", name: "Stufe I", faktor: 0.25 }],
    monatsabschluss: {},
    ...extra,
  };
}

/** Expandiert Funktionskomponenten rekursiv mit stabilen Hook-Pfaden (ohne jsdom). */
function baumRendern(node, pfad = "root") {
  if (node === null || node === undefined || typeof node === "boolean") return node;
  if (typeof node !== "object") return node;
  if (Array.isArray(node)) {
    return node.map((kind, i) => baumRendern(kind, `${pfad}[${kind?.key ?? i}]`));
  }
  if (typeof node.type === "function") {
    const vorherPfad = aktiverPfad;
    const vorherIdx = hookIdx;
    aktiverPfad = `${pfad}/${node.type.name || "anon"}#${node.key ?? ""}`;
    hookIdx = 0;
    try {
      const ergebnis = node.type(node.props || {});
      return baumRendern(ergebnis, aktiverPfad);
    } finally {
      aktiverPfad = vorherPfad;
      hookIdx = vorherIdx;
    }
  }
  const props = node.props ? { ...node.props } : {};
  if (props.children !== undefined) props.children = baumRendern(props.children, `${pfad}/c`);
  if (props.right !== undefined) props.right = baumRendern(props.right, `${pfad}/r`);
  return { ...node, props };
}

function findeAlle(node, praedikat, aus = []) {
  if (!node || typeof node !== "object") return aus;
  if (Array.isArray(node)) {
    for (const k of node) findeAlle(k, praedikat, aus);
    return aus;
  }
  if (praedikat(node)) aus.push(node);
  if (node.props?.children) findeAlle(node.props.children, praedikat, aus);
  if (node.props?.right) findeAlle(node.props.right, praedikat, aus);
  return aus;
}

function textVon(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textVon).join(" ").replace(/\s+/g, " ").trim();
  if (typeof node === "object" && node.props) {
    return [textVon(node.props.children), textVon(node.props.right)].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  return "";
}

describe("Wave 25Z: Regionale Entwürfe & Ehrlichkeit (PROD-39 #16)", () => {
  it("rendert alle 5 regionalen Entwürfe im SSR ehrlich als vorläufig/Entwurf/Grundgerüst ohne Netz", () => {
    const fetchVerboten = vi.fn(() => { throw new Error("Netzaufruf in tarifwerk.jsx ist nicht erlaubt"); });
    vi.stubGlobal("fetch", fetchVerboten);

    const html = mitTagesdatum("2026-12-26", () => renderToStaticMarkup(h(Tarifwerk, {
      sitz: { mandant: mandantBasis(), person: { id: "p-lt", vorname: "Lea", nachname: "Leitung" } },
      akt: { tarifwerkAnwenden() {} },
    })));

    expect(fetchVerboten).not.toHaveBeenCalled();
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(html).toContain("data-tarifvorlagen-regional-entwuerfe");
    expect(html).toContain("Regionale Tarif-Entwürfe");
    expect(html).toContain("vorläufig");
    expect(html).toContain("Entwurf");
    expect(html).toContain("Grundgerüst");
    expect(html).toContain("wert: null");
    expect(html).not.toContain("<code>wert: null</code>");
    expect(html).not.toContain("tarifvorlageNeueVersion");
    expect(html).toContain(UNBESTIMMT_WERT_LABEL);
    expect(html).toContain(GRUNDGERUEST_LABEL);

    for (const v of TARIFVORLAGEN_REGIONAL_ENTWUERFE) {
      expect(html).toContain(`data-regional-entwurf="${v.id}"`);
      expect(html).toContain(v.version);
      expect(v.pruefstatus).toBe("vorlaeufig");
      expect(v.grundgeruest).toBe(true);
      expect(istGrundgeruest(v, { heute: "2026-12-26" })).toBe(true);
    }

    // Konkrete offene null-Zahlen ehrlich ausgewiesen (keine erfundenen Werte)
    expect(html).toContain(`1 Zuschlagswert ${UNBESTIMMT_WERT_LABEL} (wert: null)`);
    expect(html).toContain(`3 Zuschlagswerte ${UNBESTIMMT_WERT_LABEL} (wert: null)`);
    expect(html).toContain("9 Einstellungs-/Pausenfelder offen (wert: null)");
    expect(html).toContain("Gültig 01.04.2025 bis 31.12.2026");
    expect(html).toContain("Gültig 01.01.2025 bis 31.12.2026");
    expect(html).toContain("Gültig 01.01.2026 bis 31.12.2027");
    expect(html).toContain("Gültig 01.01.2026 bis offen");
    expect(html).toContain("Gültig offen bis offen");
    expect(html).toContain("aria-expanded=\"false\"");
    expect(html).not.toMatch(/NaN|undefined/);
  });

  it("erkennt 2026-12-31 Ablaufstatus exakt relativ zu heute() (läuft aus vs. abgelaufen)", () => {
    const nw = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-nw-2025");
    const by = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-by-2025");
    const bw = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-bw-2026");
    const bb = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-be-bb-2026");
    const avr = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "avr-dd-bundesrahmen-2026");

    // 2026-12-26: 5 Tage vor 2026-12-31 → läuft aus
    expect(tarifvorlageAblaufStatus(nw, "2026-12-26")).toMatchObject({ status: "laeuft_aus", label: "läuft aus", tone: "warn", tageBisAblauf: 5 });
    expect(tarifvorlageAblaufStatus(by, "2026-12-26")).toMatchObject({ status: "laeuft_aus", label: "läuft aus", tone: "warn", tageBisAblauf: 5 });
    expect(tarifvorlageAblaufStatus(bw, "2026-12-26")).toMatchObject({ status: "gueltig", label: null, tageBisAblauf: 370 });
    expect(tarifvorlageAblaufStatus(bb, "2026-12-26")).toMatchObject({ status: "offen", label: null, tageBisAblauf: null });
    expect(tarifvorlageAblaufStatus(avr, "2026-12-26")).toMatchObject({ status: "offen", label: null, tageBisAblauf: null });

    // 2026-12-31: letzter Gültigkeitstag → läuft aus (0 Tage)
    expect(tarifvorlageAblaufStatus(nw, "2026-12-31")).toMatchObject({ status: "laeuft_aus", label: "läuft aus", tageBisAblauf: 0 });

    // 2027-01-01: NRW und Bayern abgelaufen, BW weiterhin gültig
    expect(tarifvorlageAblaufStatus(nw, "2027-01-01")).toMatchObject({ status: "abgelaufen", label: "abgelaufen", tone: "danger", tageBisAblauf: -1 });
    expect(tarifvorlageAblaufStatus(by, "2027-01-01")).toMatchObject({ status: "abgelaufen", label: "abgelaufen", tone: "danger", tageBisAblauf: -1 });
    expect(tarifvorlageAblaufStatus(bw, "2027-01-01")).toMatchObject({ status: "gueltig", label: null, tageBisAblauf: 364 });

    // Fail-closed bei ungültigem Stichtag
    expect(tarifvorlageAblaufStatus(nw, "2026-02-31").status).toBe("unbekannt");

    // Fail-closed bei fehlender/nicht-objektartiger Vorlage
    for (const ungueltigeVorlage of [null, undefined, "ungueltig", 123, []]) {
      expect(tarifvorlageAblaufStatus(ungueltigeVorlage, "2026-12-26")).toEqual({
        status: "unbekannt",
        label: null,
        tone: undefined,
        tageBisAblauf: null,
        gueltigBis: null,
      });
    }

    // Offen ausschließlich bei null/undefined
    expect(tarifvorlageAblaufStatus({ gueltigBis: null }, "2026-12-26").status).toBe("offen");
    expect(tarifvorlageAblaufStatus({ gueltigBis: undefined }, "2026-12-26").status).toBe("offen");

    // Fail-closed bei ungültigem nicht-null gueltigBis
    for (const ungueltigesBis of ["2026-02-30", "2026-02-29", "", "invalid", 123, "2026-12-31T00:00:00Z"]) {
      expect(tarifvorlageAblaufStatus({ gueltigBis: ungueltigesBis }, "2026-12-26")).toEqual({
        status: "unbekannt",
        label: null,
        tone: undefined,
        tageBisAblauf: null,
        gueltigBis: null,
      });
    }

    // Gültiger Schalttag 2024-02-29
    expect(tarifvorlageAblaufStatus({ gueltigBis: "2024-02-29" }, "2024-02-29")).toMatchObject({
      status: "laeuft_aus",
      label: "läuft aus",
      tageBisAblauf: 0,
      gueltigBis: "2024-02-29",
    });
    expect(tarifvorlageAblaufStatus({ gueltigBis: "2024-02-29" }, "2024-03-01")).toMatchObject({
      status: "abgelaufen",
      label: "abgelaufen",
      tageBisAblauf: -1,
      gueltigBis: "2024-02-29",
    });

    // Exakte 90-/91-Tage-Grenze für ABLAUF_WARN_TAGE
    expect(tarifvorlageAblaufStatus(nw, "2026-10-02")).toMatchObject({ status: "laeuft_aus", label: "läuft aus", tageBisAblauf: 90 });
    expect(tarifvorlageAblaufStatus(nw, "2026-10-01")).toMatchObject({ status: "gueltig", label: null, tageBisAblauf: 91 });

    // gueltigkeitText rendert keine ungültigen Kalenderdaten als z. B. 30.02.2026
    const vorschauUngueltigesDatum = renderToStaticMarkup(h(GeruestVorschau, {
      m: mandantBasis(),
      geruest: { ...nw, gueltigVon: "2026-02-30", gueltigBis: "2026-02-29" },
      heuteTag: "2026-12-26",
    }));
    expect(vorschauUngueltigesDatum).toContain("Gültig ungültiges Datum bis ungültiges Datum");
    expect(vorschauUngueltigesDatum).not.toContain("30.02.2026");
    expect(vorschauUngueltigesDatum).not.toContain("29.02.2026");

    const vorschauSchalttag = renderToStaticMarkup(h(GeruestVorschau, {
      m: mandantBasis(),
      geruest: { ...nw, gueltigVon: "2024-02-29", gueltigBis: "2024-02-29" },
      heuteTag: "2024-02-29",
    }));
    expect(vorschauSchalttag).toContain("Gültig 29.02.2024 bis 29.02.2024");

    // SSR-Ausgabe am 2026-12-26 vs. 2027-01-01
    const html2026 = mitTagesdatum("2026-12-26", () => renderToStaticMarkup(h(Tarifwerk, {
      sitz: { mandant: mandantBasis() },
      akt: { tarifwerkAnwenden() {} },
    })));
    expect(html2026.split(">läuft aus<").length - 1).toBe(2);
    expect(html2026).not.toContain(">abgelaufen<");
    expect(html2026).toContain("Läuft in 5 Tagen aus");

    const html2027 = mitTagesdatum("2027-01-01", () => renderToStaticMarkup(h(Tarifwerk, {
      sitz: { mandant: mandantBasis() },
      akt: { tarifwerkAnwenden() {} },
    })));
    expect(html2027.split(">abgelaufen<").length - 1).toBe(2);
    expect(html2027).not.toContain(">läuft aus<");
    expect(html2027).toContain("Frist 31.12.2026 überschritten");

    // Vorschau einer abgelaufenen Regionalvorlage warnt explizit und bleibt vorläufig
    const vorschauNw = renderToStaticMarkup(h(GeruestVorschau, { m: mandantBasis(), geruest: nw, heuteTag: "2027-01-01" }));
    expect(vorschauNw).toContain("abgelaufen");
    expect(vorschauNw).toContain("vorläufig");
    expect(vorschauNw).toContain("Entwurf");
    expect(vorschauNw).toContain("Grundgerüst");
    expect(vorschauNw).toContain("2027-Nachfolge-Entwurf");
    expect(vorschauNw).not.toMatch(/NaN|undefined/);
  });

  it("erzeugt Nachfolge-Entwürfe über tarifvorlageNeueVersion ohne Mutation eingefrorener Vorlagen", () => {
    const vorherReg = JSON.stringify(TARIFVORLAGEN_REGIONAL_ENTWUERFE);
    const vorherGer = JSON.stringify(TARIFVORLAGEN_GERUESTE);
    const nw = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "bdsw-nw-2025");

    expect(vorschlagFolgeVersion(nw, [], "2027-01-01")).toBe("2027-entwurf-1");
    expect(vorschlagFolgeVersion(nw, [{ version: "2027-entwurf-1" }], "2027-01-01")).toBe("2027-entwurf-2");

    const r1 = nachfolgeEntwurfErstellen(nw, null, {
      version: "2027-entwurf-1",
      begruendung: "Jahreswechsel-Prüfung 2026→2027: Werte und Belege erneut prüfen.",
      durch: "Lea Leitung",
      heuteTag: "2027-01-01",
    });
    expect(r1.ok, r1.grund).toBe(true);
    expect(r1.vorlage.version).toBe("2027-entwurf-1");
    expect(r1.vorlage.pruefstatus).toBe("vorlaeufig");
    expect(r1.vorlage.grundgeruest).toBe(true);
    expect(r1.vorlage.geprueftAm).toBeNull();
    expect(istGrundgeruest(r1.vorlage, { heute: "2027-01-01" })).toBe(true);
    expect(pruefeTarifvorlage(r1.vorlage, { heute: "2027-01-01" }).ok).toBe(true);
    expect(r1.historie).toHaveLength(2);
    expect(r1.historie[0].aktion).toBe("entwurf-angelegt");
    expect(r1.historie[1].aktion).toBe("neue-version");
    expect(pruefeTarifvorlagenHistorie(r1.historie)).toEqual({ ok: true });
    // Offener Samstagswert bleibt strikt null (keine erfundenen Zahlen)
    expect(r1.vorlage.zuschlagssaetze.find((z) => z.id === "samstag")?.wert).toBeNull();
    expect(r1.vorlage.einstellungenVorlage.wochenstunden).toBeNull();

    // Zweite Fassung hängt lückenlos an derselben Hash-Kette
    const r2 = nachfolgeEntwurfErstellen(nw, r1, {
      version: vorschlagFolgeVersion(r1.vorlage, r1.historie, "2027-01-01"),
      begruendung: "Zweite Fassung nach Tarifgespräch prüfen.",
      durch: "Lea Leitung",
      heuteTag: "2027-01-01",
    });
    expect(r2.ok, r2.grund).toBe(true);
    expect(r2.vorlage.version).toBe("2027-entwurf-2");
    expect(r2.historie).toHaveLength(3);
    expect(pruefeTarifvorlagenHistorie(r2.historie)).toEqual({ ok: true });

    // Fehlerpfade fail-closed
    expect(nachfolgeEntwurfErstellen(nw, r1, {
      version: "2027-entwurf-1",
      begruendung: "Doppelte Kennung muss abgewiesen werden.",
      durch: "Lea Leitung",
      heuteTag: "2027-01-01",
    }).code).toBe("VERSION_VERGEBEN");
    expect(nachfolgeEntwurfErstellen(nw, null, {
      version: "2027-entwurf-1",
      begruendung: "kurz",
      durch: "Lea Leitung",
      heuteTag: "2027-01-01",
    }).code).toBe("BEGRUENDUNG_UNGUELTIG");

    // Ungültiges heuteTag → DATUM_UNGUELTIG
    for (const ungueltigerTag of ["2026-02-30", "2026-02-29", "", "invalid", null, 123]) {
      expect(nachfolgeEntwurfErstellen(nw, null, {
        version: "2027-entwurf-1",
        begruendung: "Jahreswechsel-Prüfung mit ungültigem Stichtag.",
        durch: "Lea Leitung",
        heuteTag: ungueltigerTag,
      }).code).toBe("DATUM_UNGUELTIG");
    }

    // Fehlerhaftes nicht-null bisher → HISTORIE_UNGUELTIG (kein stilles Zurücksetzen)
    for (const kaputtBisher of [
      {},
      [],
      "kaputt",
      { vorlage: nw, historie: [] },
      { vorlage: nw, historie: "nein" },
      { vorlage: null, historie: r1.historie },
    ]) {
      expect(nachfolgeEntwurfErstellen(nw, kaputtBisher, {
        version: "2027-entwurf-9",
        begruendung: "Fehlerhafte Historie muss fail-closed abgewiesen werden.",
        durch: "Lea Leitung",
        heuteTag: "2027-01-01",
      }).code).toBe("HISTORIE_UNGUELTIG");
    }

    // Eingefrorene Originalvorlagen bleiben byte-identisch
    expect(Object.isFrozen(TARIFVORLAGEN_REGIONAL_ENTWUERFE)).toBe(true);
    expect(Object.isFrozen(nw)).toBe(true);
    expect(nw.version).toBe("2025-entwurf-1");
    expect(JSON.stringify(TARIFVORLAGEN_REGIONAL_ENTWUERFE)).toBe(vorherReg);
    expect(JSON.stringify(TARIFVORLAGEN_GERUESTE)).toBe(vorherGer);
  });

  it("durchläuft die echte Tarifwerk-UI zum Anlegen eines 2027-Nachfolge-Entwurfs ohne Netz", () => {
    resetHookSpeicher();
    const fetchVerboten = vi.fn(() => { throw new Error("Netzaufruf nicht erlaubt"); });
    vi.stubGlobal("fetch", fetchVerboten);

    const vorherReg = JSON.stringify(TARIFVORLAGEN_REGIONAL_ENTWUERFE);
    const sitz = { mandant: mandantBasis(), person: { id: "p-1", vorname: "Lea", nachname: "Leitung" } };
    const akt = { tarifwerkAnwenden() {} };
    const rendern = () => mitTagesdatum("2027-01-01", () => baumRendern(h(Tarifwerk, { sitz, akt })));

    let baum = rendern();
    const nwZeile = findeAlle(baum, (n) => n.props?.["data-regional-entwurf"] === "bdsw-nw-2025")[0];
    expect(nwZeile).toBeDefined();
    expect(textVon(nwZeile)).toContain("abgelaufen");
    expect(textVon(nwZeile)).toContain("vorläufig");

    // WCAG 2.5.3: Diff-Vorschau-Knopf geschlossen & geöffnet
    const diffBtnZu = findeAlle(nwZeile, (n) => n.type === "button"
      && String(n.props?.["aria-label"] || "").startsWith("Diff-Vorschau für"))[0];
    expect(diffBtnZu).toBeDefined();
    expect(diffBtnZu.props["aria-label"]).toContain(textVon(diffBtnZu));
    diffBtnZu.props.onClick();
    baum = rendern();
    const nwZeileDiffOffen = findeAlle(baum, (n) => n.props?.["data-regional-entwurf"] === "bdsw-nw-2025")[0];
    const diffBtnOffen = findeAlle(nwZeileDiffOffen, (n) => n.type === "button"
      && textVon(n) === "Vorschau schließen")[0];
    expect(diffBtnOffen).toBeDefined();
    expect(textVon(diffBtnOffen)).toBe("Vorschau schließen");
    expect(diffBtnOffen.props["aria-label"]).toContain("Vorschau schließen");
    diffBtnOffen.props.onClick();
    baum = rendern();

    // Formular öffnen (WCAG 2.5.3: geschlossen & geöffnet)
    const nwZeileZu = findeAlle(baum, (n) => n.props?.["data-regional-entwurf"] === "bdsw-nw-2025")[0];
    const oeffnenBtn = findeAlle(nwZeileZu, (n) => n.type === "button"
      && typeof n.props?.onClick === "function"
      && String(n.props?.["aria-label"] || "").includes("2027-Nachfolge-Entwurf"))[0];
    expect(oeffnenBtn).toBeDefined();
    expect(oeffnenBtn.props["aria-label"]).toContain(textVon(oeffnenBtn));
    oeffnenBtn.props.onClick();

    baum = rendern();
    const nwZeileOffen = findeAlle(baum, (n) => n.props?.["data-regional-entwurf"] === "bdsw-nw-2025")[0];
    const schliessenFormBtn = findeAlle(nwZeileOffen, (n) => n.type === "button"
      && textVon(n) === "Formular schließen")[0];
    expect(schliessenFormBtn).toBeDefined();
    expect(schliessenFormBtn.props["aria-label"]).toContain("Formular schließen");
    const formular = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    expect(formular).toBeDefined();
    expect(textVon(formular)).not.toContain("tarifvorlageNeueVersion");
    expect(textVon(formular)).not.toContain("wert: null");

    // Zu kurze Begründung muss am Begründungsfeld (aria-invalid="true"), nicht an Neue Fassung erscheinen
    const begrInp = findeAlle(formular, (n) => String(n.props?.["aria-label"] || "").startsWith("Begründung für"))[0];
    expect(begrInp).toBeDefined();
    begrInp.props.onChange({ target: { value: "kurz" } });
    baum = rendern();
    const formularFehler = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    const anlegenBtnFehler = findeAlle(formularFehler, (n) => n.type === "button"
      && typeof n.props?.onClick === "function"
      && textVon(n).includes("Nachfolge-Entwurf anlegen"))[0];
    anlegenBtnFehler.props.onClick();
    baum = rendern();
    const nachFehler = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    expect(textVon(nachFehler)).toContain("Begründung ist Pflicht");
    const versionNachBegrFehler = findeAlle(nachFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Neue Fassung für"))[0];
    const begrNachBegrFehler = findeAlle(nachFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Begründung für"))[0];
    const durchNachBegrFehler = findeAlle(nachFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Erstellt durch für"))[0];
    expect(begrNachBegrFehler.props["aria-invalid"]).toBe("true");
    expect(versionNachBegrFehler.props["aria-invalid"]).toBeUndefined();
    expect(durchNachBegrFehler.props["aria-invalid"]).toBeUndefined();
    expect(findeAlle(nachFehler, (n) => n.props?.role === "alert")).toHaveLength(1);

    // Gültige Begründung, aber leere Fassung → aria-invalid auf Neue Fassung
    begrNachBegrFehler.props.onChange({ target: { value: "Jahreswechsel-Prüfung 2026→2027 für NRW durchführen." } });
    versionNachBegrFehler.props.onChange({ target: { value: "   " } });
    baum = rendern();
    const formularVer = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    findeAlle(formularVer, (n) => n.type === "button" && textVon(n).includes("Nachfolge-Entwurf anlegen"))[0].props.onClick();
    baum = rendern();
    const nachVerFehler = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    expect(findeAlle(nachVerFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Neue Fassung für"))[0].props["aria-invalid"]).toBe("true");
    expect(findeAlle(nachVerFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Begründung für"))[0].props["aria-invalid"]).toBeUndefined();

    // Gültige Fassung, aber leere Herkunft → aria-invalid auf Erstellt durch
    findeAlle(nachVerFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Neue Fassung für"))[0].props.onChange({ target: { value: "2027-entwurf-1" } });
    findeAlle(nachVerFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Erstellt durch für"))[0].props.onChange({ target: { value: "  " } });
    baum = rendern();
    const formularDurch = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    findeAlle(formularDurch, (n) => n.type === "button" && textVon(n).includes("Nachfolge-Entwurf anlegen"))[0].props.onClick();
    baum = rendern();
    const nachDurchFehler = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    expect(findeAlle(nachDurchFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Erstellt durch für"))[0].props["aria-invalid"]).toBe("true");
    expect(findeAlle(nachDurchFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Neue Fassung für"))[0].props["aria-invalid"]).toBeUndefined();

    // Formularfehler (DATUM_UNGUELTIG) → Feldfehler role="alert" ohne aria-invalid an einzelnen Feldern
    findeAlle(nachDurchFehler, (n) => n.type === "input" && String(n.props?.["aria-label"] || "").startsWith("Erstellt durch für"))[0].props.onChange({ target: { value: "Lea Leitung" } });
    baum = mitTagesdatum("2026-02-30", () => baumRendern(h(Tarifwerk, { sitz, akt })));
    const formularDatum = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    findeAlle(formularDatum, (n) => n.type === "button" && textVon(n).includes("Nachfolge-Entwurf anlegen"))[0].props.onClick();
    baum = mitTagesdatum("2026-02-30", () => baumRendern(h(Tarifwerk, { sitz, akt })));
    const nachDatumFehler = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    expect(findeAlle(nachDatumFehler, (n) => n.props?.role === "alert")).toHaveLength(1);
    expect(textVon(nachDatumFehler)).toContain("heuteTag ist kein gültiges Kalenderdatum");
    expect(findeAlle(nachDatumFehler, (n) => n.type === "input" && n.props?.["aria-invalid"] === "true")).toHaveLength(0);

    // Gültig absenden und Nachfolge-Entwurf anlegen
    baum = rendern();
    const formularOk = findeAlle(baum, (n) => n.props?.["data-nachfolge-formular"] === "bdsw-nw-2025")[0];
    const anlegenBtn = findeAlle(formularOk, (n) => n.type === "button"
      && typeof n.props?.onClick === "function"
      && textVon(n).includes("Nachfolge-Entwurf anlegen"))[0];
    anlegenBtn.props.onClick();

    baum = rendern();
    const folgeBlock = findeAlle(baum, (n) => n.props?.["data-nachfolge-entwurf"] === "bdsw-nw-2025")[0];
    expect(folgeBlock).toBeDefined();
    const folgeText = textVon(folgeBlock);
    expect(folgeText).toContain("2027-entwurf-1");
    expect(folgeText).toContain("vorläufig");
    expect(folgeText).toContain("Entwurf");
    expect(folgeText).toContain("Grundgerüst");
    expect(folgeText).toContain("Kette gültig");
    expect(folgeText).toContain("neue-version");
    expect(folgeText).toContain("2025-entwurf-1 bleibt unverändert");

    // WCAG 2.5.3: Entwurf-Vorschau-Knopf geöffnet (auto-open) & geschlossen
    const entwurfBtnOffen = findeAlle(folgeBlock, (n) => n.type === "button")[0];
    expect(textVon(entwurfBtnOffen)).toBe("Vorschau schließen");
    expect(entwurfBtnOffen.props["aria-label"]).toContain("Vorschau schließen");
    // GeruestVorschau wurde automatisch für den neuen Entwurf geöffnet
    expect(textVon(baum)).toContain("Neue Fassung 2027-entwurf-1");
    entwurfBtnOffen.props.onClick();
    baum = rendern();
    const folgeBlockZu = findeAlle(baum, (n) => n.props?.["data-nachfolge-entwurf"] === "bdsw-nw-2025")[0];
    const entwurfBtnZu = findeAlle(folgeBlockZu, (n) => n.type === "button")[0];
    expect(textVon(entwurfBtnZu)).toBe("Entwurf-Vorschau");
    expect(entwurfBtnZu.props["aria-label"]).toContain("Entwurf-Vorschau");
    expect(fetchVerboten).not.toHaveBeenCalled();
    expect(JSON.stringify(TARIFVORLAGEN_REGIONAL_ENTWUERFE)).toBe(vorherReg);
  });
});
