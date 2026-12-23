/* ==========================================================================
   WP-40 Browser-Abnahme: der Teil, der ohne Browser belegbar ist.

   Das Skript pruefungen/browser/wcag-wp40.mjs misst im Browser (1.4.10 Reflow, 2.5.8 Zielgröße, 2.4.11 Fokus nicht
   verdeckt, 3.3.1 Fehlertext) und ist wie die übrigen Browserproben kein CI-Bestandteil. Hier steht, was ohne Layout-Engine
   geprüft werden kann: die Bewertungsfunktionen (wcag-kern.mjs, abnahme-kern.mjs), die Verknüpfung der Fehlertexte im
   Markup (Field, Fehlerband, Krankmeldung, Antrag, Person hinzufügen) und die Verdrahtung des Skripts.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { verdecktDurchFest, verdecktAnteil, fehlerAmFormular, zulaessigerRollbereich } from "./browser/wcag-kern.mjs";
import { zielgroessenBefunde, reflowOk, fehlertextOk } from "./browser/abnahme-kern.mjs";
import { Field, Feldfehler, Inp, Planzelle, Seg } from "../src/ui/bausteine.jsx";
import { Fehlerband } from "../src/gestalt/ansichten.jsx";

const LIES = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const FENSTER = { w: 360, h: 740 };

describe("2.4.11 Fokus nicht verdeckt: Bewertung", () => {
  const unten = { l: 0, t: 660, r: 360, b: 740 };            // feste untere Leiste
  const kopf = { l: 0, t: 0, r: 360, b: 56 };                // feste Kopfleiste
  it("Element ganz unter der unteren Leiste ist verdeckt", () => {
    expect(verdecktDurchFest({ l: 20, t: 680, r: 120, b: 720 }, [unten], FENSTER)).toBe(true);
  });
  it("Element ganz unter zwei Leisten, jede deckt einen Teil, ist verdeckt", () => {
    const a = { l: 0, t: 100, r: 180, b: 200 }, b = { l: 180, t: 100, r: 360, b: 200 };
    expect(verdecktDurchFest({ l: 100, t: 120, r: 260, b: 180 }, [a, b], FENSTER)).toBe(true);
  });
  it("teilweise verdecktes Element gilt nicht als ganz verdeckt (2.4.11), der Anteil wird ausgewiesen", () => {
    const r = { l: 20, t: 640, r: 120, b: 700 };
    expect(verdecktDurchFest(r, [unten], FENSTER)).toBe(false);
    const a = verdecktAnteil(r, [unten]);
    expect(a).toBeGreaterThan(0.5); expect(a).toBeLessThan(1);
  });
  it("freies Element, keine Überlagerung, Element außerhalb des Fensters", () => {
    expect(verdecktDurchFest({ l: 20, t: 300, r: 120, b: 340 }, [unten, kopf], FENSTER)).toBe(false);
    expect(verdecktDurchFest({ l: 20, t: 300, r: 120, b: 340 }, [], FENSTER)).toBe(false);
    expect(verdecktDurchFest({ l: 20, t: 900, r: 120, b: 940 }, [unten], FENSTER)).toBe(false);
    expect(verdecktDurchFest(null, [unten], FENSTER)).toBe(false);
  });
});

describe("3.3.1 Fehlertext am Formular: Bewertung", () => {
  const feldVerbunden = { id: "bis", beschreibt: "krank-fehler", ungueltig: true }, feldOhne = { id: "bis", beschreibt: "", ungueltig: false };
  it("Text, Kennung und Verbindung: bestanden", () => {
    expect(fehlerAmFormular([{ id: "krank-fehler", text: "Bis liegt vor Von. Bitte den Zeitraum prüfen." }], [feldOhne, feldVerbunden])).toEqual({ ok: true, art: "ok" });
  });
  it("Verbindung unter mehreren ids in aria-describedby wird erkannt", () => {
    expect(fehlerAmFormular([{ id: "e1", text: "Bitte Vor- und Nachnamen angeben." }], [{ beschreibt: "hinweis-1 e1" }]).ok).toBe(true);
  });
  it("ohne Text: durchgefallen, auch bei Symbol oder Farbe allein", () => {
    expect(fehlerAmFormular([], [feldVerbunden]).art).toBe("kein-text");
    expect(fehlerAmFormular([{ id: "x", text: "!" }], [{ beschreibt: "x" }]).art).toBe("kein-text");
    expect(fehlerAmFormular(undefined, undefined).art).toBe("kein-text");
  });
  it("mit Text, aber ohne Kennung: nicht verbindbar", () => {
    expect(fehlerAmFormular([{ id: "", text: "Bitte den Zeitraum prüfen." }], [feldVerbunden]).art).toBe("keine-kennung");
  });
  it("mit Text und Kennung, aber kein Feld verweist darauf: nicht verbunden", () => {
    expect(fehlerAmFormular([{ id: "krank-fehler", text: "Bitte den Zeitraum prüfen." }], [feldOhne]).art).toBe("nicht-verbunden");
    expect(fehlerAmFormular([{ id: "krank-fehler", text: "Bitte den Zeitraum prüfen." }], [{ beschreibt: "krank-fehler-2" }]).art).toBe("nicht-verbunden");
  });
  it("die Textprüfung ist die gemeinsame aus abnahme-kern", () => {
    expect(fehlertextOk(["Bitte den Zeitraum prüfen."])).toBe(true);
    expect(fehlertextOk(["!"])).toBe(false);
  });
});

describe("1.4.10 und 2.5.8: Bewertung (gemeinsamer Kern)", () => {
  it("Reflow: 320 px Fenster, Seite 321 besteht (Rundung), 340 nicht", () => {
    expect(reflowOk(321, 320)).toBe(true); expect(reflowOk(340, 320)).toBe(false);
  });
  it("Rollbereich: nur Container mit overflow-x auto/scroll, selbst nicht breiter als das Fenster", () => {
    expect(zulaessigerRollbereich({ overflowX: "auto", scrollBreite: 900, klientBreite: 320, fensterBreite: 320 })).toBe(true);
    expect(zulaessigerRollbereich({ overflowX: "visible", scrollBreite: 900, klientBreite: 320, fensterBreite: 320 })).toBe(false);
    expect(zulaessigerRollbereich({ overflowX: "auto", scrollBreite: 900, klientBreite: 900, fensterBreite: 320 })).toBe(false);
    expect(zulaessigerRollbereich(null)).toBe(false);
  });
  it("Zielgröße: 20x20 allein besteht (Abstand), mit Nachbar im 24-px-Kreis fällt es durch, 24x24 besteht", () => {
    expect(zielgroessenBefunde([{ id: "a", x: 0, y: 0, w: 20, h: 20 }], 24)).toEqual([]);   // Abstandsausnahme: kein Nachbar im Kreis
    expect(zielgroessenBefunde([{ id: "a", x: 0, y: 0, w: 20, h: 20 }, { id: "b", x: 21, y: 0, w: 40, h: 40 }], 24).map((z) => z.id)).toEqual(["a"]);
    expect(zielgroessenBefunde([{ id: "a", x: 0, y: 0, w: 24, h: 24 }, { id: "b", x: 25, y: 0, w: 24, h: 24 }], 24)).toEqual([]);
  });
});

describe("3.3.1 im Markup: Fehlertext mit dem Feld verbunden", () => {
  it("Field behält ein vorhandenes aria-describedby des Feldes und hängt den Hinweis an", () => {
    const html = renderToStaticMarkup(h(Field, { label: "Bis", hint: "Letzter Tag" }, h(Inp, { type: "date", "aria-describedby": "krank-fehler" })));
    const m = html.match(/aria-describedby="([^"]*)"/);
    expect(m).not.toBeNull();
    const ids = m[1].split(/\s+/);
    expect(ids).toContain("krank-fehler");
    expect(ids.length).toBe(2);
  });
  it("Fehlerband trägt role=alert und, wenn angegeben, eine id", () => {
    const mit = renderToStaticMarkup(h(Fehlerband, { id: "antrag-fehler" }, "Ende vor Beginn."));
    expect(mit).toContain('id="antrag-fehler"'); expect(mit).toContain('role="alert"');
    expect(renderToStaticMarkup(h(Fehlerband, {}, "Text"))).not.toContain("id=");
  });
  it("Krankmeldung: Meldung hat id, beide Datumsfelder verweisen darauf, Ende ist als ungültig markiert", () => {
    const q = LIES("src/ansichten/krankmeldung.jsx");
    expect(q).toContain('<div id="krank-fehler" role="alert"');
    expect(q.match(/aria-describedby=\{fehler \? "krank-fehler" : undefined\}/g)).toHaveLength(2);
    expect(q).toContain('aria-invalid={fehler ? "true" : undefined}');
  });
  it("Antrag auf dem Telefon: Fehlerband mit id, Von und Bis verweisen darauf", () => {
    const q = LIES("src/ansichten/mobil.jsx");
    expect(q).toContain('<Fehlerband id="antrag-fehler">');
    expect(q.match(/aria-describedby=\{antragFehler \? "antrag-fehler" : undefined\}/g)).toHaveLength(2);
  });
  it("Person hinzufügen: Meldung hat id, beide Namensfelder verweisen darauf", () => {
    const q = LIES("src/ansichten/personal.jsx");
    expect(q).toContain('id="neu-person-fehler" role="alert"');
    expect(q.match(/aria-describedby=\{neuFehler \? "neu-person-fehler" : undefined\}/g)).toHaveLength(2);
  });
});

/* P2-11 Option A (Betreiberentscheidung 2026-11-18): zugängliche Namen enthalten den sichtbaren Text, kein Knopf im
   Knopf, die axe-Ausnahmen dazu sind gestrichen. Der Browser-axe-Lauf (e2e/, CI) ist das Gate; hier steht der Teil
   ohne Layout-Engine. `woerter` bildet die Wortzerlegung von axe 4.14 (label-content-name-mismatch) nach: Klammerinhalt
   entfällt, alles außer Buchstaben und Ziffern trennt, Kleinschreibung; der sichtbare Text muss als zusammenhängende
   Wortfolge im Namen stehen. */
