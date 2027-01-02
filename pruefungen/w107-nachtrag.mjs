/* ==========================================================================
   W107 (Regel des Koordinators, 04.12.2026): Zuordnung der elf UI-Dateien, die bis W107 ohne Eintrag in ZUORDNUNG
   (werkzeug/v4-inventar.mjs) in „Querschnitt/Bausteine“ fielen. Jede gehört zu der Hauptansicht, über die sie in
   src/app/navigation.js bzw. im Routing erreichbar ist; bei mehreren Wegen gilt der erste Navigationsweg (Tabelle mit
   Beleg: Kommentar an ZUORDNUNG in werkzeug/v4-inventar.mjs).

   Bestehendes Muster (WP-I16, NEU_SEIT_BASIS in v4-3b-querschnitt-1/-2): Eine Datei, die es auf der Basis eines Schnitts
   nicht gab, steht nicht in der Fixture und nicht in der festen Tabelle (dort gibt es keinen alten Wert); stattdessen
   wird sie hier je Zeile fest geführt und streng geprüft: in der Zeile, ohne jedes Form- und Farbliteral, genau die
   festgehaltenen Radiusstufen, nicht in der Fixture. Die zehn Dateien verlassen damit die Ausnahmeliste der
   Querschnittszeile und stehen in der Liste ihrer Zeile (keine Prüfung entfällt, sie wandert mit).

   Abweichung vom Wortlaut „alle elf neu seit der Basis“: src/ansichten/schichtmodelle.jsx (IMP-6, 20.11.) liegt auf
   der Basis b2a42a7f der Zeile Plan/Dienstplan byte-gleich vor (heute unverändert) und stand bisher in beiden
   Querschnitt-Schnitten der Fixture. Sie wird deshalb nicht als „nicht in der Fixture“ geführt, sondern als
   VERSCHOBEN_W107: in der Fixture von den Querschnitt-Schnitten nach Plan/Dienstplan, Eintrag byte-gleich. Die
   Rückrechnung fruehereOhneW107 nimmt genau diese Verschiebung zurück; danach gilt die alte Prüfsumme der früheren
   Schnitte (v4-3b-selbsttest.test.js) unverändert.
   ========================================================================== */
import { hauptansicht } from "../werkzeug/v4-inventar.mjs";
import { stufenIn, sha256 } from "./v4-radiusstufen.mjs";

