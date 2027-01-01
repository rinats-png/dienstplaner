/* ==========================================================================
   WP-I16 — Transparenzansicht und Oberfläche „Intelligence: Steuerung und Transparenz“

   - Prozessschalter an (Vorgabe seit der Betreiberentscheidung 2026-12-02): je Rolle das Steuerungspanel — Leitung: Absicht
     (Hauptschalter), Betriebsratsfrage, Pause aufheben; Betriebsrat: Pause setzen; Planung: nur lesen
   - Prozessschalter aus (ausdrücklich übergeben, fail closed): je Rolle nur „nicht verfügbar“, keine Funktionsliste,
     keine „KI“-Behauptung; Beschäftigte, Schichtverantwortung, Betreiber: nichts
   - Prozessschalter an: Leitung bedient (und hebt die Pause auf), Betriebsrat setzt nur die Pause (Variante A), Planung liest
   - Transparenz: Funktionen, Zustand, Wer/Wann (nur Rolle), Datenkategorien aus der Positivliste — kein Dateninhalt
   - Quelltext: nichts am Server verdrahtet, kein Netz, kein Prozessschalter-Name in der Oberfläche
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KiSteuerung, KI_STEUERUNG_PROZESS, KI_STEUERUNG_TEXTE } from "../src/ansichten/ki-steuerung.jsx";
import { KiGrundlagenAnsicht, KI_GRUNDLAGEN_TEXTE, kiGrundlagenZustand } from "../src/komponenten/ki-grundlagen.jsx";
import { transparenz, TRANSPARENZ_ROLLEN, KATEGORIE_TEXT } from "../server/lib/intelligence/transparenz.mjs";
import { kiSteuerungLesen, kiSteuerungAnwenden, KI_RECHTE } from "../server/lib/ki-steuerung.mjs";
import { FUNKTIONEN_IDS } from "../server/lib/intelligence/schemas.mjs";
import { FUNKTIONEN } from "../server/lib/intelligence/positivliste.mjs";
import { FELDER } from "../server/lib/intelligence/felder.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

const STAND = { kiSteuerung: {
  betrieb: { an: true, am: "2026-11-10T10:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
  funktionen: { F3: { an: true, am: "2026-11-10T10:01:00.000Z", vonRolle: "leitung", vonPerson: "l1" } },
  betriebsratFrage: { antwort: "ja", am: "2026-11-10T09:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" },
  pause: { aktiv: true, am: "2026-11-11T08:00:00.000Z", vonRolle: "betriebsrat", vonPerson: "r1" },
  protokoll: [{ art: "betrieb-an", ziel: "betrieb", wert: true, am: "2026-11-10T10:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" }],
} };
const sitz = (rolle, einstellungen = STAND) => ({ rolle, person: { id: "x", rolle, vorname: "V", nachname: "N" },
  mandant: { id: "m1", einstellungen, personen: [] } });
const AKT = { setzeKiSteuerung: () => {}, setzeKiPause: () => {} };
const rendere = (rolle, prozess, einstellungen) => renderToStaticMarkup(h(KiSteuerung, { sitz: sitz(rolle, einstellungen), akt: AKT, ...(prozess === undefined ? {} : { prozess }) }));
const knoepfe = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());

describe("Vorgabe: Prozessschalter an (Betreiberentscheidung 2026-12-02)", () => {
  it("die Oberfläche steht auf „an“ (sichtbar; die Wirkung bleibt je Betrieb an Absicht, Betriebsratsfrage und Pause gebunden)", () => {
    expect(KI_STEUERUNG_PROZESS).toBe("an");
  });
  for (const rolle of TRANSPARENZ_ROLLEN) {
    it(`${rolle}: ohne ausdrücklichen Prozess zeigt die Oberfläche das Panel statt „nicht verfügbar“`, () => {
      const html = rendere(rolle);
      expect(html).toBe(rendere(rolle, "an"));
      expect(html).toContain(KI_STEUERUNG_TEXTE.titel);
      expect(html).toContain(KI_STEUERUNG_TEXTE.haupt);
      expect(html).toContain(KI_STEUERUNG_TEXTE.frage);
      expect(html).toContain(KI_STEUERUNG_TEXTE.pause);
      expect(html).not.toContain(KI_STEUERUNG_TEXTE.nichtVerfuegbarText);
    });
  }
  it("Leitung: Absicht (Hauptschalter), Frage nach dem Betriebsrat, Pause aufheben; Betriebsrat: nur Pause setzen (ohne laufende Pause); Planung: nur lesen", () => {
    const frei = { kiSteuerung: { ...STAND.kiSteuerung, pause: { aktiv: false, am: "2026-11-12T08:00:00.000Z", vonRolle: "leitung" }, brPauseWirkt: true } };   // Schalter an (Merkmal der Sicht, A-6)
    const lt = rendere("leitung");
    expect(lt).toContain('role="switch"');
    expect(knoepfe(lt)).toEqual(expect.arrayContaining(["Ja", "Nein", KI_STEUERUNG_TEXTE.pauseAufheben]));
    /* Nachtrag A-6 (03.12.2026): zusätzlich „Pausierung bei der Leitung verlangen“ (ohne laufende Pause, ohne offenes Verlangen). */
    expect(knoepfe(rendere("betriebsrat", undefined, frei))).toEqual([KI_STEUERUNG_TEXTE.pauseSetzen, KI_STEUERUNG_TEXTE.verlangen]);
    const pl = rendere("planer");
    expect(knoepfe(pl)).toEqual([]);
    expect(pl).not.toContain('role="switch"');
    expect(pl).toContain(KI_STEUERUNG_TEXTE.nurLesen);
  });
  it("ohne Absicht und ohne Antwort des Betriebs steht alles auf „aus“ / „noch nicht beantwortet“ — angezeigt wird keine Wirkung", () => {
    const html = rendere("leitung", undefined, {});
    expect(html).toContain(`${KI_STEUERUNG_TEXTE.haupt}: ${KI_STEUERUNG_TEXTE.aus}`);
    expect(html).toContain(KI_STEUERUNG_TEXTE.unbeantwortet);
    expect(html).not.toMatch(/F\d+[A-Z]? [^<]*: an/);
  });
  for (const rolle of ["mitarbeiter", "subplaner", "betreiber", "kunde", "gast", undefined]) {
    it(`${String(rolle)}: kein Abschnitt, auch nicht mit eingeschaltetem Prozessschalter`, () => {
      expect(rendere(rolle, "an")).toBe("");
      expect(rendere(rolle)).toBe("");
    });
  }
});

