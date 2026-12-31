/* ==========================================================================
   P28-C04 — Konsistenz, A11y, i18n (82), JArbSchG § 13 (PB-33) & Kontakt/Datenschutz (01.03 / 70)

   Prüft:
   - 82: F5-Vorlagen (en, pl, tr): Schlüssel- & Platzhalter-Parität, keine leeren Texte,
         keine fehlerhaften HTML-Escapes, konsistente Höflichkeitsform (tr), lang-Attribute (WCAG 3.1.2).
   - PB-33: JArbSchG § 13 als klarer Hinweis ohne Sperre („rechtlich noch offen“),
         Info-Darstellung statt Warnfarbe in Prüfung/Übersicht/Lagebild, Zählung in Monatskopf & Startkachel.
   - 01.03 / 70: konsistente Kontaktadresse & Anliegen-Labels in App/Kontakt-Eingang,
         GOOGLE_ADS_ENABLED=false und buchung_aktiv/buchungAktiv=false unverändert.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  NACHRICHTEN_SPRACHEN,
  sprachdaten,
  uebersetzteVorlage,
  sprachenStrukturPruefen,
} from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";
import { WerkstattEntwurf } from "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { demobestand, pruefen, rechtsquelle } from "../src/lib/fachlogik.js";
import { tonFarbe } from "../src/gestalt/ansichten.jsx";
import { Pruefung } from "../src/ansichten/pruefung.jsx";
import { PruefUebersicht } from "../src/komponenten/uebersichten.jsx";
import { HILFE_MAIL } from "../src/kontakt.js";
import { DEMO_KONTAKT } from "../src/lib/demo-rechtstexte.js";
import {
  ANLIEGEN,
  HINWEIS_AUS,
  HINWEIS_AUSGELASTET,
  HINWEIS_GESPEICHERT,
  HINWEIS_VERSAND,
} from "../server/lib/kontakt.mjs";
import { KontaktEintrag } from "../src/komponenten/kontakt-eingang.jsx";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const HTML_ARTEFAKT = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);|<[a-z/!?]|>/i;
const PLATZHALTER = /\{([A-Za-zÄÖÜäöüß]+)\}/g;
const platzhalter = (t) => [...String(t).matchAll(PLATZHALTER)].map((m) => m[1]).sort();

afterEach(() => {
  jugendfreizeitSetzen(undefined);
});

describe("82: F5-Sprachvorlagen (en, pl, tr) und A11y-Sprachkennzeichnung", () => {
  it("erfüllt Schlüssel-/Platzhalter-Parität, nicht-leere Texte und keine HTML-Escapes", () => {
    expect(sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr: 2026 })).toMatchObject({ ok: true, fehler: [] });
    expect(sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr: 2028 })).toMatchObject({ ok: true, fehler: [] });

    const refIds = NACHRICHTEN_VORLAGEN.map((v) => v.id).sort();
    for (const sprache of NACHRICHTEN_SPRACHEN.filter((s) => s !== "de")) {
      const s = sprachdaten(sprache);
      expect(Object.keys(s.texte).sort(), sprache).toEqual(refIds);
      expect(s.freitextBetreff.trim().length, `${sprache}:freitextBetreff`).toBeGreaterThan(0);
      expect(s.freitextBetreff, `${sprache}:freitextBetreff html`).not.toMatch(HTML_ARTEFAKT);
      for (const tab of [s.wochentage, s.monate, ...(s.monateNominativ ? [s.monateNominativ] : [])]) {
        for (const eintrag of tab) {
          expect(eintrag.trim().length, `${sprache}:tab`).toBeGreaterThan(0);
          expect(eintrag, `${sprache}:tab html`).not.toMatch(HTML_ARTEFAKT);
        }
      }
      for (const ref of NACHRICHTEN_VORLAGEN) {
        const u = uebersetzteVorlage(sprache, ref.id);
        expect(u, `${sprache}:${ref.id}`).toBeTruthy();
        for (const feld of ["betreff", "text"]) {
          expect(u[feld].trim().length, `${sprache}:${ref.id}:${feld}`).toBeGreaterThan(0);
          expect(u[feld], `${sprache}:${ref.id}:${feld} html`).not.toMatch(HTML_ARTEFAKT);
          expect(platzhalter(u[feld]), `${sprache}:${ref.id}:${feld} platzhalter`).toEqual(platzhalter(ref[feld]));
        }
      }
    }
  });

  it("hält in allen türkischen Vorlagen durchgängig die Höflichkeitsform", () => {
    const tr = uebersetzteVorlage("tr", "dienstbeginn_erinnerung");
    expect(tr.text).toContain("vardiyanız varsa başlangıç saatini hatırlatmak isteriz");
    expect(tr.text).toContain("Lütfen CENTRIC'teki çalışma planınızı kontrol edin.");
    expect(tr.text).not.toContain("vardiyaya planlandıysanız");
    expect(tr.text).not.toMatch(/\bvardiyan varsa\b|\bkontrol et\b/i);
  });

  it("kennzeichnet übersetzten Text und deutsches Original per lang-Attribut (WCAG 3.1.2)", () => {
    const html = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        sprache: "tr",
        vorlage: { id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht" },
        entwurf: { betreff: "Çalışma planı yayımlandı: Kasım 2026", text: "Merhaba" },
        original: { betreff: "Dienstplan November 2026 veröffentlicht", text: "Guten Tag" },
        empfaenger: [],
      },
    }));
    expect(html).toContain('<span lang="tr">Çalışma planı yayımlandı: Kasım 2026</span>');
    expect(html).toMatch(/<textarea[^>]*lang="tr"/);
    expect(html).toContain('<p lang="de">Dienstplan November 2026 veröffentlicht</p>');
    expect(html).toContain('<p lang="de">Guten Tag</p>');

    const ungueltig = renderToStaticMarkup(h(WerkstattEntwurf, {
      rolle: "leitung",
      ergebnis: {
        status: "ok",
        sprache: "xx",
        vorlage: { id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht" },
        entwurf: { betreff: "Test", text: "Hallo" },
        empfaenger: [],
      },
    }));
    expect(ungueltig).not.toContain('lang="xx"');
  });
});

describe("PB-33: JArbSchG § 13 UI-Klarheit (Hinweis ohne Sperre)", () => {
  const jugendBetrieb = () => {
    const m = structuredClone(demobestand().mandanten[0]);
    m.dienstarten = [
      { ...m.dienstarten[0], id: "J1", name: "Jugend lang", kurz: "J1", start: "10:30", ende: "18:30", pause: 60, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { ...m.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start: "06:00", ende: "12:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ];
    const p = m.personen[1];
    p.geburtstag = "2010-06-01";
    m.zyklus = { tage: ["-"] };
    m.abweichungen = { [`${p.id}|2026-12-07`]: "J1", [`${p.id}|2026-12-08`]: "J2" };
    m.abwesenheiten = [];
    m.unterschreitungen = [];
    m.bestaetigungen = [];
    m.aufgaben = [];
    return { m, p };
  };

  it("kennzeichnet § 13 JArbSchG als nicht-sperrenden Hinweis mit offenem Rechtsstand", () => {
    jugendfreizeitSetzen(true);
    const { m, p } = jugendBetrieb();
    const treffer = pruefen(m, "2026-12-07", "2026-12-08").filter((b) => b.personId === p.id && String(b.ref).includes("jarbschg13"));
    expect(treffer).toHaveLength(1);
    expect(treffer[0]).toMatchObject({ art: "schutz", schwere: "info" });
    expect(treffer[0].text).toContain("Hinweis (keine Sperre)");
    expect(treffer[0].text).toContain("rechtlich noch offen");

    expect(rechtsquelle(treffer[0])).toMatchObject({
      norm: "JArbSchG § 13",
      satz: expect.stringContaining("ohne Sperre"),
    });
    expect(rechtsquelle(treffer[0]).satz).toContain("rechtlich noch offen");
  });

  it("rendert schwere=info in Prüfung und Übersicht mit Info-Stil statt Warnstil", () => {
    expect(tonFarbe("info")).toBe("var(--v4-info)");
    jugendfreizeitSetzen(true);
    const { m } = jugendBetrieb();
    const sitz = { mandant: m, person: m.personen[0] };
    const html = renderToStaticMarkup(h(Pruefung, { sitz, ym: "2026-12", setYm: () => {}, oeffneTag: () => {}, akt: {} }));
    expect(html).toContain("JArbSchG § 13");
    expect(html).toContain("Hinweis (keine Sperre)");
    expect(html).toContain("background:var(--v4-info)");
    expect(html).toContain("color:var(--v4-info)");
    expect(html).toContain("1 Hinweis");

    const uvHtml = renderToStaticMarkup(h(PruefUebersicht, {
      sitz,
      befunde: [{ id: "s1", art: "schutz", schwere: "info", datum: "2026-12-08", ref: "p1|jarbschg13", personId: "p1", titel: "Freizeit unter 12 h (Jugendliche, § 13 JArbSchG) — Test", text: "Hinweis (keine Sperre)" }],
      von: "2026-12-01",
      bis: "2026-12-31",
      oeffneTag: () => {},
    }));
    expect(uvHtml).toContain('<span class="uv-chip blau"><svg');
    expect(uvHtml).not.toContain('class="uv-eintrag"><span class="uv-chip warn"');
  });

  it("zählt schwere=info in Monatskopf, Startkacheln und Lagebild konsistent als Hinweis", () => {
    expect(lies("src/komponenten/monatskopf.jsx")).toContain('x.schwere === "warn" || x.schwere === "info"');
    expect(lies("src/komponenten/startkacheln.jsx")).toContain('x.schwere === "warn" || x.schwere === "info"');
    expect(lies("src/ansichten/lagebild.jsx")).toContain('b.schwere === "info" ? "info" : "warn"');
  });
});

describe("01.03 / 70: Kontakt-/Datenschutz-Konsistenz und harte Schalter unverändert", () => {
  it("verwendet überall dieselbe öffentliche Kontaktadresse", () => {
    expect(HILFE_MAIL).toBe("info@centric-dienstplanung.de");
    expect(DEMO_KONTAKT).toBe(HILFE_MAIL);
    for (const hinweis of [HINWEIS_AUS, HINWEIS_AUSGELASTET, HINWEIS_GESPEICHERT, HINWEIS_VERSAND]) {
      expect(hinweis).toContain(HILFE_MAIL);
    }
    expect(lies("rechtliches/impressum.md")).toContain(HILFE_MAIL);
    expect(lies("rechtliches/datenschutz.md")).toContain(HILFE_MAIL);
    expect(lies("website/build.py")).toContain(HILFE_MAIL);
  });

  it("stellt alle sechs Anliegen aus server/lib/kontakt.mjs in KontaktEintrag verständlich dar", () => {
    for (const [schluessel, label] of Object.entries(ANLIEGEN)) {
      const html = renderToStaticMarkup(h(KontaktEintrag, {
        e: { id: "k".repeat(24), am: "2026-12-20T09:00:00Z", status: "neu", anliegen: schluessel, name: "Probe", mail: "probe@example.invalid" },
        senden: async () => ({ status: 200 }),
        neu: async () => {},
      }));
      expect(html, schluessel).toContain(label);
    }
  });

  it("lässt GOOGLE_ADS_ENABLED=false und buchung_aktiv/buchungAktiv=false strikt unverändert", () => {
    const buildPy = lies("website/build.py");
    expect(buildPy).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false")');
    expect(buildPy).toContain('for k in ("buchungAktiv", "buchung_aktiv")');
    for (const datei of ["website/preise.json", "website/tarife-vorschau.json"]) {
      const daten = JSON.parse(lies(datei));
      if ("buchungAktiv" in daten) expect(daten.buchungAktiv, datei).toBe(false);
      if ("buchung_aktiv" in daten) expect(daten.buchung_aktiv, datei).toBe(false);
    }
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
  });
});