/** Je Zeile: Datei → Radiusstufen im heutigen Quelltext (Reihenfolge wie im Quelltext). */
export const NEU_SEIT_BASIS_W107 = Object.freeze({
  Einstieg: Object.freeze({ "src/konto.jsx": Object.freeze(["mittel", "pille", "mittel", "gross", "gross", "gross"]) }),
  "Plan/Dienstplan": Object.freeze({
    "src/ansichten/anheftungen.jsx": Object.freeze([]),
    "src/ansichten/monatsplan-personen.jsx": Object.freeze(["pille"]),
    "src/ansichten/planer-steuerung.jsx": Object.freeze([]),
    "src/ansichten/planer-vorschlag.jsx": Object.freeze([]),
    "src/ansichten/schichtmodelle.jsx": Object.freeze([]),
  }),
  Personal: Object.freeze({ "src/ansichten/arbeitszeitverteilung.jsx": Object.freeze([]), "src/ansichten/eigenzugang.jsx": Object.freeze([]), "src/ansichten/s34a.jsx": Object.freeze([]), "src/ansichten/urlaubsanspruch.jsx": Object.freeze([]), "src/ansichten/urlaubsfristen.jsx": Object.freeze([]), "src/ansichten/zugangsuebergang.jsx": Object.freeze([]) }),
  Import: Object.freeze({ "src/ansichten/import-schicht.jsx": Object.freeze([]) }),
  "Einstellungen/Verwaltung": Object.freeze({
    "src/ansichten/einladungen-stapel.jsx": Object.freeze([]),   // 18.12.2026: Karte „Viele Personen einladen“ (Verwaltung › Einladungen), nur vorhandene Bausteine
    "src/ansichten/entwurfsmodell-steuerung.jsx": Object.freeze(["klein"]),   // 17.12.2026: Karte „Freigabemodell mit Entwurf“ (Verwaltung › Einstellungen)
    "src/ansichten/ki-steuerung.jsx": Object.freeze([]),
    "src/ansichten/resturlaub-hinweise.jsx": Object.freeze([]),
    "src/ansichten/supportzugriff.jsx": Object.freeze(["mittel"]),   // M22 W13 (§ 19, 22.12.2026)
  }),
  /* W215 (06.12.2026): +eine Radiusstelle (Fehlerkasten der Karten Vertragsdaten und Aufbewahrungsregister, wie die der Betreiberfreigabe). */
  /* Variante A (12.12.2026 19:00 Nr. 6): +1 „mittel“ (Fehlerhinweis der Karte Identitätsklärung, wie die Lohnfreigabe-Karte). */
  Betreiberkonsole: Object.freeze({
    "src/ansichten/betreiber-governance.jsx": Object.freeze([]),   // FB6-14 (20.12.2026)
    "src/ansichten/betreiber-ki-kosten.jsx": Object.freeze([]),   // W-KIM-04 (28.12.2026)
    "src/ansichten/betreiber-ki-loeschkontrolle.jsx": Object.freeze([]),   // M22 W10 (§ 6, 22.12.2026)
    "src/ansichten/betreiberdienstmodelle.jsx": Object.freeze([]),   // FB6-08 (20.12.2026)
    "src/ansichten/betreibergrosskunden.jsx": Object.freeze(["klein", "klein", "klein"]),   // W62-W65 Sammelintegration (19.12.2026)
    "src/ansichten/betreibermeldungen.jsx": Object.freeze([]),
    "src/ansichten/betreiberrabatte.jsx": Object.freeze([]),   // W62-W65 Sammelintegration (19.12.2026)
    "src/ansichten/einrichtungszugriff.jsx": Object.freeze(["pille", "mittel"]),   // W62-W65 Sammelintegration (19.12.2026)
    "src/ansichten/lohnfreigabe-freigaben.jsx": Object.freeze(["mittel", "mittel", "mittel", "klein", "mittel"]),   // W-KI-06 + REV-930 P3-4 (28.12.2026): KI-Datenschutzhinweis vor Buchung (var(--v4-r-klein) + bestehende Tokens)
  }),
});

/** W109 (Opus, niedrig): Inline-Stile (style={{…}}, Zählung von werkzeug/v4-inventar.mjs) je W107-Datei, festgehalten zum
 *  Umzug. Vorher steckten sie in der gepinnten Summe der Querschnittszeile (565 → 388, −177); jetzt prüft jede Zielzeile
 *  (Plan, Personal, Einstellungen, Import, Betreiber; Einstieg zusätzlich zu seiner Summe 349) ihre Dateien einzeln. Die
 *  Summe der zehn ohne konto.jsx ist 120. Ein Abbau senkt den Wert hier mit Begründung, ein Zuwachs ist rot. */
