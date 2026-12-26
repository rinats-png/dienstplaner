/* ==========================================================================
   W-VIS-FIX-2 — Regressionstests für Crystal-1.5- & Fach-MITTEL-Fixes aus B2/B3/B4:
   - B2-F08: Ausschreibung & Ersatzsuche nutzen gemeinsame Vorschlagsschwelle (hindertVorschlag)
   - B2-F07: Krankheitswelle ohne doppelte Verneinung & ReserveDiagramm mit realer Kapselanzahl
   - B4 Grammatik: Singular/Plural („es fehlt 1 Person“ / „es fehlen n Personen“)
   - B4 Notwege & Geteilter Dienst: Padding/Gap/Codefeld-Begrenzung & kompaktere Anzeige
   - B3-F02..B3-F08: Nachweise, § 34a, Korrekturformular, Selbstauskunft, Einstellungen, Datenmitnahme
   - B2-F01 / B4: .kopfblock.c15-kopf Scroll-Transparenz & @keyframes kopfblock-glas
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const HEUTE = "2026-11-14";
let F, O, A, D, U, PH, BereichsUebersicht, FunktionsUebersicht, PostenUebersicht, ObjektberichtVorschau;
let AbschnittsAnzeige, GeteilterDienstErgaenzung, rahmenStil, startStil, uebersichtStil, V4_CRYSTAL;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  O = await import("../src/lib/offene-schichten.js");
  A = await import("../src/app/aktionen/ausschreibung.js");
  D = await import("../src/komponenten/uebersichten-daten.js");
  U = await import("../src/komponenten/uebersichten.jsx");
  PH = await import("../src/lib/planhilfen.js");
  ({ BereichsUebersicht } = await import("../src/module/bereichsplan.jsx"));
  ({ FunktionsUebersicht } = await import("../src/module/funktionsdienst.jsx"));
  ({ PostenUebersicht } = await import("../src/module/posten.jsx"));
  ({ ObjektberichtVorschau } = await import("../src/module/objektbericht.jsx"));
  ({ AbschnittsAnzeige } = await import("../src/module/geteilterdienst.jsx"));
  ({ GeteilterDienstErgaenzung } = await import("../src/module/geteilterdienst-pflege.js"));
  ({ rahmenStil } = await import("../src/app/rahmen-stil.js"));
  ({ startStil } = await import("../src/app/start-stil.js"));
  ({ uebersichtStil } = await import("../src/komponenten/uebersichten-stil.js"));
  ({ V4_CRYSTAL } = await import("../src/v4/tokens.js"));
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

describe("B2-F08: Ausschreibung & Ersatzsuche nutzen gemeinsame Vorschlagsschwelle", () => {
  it("Nordwacht Sa 14.11.2026 Frühdienst: Ersatzsuche und Ausschreibung zählen identische Schicht-Kandidaten (schutzOffen bleibt Hinweis)", () => {
    const m = F.demobestand().mandanten.find((x) => x.id === "m-nordwacht");
    const da = m.dienstarten.find((x) => x.id === "F");
    const ev = F.ersatzVorschlaege(m, HEUTE, da.id);
    const evMoeglich = ev.filter((x) => x.moeglich).map((x) => x.person.id).sort();
    expect(evMoeglich.length).toBeGreaterThanOrEqual(5);

    const probe = { id: "as-probe", datum: HEUTE, dienstId: da.id, status: "offen", bewerbungen: [] };
    const bewMoeglich = m.personen.filter((p) => O.bewerbbarOhneHinweis(m, p.id, probe)).map((p) => p.id).sort();
    expect(bewMoeglich).toEqual(evMoeglich);

    const kand = O.ausschreibungKandidaten(m, probe);
    expect(kand.moeglich).toBe(evMoeglich.length);
    expect(kand.mitPruefhinweis).toBeGreaterThan(0);

    const lage = O.ausschreibungLage(m, probe);
    expect(lage.moeglich).toBe(evMoeglich.length);
    expect(lage.mitPruefhinweis).toBe(kand.mitPruefhinweis);

    /* Jeder einzelne mit schutzOffen behält seinen sichtbaren Prüfhinweis in darfSichBewerben */
    const bsp = m.personen.find((p) => p.id === evMoeglich[0]);
    const r = O.darfSichBewerben(m, bsp.id, probe);
    expect(r.darf).toBe(true);
    expect(r.ohneWarnung).toBe(true);
    expect((r.hinweise || []).length).toBeGreaterThan(0);

    /* Nicht-Schichtdienst bleibt von bewerbbarOhneHinweis ausgeschlossen */
    const nichtSchicht = m.personen.find((p) => p.imSchichtdienst === false);
    expect(nichtSchicht).toBeTruthy();
    expect(O.bewerbbarOhneHinweis(m, nichtSchicht.id, probe)).toBe(false);
  });

  it("Negativtest: Ruhezeit-, Qualifikations- und Abwesenheitskonflikte fallen aus moeglich und nachr (schreibeAus) heraus", () => {
    const tag = HEUTE;
    const vortag = "2026-11-13";
    const m = {
      id: "m-neg",
      name: "Testbetrieb",
      einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
      dienstarten: [
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "15:45", pause: 45, soll: 2, farbe: "#334466" },
        { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, soll: 1, farbe: "#443366", nacht: true },
      ],
      qualifikationen: [{ id: "q1", name: "Pflichtschein", kurz: "PS", harteSperre: true, gesetzlich: true }],
      einstellungen: { ruhezeit: 11, maxFolge: 6 },
      personen: [
        { id: "ok", vorname: "Eva", nachname: "Frei", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", eintritt: "2020-01-01", qualifikationen: ["q1"], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "ruhe", vorname: "Ralf", nachname: "Ruhe", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", geburtstag: "1990-01-01", eintritt: "2020-01-01", qualifikationen: ["q1"], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "qual", vorname: "Qira", nachname: "Qual", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", geburtstag: "1990-01-01", eintritt: "2020-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "abw", vorname: "Arne", nachname: "Abw", rolle: "mitarbeiter", bereich: "e1", status: "aktiv", geburtstag: "1990-01-01", eintritt: "2020-01-01", qualifikationen: ["q1"], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "buero", vorname: "Bea", nachname: "Buero", rolle: "leitung", bereich: "ALLE", imSchichtdienst: false, status: "aktiv", geburtstag: "1990-01-01", eintritt: "2020-01-01", qualifikationen: ["q1"], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      abweichungen: { [`ruhe|${vortag}`]: "N" },
      abwesenheiten: [{ id: "ab1", personId: "abw", art: "urlaub", von: tag, bis: tag }],
      ausschreibungen: [],
      nachrichten: [],
      erfassung: {},
      einstempeln: {},
      anfragen: [],
    };
    const probe = { id: "as-neg", datum: tag, dienstId: "F", status: "offen", bewerbungen: [] };
    const evMoeglich = F.ersatzVorschlaege(m, tag, "F").filter((x) => x.moeglich).map((x) => x.person.id);
    const bewMoeglich = m.personen.filter((p) => O.bewerbbarOhneHinweis(m, p.id, probe)).map((p) => p.id);
    const kand = O.ausschreibungKandidaten(m, probe);

    expect(evMoeglich).toEqual(["ok"]);
    expect(bewMoeglich).toEqual(["ok"]);
    expect(O.darfSichBewerben(m, "ruhe", probe).darf).toBe(false);
    expect(O.darfSichBewerben(m, "qual", probe).darf).toBe(true); // betriebliche Sperre → Warnung, nicht in moeglich
    expect(O.darfSichBewerben(m, "abw", probe).darf).toBe(true); // Abwesenheit → Warnung, nicht in moeglich
    expect(kand).toEqual({ moeglich: 1, mitPruefhinweis: 1, mitWarnung: 2 }); // ok mit schutzOffen; qual + abw mit Warnung; ruhe gesperrt; buero nicht im Schichtdienst

    let naechster = m;
    const akt = A.aktionenAusschreibung({
      mUpd: (fn) => { naechster = fn(naechster); },
      melde: () => {},
      ref: { current: { session: { personId: "buero" } } },
      sitz: { rolle: "kunde", person: m.personen[4], mandant: m },
      wer: () => "Bea Buero",
    });
    akt.schreibeAus(tag, "F", "Kurzfristiger Ausfall");
    const empfaenger = naechster.nachrichten.map((n) => n.personId);
    expect(empfaenger).toEqual(["ok"]);
    for (const raus of ["ruhe", "qual", "abw", "buero"]) {
      expect(empfaenger).not.toContain(raus);
      expect(bewMoeglich).not.toContain(raus);
    }
  });

  it("offeneschichten.jsx & ausschreibung.js teilen dieselbe Quelle", () => {
    const jsx = lies("src/ansichten/offeneschichten.jsx");
    const akt = lies("src/app/aktionen/ausschreibung.js");
    expect(jsx).toContain("ausschreibungKandidaten(");
    expect(akt).toContain("bewerbbarOhneHinweis(");
    expect(jsx).toContain("mit offenem Prüfhinweis");
    expect(jsx).not.toContain("z. B. fehlendes Geburtsdatum");
  });
});

