/* ==========================================================================
   Paketbeschreibung = Paketumfang (Betreiberentscheidung 04.12.2026 Nr. 13, E-6)

   Jede Beschreibung eines Branchenpakets nennt genau die Registry-Module, die das Paket enthält
   (server/lib/branchenmodule.mjs), und kein Modul eines anderen Pakets. Geprüft an drei Stellen:
     - App: PAKETE[].beschreibung (server/lib/paketliste.mjs, Betreiberansicht „Branchenpakete“),
     - App: Selbststart-Branchenwahl (BRANCHEN in src/main.jsx),
     - Website-Quelle: Kurztext je Paket (PAKETE in website/build.py; der volle Umfang kommt aus preise.json).
   Zusätzlich: kein Merkmal als Paketinhalt, das in Wirklichkeit jeder Betrieb hat (nicht paketgebunden), und
   keine Werbe- oder Rechtsaussagen. Preise prüft dieser Test nicht.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";
import { PAKET_MERKMALE, MERKMAL_NAMEN } from "../server/lib/paketstand.mjs";

const WURZEL = new URL("..", import.meta.url).pathname;
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");
const BRANCHENPAKETE = ["sicherheit", "pflege", "klinik", "industrie"];
const Z3_BRANCHENPAKETE = ["ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"];
const ALLE_APP_PAKETE = [...BRANCHENPAKETE, ...Z3_BRANCHENPAKETE];
const klein = (s) => String(s).toLowerCase();

/* Merkmale, die zwar in PAKET_MERKMALE eines Pakets stehen, deren Funktion aber jeder Betrieb hat:
   geofence — die Standortprüfung beim Stempeln schaltet jede Leitung ein (src/ansichten/geo-schalter.jsx, server/lib/rechte.mjs),
   ohne Paketprüfung; sperreEigen — eigene Vorgaben warnen seit E-19/E-21 in jeder Stufe. Sie sind kein Paketinhalt. */
const NICHT_PAKETGEBUNDEN = ["geofence", "sperreEigen"];
const NICHT_BEHAUPTEN = [...NICHT_PAKETGEBUNDEN.map((x) => MERKMAL_NAMEN[x]), "Geofence", "Vorlagen für interne Vorgaben"];
const WERBUNG_RECHT = /rechtssicher|geprüft|zertifiziert|garantiert|abgenommen\b|gesetzeskonform|DSGVO-konform|einsatzbereit|kompatib/i;

const moduleVon = (p) => BRANCHENMODULE.filter((x) => x.pakete.includes(p));
const fremdeModule = (p) => BRANCHENMODULE.filter((x) => !x.pakete.includes(p));

/* Kurznamen, die nur die knappe Selbststart-Zeile (src/main.jsx) verwendet; ihr Wortlaut ist in g9-nachtrag.test.js und
   g9-verkauf.test.js festgehalten. App-Paketliste und Website-Quelle nennen den vollen Registry-Namen. */
const KURZNAMEN = Object.freeze({ posten: ["Posten"], bereichsplan: ["Bereichsplanung"],
  bereitschaftsdienst: ["Bereitschaft und Rufbereitschaft"], anlagen: ["Anlagen"], kontimodelle: ["Kontischicht"] });
const namen = (m, kurz) => [m.name, ...(kurz ? KURZNAMEN[m.id] || [] : [])].map(klein);

/** Die Kurztexte der Website-Quelle je Paket (website/build.py, Liste PAKETE; zusammengesetzte Literale). */
function websiteKurz() {
  const q = lies("website/build.py");
  const block = q.slice(q.indexOf("\nPAKETE = ["), q.indexOf("\nROLLEN = ["));
  const aus = {};
  for (const teil of block.split("dict(id=").slice(1)) {
    const id = /^"([^"]+)"/.exec(teil)[1];
    if (!BRANCHENPAKETE.includes(id)) continue; // geplante 2027-Branchen haben noch keine Registry-Module
    const kurz = teil.slice(teil.indexOf("kurz="));
    aus[id] = [...kurz.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).join("");
  }
  return aus;
}