export const INLINE_STIL_W107 = Object.freeze({
  "src/ansichten/anheftungen.jsx": 0,
  "src/ansichten/betreiber-governance.jsx": 0,   // FB6-14 (20.12.2026): CSS in src/crystal15/betreiber-governance.css, 0 Inline-Stile
  "src/ansichten/betreiber-ki-kosten.jsx": 3,   // W-KIM-04 (28.12.2026): 3 dynamische Balken-/Meter-/Stapel-Breiten (%)
  "src/ansichten/betreiber-ki-loeschkontrolle.jsx": 0,   // M22 W10 (§ 6, 22.12.2026): CSS in src/crystal15/betreiber-ki-loeschkontrolle.css, 0 Inline-Stile
  "src/ansichten/betreiberdienstmodelle.jsx": 5,   // FB6-08 (20.12.2026): Layout-Abstände und Status-Betonung über automatisierung-ui.css und Tokens var(--v4-*)
  "src/ansichten/betreibergrosskunden.jsx": 103,   // W69-TELEFON-BETREIBER-WP21 (19.12.2026): −8, Mobil-/Strukturregeln in src/crystal15/betreiber-mobil.css (vorher 111)
  "src/ansichten/betreibermeldungen.jsx": 13,   // Nr. 32/33 (13.12.2026): Ansicht „Meldungen“, nur vorhandene Bausteine und C.*
  "src/ansichten/betreiberrabatte.jsx": 0,   // W62-W65 Sammelintegration (19.12.2026): Styles in src/crystal15/rabatte.css
  "src/ansichten/einrichtungszugriff.jsx": 94,   // W12 (20.12.2026): +3 (+<ol class="c15-einr-schritte"> & 2× maxWidth/fontSize Reflow-Schutz; vorher 91)
  "src/ansichten/arbeitszeitverteilung.jsx": 17,   // Arbeitszeitverteilung (12.12.2026), neue Karte der Personalakte; +2 Vorschlag Urlaubsanspruch; +1 Hinweis „Keine Gutschrift“
  "src/ansichten/import-schicht.jsx": 0,
  "src/ansichten/eigenzugang.jsx": 3,   // Eigensperre 12.12.: Kartenrumpf, Feldbeschriftung, Knopfzeile
  "src/ansichten/einladungen-stapel.jsx": 0,
  "src/ansichten/entwurfsmodell-steuerung.jsx": 18,   // 17.12.2026: neue Karte, nur vorhandene Bausteine
  "src/ansichten/ki-steuerung.jsx": 30,
  "src/ansichten/lohnfreigabe-freigaben.jsx": 124,   // W-KI-06 + REV-930 P3-4 28.12.2026: +10 (Vorab-KI-Datenschutzhinweis & Bestätigungskästchen in SelbstbuchungKarte, nur V4/Crystal-Tokens); Nr. 67/WP-I35 13.12.2026: +9 (Karte Selbstbuchung samt Buchungsliste, nur vorhandene Muster und C.dim); Nr. 69/73 13.12.2026: +6 (Preisankündigung und Unterauftragsverarbeiter, nur Anzeige); Nr. 63/75 13.12.2026: +9 (Zahlungstermine, Erklärungen, Karte Vertragsunterlagen); Nr. 65/66/70 13.12.2026: +5 (Laufzeit und Termine in der Vertragsansicht); W215: +43 (Karten Vertragsdaten und Aufbewahrungsregister); Variante A 12.12.2026: +19 (Karte Identitätsklärung samt Trennung verknüpfter Einträge, nur vorhandene Muster); Klärung in eigenen Räumen 12.12.2026: +1 (Hinweisliste „nicht prüfbar“, Token C.danger)
  "src/ansichten/monatsplan-personen.jsx": 10,
  "src/ansichten/planer-steuerung.jsx": 0,
  "src/ansichten/planer-vorschlag.jsx": 0,
  "src/ansichten/resturlaub-hinweise.jsx": 8,   /* WP-48 Größenwarnung 13.12.: +1 Band (BestandGroesseHinweis, nur C.*), vorher 7 */
  "src/ansichten/s34a.jsx": 19,   // § 34a GewO (12.12.2026): neue Karte „Bewachung“ unter Nachweise
  "src/ansichten/supportzugriff.jsx": 37,   // M22 W13 (§ 19, 22.12.2026): Layout-Stile nur über C.* / var(--v4-r-mittel)
  "src/ansichten/schichtmodelle.jsx": 36,
  "src/ansichten/urlaubsanspruch.jsx": 13,   // Urlaubsanspruch (12.12.2026), neue Karte der Personalakte (nur Leitung)
  "src/ansichten/urlaubsfristen.jsx": 47,   // Resturlaub und Fristen (Betreiberauftrag 13.12.2026), Karten für Personal, Personalakte und Beschäftigte
  "src/ansichten/zugangsuebergang.jsx": 16,   // +1 (12.12.2026): Innenabstand der Texte in den Vertretungskarten
  "src/konto.jsx": 43,   // W52 (19.12.2026): −2, WiederherstellungNeu nutzt FaktorCodesVerwahren statt Inline-Raster/Checkbox; vorher 45 (Nr. 47: −12)
});

/** Auf der Basis vorhanden und byte-gleich: von den Querschnitt-Schnitten nach Plan/Dienstplan verschoben. */
export const VERSCHOBEN_W107 = Object.freeze({
  datei: "src/ansichten/schichtmodelle.jsx",
  von: Object.freeze(["Querschnitt/Bausteine (Teil 1)", "Querschnitt/Bausteine (Teil 2)"]),
  nach: "Plan/Dienstplan",
});

