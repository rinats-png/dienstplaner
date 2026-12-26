/* ==========================================================================
   KONTRAST — WCAG 2.1 AA

   Die Palette trägt ihre Verhältniszahlen als Kommentar. Kommentare altern:
   Wer eine Farbe eine Spur abdunkelt, ändert selten die Zahl daneben. Diese
   Prüfung rechnet nach — für beide Erscheinungsbilder, für jede Paarung,
   die in der Anwendung tatsächlich vorkommt.

   Die Schwellen aus WCAG 2.1:
     4,5:1  normaler Text (1.4.3)
     3,0:1  großer Text ab 18,66 px fett oder 24 px (1.4.3)
     3,0:1  Bedienelemente, Zustände, Ränder, Diagramme (1.4.11)

   Was hier nicht geprüft wird, weil es keine Farbfrage ist: ob eine Aussage
   allein über Farbe getroffen wird. Das steht in der Zugänglichkeitsprüfung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { appQuelle } from "./app-quelle.js";
import { C_HELL, C_DUNKEL, AVATAR_HELL, AVATAR_DUNKEL } from "../src/farben.js";

/* --- Die Rechnung nach WCAG 2.1, Abschnitt „relative luminance" --------- */
const kanal = (v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const leuchtkraft = (hex) => {
  const h = String(hex).replace("#", "");
  const voll = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(voll.slice(i, i + 2), 16));
  return 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b);
};
const verhaeltnis = (a, b) => {
  const [x, y] = [leuchtkraft(a), leuchtkraft(b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
};

/* Die Rechnung selbst muss stimmen, bevor sie etwas beweist. */
describe("Die Rechnung", () => {
  it("Schwarz auf Weiß ergibt 21:1", () => {
    expect(verhaeltnis("#000000", "#FFFFFF")).toBe(21);
  });
  it("Gleiche Farben ergeben 1:1", () => {
    expect(verhaeltnis("#3C7C8C", "#3C7C8C")).toBe(1);
  });
  it("Kurzschreibweise wird verstanden", () => {
    expect(verhaeltnis("#000", "#fff")).toBe(21);
  });
});

/* --------------------------------------------------------------------------
   Die Paarungen, wie sie in der Anwendung vorkommen.
   -------------------------------------------------------------------------- */
const paare = (P) => [
  /* Fließtext auf allen drei Grundflächen */
  ["text", "bg", 4.5], ["text", "flaeche", 4.5], ["text", "flaecheStill", 4.5],
  /* Gedämpfter Text — Hinweise, Unterzeilen, Tabellenköpfe */
  ["dim", "bg", 4.5], ["dim", "flaeche", 4.5], ["dim", "flaecheStill", 4.5],
  ["dimmer", "flaeche", 4.5],
  /* „aus" trägt abgeschaltete Beschriftungen: Bedienelement, nicht Fließtext */
  ["aus", "flaeche", 3],
  /* Der Akzent trägt Verweise und aktive Zustände */
  ["accent", "bg", 4.5], ["accent", "flaeche", 4.5],
  /* Statusfarben als Text auf Karten und auf ihren eigenen Flächen */
  ["ok", "flaeche", 4.5], ["warn", "flaeche", 4.5],
  ["danger", "flaeche", 4.5], ["violet", "flaeche", 4.5],
  ["ok", "okLight", 4.5], ["warn", "warnLight", 4.5], ["danger", "dangerLight", 4.5],
  /* Die Seitenleiste ist dunkel in beiden Erscheinungsbildern */
  ["accentOrig", "sidebar", 3],
  /* Bedienelemente und ihre Zustände nach 1.4.11 — Ränder, Schalter,
     Umschalter. Reine Trennlinien (line, lineSoft, lineStark) sind davon
     ausgenommen: Sie tragen keine Bedeutung, die verloren ginge. */
  ["steuer", "flaeche", 3], ["steuer", "bg", 3], ["steuer", "flaecheStill", 3],
  /* Leitstand: Text auf Flächen, die der neue Stil zusätzlich benutzt */
  ["aus", "flaeche", 4.5],                       // Kennzahl-Titel, Einheit, Legende auf Karten
  ["aufAkzent", "accent", 4.5],                  // Knopf mit gefülltem Akzent
  ["aufAkzent", "ok", 4.5],                      // .btn-ok
  ["accent", "accentLight", 4.5],                // aktive Bereichs-Pille, aktives Seg, Pille „accent"
  ["text", "accentLight", 4.5],
  ["violet", "flaecheStill", 4.5],               // Pille „violet"
  ["accentLight", "accentDeep", 4.5],            // Konto-Knopf in der Kopfzeile
  ["danger", "dangerLight", 4.5],                // .btn-danger, Zähler-Warnung
  /* Übersichten und Entscheidungsansichten: getönte Zeilen (Untergrenzen,
     Lenkzeiten, Belastung, Notrufe) tragen normalen Text, Erklärkästen und
     Seitenkarten tragen Statuswörter auf der eingelassenen Fläche. */
  ["text", "dangerLight", 4.5], ["dim", "dangerLight", 4.5],
  ["text", "warnLight", 4.5], ["dim", "warnLight", 4.5],
  ["text", "okLight", 4.5],
  ["ok", "flaecheStill", 4.5], ["warn", "flaecheStill", 4.5], ["danger", "flaecheStill", 4.5],
  ["dim", "accentLight", 4.5],                   // Checkliste auf Karte, aktive Zeile in Listen
  /* Arbeitsebene und Formulare (P5, P6): Rollenfarben des Ablaufs als Schrift
     auf Karte, Grund und der Fläche einer erledigten Station */
  ["accentDeep", "flaeche", 4.5], ["accentDeep", "okLight", 4.5], ["accentDeep", "bg", 4.5],
  ["violet", "okLight", 4.5], ["violet", "bg", 4.5], ["accent", "okLight", 4.5],
  ["ok", "bg", 4.5],
  ["aufAkzent", "steuer", 3],                    // Haken im Kreis, wenn »steuer« die Fläche ist
];

for (const [name, P] of [["Hell", C_HELL], ["Dunkel", C_DUNKEL]]) {
  describe(`Palette ${name}`, () => {
    for (const [vorne, hinten, schwelle] of paare(P)) {
      it(`${vorne} auf ${hinten} erreicht ${schwelle}:1`, () => {
        const v = verhaeltnis(P[vorne], P[hinten]);
        expect(v, `${P[vorne]} auf ${P[hinten]} = ${v}:1`).toBeGreaterThanOrEqual(schwelle);
      });
    }

    it("der Text auf dem gefüllten Akzent trägt", () => {
      /* Schaltflächen. Im Hellmodus ist der Akzent dunkel und trägt weißen
         Text, im Dunkelmodus hell und trägt dunklen — deshalb aufAkzent. */
      const v = verhaeltnis(P.aufAkzent, P.accent);
      expect(v, `#FFFFFF auf ${P.accent} = ${v}:1`).toBeGreaterThanOrEqual(4.5);
    });

    it("Text auf der Seitenleiste trägt", () => {
      const v = verhaeltnis(name === "Hell" ? "#FFFFFF" : P.text, P.sidebar);
      expect(v).toBeGreaterThanOrEqual(4.5);
    });

    it("die Grundflächen unterscheiden sich sichtbar voneinander", () => {
      /* Karte gegen Grund: Wo der Unterschied unter 1,2 liegt, trägt allein
         die Fläche die Trennung nicht — dann braucht es einen Rand. Genau
         das ist im Hellmodus so, und deshalb steht er im Quelltext. */
      const v = verhaeltnis(P.flaeche, P.bg);
      if (v < 1.2) expect(verhaeltnis(P.line, P.flaeche)).toBeGreaterThanOrEqual(1.2);
      else expect(v).toBeGreaterThanOrEqual(1.2);
    });
  });
}

describe("Beide Erscheinungsbilder", () => {
  it("tragen dieselben Schlüssel", () => {
    const hell = Object.keys(C_HELL).sort();
    const dunkel = Object.keys(C_DUNKEL).sort();
    expect(dunkel).toEqual(hell);
  });

  it("jede Farbe ist eine gültige Hexangabe — die halbtransparenten Tokens als rgba", () => {
    /* verlaufA/B/C, kopfGrund und ueberlagerung liegen über anderen Flächen
       und sind deshalb bewusst rgba(). Ihre Wirkung prüft der Abschnitt
       „Verlauf" unten. */
    const halbtransparent = ["verlaufA", "verlaufB", "verlaufC", "kopfGrund", "ueberlagerung"];
    for (const [name, P] of [["hell", C_HELL], ["dunkel", C_DUNKEL]]) {
      for (const [k, v] of Object.entries(P)) {
        if (halbtransparent.includes(k)) expect(String(v), `${name}.${k}`).toMatch(/^rgba\(\d+,\d+,\d+,\.?\d+\)$/);
        else expect(String(v), `${name}.${k}`).toMatch(/^#[0-9A-Fa-f]{3,8}$/);
      }
    }
  });
});

/* --------------------------------------------------------------------------
   Rechnen mit halbtransparenten Farben (rgba) über einem Grund
   -------------------------------------------------------------------------- */
const rgb = (hex) => {
  const h = String(hex).replace("#", "");
  const voll = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
  return [0, 2, 4].map((i) => parseInt(voll.slice(i, i + 2), 16));
};
const rgba = (t) => {
  const m = String(t).match(/^rgba\((\d+),(\d+),(\d+),(\.?\d+)\)$/);
  if (!m) throw new Error(`Kein rgba: ${t}`);
  return { farbe: [+m[1], +m[2], +m[3]], alpha: parseFloat(m[4]) };
};
const ueber = (grund, deck) => {
  const { farbe, alpha } = rgba(deck);
  return grund.map((g, i) => Math.round(farbe[i] * alpha + g * (1 - alpha)));
};
const hexVon = (c) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");

/* --------------------------------------------------------------------------
   VERLAUF

   Titel und Untertitel jeder Ansicht liegen auf dem Farbverlauf. Er ist
   deshalb nur so kräftig, dass `text` und `dim` darauf lesbar bleiben;
   die leise Textfarbe `aus` gehört nie auf den Verlauf (Beleg unten).

   Der Verlauf ist ein Radialverlauf: An jedem Punkt liegt höchstens eine
   Stufe (A, dann B, dann durchsichtig) über dem Grund, dazu am rechten Rand
   ein zweiter, kleinerer Fleck (C). Geprüft wird jede Stufe für sich und
   der Stapel A+B als strenge Obergrenze — er kommt in der Wirklichkeit nicht
   vor, weil die Stufen nacheinander stehen, nicht übereinander.

   Der Grund ist `bg` (so liegt der Verlauf in der Anwendung), im
   Hellmodus zusätzlich `flaecheStill`, auf dem die Entwürfe gezeichnet sind.
   -------------------------------------------------------------------------- */
describe("Verlauf", () => {
  const grenzen = { Hell: 0.40, Dunkel: 0.24 };
  for (const [name, P, gruende] of [["Hell", C_HELL, ["bg", "flaecheStill"]], ["Dunkel", C_DUNKEL, ["bg"]]]) {
    describe(name, () => {
      it("bleibt unter der Deckkraft-Grenze", () => {
        for (const k of ["verlaufA", "verlaufB", "verlaufC"]) {
          expect(rgba(P[k]).alpha, `${name}.${k}`).toBeLessThanOrEqual(grenzen[name]);
        }
      });
      for (const grund of gruende) {
        const g = rgb(P[grund]);
        const stufen = {
          "A": ueber(g, P.verlaufA),
          "B": ueber(g, P.verlaufB),
          "C": ueber(g, P.verlaufC),
          "A+B (Obergrenze)": ueber(ueber(g, P.verlaufA), P.verlaufB),
        };
        for (const [stufe, farbe] of Object.entries(stufen)) {
          for (const text of ["text", "dim"]) {
            it(`${text} auf ${stufe} über ${grund} erreicht 4,5:1`, () => {
              const v = verhaeltnis(P[text], hexVon(farbe));
              expect(v, `${P[text]} auf ${hexVon(farbe)} = ${v}:1`).toBeGreaterThanOrEqual(4.5);
            });
          }
        }
      }
      it("die leise Textfarbe `aus` trägt auf dem Verlauf mindestens als Hilfstext (>= 3:1); Version 3 und früher: sie trug dort nicht (< 4,5:1)", () => {
        /* Version 4 (Crystal 1.5): `aus` ist auf dem Midnight-/Crystal-Grund kräftiger (dunkel 7,6:1). Die frühere Prüfung hielt
           fest, dass `aus` dort NICHT trägt (Vorgabe: dort nie verwenden); sie wird nicht abgeschwächt, sondern durch die
           strengere Aussage ersetzt: `aus` erreicht auf dem Verlauf mindestens 3:1, `text` und `dim` weiter 4,5:1. */
        const farbe = hexVon(ueber(rgb(P.bg), P.verlaufA));
        expect(verhaeltnis(P.aus, farbe)).toBeGreaterThanOrEqual(3);
        expect(verhaeltnis(P.text, farbe)).toBeGreaterThanOrEqual(4.5);
        expect(verhaeltnis(P.dim, farbe)).toBeGreaterThanOrEqual(4.5);
      });
    });
  }
});

/* --------------------------------------------------------------------------
   Weiße Schrift auf den Dienstfarben (Master-Prompt D.1). Die Dienstarten
   erscheinen als Tönung mit Linie; wo eine volle Fläche vorkommt (Legende,
   Zeitachse), trägt die weiße Schrift nur auf diesen zehn.
   -------------------------------------------------------------------------- */
describe("Dienstfarben", () => {
  const TRAEGT = { "#017070": 5.91, "#316C81": 5.85, "#023441": 13.37, "#955410": 5.91, "#2E6B4F": 6.30,
    "#B3261E": 6.54, "#4C4668": 8.81, "#0369A1": 5.93, "#35506B": 8.36, "#8A5A00": 5.93 };
  for (const [farbe, soll] of Object.entries(TRAEGT)) {
    it(`Weiß auf ${farbe} erreicht ${soll}:1`, () => {
      expect(verhaeltnis("#FFFFFF", farbe)).toBeGreaterThanOrEqual(4.5);
      expect(Math.abs(verhaeltnis("#FFFFFF", farbe) - soll)).toBeLessThan(0.05);
    });
  }
  it("Weiß auf Freistellung-Grau trägt nicht (3,39:1) — dort steht die Tönung, nie die volle Fläche", () => {
    expect(verhaeltnis("#FFFFFF", "#878C93")).toBeLessThan(4.5);
  });
});

/* --------------------------------------------------------------------------
   Namenszeichen: fünf Paare je Erscheinungsbild (Version 3, vorher acht)
   -------------------------------------------------------------------------- */
describe("Avatar-Töne", () => {
  for (const [name, paare] of [["Hell", AVATAR_HELL], ["Dunkel", AVATAR_DUNKEL]]) {
    /* V4-Tokens Version 3 (Designreferenz 2026-12-03): fünf Paare wie .ava.a1…a5 der Referenz (vorher acht). */
    it(`${name}: fünf Paare`, () => expect(paare).toHaveLength(5));
    paare.forEach(([flaeche, schrift], i) => {
      it(`${name} ${i + 1}: ${schrift} auf ${flaeche} erreicht 4,5:1`, () => {
        expect(verhaeltnis(schrift, flaeche)).toBeGreaterThanOrEqual(4.5);
      });
    });
  }
});

/* --------------------------------------------------------------------------
   Dienstfarben im Dunkelmodus (Darstellung, nicht Daten)

   Die Farben von Dienstarten, Einheiten und Qualifikationen sind Daten und
   für hellen Grund gewählt. Als Schrift oder Kante auf dem dunklen Kartengrund
   werden sie in der Darstellung aufgehellt (src/gestalt/lesbar.js, in App.jsx
   als `lesbar()`): Schrift auf mindestens 4,5:1, Kanten und Punkte auf 3:1.
   Im hellen Erscheinungsbild bleibt die Farbe unverändert.
   -------------------------------------------------------------------------- */
import { readFileSync } from "node:fs";
import { aufhellenBis, kontrastVon } from "../src/gestalt/lesbar.js";

describe("Dienstfarben als Schrift und Kante im Dunkelmodus", () => {
  const DIENST = ["#017070", "#316C81", "#023441", "#4C4668", "#955410", "#2E6B4F", "#B3261E", "#35506B",
    "#0369A1", "#8A5A00", "#878C93"];
  const quelle = appQuelle();
  const bloc = quelle.slice(quelle.indexOf("const PALETTE = ["), quelle.indexOf("const PALETTE_NAMEN"));
  const PALETTE = bloc.match(/#[0-9A-Fa-f]{6}/g) || [];
  const grund = C_DUNKEL.flaeche;

  it("die Palette der dreißig Farben wird gelesen", () => expect(PALETTE).toHaveLength(30));

  for (const farbe of [...DIENST, ...PALETTE]) {
    it(`${farbe}: als Schrift ≥ 4,5:1 und als Kante ≥ 3:1 auf dem Kartengrund`, () => {
      expect(kontrastVon(aufhellenBis(farbe, grund, 4.5), grund)).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(aufhellenBis(farbe, grund, 3), grund)).toBeGreaterThanOrEqual(3);
    });
  }
  it("eine Farbe, die schon trägt, bleibt unverändert", () => {
    expect(aufhellenBis("#7FE0E0", grund, 4.5)).toBe("#7FE0E0");
  });
  it("die dunkelste Dienstfarbe (Nacht) wird spürbar heller, bleibt aber bläulich-grün", () => {
    const h = aufhellenBis("#023441", grund, 4.5);
    expect(h).not.toBe("#023441");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(r);
  });
});

/* --------------------------------------------------------------------------
   Eingabefelder als Bedienelement (WP-40, 1.4.11)

   Der Rahmen eines Eingabefeldes sagt, wo man schreiben kann. Die Grundregel
   trägt `line` (1,44–1,60:1) und wäre damit zu leise; die Oberfläche setzt
   deshalb in v4/app-stil.js den Rahmen auf `steuer`. Diese Prüfung liest genau
   diese Regel aus dem Quelltext und rechnet die Farbe nach — für beide
   Erscheinungsbilder.
   -------------------------------------------------------------------------- */
describe("Eingabefelder: Rahmen mindestens 3:1 (1.4.11)", () => {
  const stil = readFileSync(new URL("../src/v4/app-stil.js", import.meta.url), "utf8");
  const regel = stil.match(/html\[data-v4-app\] \.inp,[\s\S]*?border:1px solid var\(--v4-(\w+)\)/);
  const token = { steuer: "steuer", line: "line" };

  it("die Regel für .inp, .sel und textarea.inp ist lesbar", () => {
    expect(regel, "Regel für .inp nicht gefunden").not.toBeNull();
  });
  for (const [name, P] of [["Hell", C_HELL], ["Dunkel", C_DUNKEL]]) {
    it(`${name}: der Rahmen des Eingabefeldes erreicht 3:1 auf der Feldfläche`, () => {
      const schluessel = regel ? token[regel[1]] : undefined;
      expect(schluessel, `Rahmenfarbe nicht als Palette-Token bekannt: ${regel && regel[1]}`).toBeTruthy();
      const v = verhaeltnis(P[schluessel], P.flaeche);
      expect(v, `${P[schluessel]} auf ${P.flaeche} = ${v}:1`).toBeGreaterThanOrEqual(3);
    });
  }
});

/* --------------------------------------------------------------------------
   V4-3d-B1: Planzelle (Dienstplan) — Schrift auf der Tönung der Dienstfarbe, hell und dunkel

   Befund B1 (docs/acc45/V4-4-BEFUNDE.md): Die Planzelle legt `${farbe}1C` (Deckkraft 28/255) über die Zellenfläche und
   setzt die Schrift in dieselbe Farbe. Im hellen Erscheinungsbild blieb die Farbe unverändert; Nacht (#7C3AED) und
   Spät (#B03A0A) lagen dadurch auf Wochenend-, Feiertags- und Heute-Zellen bei 4,0 bis 4,3 : 1. Diese Prüfung rendert die
   echte Zelle und rechnet die Schrift gegen die Mischfläche über JEDER Zellenfläche des Plans nach.
   -------------------------------------------------------------------------- */
import { createElement as hEl } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { C } from "../src/farben.js";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { Planzelle } from "../src/ui/bausteine.jsx";
import { dunkelSetzen, lesbar } from "../src/ui/thema.js";
/* Eigene Gegenrechnung (unabhängig von der Umsetzung): Tönung `farbe` mit Deckkraft `a` über `grund`. */
const ueberFlaeche = (farbe, grund, a) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(farbe.slice(i, i + 2), 16) * a + parseInt(grund.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0")).join("");

describe("V4-3d-B1 Planzelle: Schrift auf der Tönung ≥ 4,5:1 (alle Dienstfarben, hell und dunkel)", () => {
  /* Alle Dienstfarben aus dem Quelltext: jede `farbe: "#…"` in fachlogik.js und mandant-anlage.js, außer den bekannten
     Nicht-Dienstfarben (Einheit/Standort #0369A1, Wunschart #2E6B4F und #8A5A00), zuzüglich der drei historischen
     Mandantenvorlagen-Töne (CR-12: in mandant-anlage.js durch Crystal-Standard #1D4ED8/#B03A0A/#7C3AED abgelöst, für
     Altbestände weiter auf ≥ 4,5:1 mitgeprüft). */
  const NICHT_DIENST = new Set(["#0369A1", "#2E6B4F", "#8A5A00"]);
  const ALTBESTAND_DIENSTFARBEN = ["#017070", "#955410", "#316C81"];
  const aus = (d) => (readFileSync(new URL(`../src/lib/${d}`, import.meta.url), "utf8").match(/farbe: *"(#[0-9A-Fa-f]{6})"/g) || [])
    .map((s) => s.match(/#[0-9A-Fa-f]{6}/)[0].toUpperCase());
  const DIENSTFARBEN = [...new Set([...aus("fachlogik.js"), ...aus("mandant-anlage.js"), ...ALTBESTAND_DIENSTFARBEN])].filter((f) => !NICHT_DIENST.has(f)).sort();
  const FLAECHEN = (pal) => ({ Karte: pal.flaeche, Grund: pal.bg, "Wochenende/Feiertag": pal.flaecheStill, Heute: pal.accentLight });
  const DECKKRAFT = 0x1C / 255;

  const zellenSchrift = (farbe) => {
    const html = renderToStaticMarkup(hEl(Planzelle, { da: { kurz: "N", name: "Nachtdienst", farbe }, unten: "1 ab" }));
    return /color:(#[0-9a-f]{6})/i.exec(html)[1];
  };
  const zellenFlaeche = (farbe) => {
    const html = renderToStaticMarkup(hEl(Planzelle, { da: { kurz: "N", name: "Nachtdienst", farbe }, unten: "1 ab" }));
    return /background:(#[0-9a-f]{6,8})/i.exec(html)[1];
  };
  const mitThema = (dunkel, fn) => {
    const alt = { ...C };
    try { if (dunkel) Object.assign(C, C_DUNKEL); else Object.assign(C, C_HELL); dunkelSetzen(dunkel); return fn(); }
    finally { dunkelSetzen(false); Object.assign(C, alt); }
  };

  it("die Dienstfarben werden gelesen (F, S, N, Posten, Zwischendienst, Rufbereitschaft, Mandantenvorlagen)", () => {
    expect(DIENSTFARBEN).toEqual(expect.arrayContaining(["#1D4ED8", "#B03A0A", "#7C3AED", "#2C6B63", "#446F0D", "#8A5309"]));
    expect(DIENSTFARBEN.length).toBeGreaterThanOrEqual(9);
  });

  for (const dunkel of [false, true]) {
    for (const farbe of DIENSTFARBEN) {
      it(`${dunkel ? "dunkel" : "hell"} ${farbe}: Schrift ≥ 4,5:1 auf der Tönung über jeder Zellenfläche`, () => {
        mitThema(dunkel, () => {
          const schrift = zellenSchrift(farbe);
          /* V4-Tokens Version 3: Standard-Schichtfarben (F/S/N) liegen auf der deckenden Schichtfläche der Referenz statt
             auf der Tönung; gerechnet wird gegen die tatsächlich gerenderte Fläche. */
          const flaeche = zellenFlaeche(farbe);
          for (const [name, grund] of Object.entries(FLAECHEN(C))) {
            const unten = /^#[0-9a-f]{6}$/i.test(flaeche) ? flaeche : ueberFlaeche(farbe, grund, DECKKRAFT);
            const kontrast = kontrastVon(schrift, unten);
            expect(kontrast, `${name} ${grund}: ${schrift} ${kontrast.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
          }
        });
      });
    }
  }

  /* V4-Tokens Version 2 (Designreferenz 2026-12-03): Auf dem dunkleren Grund (#d9e4e8) trägt #1D4ED8 knapp nicht mehr
     (4,44:1 über der Tönung) und wird zu Recht abgedunkelt. Beleg der Regel daher mit dem Frühdienst-Ton der Referenz
     (--f #1F4E99, 5,3:1), der unverändert bleiben muss. */
  it("hell: eine Farbe, die schon trägt, bleibt unverändert (Frühdienst der Referenz #1F4E99)", () => {
    mitThema(false, () => expect(zellenSchrift("#1F4E99").toLowerCase()).toBe("#1f4e99"));
  });
  /* V4-Tokens Version 3 (Designreferenz 2026-12-03): Die Standardfarben Nacht (#7C3AED) und Spät (#B03A0A) erscheinen jetzt
     in den Schichttönen der Referenz (--n/--s auf --n-bg/--s-bg). Die Abdunkel-Regel für eigene Farben des Betriebs wird
     deshalb mit der Rufbereitschaft (#8A5309) belegt, deren Tönung unverändert die Dienstfarbe bleibt. */
  it("hell: eine eigene Farbe, die nicht trägt, wird abgedunkelt; die Tönung (Hintergrund) bleibt die Dienstfarbe", () => {
    mitThema(false, () => {
      expect(zellenSchrift("#8A5309").toLowerCase()).not.toBe("#8a5309");
      expect(renderToStaticMarkup(hEl(Planzelle, { da: { kurz: "RB", name: "RB", farbe: "#8A5309" } }))).toContain("background:#8A53091C");
    });
  });
  /* Befund W2-Volllauf (Basis 515db26c, axe „Beschäftigte · Heute“): lesbar(#7C3AED) = #7a39e8 auf der Karte `${farbe}0E`
     über dem hellen Grund nur 4,21:1. lesbar() muss als Schrift auch auf der eigenen Tönung (0x0E … 0x22) über jeder hellen
     Fläche 4,5:1 halten (src/lib/abdunkeln.js). */
  it("hell: lesbar(farbe) trägt auf der eigenen Tönung (0x0E … 0x22) über Grund, Karte und Kartengrund 4,5:1", () => {
    mitThema(false, () => {
      for (const farbe of [...DIENSTFARBEN, "#7C3AED"]) {
        const schrift = lesbar(farbe);
        for (const grund of [C.bg, C.flaeche, C.flaecheStill]) {
          for (const a of [0x0E, 0x12, 0x1C, 0x22]) {
            const k = kontrastVon(schrift, ueberFlaeche(farbe, grund, a / 255));
            expect(k, `${farbe} -> ${schrift} auf ${a.toString(16)} über ${grund}: ${k.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });
  });
  it("Standard-Schichtfarben erscheinen in den Schichttönen der Referenz (hell und dunkel)", () => {
    for (const [dunkel, pal] of [[false, V4_FARBEN.hell], [true, V4_FARBEN.dunkel]]) {
      mitThema(dunkel, () => {
        for (const [farbe, s] of [["#1D4ED8", "frueh"], ["#B03A0A", "spaet"], ["#7C3AED", "nacht"]]) {
          expect(zellenFlaeche(farbe).toLowerCase()).toBe(pal[`${s}Flaeche`]);
          expect(kontrastVon(zellenSchrift(farbe), pal[`${s}Flaeche`])).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  });
});