describe("Prozessschalter aus (ausdrücklich übergeben)", () => {
  for (const rolle of TRANSPARENZ_ROLLEN) {
    it(`${rolle}: nur „nicht verfügbar“ — keine Funktionsliste, keine Schalter, keine „KI“-Behauptung`, () => {
      const html = rendere(rolle, "aus");
      expect(html).toContain(KI_STEUERUNG_TEXTE.titel);
      expect(html).toContain("nicht verfügbar");
      expect(html).not.toMatch(/<button|role="switch"|F\d+ /);
      expect(html).not.toMatch(/\bKI\b|künstlich|Modell|Anbieter|Token/);
      expect(html).not.toContain("pausiert");
    });
  }
  for (const rolle of ["mitarbeiter", "subplaner", "betreiber", "kunde", "gast", undefined]) {
    it(`${String(rolle)}: kein Abschnitt, auch nicht mit Prozessschalter „aus“`, () => {
      expect(rendere(rolle, "aus")).toBe("");
    });
  }
  it("jeder Wert außer genau „an“ bleibt „nicht verfügbar“ (fail closed)", () => {
    for (const p of ["aus", "AN", true, 1, "an ", "", null, {}]) expect(rendere("leitung", p), String(p)).toContain("nicht verfügbar");
  });
});