describe("B2-F07: Belastbarkeit Krankheitswelle & ReserveDiagramm", () => {
  it("welleText vermeidet doppelte Verneinung bei negativen Differenzen und berücksichtigt Singular/Plural", () => {
    expect(D.welleText({ anteil: 0.05, neu: -4, betroffen: 4 })).toEqual({
      titel: "5 % fallen aus",
      gross: "−4",
      text: "Regelverstöße gegenüber heute (4 weniger), betroffen wären 4 Personen.",
    });
    expect(D.welleText({ anteil: 0.05, neu: -1, betroffen: 1 })).toEqual({
      titel: "5 % fallen aus",
      gross: "−1",
      text: "Regelverstoß gegenüber heute (1 weniger), betroffen wäre 1 Person.",
    });
    expect(D.welleText({ anteil: 0.1, neu: 1, betroffen: 1 }).text).toContain("zusätzlicher Regelverstoß");
    expect(D.welleText({ anteil: 0.2, neu: 0, betroffen: 3 }).text).toContain("keine Veränderung bei Regelverstößen");
  });

  it("ReserveDiagramm rendert die reale Kapselanzahl auch bei Werten 6 bis 12 und nutzt --uv-ok", () => {
    const bl = [6, 8, 9, 12].map((min, i) => ({
      kw: 46 + i,
      von: `2026-11-${String(9 + i * 7).padStart(2, "0")}`,
      stufe: "robust",
      schwaechste: { da: { name: "Frühdienst" }, min, stufe: "robust" },
    }));
    const html = renderToStaticMarkup(h(U.ReserveDiagramm, { bl }));
    const spalten = html.split('class="uv-bloecke"').slice(1);
    expect(spalten).toHaveLength(4);
    expect(spalten[0].match(/class="uv-block /g)).toHaveLength(6);
    expect(spalten[1].match(/class="uv-block /g)).toHaveLength(8);
    expect(spalten[2].match(/class="uv-block /g)).toHaveLength(9);
    expect(spalten[3].match(/class="uv-block /g)).toHaveLength(12);
    expect(uebersichtStil()).toContain(".uv-block{height:32px; border-radius:var(--v4-r-mittel); background:var(--uv-ok);}");
  });
});

describe("B4 Grammatik: Singular/Plural in Besetzungs- und Anfragetexten", () => {
  it("BereichsUebersicht, FunktionsUebersicht, PostenUebersicht, ObjektberichtVorschau & anfrageText", () => {
    const m = {
      branche: "rettung",
      einheiten: [{ id: "e1", bereiche: [{ id: "rtw", name: "RTW 1-83-1", soll: { F: 2 } }, { id: "ktw", name: "KTW 1", soll: { F: 1 } }] }],
      funktionsbereiche: [{ id: "op", name: "OP-Saal 1", soll: { F: 2 } }, { id: "en", name: "Endoskopie", soll: { F: 1 } }],
      objekte: [{ id: "o1", name: "Werk Nord", posten: [{ id: "p1", name: "Tor 1", soll: { F: 2 } }, { id: "p2", name: "Tor 2", soll: { F: 1 } }] }],
      dienstarten: [{ id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", ort: "Wache" }],
      name: "Testbetrieb",
      bereichsPlan: {},
      funktionsPlan: {},
      postenPlan: {},
      einstellungen: { branchenmodule: {} },
    };

    const bt = text(h(BereichsUebersicht, { m, einheitId: "e1", datum: HEUTE, dienstId: "F", personenImDienst: [] }));
    expect(bt).toContain("0 von 2 besetzt — es fehlen 2 Personen");
    expect(bt).toContain("0 von 1 besetzt — es fehlt eine Person");
    expect(bt).not.toContain("es fehlt 2 Personen");

    const ft = text(h(FunktionsUebersicht, { m, datum: HEUTE, dienstId: "F", personenImDienst: [] }));
    expect(ft).toContain("0 von 2 besetzt — es fehlen 2 Personen");
    expect(ft).toContain("0 von 1 besetzt — es fehlt eine Person");

    const pt = text(h(PostenUebersicht, { m, datum: HEUTE, dienstId: "F", personenImDienst: [] }));
    expect(pt).toContain("0 von 2 besetzt — es fehlen 2 Personen");
    expect(pt).toContain("0 von 1 besetzt — es fehlt eine Person");

    const ot = text(h(ObjektberichtVorschau, { m, von: HEUTE, bis: HEUTE, zugriff: "voll", dienstzeit: () => [] }));
    expect(ot).toContain("0 von 2 besetzt, es fehlen 2 Personen");
    expect(ot).toContain("0 von 1 besetzt, es fehlt 1 Person");

    expect(PH.anfrageText(m, HEUTE, "F", 1)).toContain("Es fehlt 1 Person.");
    expect(PH.anfrageText(m, HEUTE, "F", 2)).toContain("Es fehlen 2 Personen.");
    expect(PH.anfrageText(m, HEUTE, "F", 0)).toContain("Verstärkung gesucht.");
  });
});

describe("B4 Notwege & Geteilter Dienst + B3-F02..B3-F08 + Scroll-Header", () => {
  it("Betreiber-Notwege haben Token-CSS ohne Inline-Stile und kompaktes 2FA-Codefeld mit direkter Label-Verknüpfung", async () => {
    const jsx = lies("src/komponenten/betreiber-notwege.jsx");
    expect(jsx).not.toMatch(/style=/);
    expect(jsx).toContain("notweg-details");
    expect(jsx).toContain("notweg-body");
    expect(jsx).toContain("notweg-form");
    expect(jsx).toContain("notweg-code");
    expect(jsx).not.toMatch(/<div[^>]*notweg-code/);
    const rs = rahmenStil();
    expect(rs).toContain(".notweg-body{padding:16px var(--pad-x) 20px; display:grid; gap:18px;}");
    expect(rs).toContain(".inp.notweg-code{width:100%; max-width:220px;}");
    expect(rs).not.toContain(".notweg-code .inp");

    const { VertretungBetreiberKarte, DatenrettungNotwegKarte } = await import("../src/komponenten/betreiber-notwege.jsx");
    const vHtml = renderToStaticMarkup(h(VertretungBetreiberKarte, { offenVorgabe: true }));
    const dHtml = renderToStaticMarkup(h(DatenrettungNotwegKarte, { offenVorgabe: true }));
    const erwarteteFelder = [
      [vHtml, "Code aus der Authenticator-App (Rückrufweg hinterlegen)"],
      [vHtml, "Code aus der Authenticator-App (Rückruf vermerken)"],
      [dHtml, "Code aus der Authenticator-App (Notweg Datenrettung)"],
    ];
    for (const [html, beschriftung] of erwarteteFelder) {
      const mLabel = html.match(new RegExp(`<label for="([^"]+)"[^>]*>${beschriftung.replace(/[()]/g, "\\$&")}</label>`));
      expect(mLabel, `label for: ${beschriftung}`).toBeTruthy();
      const id = mLabel[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const mInput = html.match(new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`));
      expect(mInput, `input id=${mLabel[1]}: ${beschriftung}`).toBeTruthy();
      expect(mInput[0]).toContain("notweg-code");
      expect(mInput[0]).toMatch(/\baria-describedby="[^"]+"/);
    }
  });

  it("Geteilter Dienst begrenzt Kennzahlenbreite und trennt Pflegezeilen", () => {
    const html = renderToStaticMarkup(h(AbschnittsAnzeige, {
      da: { id: "gd", name: "Geteilt", start: "06:00", ende: "09:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } },
    }));
    expect(html).toContain("max-width:420px");
    expect(html).toContain("text-align:right");
    const erg = renderToStaticMarkup(h(GeteilterDienstErgaenzung, {
      k: { m: { dienstarten: [{ id: "f", name: "Früh", start: "06:00", ende: "14:00" }] }, da: { id: "f", name: "Früh", start: "06:00", ende: "14:00" } },
      register: [],
    }));
    expect(erg).toContain("border-top:");
    expect(erg).toContain("padding:14px 0 12px");
  });

  it("B3-F02..B3-F08 Layoutkorrekturen", () => {
    expect(startStil()).toContain(".nw-kompakt > div:first-child h1.titel");
    expect(startStil()).toContain("display:block; margin-left:0;");
    expect(lies("src/ansichten/s34a.jsx")).toContain('maxWidth: 480');
    expect(lies("src/ansichten/korrekturen.jsx")).toContain("width: 136");
    expect(lies("src/ansichten/korrekturen.jsx")).toContain('alignItems: "flex-start"');
    expect(lies("src/ansichten/selbstauskunft.jsx")).toContain("min(290px, 100%)");
    const einst = lies("src/ansichten/einstellungen.jsx");
    expect(einst.indexOf("<InterneVorgaben")).toBeGreaterThan(einst.indexOf('className="uv-spalten3-rest"'));
    const appStil = lies("src/v4/app-stil.js");
    expect(appStil).toContain(":root[data-v4-app] .dm-raster > .dm-sicherung{grid-column:1 / -1; grid-row:2; margin:0;}");
  });

  it("B2-F01 / B4: .kopfblock.c15-kopf bleibt beim Scrollen deckend mit Crystal-1.5-Schimmer", () => {
    for (const t of ["hell", "dunkel"]) {
      const alphaKopf = parseInt(V4_CRYSTAL[t].kopf.slice(7, 9), 16) / 255;
      expect(alphaKopf, `${t}.kopf alpha`).toBeGreaterThanOrEqual(0.88);
      const stops = [...V4_CRYSTAL[t].kopfFlaeche.matchAll(/#[0-9a-f]{8}/gi)].map((m) => parseInt(m[0].slice(7, 9), 16) / 255);
      expect(stops.length).toBeGreaterThanOrEqual(2);
      for (const a of stops) expect(a, `${t}.kopfFlaeche stop alpha`).toBeGreaterThanOrEqual(0.78);
    }
    const rs = rahmenStil();
    expect(rs).toContain("to{background-color:var(--c-kopf-grund); background-image:var(--c15-kopf-flaeche, none);}");
    expect(rs).toContain(".feldmodus .kopfblock");
    expect(rs).toContain("animation:none;");
  });
});