const woerter = (s) => s.normalize("NFKD").replace(/\([^()]*\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ")
  .toLowerCase().split(/\s+/).filter(Boolean);
const imNamen = (sichtbar, name) => {
  const a = woerter(sichtbar), b = woerter(name);
  for (let i = 0; i + a.length <= b.length; i++) if (a.every((w, j) => w === b[i + j])) return true;
  return a.length === 0;
};

describe("WP-40 P2-11: sichtbarer Text im zugänglichen Namen (WCAG 2.5.3), kein Knopf im Knopf (4.1.2)", () => {
  const rahmen = LIES("src/gestalt/rahmen.jsx"), mobil = LIES("src/ansichten/mobil.jsx");
  const monat = LIES("src/ansichten/monatsplan.jsx"), woche = LIES("src/ansichten/wochenliste.jsx");
  const einsatz = LIES("src/ansichten/einsatzplan.jsx"), personal = LIES("src/ansichten/personal.jsx");
  const lage = LIES("src/ansichten/lagebild.jsx");

  it("Nachbildung der axe-Wortfolge: alter Name fällt durch, neuer besteht", () => {
    expect(imNamen("Suchen … Strg K", "Suchen (Strg K)")).toBe(false);
    expect(imNamen("Suchen … Strg K", "Suchen, Strg K")).toBe(true);
    expect(imNamen("Suchen …", "Suchen, Strg K")).toBe(true);
    expect(imNamen("IS", "Konto: Ines Sommer")).toBe(false);
    expect(imNamen("IS", "IS, Konto Ines Sommer")).toBe(true);
    expect(imNamen("So 01", "Tag · So, 1. November 2026")).toBe(false);
    expect(imNamen("So 01", "Tag · So, 01. November 2026")).toBe(true);
    expect(imNamen("Fei 01", "Tag · Fei, 01. November 2026 · Allerheiligen · Sonntag")).toBe(true);
    expect(imNamen("3/4", "So, 1. November 2026 · Frühdienst · 3 von 4")).toBe(false);
    expect(imNamen("3/4", "3/4 · So, 1. November 2026 · Frühdienst · 3 von 4")).toBe(true);
    expect(imNamen("FD 2 ab", "FD 2 ab · So, 1. November 2026 · Station A · Frühdienst · 2 abwesend")).toBe(true);
  });

  it("Kopfleiste: Suchknopf ohne Klammer, mit Tastenkürzel; Kontoknopf beginnt mit den sichtbaren Initialen", () => {
    expect(rahmen).toContain('className="suchknopf" onClick={onSuche} aria-label="Suchen, Strg K"');
    expect(rahmen).toContain('aria-keyshortcuts="Control+K Meta+K"');
    expect(rahmen).not.toContain("Suchen (Strg K)");
    expect(rahmen).toContain("aria-label={`${konto.kurz}, Konto ${konto.name}`}");
    expect(rahmen).toMatch(/className="avatarknopf"[\s\S]{0,200}>\{konto\.kurz\}<\/button>/);
  });

  it("Mein Plan: die Karte „Zeiten bestätigen“ ist der einzige Knopf, die Zeile darin hat kein onClick", () => {
    const stelle = mobil.slice(mobil.indexOf('<MKarte ton="warn" onClick={() => oeffnen("zeiten")}>'));
    const zeile = stelle.slice(0, stelle.indexOf("</MKarte>"));
    expect(zeile).toContain("<MZeile");
    expect(zeile).not.toContain("onClick={() => {}}");
    expect((zeile.match(/onClick=/g) || []).length).toBe(1);
  });

  it("Personal und Personaleinsatz: Personenzelle heißt, was sichtbar steht; Tageszelle beginnt mit dem Kürzel", () => {
    for (const q of [personal, einsatz]) {
      expect(q).toMatch(/<td (className="einsatz-name" )?\{\.\.\.klickbar\(\(\) => oeffnePerson\(p\.id\)\)\}/);   // WP-21 Teil 6: im Personaleinsatz trägt die Zelle eine Klasse für die Kartenform auf dem Telefon
      expect(q).not.toContain("${p.vorname} öffnen`");
    }
    expect(einsatz).toContain("`${zelleKurz(map[t.dienstId], t.abwesenheit)}${p.nachname}, ${p.vorname} am ${fKurz(d)}:");
    expect(einsatz).toMatch(/const k = abw \? abwArt\(abw\.art\)\.kurz : da \? da\.kurz : "";/);
  });

  it("Lagebild: Achtungszeile ohne eigenen Namen (Titel und Datum sind der Name)", () => {
    const stelle = lage.slice(lage.indexOf('className="achtungszeile'), lage.indexOf('<span className="t">'));
    expect(stelle).toContain("klickbar(");
    expect(stelle).not.toContain("`${fKurz(b.datum)}: ${b.titel}`");
  });

  it("Monatsplan: Kopf-, Einheits- und Besetzungszellen beginnen mit ihrem sichtbaren Text", () => {
    expect(monat).toContain("{...zelleBedienbar(() => oeffneTag(d), kopfName(d, fei, eng))}");
    expect(monat).toContain('return `Tag · ${fei ? "Fei" : DOW[dow(d)]}, ${pad(t.getDate())}. ${MON[t.getMonth()]} ${t.getFullYear()}`');
    expect(monat).toContain('`${da ? `${da.kurz}${fehlt > 0 ? ` ${fehlt} ab` : ""} · ` : ""}${fLang(d)} · ${e.name}');
    expect(monat).toContain("`${b.anzahl}/${sollAnzeige(b)} · ${fLang(d)} · ${da.name} · ${besetztText(b)}");
    /* Sichtbarer Kopf: Wochentag bzw. „Fei“ und die zweistellige Tageszahl. */
    expect(monat).toContain('{fei ? "Fei" : DOW[dow(d)]}</div>');
    expect(monat).toContain("{pad(pISO(d).getDate())}</div>");
    /* axe setzt den sichtbaren Text der Kinder ohne Trenner zusammen („So01“, „F1 ab“): ein Leerzeichen dazwischen. */
    expect(monat).toMatch(/\{fei \? "Fei" : DOW\[dow\(d\)\]\}<\/div>\s*\{\/\*[\s\S]*?\*\/\}\s*\{" "\}<div/);
    expect(LIES("src/ui/bausteine.jsx")).toContain('{unten && <>{" "}<div className="unten">{unten}</div></>}');
  });

  it("Planzelle rendert Kürzel und Zusatz mit Leerzeichen dazwischen, ohne Zusatz unverändert", () => {
    const da = { name: "Frühdienst", kurz: "F", farbe: "#336699" };
    expect(renderToStaticMarkup(h(Planzelle, { da, unten: "1 ab" }))).toContain('<div class="oben">F</div> <div class="unten">1 ab</div>');
    expect(renderToStaticMarkup(h(Planzelle, { da }))).toContain('<div class="oben">F</div></div>');
  });

  it("Wochenliste: die Karte öffnet per Maus, Bedienelement ist die Kopfzeile mit genau ihrem sichtbaren Text", () => {
    expect(woche).toContain("<Card key={d} onClick={() => oeffneTag(d)}");
    expect(woche).not.toMatch(/<Card key=\{d\} \{\.\.\.klickbar/);
    expect(woche).toContain('`${pISO(d).getDate()}. ${DOW_LANG[dow(d)]}${fei ? `, ${fei}` : ""}${istHeute ? ", heute" : ""}${t ? `, ${t.text}` : ""}`)}');
    expect(woche).toContain("onClick={undefined}");
    expect(woche).toContain('{" "}<span style={{ fontSize: 13.5, color: C.dim }}>{DOW_LANG[dow(d)]}</span>');
    expect(woche).toContain('{fei && <>{" "}<Pill size="sm" tone="warn">{fei}</Pill></>}');
    expect(woche).toContain('{istHeute && <>{" "}<Pill size="sm" tone="accent">heute</Pill></>}');
  });

  it("Wochenliste (2.4.7): Fokusrahmen der Kopfzeile liegt innen, weil die Karte mit overflow:hidden abschneidet", () => {
    const stelle = woche.slice(woche.indexOf("<Card key={d} onClick"), woche.indexOf("<span style={{ fontSize: 19"));
    expect(stelle).toContain('overflow: "hidden"');
    expect(stelle).toMatch(/onClick=\{undefined\}[\s\S]*style=\{\{ outlineOffset: -3,/);
    /* Inline schlägt die globale Regel :focus-visible{outline-offset:2px}, solange dort kein !important steht. */
    expect(LIES("src/App.jsx")).not.toMatch(/outline-offset:[^;}]*!important/);
  });

  it("vorsorglich: Zeitachse, Jahresansicht, Bereitschaft, offene Krankmeldungen mit sichtbarem Text im Namen", () => {
    const zeit = LIES("src/ansichten/zeitachse.jsx"), jahr = LIES("src/ansichten/jahresansicht.jsx");
    const ber = LIES("src/ansichten/bereitschaft.jsx"), krank = LIES("src/ansichten/krankmeldungen-offen.jsx");
    expect(zeit).toContain('`${DOW[dow(d)]} ${Number(d.slice(8))}${fei ? " Feiertag" : ""}${eng ? " knapp" : ""} · ${fKurz(d)} öffnen`');
    expect(zeit).toContain('{fei && <>{" "}<div style={{ fontSize: 10, color: C.danger }}>Feiertag</div></>}');
    expect(zeit).not.toContain("klickbar(() => oeffneTag(d), `${fKurz(d)} öffnen`)");
    expect(jahr).toContain("<div {...klickbar(() => oeffnePerson(p.id))}");
    expect(ber).toContain("{...klickbar(() => oeffneTag(t.datum))}");
    expect(krank).toContain("aria-label={`Tag öffnen: ${fKurz(v.datum)} in der Planung`}>Tag öffnen</Btn>");
    expect(imNamen("Tag öffnen", "Tag 19.11. in der Planung öffnen")).toBe(false);
    expect(imNamen("Tag öffnen", "Tag öffnen: 19.11. in der Planung")).toBe(true);
    expect(imNamen("Mo 19 Feiertag", "Mo 19 Feiertag · 19.11. öffnen")).toBe(true);
  });

  it("axe-Ausnahmen: die Liste ist ganz leer (P2-11 Option A, keine neue Ausnahme)", () => {
    expect(JSON.parse(LIES("e2e/axe-ausnahmen.json")).ausnahmen).toEqual([]);
  });
});

describe("Verdrahtung des Browser-Skripts", () => {
  const skript = LIES("pruefungen/browser/wcag-wp40.mjs"), paket = JSON.parse(LIES("package.json")), ci = LIES(".github/workflows/pruefung.yml");
  it("läuft nur gegen die eigene Maschine, ohne Staging und Produktion", () => {
    expect(skript).toContain("istLoopback(BASE)");
    expect(skript).toMatch(/127\.0\.0\.1/);
    expect(skript).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)[a-z]/i);
  });
  it("beendet sich mit Exit 1 bei Befunden und meldet jeden Befund einzeln", () => {
    expect(skript).toContain("await ende(befunde.length ? 1 : 0)");
    expect(skript).toMatch(/BEFUND \[\$\{k\}\] \$\{t\}/);
  });
  it("deckt die vier Rollen, die vier Breiten und die vier Kriterien ab", () => {
    for (const r of ["mitarbeiter", "planer", "leitung", "subplaner"]) expect(skript).toContain(`"${r}"`);
    expect(skript).toContain('"320,360,390,768"');
    for (const k of ["reflow", "ziele", "fokus", "fehler"]) expect(skript).toContain(`"${k}"`);
  });
  it("die Formulare Stempel, Korrektur, Krankmeldung, Person hinzufügen sind vorgesehen", () => {
    for (const t of ["Stempel (Absage)", "Korrektur", "Krankmeldung", "Person hinzufügen"]) expect(skript).toContain(t);
  });
  it("npm-Skript für den Browserlauf vorhanden, aber nicht in der Kette pruefung und nicht in der CI", () => {
    expect(paket.scripts["pruefung:wcag-wp40-browser"]).toBe("node pruefungen/browser/wcag-wp40.mjs");
    expect(paket.scripts.pruefung).not.toContain("wcag-wp40-browser");
    expect(ci).not.toContain("wcag-wp40-browser");
  });
  it("das Unit-Skript steht in der Kette pruefung vor der Sammelprüfung und in der CI", () => {
    expect(paket.scripts["pruefung:wcag-wp40"]).toBe("vitest run pruefungen/wcag-wp40.test.js");
    expect(paket.scripts.pruefung.trim().endsWith("npm run pruefung:wcag-wp40 && npm run pruefung:sammelpruefung")).toBe(true);
    expect(ci).toContain("pruefung:wcag-wp40");
  });
});

describe("WP-40 1.4.10 bei 320 px: Überschrift bricht zu lange Wörter, Browser-Spec liegt in der Suite", () => {
  it("v4AppStil bricht h1.titel (Belastungsverteilung: 336 px Text in 310 px Platz)", async () => {
    const { v4AppStil } = await import("../src/v4/app-stil.js");
    expect(v4AppStil()).toMatch(/html\[data-v4-app\] h1\.titel\{[^}]*overflow-wrap:break-word/);
  });
  it("v4AppStil macht .scrollbereich zum Bezugsrahmen (sr-only-Spaltenkopf verbreiterte Personal um 676 px)", async () => {
    const { v4AppStil } = await import("../src/v4/app-stil.js");
    expect(v4AppStil()).toMatch(/:root\[data-v4-app\] \.scrollbereich\{[^}]*position:relative/);
  });
  it("e2e/wcag-320.spec.mjs misst Reflow aller Leitungsansichten und Tab-Stopps der geschlossenen Schublade bei 320 px", () => {
    const spec = LIES("e2e/wcag-320.spec.mjs");
    expect(spec).toContain("const BREITE = 320");
    expect(spec).toContain("1.4.10");
    expect(spec).toContain("2.4.11");
    expect(spec).toMatch(/dok\.scrollWidth - vw/);
    expect(spec).toContain('closest(".seitenleiste")');
  });
});

describe("WP-40 B4/B5/B6: Feldfehler/Field, Seg-Gruppe und Zugänge-Gruppe", () => {
  it("B4: Feldfehler übernimmt optionale id ohne leeres id-Attribut", () => {
    const mit = renderToStaticMarkup(h(Feldfehler, { id: "f-1", text: "Pflichtfeld fehlt." }));
    expect(mit).toContain('id="f-1"');
    expect(mit).toContain('role="alert"');
    const ohne = renderToStaticMarkup(h(Feldfehler, { text: "Pflichtfeld fehlt." }));
    expect(ohne).not.toContain("id=");
    expect(renderToStaticMarkup(h(Feldfehler, { id: "f-1", text: "" }))).toBe("");
  });

  it("B4: Field verknüpft fehler per stabiler useId-id mit aria-describedby und aria-invalid", () => {
    const html = renderToStaticMarkup(h(Field, { label: "Bis", hint: "Letzter Tag", fehler: "Bitte Zeitraum prüfen." },
      h(Inp, { type: "date", "aria-describedby": "extern-1" })));
    const alertId = html.match(/<div id="([^"]+)" role="alert"/);
    const input = html.match(/<input[^>]*>/);
    expect(alertId).not.toBeNull();
    expect(input).not.toBeNull();
    expect(input[0]).toContain('aria-invalid="true"');
    const desc = input[0].match(/aria-describedby="([^"]*)"/)?.[1].split(/\s+/) || [];
    expect(desc).toContain("extern-1");
    expect(desc).toContain(alertId[1]);
    expect(desc.length).toBe(3);
    expect(fehlerAmFormular([{ id: alertId[1], text: "Bitte Zeitraum prüfen." }],
      [{ beschreibt: desc.join(" "), ungueltig: true }])).toEqual({ ok: true, art: "ok" });
  });

  it("B4: Field ohne fehler setzt weder aria-invalid noch alert und erhält aria-invalid vom Kind", () => {
    const leer = renderToStaticMarkup(h(Field, { label: "Name" }, h(Inp, {})));
    expect(leer).not.toContain("aria-invalid=");
    expect(leer).not.toContain('role="alert"');
    const kind = renderToStaticMarkup(h(Field, { label: "Name" }, h(Inp, { "aria-invalid": "true" })));
    expect(kind).toContain('aria-invalid="true"');
    expect(kind).not.toContain('role="alert"');
  });

  it("B5: Seg mit gruppe=true rendert role=group + aria-pressed statt tablist/tab; Standard bleibt tablist", () => {
    const gruppeHtml = renderToStaticMarkup(h(Seg, {
      value: "b",
      onChange: () => {},
      gruppe: true,
      label: "Ansicht wählen",
      panelId: "panel-x",
      options: [{ id: "a", label: "A" }, { id: "b", label: "B", controls: "panel-b" }],
    }));
    expect(gruppeHtml).toContain('<div class="seg" role="group" aria-label="Ansicht wählen">');
    expect(gruppeHtml).toContain('aria-pressed="false"');
    expect(gruppeHtml).toContain('aria-pressed="true"');
    expect(gruppeHtml).not.toContain('role="tab"');
    expect(gruppeHtml).not.toContain("aria-selected");
    expect(gruppeHtml).not.toContain("aria-controls");
    expect(gruppeHtml).not.toContain('tabindex="-1"');

    const standardHtml = renderToStaticMarkup(h(Seg, {
      value: "b",
      onChange: () => {},
      options: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
    }));
    expect(standardHtml).toContain('<div class="seg" role="tablist">');
    expect(standardHtml).toContain('role="tab"');
    expect(standardHtml).toContain('aria-selected="true"');
  });

  it("B6: main.jsx „Welche Zugänge brauchst du?“ ist role=group mit aria-labelledby und aria-describedby", () => {
    const main = LIES("src/main.jsx");
    expect(main).toContain('<div id="zugaenge-titel"');
    expect(main).toContain('<div id="zugaenge-hinweis"');
    expect(main).toContain('role="group" aria-labelledby="zugaenge-titel" aria-describedby="zugaenge-hinweis"');
    expect(main).not.toMatch(/<label[^>]*>Welche Zugänge brauchst du\?<\/label>/);
  });
});

describe("WP-40: Absagen dunkler Wege lassen die Seite zur Ruhe kommen", () => {
  it("main.jsx und speicher.js lesen den Rumpf auch bei 403/404", () => {
    const main = LIES("src/main.jsx");
    expect(main).not.toMatch(/a\.ok \? a\.json\(\) : null/);
    expect(main.match(/a\.json\(\)\.then\(\(d\) => \(a\.ok \? d : null\)\)/g)).toHaveLength(2);
    const sp = LIES("src/speicher.js");
    const stelle = sp.indexOf('fetch("/kalender/umstellung"');
    expect(sp.slice(stelle, stelle + 160)).toContain("await rumpfVerwerfen(a)");
  });
});