/** Die Selbststart-Texte je Branche (src/main.jsx, BRANCHEN). */
function selbststart() {
  const q = lies("src/main.jsx");
  return Object.fromEntries([...q.matchAll(/\["(sicherheit|pflege|klinik|industrie)", "[^"]+", "([^"]+)"\]/g)].map((m) => [m[1], m[2]]));
}

/* Die Quelltexte der Oberfläche und des Servers. src/pruefung.jsx ist die alte Selbstprüfung mit eigenen Kopien, kein Paketweg. */
const QUELLEN = (() => {
  const aus = [];
  const sammeln = (d) => {
    for (const n of readdirSync(join(WURZEL, d))) {
      const p = join(d, n);
      if (statSync(join(WURZEL, p)).isDirectory()) sammeln(p);
      else if (/\.(m?js|jsx)$/.test(n) && n !== "pruefung.jsx") aus.push([p, lies(p)]);
    }
  };
  sammeln("src"); sammeln("server");
  return aus;
})();
/** Wo ein Merkmal an ein Paket gebunden wird (kann/kannMerkmal mit der Kennung, Navigationsrecht PAKET:<merkmal>). */
const gebundenIn = (mm) => {
  const bindung = new RegExp(`kann(Merkmal)?\\([^)]*["']${mm}["']|PAKET:${mm}\\b`);
  return QUELLEN.filter(([, t]) => bindung.test(t)).map(([p]) => p);
};

const STELLEN = {
  "App (paketliste)": { texte: () => Object.fromEntries(PAKETE.filter((p) => !p.pflicht && BRANCHENPAKETE.includes(p.id)).map((p) => [p.id, p.beschreibung])) },
  "App (Selbststart)": { texte: selbststart, kurz: true },
  "Website-Quelle (Kurztext)": { texte: websiteKurz },
};

describe("Paketbeschreibung koppelt an die Modulzuordnung (Nr. 13)", () => {
  for (const [stelle, { texte, kurz = false }] of Object.entries(STELLEN)) {
    it(`${stelle}: jedes Paket hat eine Beschreibung`, () => {
      expect(Object.keys(texte()).sort()).toEqual([...BRANCHENPAKETE].sort());
    });
    it(`${stelle}: jedes Modul des Pakets steht in seiner Beschreibung`, () => {
      const t = texte();
      for (const p of BRANCHENPAKETE)
        for (const m of moduleVon(p))
          expect(namen(m, kurz).some((n) => klein(t[p]).includes(n)), `${p}: ${m.name} fehlt in „${t[p]}“`).toBe(true);
    });
    it(`${stelle}: keine Beschreibung nennt ein Modul, das ihr Paket nicht enthält`, () => {
      const t = texte();
      for (const p of BRANCHENPAKETE)
        for (const m of fremdeModule(p))
          for (const n of namen(m, true)) expect(klein(t[p]), `${p} nennt ${n}`).not.toContain(n);
    });
    it(`${stelle}: kein Merkmal eines anderen Pakets, nichts Nicht-Paketgebundenes, keine Werbe- oder Rechtsaussage`, () => {
      const t = texte();
      for (const p of BRANCHENPAKETE) {
        for (const [mm, name] of Object.entries(MERKMAL_NAMEN))
          if (!PAKET_MERKMALE[p].includes(mm) && !PAKET_MERKMALE.kern.includes(mm))
            expect(klein(t[p]), `${p} nennt ${name}`).not.toContain(klein(name));
        for (const falsch of NICHT_BEHAUPTEN) expect(klein(t[p]), `${p} nennt ${falsch}`).not.toContain(klein(falsch));
        expect(t[p], p).not.toMatch(WERBUNG_RECHT);
      }
    });
  }

  it("App (paketliste): alle 4 neuen Z3-Pakete (BE-12) nennen exakt ihre Module ohne Fremdmodule oder Werbe-/Rechtsaussagen", () => {
    const t = Object.fromEntries(PAKETE.filter((p) => !p.pflicht && Z3_BRANCHENPAKETE.includes(p.id)).map((p) => [p.id, p.beschreibung]));
    expect(Object.keys(t).sort()).toEqual([...Z3_BRANCHENPAKETE].sort());
    for (const p of Z3_BRANCHENPAKETE) {
      for (const m of moduleVon(p))
        expect(namen(m, false).some((n) => klein(t[p]).includes(n)), `${p}: ${m.name} fehlt in „${t[p]}“`).toBe(true);
      for (const m of fremdeModule(p))
        for (const n of namen(m, true)) expect(klein(t[p]), `${p} nennt ${n}`).not.toContain(n);
      for (const [mm, name] of Object.entries(MERKMAL_NAMEN))
        if (!PAKET_MERKMALE[p].includes(mm) && !PAKET_MERKMALE.kern.includes(mm))
          expect(klein(t[p]), `${p} nennt ${name}`).not.toContain(klein(name));
      for (const falsch of NICHT_BEHAUPTEN) expect(klein(t[p]), `${p} nennt ${falsch}`).not.toContain(klein(falsch));
      expect(t[p], p).not.toMatch(WERBUNG_RECHT);
      expect(t[p], p).toContain("fachliche Abnahme offen");
    }
  });

  it("die App-Beschreibung ist sachlich: Stand der Module (vorläufig = fachliche Abnahme offen) steht dabei", () => {
    for (const p of PAKETE.filter((x) => !x.pflicht))
      if (moduleVon(p.id).some((m) => m.status === "vorlaeufig")) expect(p.beschreibung, p.id).toContain("fachliche Abnahme offen");
  });

  it("Gegenprobe: die nicht paketgebundenen Merkmale sind im Code wirklich nicht an ein Paket gebunden", () => {
    /* Wird eines davon später an ein Paket gebunden (kann/kannMerkmal/PAKET:), gehört es wieder in die Beschreibung — dann
       NICHT_PAKETGEBUNDEN anpassen. */
    for (const mm of NICHT_PAKETGEBUNDEN) expect(gebundenIn(mm), mm).toEqual([]);
  });
});

describe("PAKET_MERKMALE koppelt an die Registry (Nr. 13)", () => {
  it("jedes Merkmal eines Branchenpakets (Z5 + Z3) ist ein Registry-Modul dieses Pakets oder im Code an ein Paket gebunden", () => {
    for (const p of ALLE_APP_PAKETE)
      for (const mm of PAKET_MERKMALE[p]) {
        const modul = BRANCHENMODULE.some((x) => x.merkmal === mm && x.pakete.includes(p));
        expect(modul || gebundenIn(mm).length > 0, `${p}: Merkmal ${mm} ohne Modul und ohne Paketbindung`).toBe(true);
      }
  });
  it("die nicht paketgebundenen Merkmale stehen in keinem Branchenpaket (Z5 + Z3)", () => {
    for (const p of ALLE_APP_PAKETE)
      for (const mm of NICHT_PAKETGEBUNDEN) expect(PAKET_MERKMALE[p], `${p}: ${mm}`).not.toContain(mm);
  });
});