/** W202 (Nachtrag, Koordinator 05.12.2026: „v4-3b-Pins per Nachtrag“): schichtmodelle.jsx bekommt die Pflege der
 *  Fassungen (A-3 P2-24 (b)) und ist danach nicht mehr byte-gleich zur Basis. Der Fixture-Eintrag der Basis bleibt
 *  unverändert (basis); der neue Stand ist mit seiner Prüfsumme festgehalten (heute) — jede weitere Änderung braucht einen
 *  neuen Nachtrag. Literale bleiben 0, Stufen [] und Inline-Stile 36 (oben, je für sich geprüft).
 *  Nachtrag Jahreswechsel 2026/2027: der Hinweis oben in der Ansicht nennt bei gemeldeter Planwirkung den Beginn („Wirkt ab/seit“)
 *  statt „Noch ohne Wirkung“ (Text und eine Funktion, kein Stil; neue Prüfsumme in `heute`).
 *  Nachtrag W11-12: `folgeLesen(folge, m.dienstarten)`, `setFassungenFuer(null)` beim Öffnen des Editors, deutsches Datum `fDatum(morgen)`
 *  (0 neue Inline-Stile, 0 neue Literale/Radien). */
export const NACHTRAG_W202 = Object.freeze({
  datei: "src/ansichten/schichtmodelle.jsx",
  basis: "7a5b2baeefc6f9ca954227bb1a112cb6673fce528fce25761d113e56ccabdcbe",
  heute: "065f43b11925492efe8cd7b7027887e3c374ced76f288968b3d334559c3a7330",
});

/** Alle elf Dateien (für Querschnitt: keine bleibt dort). */
export const DATEIEN_W107 = Object.freeze(Object.values(NEU_SEIT_BASIS_W107).flatMap((z) => Object.keys(z)).sort());

/** Die W107-Dateien einer Zeile (Name der Hauptansicht, nicht des Schnitts). */
export function neuW107(zeile) {
  return Object.keys(NEU_SEIT_BASIS_W107[zeile] || {});
}

/** Dateiliste ohne die W107-Dateien der Zeile. */
export function ohneNeuW107(zeile, dateien) {
  const n = neuW107(zeile);
  return dateien.filter((d) => !n.includes(d));
}

/** Strenge Prüfung der W107-Dateien einer Zeile; leere Liste = alles erfüllt.
 *  @param {string} zeile @param {any} inv @param {any} fx @param {(d: string) => string} lies @param {string} [schnitt] */
export function befundeNeuW107(zeile, inv, fx, lies, schnitt = zeile) {
  const befunde = [];
  const eintraege = (fx.schnitte[schnitt] || { dateien: {} }).dateien;
  for (const [d, stufen] of Object.entries(NEU_SEIT_BASIS_W107[zeile] || {})) {
    const x = inv.eintraege.find((y) => y.datei === d);
    if (!x) { befunde.push(`${d}: nicht im Inventar`); continue; }
    if (hauptansicht(x) !== zeile) befunde.push(`${d}: Zeile ${hauptansicht(x)} statt ${zeile}`);
    if (x.formLiterale !== 0 || x.rgb + x.hex !== 0) befunde.push(`${d}: Literale ${x.formLiterale}/${x.rgb + x.hex}`);
    if (x.inlineStil !== INLINE_STIL_W107[d]) befunde.push(`${d}: Inline-Stile ${x.inlineStil} statt ${INLINE_STIL_W107[d]}`);   // W109
    const ist = stufenIn(lies(d));
    if (JSON.stringify(ist) !== JSON.stringify(stufen)) befunde.push(`${d}: Stufen ${JSON.stringify(ist)}`);
    if (d === VERSCHOBEN_W107.datei) {
      /* W202: byte-gleich zur Basis ODER genau der festgehaltene Nachtragsstand über dem unveränderten Basiseintrag. */
      const ist = sha256(lies(d));
      const nachtrag = d === NACHTRAG_W202.datei && d in eintraege && eintraege[d].sha256 === NACHTRAG_W202.basis && ist === NACHTRAG_W202.heute;
      if (!(d in eintraege) || (eintraege[d].sha256 !== ist && !nachtrag) || eintraege[d].literale.length !== 0)
        befunde.push(`${d}: Fixture-Eintrag nicht byte-gleich zur Basis`);
    } else if (d in eintraege) befunde.push(`${d}: steht in der Fixture`);
  }
  return befunde;
}