describe("Prozessschalter an (nur im Test)", () => {
  it("Leitung bedient: Hauptschalter, Frage, Funktionen — bei aktiver Pause hebt sie sie auf, setzen kann sie nicht", () => {
    const html = rendere("leitung", "an");
    expect(html).toContain(KI_STEUERUNG_TEXTE.haupt);
    expect(html).toContain('role="switch"');
    expect(knoepfe(html)).toEqual(expect.arrayContaining(["Ja", "Nein", KI_STEUERUNG_TEXTE.pauseAufheben]));
    expect(knoepfe(html)).not.toContain(KI_STEUERUNG_TEXTE.pauseSetzen);
    expect(html).toContain("pausiert");
    expect(html).toContain(KI_STEUERUNG_TEXTE.pauseHinweisLeitung);
    const ohne = rendere("leitung", "an", { kiSteuerung: { ...STAND.kiSteuerung, pause: { aktiv: false, am: "2026-11-12T08:00:00.000Z", vonRolle: "leitung" } } });
    expect(knoepfe(ohne)).not.toContain(KI_STEUERUNG_TEXTE.pauseAufheben);
    expect(knoepfe(ohne)).not.toContain(KI_STEUERUNG_TEXTE.pauseSetzen);
  });
  it("Leitung hebt auf mit dem Stempel der gesehenen Pause (Compare-and-set), nicht blind: Klick → gesendete Änderung → Server hebt tatsächlich auf", () => {
    const stand = { kiSteuerung: { ...STAND.kiSteuerung, pause: { aktiv: true, nr: 3, am: "2026-11-11T08:00:00.000Z", vonRolle: "betriebsrat", vonPerson: "r1" } } };
    const aufrufe = [];
    const baum = KiSteuerung({ sitz: sitz("leitung", stand), akt: { ...AKT, setzeKiSteuerung: (a) => aufrufe.push(a) }, prozess: "an" });
    const finde = (n) => {                                              // Knopf „Pause aufheben“ im Elementbaum (ohne DOM)
      if (!n || typeof n !== "object") return null;
      if (Array.isArray(n)) { for (const k of n) { const r = finde(k); if (r) return r; } return null; }
      if (n.props && n.props.children === KI_STEUERUNG_TEXTE.pauseAufheben && typeof n.props.onClick === "function") return n;
      return n.props ? finde(n.props.children) : null;
    };
    const knopf = finde(baum);
    expect(knopf).not.toBeNull();
    knopf.props.onClick();
    expect(aufrufe).toEqual([{ pause: { aktiv: false, am: "2026-11-11T08:00:00.000Z", nr: 3 } }]);
    const alt = kiSteuerungLesen(stand);
    const r = kiSteuerungAnwenden(alt, aufrufe[0], { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, "2026-11-12T08:00:00.000Z");
    expect(r.stand.pause.aktiv).toBe(false);
    expect(r.ereignisse.map((e) => e.art)).toEqual(["pause-aufgehoben"]);
  });
  it("Leitung-Pause (auch die „ja“-Pause): angezeigt als pausiert; die Leitung hebt genau sie auf (Stempel), die Betriebsrat-Pause bleibt; der Betriebsrat kann zusätzlich pausieren", () => {
    const LP = { aktiv: true, nr: 1, am: "2026-11-12T08:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };
    const nurLeitung = { kiSteuerung: { ...STAND.kiSteuerung, pause: undefined, leitungPause: LP, brPauseWirkt: true } };   // Schalter an (A-6)
    delete nurLeitung.kiSteuerung.pause;
    expect(rendere("leitung", "an", nurLeitung)).toContain("pausiert");
    expect(knoepfe(rendere("leitung", "an", nurLeitung))).toContain(KI_STEUERUNG_TEXTE.pauseAufheben);
    expect(knoepfe(rendere("betriebsrat", "an", nurLeitung))).toEqual([KI_STEUERUNG_TEXTE.pauseSetzen]);
    const finde = (n) => {
      if (!n || typeof n !== "object") return null;
      if (Array.isArray(n)) { for (const k of n) { const r = finde(k); if (r) return r; } return null; }
      if (n.props && n.props.children === KI_STEUERUNG_TEXTE.pauseAufheben && typeof n.props.onClick === "function") return n;
      return n.props ? finde(n.props.children) : null;
    };
    const beide = { kiSteuerung: { ...STAND.kiSteuerung, pause: { aktiv: true, nr: 3, am: "2026-11-11T08:00:00.000Z", vonRolle: "betriebsrat", vonPerson: "r1" }, leitungPause: LP } };
    const aufrufe = [];
    finde(KiSteuerung({ sitz: sitz("leitung", beide), akt: { ...AKT, setzeKiSteuerung: (a) => aufrufe.push(a) }, prozess: "an" })).props.onClick();
    expect(aufrufe).toEqual([{ leitungPause: { aktiv: false, am: LP.am, nr: 1 } }]);
    const r = kiSteuerungAnwenden(kiSteuerungLesen(beide), aufrufe[0], { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, "2026-11-13T08:00:00.000Z");
    expect(r.stand.leitungPause.aktiv).toBe(false);
    expect(r.stand.pause).toEqual(beide.kiSteuerung.pause);
    expect(r.ereignisse.map((e) => e.art)).toEqual(["leitungspause-aufgehoben"]);
  });
  it("Betriebsrat: ausschließlich die Pause SETZEN (nie aufheben), kein Schalter", () => {
    const html = rendere("betriebsrat", "an", { kiSteuerung: { ...STAND.kiSteuerung, brPauseWirkt: true } });   // Schalter an (A-6)
    expect(knoepfe(html)).toEqual([]);                                 // pausiert: Aufheben nur durch die Leitung
    expect(html).toContain(KI_STEUERUNG_TEXTE.pauseHinweisBetriebsrat);
    expect(html).not.toContain('role="switch"');
    const ohne = rendere("betriebsrat", "an", { kiSteuerung: { ...STAND.kiSteuerung, pause: { aktiv: false, am: "2026-11-12T08:00:00.000Z", vonRolle: "leitung" }, brPauseWirkt: true } });
    expect(knoepfe(ohne)).toEqual([KI_STEUERUNG_TEXTE.pauseSetzen, KI_STEUERUNG_TEXTE.verlangen]);   // Nachtrag A-6: verlangen
    expect(knoepfe(ohne)).not.toContain(KI_STEUERUNG_TEXTE.pauseAufheben);
  });
  it("Planung: nur lesen — keine Bedienelemente außer den Aufklappbereichen", () => {
    const html = rendere("planer", "an");
    expect(knoepfe(html)).toEqual([]);
    expect(html).not.toContain('role="switch"');
    expect(html).toContain(KI_STEUERUNG_TEXTE.nurLesen);
  });
  it("alle 18 Funktionen stehen da, Zustand als Text; F7A ist lokal maskiert schaltbar (externe Modelle bleiben am Budget-Tor zu)", () => {
    const html = rendere("leitung", "an");
    for (const id of FUNKTIONEN_IDS) expect(html, id).toContain(`${id} ${FUNKTIONEN[id].name}: `);
    expect(html).toContain("F3 Ausfall-Vorschlag: an");
    expect(html).toContain("F1 Plan-Erklärer: aus");
    expect(html).not.toContain(KI_STEUERUNG_TEXTE.gesperrt);
    expect(html.match(/role="switch"/g).length).toBe(1 + FUNKTIONEN_IDS.length);   // Hauptschalter + alle 18 Funktionen
  });
  it("Wer/Wann nur als Rolle und Datum — keine Personenkennung in der Anzeige", () => {
    for (const rolle of TRANSPARENZ_ROLLEN) {
      const html = rendere(rolle, "an");
      expect(html, rolle).toContain("(Leitung)");
      expect(html, rolle).not.toMatch(/\bl1\b|\br1\b/);
    }
  });
  it("Bedienziele und Beschriftung: Schalter mit Namen, Knöpfe mit Mindestgröße 24 px", () => {
    const html = rendere("leitung", "an");
    for (const m of html.matchAll(/<button[^>]*role="switch"[^>]*>/g)) expect(m[0]).toMatch(/aria-label="[^"]+"/);
    for (const m of html.matchAll(/<button[^>]*class="btn[^>]*>/g)) expect(m[0]).toMatch(/min-width:24px;min-height:24px/);
    expect(html).toMatch(/role="status"/);
  });
});

describe("Transparenzdaten", () => {
  const zustand = kiSteuerungLesen(STAND);
  it("nur Leitung, Planung, Betriebsrat; ohne Prozessschalter nur „nicht verfügbar“", () => {
    for (const r of ["mitarbeiter", "subplaner", "betreiber", "kunde", "x", undefined, null]) expect(transparenz(zustand, r, { prozess: "an" }), String(r)).toBeNull();
    for (const r of TRANSPARENZ_ROLLEN) {
      expect(transparenz(zustand, r)).toEqual({ verfuegbar: false });
      expect(transparenz(zustand, r, { prozess: "aus" })).toEqual({ verfuegbar: false });
    }
  });
  it("Stand: Hauptschalter, Frage, Pause, je Funktion Zustand und Stempel (nur Rolle und Zeit)", () => {
    const t = transparenz(zustand, "betriebsrat", { prozess: "an" });
    expect(t.verfuegbar).toBe(true);
    expect(t.betrieb).toEqual({ an: true, am: "2026-11-10T10:00:00.000Z", vonRolle: "leitung" });
    expect(t.pause).toEqual({ aktiv: true, am: "2026-11-11T08:00:00.000Z", vonRolle: "betriebsrat", nr: 0 });
    expect(t.betriebsratFrage.antwort).toBe("ja");
    expect(t.funktionen.map((f) => f.id)).toEqual([...FUNKTIONEN_IDS]);
    expect(t.funktionen.find((f) => f.id === "F3")).toMatchObject({ an: true, vonRolle: "leitung" });
    expect(t.funktionen.find((f) => f.id === "F1")).toMatchObject({ an: false, am: null, vonRolle: null });
    expect(JSON.stringify(t)).not.toMatch(/vonPerson|"l1"|"r1"/);
  });
  it("ohne Stand: alles aus; ein unlesbarer Pausenstand zeigt Pause", () => {
    const leer = transparenz(null, "leitung", { prozess: "an" });
    expect(leer.betrieb.an).toBe(false);
    expect(leer.pause.aktiv).toBe(false);
    expect(leer.funktionen.every((f) => f.an === false)).toBe(true);
    const kaputt = transparenz(kiSteuerungLesen({ kiSteuerung: { pause: { aktiv: "x" } } }), "leitung", { prozess: "an" });
    expect(kaputt.pause.aktiv).toBe(true);
  });
  it("Datenkategorien kommen aus der Positivliste — jede Funktion nennt genau ihre Felder, nie Inhalt", () => {
    const t = transparenz(zustand, "leitung", { prozess: "an" });
    for (const f of t.funktionen) {
      const erwartet = new Set(FUNKTIONEN[f.id].felder);
      const gefunden = new Set(f.datenkategorien.flatMap((k) => k.felder.map((x) => x.feld)));
      expect([...gefunden].sort(), f.id).toEqual([...erwartet].sort());
      for (const k of f.datenkategorien) {
        expect(typeof k.text).toBe("string");
        for (const x of k.felder) expect(x.zweck, x.feld).toBe(FELDER[x.feld].zweck);
      }
      expect(f.personenbezug, f.id).toBe(FUNKTIONEN[f.id].personenbezug);
    }
    const f5 = t.funktionen.find((f) => f.id === "F5");
    expect(f5.datenkategorien).toEqual([]);
    expect(f5.fremdtext).toBe(true);
  });
  it("jedes Präfix im Feldkatalog hat einen Klartext", () => {
    const pre = new Set(Object.keys(FELDER).map((k) => k.split(".")[0]));
    for (const p of pre) expect(Object.hasOwn(KATEGORIE_TEXT, p), p).toBe(true);
  });
  it("keine ungeschützten Gesundheits- oder Namensbegriffe in den Kategorietexten (KN-1: nur expliziter Ausschluss)", () => {
    const roh = JSON.stringify(KATEGORIE_TEXT);
    expect(roh).not.toMatch(/krank|diagnose|schwanger|behinder|name\b|geburt/i);
    expect(roh.replace(/keine Gesundheitsdaten/gi, "")).not.toMatch(/gesundheit/i);
    expect(KATEGORIE_TEXT.person).toContain("Klarnamen");
    expect(KATEGORIE_TEXT.person).toContain("keine Gesundheitsdaten");
    expect(KATEGORIE_TEXT.kandidat).toContain("Klarnamen");
    expect(KATEGORIE_TEXT.kandidat).toContain("keine Gesundheitsdaten");
  });
});

describe("Quelltext", () => {
  it("die Oberfläche kennt weder Umgebung noch Prozessschalter-Namen noch Netz noch Anbieter", () => {
    for (const p of ["src/ansichten/ki-steuerung.jsx", "src/lib/ki-steuerung-aktionen.js"]) {
      const q = lies(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(q, p).not.toMatch(/process\.env|CENTRIC_|fetch\s*\(|XMLHttpRequest|anthropic|openai|claude/i);
    }
  });
  it("die Pause-Aktion schickt keinen Namen als „durch“ (der Server leitet Wer aus der Sitzung ab, nie ein Name)", () => {
    const q = lies("src/lib/ki-steuerung-aktionen.js").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(q).not.toMatch(/vorname|nachname/);
    expect(q).toMatch(/durch: "Betriebsrat"/);
  });
  it("server.mjs kennt die Steuerung nicht — der Prozessschalter ist nicht verdrahtet", () => {
    expect(lies("server.mjs")).not.toMatch(/ki-steuerung|kiSteuerung|intelligenceErlaubt|CENTRIC_KI_MODUS|intelligence\/gateway/);
  });
  /* WP-I29 (nächtlicher Lauf F4/F11/F12) ist neu und fragt die Steuerung selbst ab; die älteren Funktionen bleiben unverdrahtet. */
  const NEU_MIT_STEUERUNG = ["batch-nachtlauf.mjs"];
  it("die bestehenden Funktionen (F3, F6, F7A, F9, F15) rufen die Steuerung noch nicht — Verdrahtung ist Folgearbeit", () => {
    for (const p of ["server/lib/intelligence/funktionen", "server/funktionen"]) {
      const dir = path.join(WURZEL, p);
      for (const f of readdirSyncSafe(dir)) {
        if (NEU_MIT_STEUERUNG.includes(f)) continue;   // neue Funktionen, die die Steuerung von Anfang an anwenden (siehe nächster Test)
        expect(readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(/intelligenceErlaubt|intelligenceEntscheidung/);
      }
    }
  });
  it("neue Funktionen (WP-I29 Batch) wenden die Steuerung von Anfang an an", () => {
    for (const f of NEU_MIT_STEUERUNG) {
      expect(readFileSync(path.join(WURZEL, "server/lib/intelligence/funktionen", f), "utf8"), f).toMatch(/intelligenceErlaubt|intelligenceEntscheidung/);
    }
  });
  it("Einstellungen hängt den Abschnitt für alle außer dem Betreiber ein; die Oberfläche entscheidet je Rolle selbst", () => {
    const q = lies("src/ansichten/einstellungen.jsx");
    expect(q).toMatch(/<KiSteuerung sitz=\{sitz\} akt=\{akt\} \/>/);
  });
});

describe("FB4-11: Einheitliche BR-Pausen-Aufhebung nach Server-Regeln", () => {
  const findeAufheben = (n) => {
    if (!n || typeof n !== "object") return null;
    if (Array.isArray(n)) { for (const k of n) { const r = findeAufheben(k); if (r) return r; } return null; }
    if (n.props && n.props.children === KI_STEUERUNG_TEXTE.pauseAufheben && typeof n.props.onClick === "function") return n;
    return n.props ? findeAufheben(n.props.children) : null;
  };
  const LP = { aktiv: true, nr: 1, am: "2026-11-12T08:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };
  const BR = { aktiv: true, nr: 2, am: "2026-11-11T08:00:00.000Z", vonRolle: "betriebsrat", vonPerson: "r1" };

  it("beide Karten auf der Einstellungsseite folgen KI_RECHTE ohne Widerspruch", () => {
    expect(KI_RECHTE.leitung).toContain("pauseAufheben");
    expect(KI_RECHTE.betriebsrat).not.toContain("pauseAufheben");
    const e = { kiSteuerung: { pause: BR } };
    const ks = rendere("leitung", "an", e);
    const kg = renderToStaticMarkup(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand(e), steuern: true }));
    expect(ks).toContain(KI_STEUERUNG_TEXTE.pauseBetriebsratAktivHinweis);
    expect(ks).toContain("rechtlicher Prüfung");
    expect(ks).not.toContain(KI_STEUERUNG_TEXTE.pauseBeideAktiv);
    expect(ks).not.toContain(KI_STEUERUNG_TEXTE.pauseLeitungAktivHinweis);
    expect(knoepfe(ks)).toContain(KI_STEUERUNG_TEXTE.pauseAufheben);
    expect(kg).toContain(KI_GRUNDLAGEN_TEXTE.pauseBetriebsratHinweis);
    expect(kg).toContain(KI_STEUERUNG_TEXTE.titel);
    expect(kg).toContain("rechtlicher Prüfung");
    expect(kg).not.toContain("lässt sich hier nicht aufheben");
    expect(knoepfe(kg).some((k) => /aufheben/i.test(k))).toBe(false);
  });

  it("unterscheidet Leitungs-Pause, BR-Pause und beide zugleich; Rollenname der Vertretung wird angepasst", () => {
    const nurLp = rendere("leitung", "an", { kiSteuerung: { leitungPause: LP } });
    expect(nurLp).toContain(KI_STEUERUNG_TEXTE.pauseLeitungAktivHinweis);
    expect(nurLp).not.toContain(KI_STEUERUNG_TEXTE.pauseBetriebsratAktivHinweis);
    expect(nurLp).not.toContain(KI_STEUERUNG_TEXTE.pauseBeideAktiv);

    const beide = { kiSteuerung: { leitungPause: LP, pause: BR } };
    for (const rolle of TRANSPARENZ_ROLLEN) {
      const html = rendere(rolle, "an", beide);
      expect(html, rolle).toContain(KI_STEUERUNG_TEXTE.pauseBeideAktiv);
      expect(html, rolle).toContain(KI_STEUERUNG_TEXTE.pauseBetriebsratAktivHinweis);
      expect(html, rolle).not.toContain(KI_STEUERUNG_TEXTE.pauseLeitungAktivHinweis);
    }

    const mitVertretung = (vertretung) => ({
      ...beide,
      mitbestimmungsnachweis: { stand: 1, vertretung, vereinbarungen: [], am: "2026-12-01T08:00:00.000Z", von: "l1" },
    });
    const ksPr = rendere("leitung", "an", mitVertretung("personalrat"));
    const kgPr = renderToStaticMarkup(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand(mitVertretung("personalrat")), m: { einstellungen: mitVertretung("personalrat") }, steuern: true }));
    expect(ksPr).toContain("Pause des Personalrats");
    expect(kgPr).toContain("Pause des Personalrats");
    const ksMav = rendere("leitung", "an", mitVertretung("mav"));
    const kgMav = renderToStaticMarkup(h(KiGrundlagenAnsicht, { z: kiGrundlagenZustand(mitVertretung("mav")), m: { einstellungen: mitVertretung("mav") }, steuern: true }));
    expect(ksMav).toContain("Pause der Mitarbeitervertretung");
    expect(kgMav).toContain("Pause der Mitarbeitervertretung");
  });

  it("unlesbare BR-Pause und Leitungs-Pause: Hinweis „nicht lesbar“, Aufheben ohne Stempel (Server nimmt es an)", () => {
    for (const [feld, hinweis] of [["pause", KI_STEUERUNG_TEXTE.pauseBetriebsratUnlesbarHinweis], ["leitungPause", KI_STEUERUNG_TEXTE.pauseLeitungUnlesbarHinweis]]) {
      const e = { kiSteuerung: { [feld]: "kaputt" } };
      const html = rendere("leitung", "an", e);
      expect(html, feld).toContain(hinweis);
      const aufrufe = [];
      findeAufheben(KiSteuerung({ sitz: sitz("leitung", e), akt: { ...AKT, setzeKiSteuerung: (a) => aufrufe.push(a) }, prozess: "an" })).props.onClick();
      expect(aufrufe, feld).toEqual([{ [feld]: { aktiv: false } }]);
      const r = kiSteuerungAnwenden(kiSteuerungLesen(e), aufrufe[0], { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, "2026-12-01T09:00:00.000Z");
      expect(r.stand[feld].aktiv, feld).toBe(false);
    }
  });
});

import { readdirSync } from "node:fs";
function readdirSyncSafe(d) { try { return readdirSync(d).filter((f) => /\.(mjs|js)$/.test(f)); } catch { return []; } }
