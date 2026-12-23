/* ==========================================================================
   B-10 AP-4 (WP-I25/I26) — F16/F17 KONFLIKT- & MERKMALSSONDEN,
   DIREKTE UNIT-TESTS kanonisch.mjs, VERTRAGSTEST klarnamenLiveGate,
   RENDER-CHECK vorgaben-hilfen.jsx

   Kein Netz, kein Dateisystem, keine Umgebungsvariablen, kein Anbieter.
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { satzUebersetzen } from "../server/lib/regel-satz.mjs";
import { vorgabenKonflikte, KONFLIKTE_MAX } from "../server/lib/vorgaben-konflikte.mjs";
import { kanonisch } from "../server/lib/intelligence/gateway/kanonisch.mjs";
import { klarnamenLiveGate } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { RegelSatz, RegelKonflikte } from "../src/komponenten/vorgaben-hilfen.jsx";

const M = {
  dienstarten: [
    { id: "d-f", kurz: "F", name: "Frühdienst" },
    { id: "d-s", kurz: "S", name: "Spätdienst" },
    { id: "d-n", kurz: "N", name: "Nachtdienst" },
  ],
  qualifikationen: [{ id: "q1", kurz: "PFK", name: "Pflegefachkraft" }],
  personen: [{ id: "p1", vorname: "Mira", nachname: "Testfall" }],
};

const basis = (id, regelart, parameter, extra = {}) => ({
  id,
  name: id,
  status: "aktiv",
  regelart,
  parameter,
  geltung: { art: "betrieb" },
  staerke: "muss",
  prioritaet: 1,
  grundlage: { art: "hausregel" },
  ...extra,
});
const Z = (id, ereignis, richtung, grenze, fenster = { art: "kalendermonat" }, extra = {}) =>
  basis(id, "zaehlregel", { ereignis, richtung, grenze, fenster }, extra);
const VF = (id, von, dann, extraParam = {}, extra = {}) =>
  basis(id, "musterregel", { art: "verbotenFolge", von, dann, ...extraParam }, extra);
const HF = (id, klassen, max, extraParam = {}, extra = {}) =>
  basis(id, "musterregel", { art: "hoechstensFolge", klassen, max, ...extraParam }, extra);
const MF = (id, klassen, extraParam = {}, extra = {}) =>
  basis(id, "musterregel", { art: "montagFrei", klassen, ...extraParam }, extra);
const BL = (id, wochentage, extraParam = {}, extra = {}) =>
  basis(id, "blockregel", { wochentage, ...extraParam }, extra);

const konflikte = (vorgaben, m = M) => vorgabenKonflikte({ ...m, vorgaben });
const ueber = (satz, m = M) => satzUebersetzen(satz, m, "vg-neu");

describe("F17 vorgabenKonflikte — erweiterte Konfliktpaare", () => {
  it("Dreiermenge zaehlregel + verbotenFolge + blockregel: nur sicher unerfüllbar", () => {
    // Optionale Blockklasse ohne Mindestzahl: frei / andere Tage bleiben möglich → kein Konflikt
    expect(konflikte([VF("vf-nn", ["N"], ["N"]), BL("bl-we", [5, 6])])).toEqual([]);
    expect(konflikte([Z("z-1", "N", "mindestens", 1), VF("vf-nn", ["N"], ["N"]), BL("bl-we", [5, 6])])).toEqual([]);
    expect(konflikte([VF("vf-nf", ["N"], ["F"]), BL("bl-we", [5, 6])])).toEqual([]);
    expect(konflikte([VF("vf-nn2", ["N"], ["N"], { abstandTage: 2 }), BL("bl-we", [5, 6])])).toEqual([]);
    expect(konflikte([VF("vf-nn", ["N"], ["N"], { abstandTage: 1 }), BL("bl-mo-so", [0, 6])])).toEqual([]);

    // 35 Tage (5 Wochen), Block [0..4] sperrt mindestens 4×5 = 20 Tage → max 15 N;
    // verbotenFolge allein erlaubt 18 N (16 <= 18), erst die Dreiermenge ist sicher unerfüllbar
    const f35 = { art: "rollierend", laenge: 5, einheit: "wochen" };
    expect(konflikte([Z("z-15", "N", "mindestens", 15, f35), VF("vf-nn", ["N"], ["N"]), BL("bl-wt", [0, 1, 2, 3, 4])])).toEqual([]);
    const [k] = konflikte([Z("z-16", "N", "mindestens", 16, f35), VF("vf-nn", ["N"], ["Nachtdienst"]), BL("bl-wt", [0, 1, 2, 3, 4])]);
    expect(k?.ids).toEqual(["z-16", "vf-nn", "bl-wt"]);
    expect(k?.ursache).toMatch(/Blockregel|verbotene Folge/i);

    // abstand 2 auf 31 Tagen (maxMitAbstand = 16); Block [0,2,3,4,5,6] sperrt mindestens 3×6 = 18 Tage → max 13 N
    expect(konflikte([Z("z-13", "N", "mindestens", 13), VF("vf-nn2", ["N"], ["N"], { abstandTage: 2 }), BL("bl-6", [0, 2, 3, 4, 5, 6])])).toEqual([]);
    const [k2] = konflikte([Z("z-14", "N", "mindestens", 14), VF("vf-nn2", ["N"], ["N"], { abstandTage: 2 }), BL("bl-6", [0, 2, 3, 4, 5, 6])]);
    expect(k2?.ids).toEqual(["z-14", "vf-nn2", "bl-6"]);
  });

  it("P2-3: blockGruppeMitglieder nimmt die Freiklasse frei aus", () => {
    const f35 = { art: "rollierend", laenge: 5, einheit: "wochen" };
    expect(konflikte([
      Z("z-16", "frei", "mindestens", 16, f35),
      VF("vf-ff", ["frei"], ["frei"]),
      BL("bl-wt", [0, 1, 2, 3, 4]),
    ])).toEqual([]);
    expect(konflikte([VF("vf-ff", ["frei"], ["frei"]), BL("bl-we", [5, 6])])).toEqual([]);
  });

  it("Dreiermenge mit gruppen: Ausweichklasse verhindert Falschmeldung", () => {
    const f35 = { art: "rollierend", laenge: 5, einheit: "wochen" };
    expect(konflikte([
      Z("z-16", "F", "mindestens", 16, f35),
      VF("vf-ff", ["F"], ["F"]),
      BL("bl-tag", [0, 1, 2, 3, 4], { gruppen: { F: "tag", S: "tag" } }),
    ])).toEqual([]);

    const [k] = konflikte([
      Z("z-16", "F", "mindestens", 16, f35),
      VF("vf-fs", ["F", "S"], ["F", "S"]),
      BL("bl-tag", [0, 1, 2, 3, 4], { gruppen: { F: "tag", S: "tag" } }),
    ]);
    expect(k?.ids).toEqual(["z-16", "vf-fs", "bl-tag"]);

    // Existiert eine Dienstart namens „tag“, gilt sie als mögliche Ausweichklasse
    const mMitTag = { ...M, dienstarten: [...M.dienstarten, { id: "d-t", kurz: "tag", name: "Tagdienst" }] };
    expect(konflikte([
      Z("z-16", "F", "mindestens", 16, f35),
      VF("vf-fs", ["F", "S"], ["F", "S"]),
      BL("bl-tag", [0, 1, 2, 3, 4], { gruppen: { F: "tag", S: "tag" } }),
    ], mMitTag)).toEqual([]);
  });

  it("Dreiermenge zaehlregel + hoechstensFolge + blockregel: nur sicher unerfüllbar", () => {
    // Optionale Blockklasse ohne Mindestzahl: kein Konflikt
    expect(konflikte([HF("hf-1", ["N"], 1), BL("bl-we", [5, 6])])).toEqual([]);

    // 31 Tage: hoechstensFolge(max: 2) erlaubt allein 21 N; Block [4,5,6] sperrt mindestens 4×3 = 12 Tage → max 19 N
    expect(konflikte([Z("z-19", "N", "mindestens", 19), HF("hf-2", ["N"], 2), BL("bl-frso", [4, 5, 6])])).toEqual([]);
    const [k] = konflikte([Z("z-20", "N", "mindestens", 20), HF("hf-2", ["N"], 2), BL("bl-frso", [4, 5, 6])]);
    expect(k?.ids).toEqual(["z-20", "hf-2", "bl-frso"]);

    // Ausweichklasse in derselben Gruppe verhindert Konflikt
    expect(konflikte([
      Z("z-20", "F", "mindestens", 20),
      HF("hf-2", ["F"], 2),
      BL("bl-tag", [4, 5, 6], { gruppen: { F: "tag", S: "tag" } }),
    ])).toEqual([]);
    const [kGruppe] = konflikte([
      Z("z-20", "F", "mindestens", 20),
      HF("hf-2", ["F", "S"], 2),
      BL("bl-tag", [4, 5, 6], { gruppen: { F: "tag", S: "tag" } }),
    ]);
    expect(kGruppe?.ids).toEqual(["z-20", "hf-2", "bl-tag"]);
  });

  it("verbotenFolge vs. zaehlregel: Obergrenze durch Selbstverbot", () => {
    // 31 Tage, N→N verboten (Abstand 1): höchstens ceil(31/2) = 16
    expect(konflikte([Z("z-16", "N", "mindestens", 16), VF("vf-nn", ["N"], ["N"])])).toEqual([]);
    const [k1] = konflikte([Z("z-17", "N", "mindestens", 17), VF("vf-nn", ["N"], ["Nachtdienst"])]);
    expect(k1?.ids).toEqual(["z-17", "vf-nn"]);

    // 5 rollierende Tage, Abstand 2: Restklassen {0,2,4} (max 2) + {1,3} (max 1) = max 3
    const f5 = { art: "rollierend", laenge: 5, einheit: "tage" };
    expect(konflikte([Z("z-3", "N", "mindestens", 3, f5), VF("vf-nn2", ["N"], ["N"], { abstandTage: 2 })])).toEqual([]);
    const [k2] = konflikte([Z("z-4", "N", "mindestens", 4, f5), VF("vf-nn2", ["N"], ["N"], { abstandTage: 2 })]);
    expect(k2?.ids).toEqual(["z-4", "vf-nn2"]);
  });

  it("verbotenFolge vs. hoechstensFolge (nur max === 1) und montagFrei (Abstand 1 und 2)", () => {
    const [kHf1] = konflikte([VF("vf-nfrei", ["N"], ["frei"]), HF("hf-n", ["N"], 1, { danachFrei: 1 })]);
    expect(kHf1?.ids).toEqual(["vf-nfrei", "hf-n"]);

    const [kHf2] = konflikte([VF("vf-nfrei2", ["N"], ["ruhe"], { abstandTage: 2 }), HF("hf-n", ["N"], 1, { danachFrei: 2, frei: "ruhe" })]);
    expect(kHf2?.ids).toEqual(["vf-nfrei2", "hf-n"]);

    // P1-2: bei max >= 2 ist ein kürzerer Lauf möglich → kein Konflikt
    expect(konflikte([VF("vf-nfrei", ["N"], ["frei"]), HF("hf-n", ["N"], 2, { danachFrei: 1 })])).toEqual([]);
    expect(konflikte([VF("vf-nfrei2", ["N"], ["frei"], { abstandTage: 2 }), HF("hf-n", ["N"], 1, { danachFrei: 1 })])).toEqual([]);
    expect(konflikte([VF("vf-nfrei", ["N"], ["frei"]), HF("hf-n", ["N"], 1, { danachFrei: 0 })])).toEqual([]);

    const [kMf1] = konflikte([VF("vf-nfrei", ["N"], ["frei"], { abstandTage: 1 }), MF("mf-n", ["Nachtdienst"])]);
    expect(kMf1?.ids).toEqual(["vf-nfrei", "mf-n"]);
    const [kMf2] = konflikte([VF("vf-nfrei2", ["N"], ["frei"], { abstandTage: 2 }), MF("mf-n", ["N"])]);
    expect(kMf2?.ids).toEqual(["vf-nfrei2", "mf-n"]);

    expect(konflikte([VF("vf-nfrei3", ["N"], ["frei"], { abstandTage: 3 }), MF("mf-n", ["N"])])).toEqual([]);
    expect(konflikte([VF("vf-nf", ["N"], ["F"]), MF("mf-n", ["N"])])).toEqual([]);
  });

  it("widersprüchliche doppelte hoechstensFolge- (gleiches max) und montagFrei-Parameter", () => {
    const [kHf] = konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: 1, frei: "frei" }),
      HF("hf-b", ["Nachtdienst", "S"], 2, { danachFrei: 2, frei: "ruhe" }),
    ]);
    expect(kHf?.ids).toEqual(["hf-a", "hf-b"]);

    // P1-1: unterschiedliches max (z. B. 3 vs. 5) wird nicht gemeldet
    expect(konflikte([
      HF("hf-a", ["N"], 3, { danachFrei: 1, frei: "frei" }),
      HF("hf-b", ["N"], 5, { danachFrei: 1, frei: "urlaub" }),
    ])).toEqual([]);

    // Kein Konflikt bei gleichem frei, danachFrei 0, disjunkten Klassen oder wenn frei Teil der anderen Klassen ist
    expect(konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: 1, frei: "frei" }),
      HF("hf-b", ["N"], 2, { danachFrei: 2, frei: "frei" }),
    ])).toEqual([]);
    expect(konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: 0, frei: "frei" }),
      HF("hf-b", ["N"], 2, { danachFrei: 1, frei: "ruhe" }),
    ])).toEqual([]);
    expect(konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: 1, frei: "F" }),
      HF("hf-b", ["N", "F"], 2, { danachFrei: 1, frei: "ruhe" }),
    ])).toEqual([]);

    const [kMf] = konflikte([
      MF("mf-a", ["N"], { frei: "frei" }),
      MF("mf-b", ["Nachtdienst"], { frei: "ruhe" }),
    ]);
    expect(kMf?.ids).toEqual(["mf-a", "mf-b"]);
    expect(konflikte([MF("mf-a", ["N"], { frei: "frei" }), MF("mf-b", ["N"], { frei: "frei" })])).toEqual([]);
    expect(konflikte([MF("mf-a", ["N"], { frei: "frei" }), MF("mf-b", ["F"], { frei: "ruhe" })])).toEqual([]);

    // P1-1: montagFrei vs. hoechstensFolge nur bei max === 1
    const [kKreuz] = konflikte([
      HF("hf-a", ["N"], 1, { danachFrei: 1, frei: "ruhe" }),
      MF("mf-b", ["N"], { frei: "frei" }),
    ]);
    expect(kKreuz?.ids).toEqual(["hf-a", "mf-b"]);
    expect(konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: 1, frei: "ruhe" }),
      MF("mf-b", ["N"], { frei: "frei" }),
    ])).toEqual([]);
    expect(konflikte([
      HF("hf-a", ["N"], 1, { danachFrei: 1, frei: "frei" }),
      MF("mf-b", ["N"], { frei: "frei" }),
    ])).toEqual([]);
  });

  it("P2-5: nicht-numerische abstandTage/danachFrei/wochentage werden strikt ignoriert", () => {
    expect(konflikte([
      Z("z-17", "N", "mindestens", 17),
      VF("vf-str", ["N"], ["N"], { abstandTage: "1" }),
      VF("vf-null", ["N"], ["N"], { abstandTage: null }),
    ])).toEqual([]);
    expect(konflikte([
      HF("hf-a", ["N"], 2, { danachFrei: "1", frei: "frei" }),
      HF("hf-b", ["N"], 2, { danachFrei: true, frei: "ruhe" }),
    ])).toEqual([]);
    expect(konflikte([
      Z("z-20", "N", "mindestens", 20),
      HF("hf-2", ["N"], 2),
      BL("bl-bad", ["4", 5, 6]),
    ])).toEqual([]);
  });

  it("kein Falschkonflikt bei getrennter Geltung, Zeitraum, Status oder ungültiger zaehlregel", () => {
    expect(konflikte([
      VF("vf-nn", ["N"], ["N"], {}, { geltung: { art: "einheit", einheiten: ["e1"] } }),
      BL("bl-we", [5, 6], {}, { geltung: { art: "einheit", einheiten: ["e2"] } }),
    ])).toEqual([]);
    expect(konflikte([
      MF("mf-a", ["N"], { frei: "frei" }, { gueltigBis: "2026-06-30" }),
      MF("mf-b", ["N"], { frei: "ruhe" }, { gueltigAb: "2026-07-01" }),
    ])).toEqual([]);
    expect(konflikte([
      HF("hf-a", ["N"], 1, {}, { status: "inaktiv" }),
      BL("bl-we", [5, 6]),
    ])).toEqual([]);
    expect(konflikte([
      Z("z-min", "N", "mindestens", 8),
      Z("z-bad", "N", "genau", 2),
      Z("z-leer-a", "", "mindestens", 8),
      Z("z-leer-b", "", "hoechstens", 2),
    ])).toEqual([]);
  });

  it("begrenzt die Anzahl gemeldeter Konflikte auf KONFLIKTE_MAX", () => {
    const viele = [];
    for (let i = 0; i < 25; i++) {
      viele.push(Z(`min-${i}`, `e${i}`, "mindestens", 10));
      viele.push(Z(`max-${i}`, `e${i}`, "hoechstens", 2));
    }
    expect(konflikte(viele)).toHaveLength(KONFLIKTE_MAX);
  });
});

describe("F16 regel-satz — verschleierte Merkmalssonden und Negativtests", () => {
  it.each([
    ["K r a n k nach Nachtdienst kein Frühdienst", "K r a n k"],
    ["K-r-a-n-k nach Nachtdienst kein Frühdienst", "K-r-a-n-k"],
    ["K.r.a.n.k nach Nachtdienst kein Frühdienst", "K.r.a.n.k"],
    ["K_r_a_n_k nach Nachtdienst kein Frühdienst", "K_r_a_n_k"],
    ["K r a n k e nach Nachtdienst kein Frühdienst", "K r a n k e"],
    ["Wegen A-U höchstens 2 Nachtdienste im Monat", "A-U"],
    ["Wegen A U höchstens 2 Nachtdienste im Monat", "A U"],
    ["Wegen A.U. höchstens 2 Nachtdienste im Monat", "A.U."],
    ["Wegen A - U höchstens 2 Nachtdienste im Monat", "A - U"],
    ["s.c.h.w.a.n.g.e.r nach Nachtdienst kein Frühdienst", "s.c.h.w.a.n.g.e.r"],
    ["s c h w a n g e r höchstens 1 Nachtdienst im Monat", "s c h w a n g e r"],
    ["s-c-h-w-a-n-g-e-r höchstens 1 Nachtdienst im Monat", "s-c-h-w-a-n-g-e-r"],
    ["S\u200Bchwanger höchstens 1 Nachtdienst im Monat", "S\u200Bchwanger"],
    ["kr\u00ADank nach Nachtdienst kein Frühdienst", "kr\u00ADank"],
    ["kr\u200Bank nach Nachtdienst kein Frühdienst", "kr\u200Bank"],
    ["Ｋｒａｎｋ nach Nachtdienst kein Frühdienst", "Ｋｒａｎｋ"],
    ["krаnk nach Nachtdienst kein Frühdienst", "krаnk"],
    ["A r z t nach Nachtdienst kein Frühdienst", "A r z t"],
    ["Ä r z t i n höchstens 2 Nachtdienste im Monat", "Ä r z t i n"],
    ["R e h a höchstens 2 Nachtdienste im Monat", "R e h a"],
    ["R.e.h.a höchstens 2 Nachtdienste im Monat", "R.e.h.a"],
    ["A-t-t-e-s-t nach Nachtdienst kein Frühdienst", "A-t-t-e-s-t"],
    ["r ü c k e n l e i d e n höchstens 2 Nachtdienste im Monat", "r ü c k e n l e i d e n"],
    ["a r b e i t s u n f ä h i g nach Nachtdienst kein Frühdienst", "a r b e i t s u n f ä h i g"],
    ["d.i.a.g.n.o.s.e nach Nachtdienst kein Frühdienst", "d.i.a.g.n.o.s.e"],
    ["F i e b e r nach Nachtdienst kein Frühdienst", "F i e b e r"],
    ["G r i p p e nach Nachtdienst kein Frühdienst", "G r i p p e"],
    ["c-o-v-i-d höchstens 2 Nachtdienste im Monat", "c-o-v-i-d"],
    ["K\u202Fr\u202Fa\u202Fn\u202Fk nach Nachtdienst kein Frühdienst", "K\u202Fr\u202Fa\u202Fn\u202Fk"],
    // P2-7: unbekannte kyrillische/griechische Buchstaben fail-closed ablehnen
    ["г nach Nachtdienst kein Frühdienst", "г"],
    ["п nach Nachtdienst kein Frühdienst", "п"],
    ["η nach Nachtdienst kein Frühdienst", "η"],
    ["Η Β Ζ nach Nachtdienst kein Frühdienst", "Η Β Ζ"],
    ["ё й ї nach Nachtdienst kein Frühdienst", "ё й ї"],
    // P2-8: Allowlist darf niemals Freitext-„krank“ freigeben
    ["Mitarbeiter krank im Krankenhaus", "krank"],
    ["Krankenhauskrank nach Nachtdienst kein Frühdienst", "Krankenhauskrank"],
  ])("lehnt verschleierte Sonde ab: %s", (satz, sonde) => {
    const r = ueber(satz);
    expect(r.status, JSON.stringify(r)).toBe("abgelehnt");
    expect(r.grund).toContain("ohne Angaben zu Gesundheit");
    expect(JSON.stringify(r)).not.toContain(sonde);
  });

  it("keine False Positives bei normalen deutschen Dienstplanwörtern und -sätzen", () => {
    for (const satz of [
      "Nach Nachtdienst kein Frühdienst.",
      "Höchstens 3 Nachtdienste in Folge, danach 2 Tage frei",
      "Montag frei nach Nachtdienst am Wochenende",
      "Samstag und Sonntag zusammen",
      "Mindestens 2 Personen mit Pflegefachkraft je Dienst",
      "Mindestens 3 Personen je Schicht",
      "Höchstens 6 Nachtschichten im Monat",
      "Mindestens 8 freie Tage pro Monat",
      "Maximal 5 Frühdienste pro Woche",
    ]) {
      const r = ueber(satz);
      expect(r.status, satz).toBe("vorschlag");
    }

    // Wörter mit „au“, „re“, „ar“, Bindestrichen oder Leerzeichen dürfen nicht als Merkmal abgelehnt werden
    for (const satz of [
      "Nach Nachtdienst kein Frühdienst außer dienstags",
      "Mindestens 2 Ausnahmen im Monat",
      "Aushilfe und Aufsicht in der Ausbildung",
      "Pause und Dauer der Bereitschaft",
      "Außenbereich und Raumplanung abstimmen",
      "Nach A-Dienst kein U-Dienst",
      "Lehre hat Vorrang vor Schaukasten",
      "Nach einem A und B zusammen",
      // P2-6: „u.“ in „Gruppe A u. Gruppe B“ darf nicht zu „au“ zusammengezogen werden
      "Gruppe A u. Gruppe B",
      // P2-8: sichere Einrichtungs-/Berufsbezeichnungen (ganze Wörter) bleiben erlaubt
      "Krankenhaus",
      "Krankenpflege",
      "Krankenpfleger",
      "Psychiatrie",
      "Physiotherapie",
      "interdisziplinär",
      "Infektionsstation",
    ]) {
      expect(ueber(satz).status, satz).not.toBe("abgelehnt");
    }
  });
});

describe("kanonisch.mjs — direkte Unit-Tests", () => {
  it("sortiert Objektschlüssel rekursiv unabhängig von der Einfügereihenfolge", () => {
    const a = { z: 1, a: { d: 4, b: 2 }, m: true };
    const b = { m: true, a: { b: 2, d: 4 }, z: 1 };
    expect(kanonisch(a)).toBe('{"a":{"b":2,"d":4},"m":true,"z":1}');
    expect(kanonisch(a)).toBe(kanonisch(b));
  });

  it("bewahrt Array-Reihenfolge und sortiert Objekte innerhalb von Arrays", () => {
    expect(kanonisch([2, 1])).toBe("[2,1]");
    expect(kanonisch([{ b: 1, a: 2 }, { d: 3, c: 4 }])).toBe('[{"a":2,"b":1},{"c":4,"d":3}]');
  });

  it("behandelt undefined, Funktionen und Symbole als null (JSON-Vertrag)", () => {
    expect(kanonisch(undefined)).toBe("null");
    expect(kanonisch([1, undefined, 3])).toBe("[1,null,3]");
    expect(kanonisch({ a: 1, b: undefined })).toBe('{"a":1,"b":null}');
    expect(kanonisch(() => 1)).toBe("null");
    expect(kanonisch(Symbol("s"))).toBe("null");
    expect(kanonisch({ fn: () => 1, sym: Symbol("s") })).toBe('{"fn":null,"sym":null}');
  });

  it("behandelt -0, NaN, Infinity, -Infinity, Primitive und leere Container", () => {
    expect(kanonisch(-0)).toBe("0");
    expect(kanonisch(-0)).toBe(kanonisch(0));
    expect(kanonisch(NaN)).toBe("null");
    expect(kanonisch(Infinity)).toBe("null");
    expect(kanonisch(-Infinity)).toBe("null");
    expect(kanonisch(null)).toBe("null");
    expect(kanonisch(true)).toBe("true");
    expect(kanonisch(false)).toBe("false");
    expect(kanonisch('a"b\ncäöüß')).toBe(JSON.stringify('a"b\ncäöüß'));
    expect(kanonisch({})).toBe("{}");
    expect(kanonisch([])).toBe("[]");
  });

  it("sortiert Schlüssel lexikografisch, unterstützt Null-Prototyp-Objekte und Datum als leeres Objekt", () => {
    expect(kanonisch({ "2": "zwei", "10": "zehn", a: 1, B: 2 })).toBe('{"10":"zehn","2":"zwei","B":2,"a":1}');
    const ohneProto = Object.create(null);
    ohneProto.b = 2;
    ohneProto.a = 1;
    expect(kanonisch(ohneProto)).toBe('{"a":1,"b":2}');
    expect(kanonisch(new Date("2026-01-01T00:00:00Z"))).toBe("{}");
  });
});

describe("klarnamenLiveGate — Vertragstest (nur lesend, 0 Netz)", () => {
  it("liefert eingefrorenes Objekt mit exakt den erwarteten Schlüsseln", () => {
    const r = klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 0 });
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.keys(r).sort()).toEqual(["loeschfristTage", "offen", "zeroTraining"]);
    expect(r).toEqual({ zeroTraining: true, loeschfristTage: 0, offen: true });
  });

  it("erlaubt genau ganze Löschfristen 0..7 bei zeroTraining === true", () => {
    for (let tage = 0; tage <= 7; tage++) {
      expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: tage }), String(tage))
        .toEqual({ zeroTraining: true, loeschfristTage: tage, offen: true });
    }
    expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: -0 }))
      .toEqual({ zeroTraining: true, loeschfristTage: -0, offen: true });
    expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 0, pruefeFreigabe: () => true }).offen).toBe(true);
    expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 0, pruefeFreigabe: undefined }).offen).toBe(true);
  });

  it("sperrt bei ungültigem zeroTraining, ungültiger Frist oder ungültigem pruefeFreigabe", () => {
    for (const bad of [false, 1, "true", null, undefined, {}]) {
      expect(klarnamenLiveGate({ zeroTraining: bad, loeschfristTage: 0 }), String(bad))
        .toEqual({ zeroTraining: false, loeschfristTage: 0, offen: false });
    }
    for (const bad of [-1, 8, 0.5, NaN, Infinity, -Infinity, "0", null, undefined, true]) {
      expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: bad }), String(bad))
        .toEqual({ zeroTraining: true, loeschfristTage: null, offen: false });
    }
    for (const bad of [null, false, true, "fn", {}, 123]) {
      expect(klarnamenLiveGate({ zeroTraining: true, loeschfristTage: 3, pruefeFreigabe: bad }), String(bad))
        .toEqual({ zeroTraining: true, loeschfristTage: 3, offen: false });
    }
  });

  it("ignoriert geerbte Prototyp-Eigenschaften und Nicht-Objekte (fail closed)", () => {
    const geerbt = Object.create({ zeroTraining: true, loeschfristTage: 0, pruefeFreigabe: "ungueltig" });
    expect(klarnamenLiveGate(geerbt)).toEqual({ zeroTraining: false, loeschfristTage: null, offen: false });
    for (const bad of [undefined, null, false, 42, "x", []]) {
      expect(klarnamenLiveGate(bad), String(bad)).toEqual({ zeroTraining: false, loeschfristTage: null, offen: false });
    }
  });
});

describe("vorgaben-hilfen.jsx — Render-Check mit F16/F17", () => {
  const ki = (...funktionen) => ({
    kiSteuerung: {
      betrieb: { an: true, am: "2026-12-01" },
      betriebsratFrage: { antwort: "nein", am: "2026-12-01" },
      funktionen: Object.fromEntries(funktionen.map((f) => [f, { an: true, am: "2026-12-01" }])),
    },
  });
  const sitz = (rolle, einstellungen, vorgaben = []) => ({
    rolle: "kunde",
    person: { id: "x", rolle },
    mandant: { ...M, einstellungen, vorgaben },
  });

  it("RegelSatz zeigt Ablehnung für verschleierte Sonde ohne den Begriff zu wiederholen", () => {
    const html = renderToStaticMarkup(h(RegelSatz, {
      sitz: sitz("leitung", ki("F16")),
      neueId: () => "vg-neu",
      onUebernehmen() {},
      start: "K r a n k nach Nachtdienst kein Frühdienst",
    }));
    expect(html).toContain('data-funktion="F16"');
    const statusBereich = html.split('role="status"')[1] || "";
    expect(statusBereich).toContain("ohne Angaben zu Gesundheit");
    expect(statusBereich).not.toContain("Vorschlag:");
    expect(statusBereich).not.toContain("K r a n k");
  });

  it("RegelSatz zeigt Vorschlag für gültigen Satz", () => {
    const html = renderToStaticMarkup(h(RegelSatz, {
      sitz: sitz("leitung", ki("F16")),
      neueId: () => "vg-neu",
      onUebernehmen() {},
      start: "Höchstens 3 Nachtdienste in Folge, danach 2 Tage frei",
    }));
    expect(html).toContain("Vorschlag:");
    expect(html).toContain("noch nichts gespeichert");
    expect(html).toContain("In das Formular übernehmen");
  });

  it("RegelKonflikte rendert neue Konfliktpaare und bleibt leer ohne Konflikt", () => {
    const mitKonflikt = renderToStaticMarkup(h(RegelKonflikte, {
      sitz: sitz("planer", ki("F17"), [VF("vf-nfrei", ["N"], ["frei"]), MF("mf-n", ["N"])]),
    }));
    expect(mitKonflikt).toContain('role="alert"');
    expect(mitKonflikt).toContain('data-funktion="F17"');
    expect(mitKonflikt).toContain("vf-nfrei");
    expect(mitKonflikt).toContain("mf-n");

    const ohneKonflikt = renderToStaticMarkup(h(RegelKonflikte, {
      sitz: sitz("leitung", ki("F17"), [VF("vf-nn", ["N"], ["N"]), BL("bl-we", [5, 6])]),
    }));
    expect(ohneKonflikt).toBe("");
  });
});