/** W42 T1-5 (S2-28): Drei tote Altkomponenten entfernt (teamauslastungleiste.jsx, antraege.jsx, ansichtleiste.jsx).
 *  Ihre historischen Basis-Einträge werden bei der Prüfsummen-Rückrechnung auf fd9dea35 exakt wieder eingesetzt,
 *  damit FRUEHERE_SCHNITTE_SHA256 in v4-3b-selbsttest.test.js unverändert streng für alle übrigen Dateien gilt. */
export const ENTFERNT_W42_T15 = Object.freeze({
  "Plan/Dienstplan": Object.freeze({
    "src/ansichten/teamauslastungleiste.jsx": Object.freeze({
      sha256: "b356e733f5d4dc8cebdfbdd45cd1a0c358779d35ee8b145b40aac9b569a308c4",
      literale: Object.freeze([Object.freeze({
        wert: "6",
        kontext: '{{ padding: "13px 16px", background: C.flaecheStill, borderRadius: 6,\n      marginBottom: 12, fontSize: 13.5, color: C.dim }}',
      })]),
      literaleSha256: "9c7254321c23163c1feb8b391588639d981971af5d5fef15b3492b891f3469c7",
    }),
  }),
  "Zeit/Abrechnung": Object.freeze({
    "src/ansichten/antraege.jsx": Object.freeze({
      sha256: "e05087d702c65b3c8342b72d7047b6d6426f1951b8b5f8962fad9a0815c72484",
      literale: Object.freeze([Object.freeze({
        wert: "2",
        kontext: '{{ width: 4, alignSelf: "stretch", borderRadius: 2, flexShrink: 0,\n                  background: a.status === "offen" ? C.warn : a.status === "genehmigt" ? C.ok : C.danger }}',
      })]),
      literaleSha256: "7a93cd1af61e69b0bf00d3ca1572d6e9b9fe0a742ed8455d962c3457c34a0940",
    }),
  }),
  "Querschnitt/Bausteine (Teil 1)": Object.freeze({
    "src/ansichten/ansichtleiste.jsx": Object.freeze({
      sha256: "1510c26232b7a1a35b33b9238aa66e680feb1d15083cd3c500877e9e061a67fd",
      literale: Object.freeze([]),
      literaleSha256: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    }),
  }),
  "Querschnitt/Bausteine (Teil 2)": Object.freeze({
    "src/ansichten/ansichtleiste.jsx": Object.freeze({
      sha256: "1510c26232b7a1a35b33b9238aa66e680feb1d15083cd3c500877e9e061a67fd",
      literale: Object.freeze([]),
      literaleSha256: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
    }),
  }),
});

/** Rückrechnung der früheren Schnitte der Fixture auf den Stand vor W107 (und W42 T1-5): die Verschiebung von schichtmodelle.jsx
 *  zurücknehmen (genau einmal in „nach“, in keinem „von“; sonst Fehler), entfernte tote Altdateien wieder einsetzen, Schlüsselreihenfolge sortiert. */
export function fruehereOhneW107(frueher) {
  const { datei, von, nach } = VERSCHOBEN_W107;
  if (!frueher[nach] || !(datei in frueher[nach].dateien)) throw new Error("W107: Verschiebung nicht in der Fixture");
  const eintrag = frueher[nach].dateien[datei];
  const sortiert = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  const r = { ...frueher };
  r[nach] = { ...frueher[nach], dateien: Object.fromEntries(Object.entries(frueher[nach].dateien).filter(([k]) => k !== datei)) };
  for (const s of von) {
    if (!frueher[s]) continue;
    if (datei in frueher[s].dateien) throw new Error(`W107: ${datei} steht noch in ${s}`);
    r[s] = { ...frueher[s], dateien: sortiert({ ...frueher[s].dateien, [datei]: eintrag }) };
  }
  for (const [s, eintraege] of Object.entries(ENTFERNT_W42_T15)) {
    if (!r[s]) continue;
    const kopie = { ...r[s].dateien };
    for (const [d, alt] of Object.entries(eintraege)) {
      if (d in kopie) throw new Error(`W42 T1-5: entfernte Altdatei ${d} steht noch in ${s}`);
      kopie[d] = alt;
    }
    r[s] = { ...r[s], dateien: sortiert(kopie) };
  }
  return r;
}
