/* ==========================================================================
   P29-W15 — Gating- & Isolations-Matrix: 8 aktive Z5-Pakete × 16 Branchenmodule

   Prüft lückenlos (128 Zellen + Sonderfälle):
     1. Vertrags- & Katalogintegrität (8 Z5-Pakete, 16 Registry-Module).
     2. Bidirektionale Konsistenz PAKET_MERKMALE ↔ BRANCHENMODULE[].pakete.
     3. Kein Cross-Branch-Leak in modulGebucht, modulAktiv, modulZustand,
        kannMerkmal, gebuchteModulIds, oberflaechenFuer und branchenBefunde.
     4. Kündigungsschutz (paketKuendigungen inkl. Alias-Paketen) — auch in
        kern.jsx (gebuchteModulIds / Betriebliche Regelwerte).
     5. BetrVG § 87 Abs. 1 Nr. 6 Gate: wachbuch, objektbericht, revierkontrolle
        fail-closed ohne gültige Mitbestimmungsbestätigung (Server + UI +
        disabled Buttons).
     6. Direkter Aufruf von MODUL_OBERFLAECHEN[].ansicht (index.js) für
        tourenplan, lagerwellen, revierkontrolle, wechselschicht ist fail-closed.
     7. Abhängigkeits-Gates (objektbericht -> posten, maschinenqual -> anlagen),
        Demo-Schema-Bestandsaufnahme (DEMO_KENNUNGEN unverändert ohne Klinik).
   ========================================================================== */
// zeit-ok: feste Systemzeit über vi.useFakeTimers() für deterministische Stichtagsprüfungen.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BRANCHENMODULE,
  MITBESTIMMUNG_HINWEIS,
  modulGebucht,
  modulAktiv,
  modulZustand,
  branchenmoduleZusammen,
  pruefeModulRegistry,
  pruefeModulStatus,
} from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { pruefeModulSchreibwege, modulSchreibwegeAnwenden } from "../server/lib/modulschreibwege.mjs";
import {
  PAKET_MERKMALE,
  PAKET_FREIGABEN,
  paketZustand,
  paketBuchbar,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { kannMerkmal } from "../server/lib/paketliste.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { wachbuchAnhaengen } from "../server/lib/modul-wachbuchweg.mjs";
import { tourenplanZusammen, tourenplanBefunde } from "../server/lib/modul-tourenplan.mjs";
import { lagerwellenZusammen, lagerwellenBefunde } from "../server/lib/modul-lagerwellen.mjs";
import { revierkontrolleZusammen, revierkontrolleBefunde } from "../server/lib/modul-revierkontrolle.mjs";
import { wechselschichtZusammen, wechselschichtBefunde } from "../server/lib/modul-wechselschicht.mjs";
import { DEMO_KENNUNGEN } from "../server/lib/erstbefuellung.mjs";
import { BranchenModule, gebuchteModulIds } from "../src/module/kern.jsx";
import { MODUL_OBERFLAECHEN, oberflaechenFuer, pruefeOberflaechen } from "../src/module/index.js";
import { BetriebsratModule } from "../src/module/betriebsrat-sicht.js";
import { RevierkontrolleAnsicht } from "../src/module/RevierkontrolleAnsicht.jsx";

const HEUTE = "2026-12-25";
const ZEIT = "2026-12-25T10:00:00.000Z";
const Z5_PAKETE = Object.freeze([
  "industrie",
  "pflege",
  "sicherheit",
  "klinik",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);
const MB_MODULE = Object.freeze(["wachbuch", "objektbericht", "revierkontrolle"]);

const mbBestaetigt = (grundlage = "BV 2026-12 § 4") => ({
  grundlage,
  bestaetigtAm: ZEIT,
  bestaetigtVon: "l1",
});

function alleModuleAn({ mitMb = true, nurId = null } = {}) {
  const out = {};
  for (const mod of BRANCHENMODULE) {
    if (nurId && mod.id !== nurId) continue;
    out[mod.id] = {
      an: true,
      eingeschaltetAm: ZEIT,
      ...(mitMb && mod.mitbestimmung ? { mitbestimmung: mbBestaetigt() } : {}),
    };
  }
  return out;
}

function betriebFuer(pakete, { branchenmodule = {}, extra = {} } = {}) {
  return {
    id: "m-p29-w15",
    name: "Prüfbetrieb W15",
    pakete,
    personen: [
      { id: "p1", vorname: "Alex", nachname: "Test", rolle: "mitarbeiter", status: "aktiv", qualifikationen: [] },
      { id: "l1", vorname: "Kim", nachname: "Leitung", rolle: "leitung", status: "aktiv", qualifikationen: [] },
    ],
    einheiten: [{ id: "e1", name: "Bereich 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: 1 }] }],
    postenPlan: { [`p1|${HEUTE}`]: "po1" },
    reviere: [{ id: "r1", bezeichnung: "Tor Nord", kontrollintervallMinuten: 60, sollbesetzung: 1, kontrollpunkte: [{ id: "kp1", bezeichnung: "Zaun", pflicht: true }], qualifikationen: [] }],
    touren: [{ id: "t1", name: "Tour Nord", gebiet: "Nord", zeitfenster: { von: "07:00", bis: "11:00" }, fahrzeitpufferMinuten: 15, sollbesetzung: 1, pflichtqualifikationen: [] }],
    lagerbereiche: [{ id: "lb1", name: "Halle A", rampen: 2, nachweise: [], wellen: [{ id: "w1", name: "Früh", von: "06:00", bis: "10:00", soll: 1, qualifikationen: [], spitzenlast: false }] }],
    wechselgruppen: [{ id: "wg1", name: "Gruppe A", schichtsystem: "4-schicht", rotationsrichtung: "vorwaerts", zyklusfolge: ["F", "S", "N", "FREI"], maxNachtschichtfolge: null, sollGruppenstaerke: 1, zielWochenendquote: null }],
    einstellungen: { branchenmodule },
    ...extra,
  };
}

const artikelMap = (html) => {
  const map = new Map();
  for (const m of html.matchAll(/<article[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g)) {
    const label = m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
    map.set(label, m[2]);
  }
  return map;
};

const knoepfe = (html) => [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({
  attr: m[1],
  disabled: /\bdisabled(?:="")?(?:\s|$)/.test(m[1]),
  text: m[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(ZEIT));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("P29-W15: Vertrags- & Matrixbasis (8 Z5-Pakete × 16 Branchenmodule)", () => {
  it("erfüllt alle Selbstprüfungen und zählt exakt 8 aktive Z5-Pakete und 16 Module", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_PAKETE].sort());
    for (const p of Z5_PAKETE) {
      expect(paketZustand(p), p).toBe(5);
      expect(paketBuchbar(p), p).toBe(true);
    }
    expect(BRANCHENMODULE).toHaveLength(16);
    expect(pruefeModulRegistry(BRANCHENMODULE, { regelIds: REGELN_BRANCHEN.map((r) => r.id) })).toEqual([]);
    expect(pruefeModulStatus(BRANCHENMODULE)).toEqual([]);
    expect(pruefeBranchenkatalog(REGELN_BRANCHEN)).toEqual([]);
    expect(pruefeModulSchreibwege()).toEqual([]);
    expect(pruefeOberflaechen()).toEqual([]);
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    expect(BRANCHENMODULE.filter((x) => x.mitbestimmung).map((x) => x.id).sort()).toEqual([...MB_MODULE].sort());
    expect(BRANCHENMODULE.filter((x) => x.bewachvFrist).map((x) => x.id).sort()).toEqual([...MB_MODULE].sort());
  });

  it("ist bidirektional konsistent zwischen PAKET_MERKMALE und BRANCHENMODULE[].pakete (128 Zellen)", () => {
    let zellen = 0;
    for (const paket of Z5_PAKETE) {
      const merkmale = new Set(PAKET_MERKMALE[paket]);
      for (const mod of BRANCHENMODULE) {
        zellen += 1;
        expect(merkmale.has(mod.merkmal), `${paket} × ${mod.id}`).toBe(mod.pakete.includes(paket));
      }
    }
    expect(zellen).toBe(128);
  });

  it("weist unbekannte und Prototyp-Paketkennungen fail-closed ab", () => {
    for (const bad of ["__proto__", "constructor", "toString", "unbekannt", "pilot", ""]) {
      const m = betriebFuer([bad], { branchenmodule: alleModuleAn({ mitMb: true }) });
      expect(gebuchteModulIds(m).size, bad).toBe(0);
      for (const mod of BRANCHENMODULE) {
        expect(modulGebucht(m, mod.id), `${bad} × ${mod.id}`).toBe(false);
        expect(modulAktiv(m, mod.id), `${bad} × ${mod.id}`).toBe(false);
        expect(modulZustand(m, mod.id), `${bad} × ${mod.id}`).toBe("nicht-gebucht");
      }
    }
    expect(gebuchteModulIds({ pakete: "sicherheit" }).size).toBe(0);
  });
});

describe("P29-W15: 8 × 16 Isolations-Matrix (kein Cross-Branch-Leak, § 87 BetrVG)", () => {
  for (const paket of Z5_PAKETE) {
    it(`Paket „${paket}“: isoliert alle 16 Module exakt, blockiert § 87 ohne Nachweis`, () => {
      const mOhneMb = betriebFuer([paket], { branchenmodule: alleModuleAn({ mitMb: false }) });
      const mMitMb = betriebFuer([paket], { branchenmodule: alleModuleAn({ mitMb: true }) });
      const gebuchtSet = gebuchteModulIds(mMitMb);
      const aktiveOberflaechenOhneMb = new Set(
        ["betrieb", "tag", "dienstart"].flatMap((ort) => oberflaechenFuer(mOhneMb, ort, { darf: () => true })
          .filter((x) => x.modus === "aktiv").map((x) => x.eintrag.modul)),
      );
      const aktiveOberflaechenMitMb = new Set(
        ["betrieb", "tag", "dienstart"].flatMap((ort) => oberflaechenFuer(mMitMb, ort, { darf: () => true })
          .filter((x) => x.modus === "aktiv").map((x) => x.eintrag.modul)),
      );
      const oberflaechenOhneExport = new Set(
        ["betrieb", "tag", "dienstart"].flatMap((ort) => oberflaechenFuer(mOhneMb, ort, { darf: () => false }).map((x) => x.eintrag.modul)),
      );

      for (const mod of BRANCHENMODULE) {
        const erwartetGebucht = mod.pakete.includes(paket);
        const tag = `${paket} × ${mod.id}`;
        expect(modulGebucht(mMitMb, mod.id, BRANCHENMODULE, HEUTE), tag).toBe(erwartetGebucht);
        expect(gebuchtSet.has(mod.id), tag).toBe(erwartetGebucht);
        expect(kannMerkmal(mMitMb, mod.merkmal), tag).toBe(erwartetGebucht);

        if (!erwartetGebucht) {
          expect(modulZustand(mOhneMb, mod.id), tag).toBe("nicht-gebucht");
          expect(modulZustand(mMitMb, mod.id), tag).toBe("nicht-gebucht");
          expect(modulAktiv(mOhneMb, mod.id, BRANCHENMODULE, new Set(), HEUTE), tag).toBe(false);
          expect(modulAktiv(mMitMb, mod.id, BRANCHENMODULE, new Set(), HEUTE), tag).toBe(false);
          expect(aktiveOberflaechenOhneMb.has(mod.id), tag).toBe(false);
          expect(aktiveOberflaechenMitMb.has(mod.id), tag).toBe(false);
          expect(oberflaechenOhneExport.has(mod.id), `${tag} ohne export.data`).toBe(false);
        } else if (mod.mitbestimmung) {
          expect(modulZustand(mOhneMb, mod.id), tag).toBe("mitbestimmung-offen");
          expect(modulAktiv(mOhneMb, mod.id, BRANCHENMODULE, new Set(), HEUTE), tag).toBe(false);
          expect(aktiveOberflaechenOhneMb.has(mod.id), tag).toBe(false);
          expect(oberflaechenOhneExport.has(mod.id), `${tag} ohne export.data`).toBe(false);

          expect(modulZustand(mMitMb, mod.id), tag).toBe("an");
          expect(modulAktiv(mMitMb, mod.id, BRANCHENMODULE, new Set(), HEUTE), tag).toBe(true);
          expect(aktiveOberflaechenMitMb.has(mod.id), tag).toBe(true);
        } else {
          expect(modulZustand(mOhneMb, mod.id), tag).toBe("an");
          expect(modulAktiv(mOhneMb, mod.id, BRANCHENMODULE, new Set(), HEUTE), tag).toBe(true);
          expect(aktiveOberflaechenOhneMb.has(mod.id), tag).toBe(true);
        }
      }

      /* UI-SSR: BranchenModule zeigt alle 16 Karten, aber niemals Schaltflächen für ungebuchte Module */
      const html = renderToStaticMarkup(h(BranchenModule, {
        sitz: { rolle: "kunde", zugangRolle: "leitung", person: mOhneMb.personen[1], mandant: mOhneMb },
        akt: { setzeEinstellung: () => {} },
        darf: () => true,
        kontext: { personenImDienst: () => [] },
      }));
      const kartenBereich = html.slice(0, html.indexOf("Moduloberflächen"));
      const karten = artikelMap(kartenBereich);
      expect(karten.size).toBe(16);
      for (const mod of BRANCHENMODULE) {
        const card = karten.get(mod.name) || "";
        expect(card.length, `${paket} Karte ${mod.id}`).toBeGreaterThan(0);
        if (!mod.pakete.includes(paket)) {
          expect(card, `${paket} × ${mod.id}`).toContain("Paket nicht gebucht");
          expect(knoepfe(card).filter((k) => k.text !== "Daten exportieren (JSON)"), `${paket} × ${mod.id}`).toHaveLength(0);
        } else if (mod.mitbestimmung) {
          expect(card, `${paket} × ${mod.id}`).toContain("eingeschaltet, aber ohne Bestätigung der Mitbestimmung — wirkt nicht");
          expect(knoepfe(card).some((k) => k.text === "Einschalten"), `${paket} × ${mod.id}`).toBe(false);
          expect(card, `${paket} × ${mod.id}`).not.toContain('aria-label="Höchst');
        }
      }
    });
  }

  it("hält Abhängigkeits-Gates ein (objektbericht -> posten, maschinenqual -> anlagen)", () => {
    const mSich = betriebFuer(["sicherheit"], {
      branchenmodule: {
        posten: { an: false, eingeschaltetAm: ZEIT },
        objektbericht: { an: true, eingeschaltetAm: ZEIT, mitbestimmung: mbBestaetigt() },
      },
    });
    expect(modulZustand(mSich, "objektbericht")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(mSich, "objektbericht")).toBe(false);

    const mInd = betriebFuer(["industrie"], {
      branchenmodule: {
        anlagen: { an: false, eingeschaltetAm: ZEIT },
        maschinenqual: { an: true, eingeschaltetAm: ZEIT },
      },
    });
    expect(modulZustand(mInd, "maschinenqual")).toBe("abhaengigkeit-fehlt");
    expect(modulAktiv(mInd, "maschinenqual")).toBe(false);
  });

  it("blockiert gekündigte Pakete (inkl. Alias) auch in gebuchteModulIds und BranchenModule-Regelzeilen", () => {
    const mGekuendigt = betriebFuer(["sicherheit"], {
      branchenmodule: alleModuleAn({ mitMb: true }),
      extra: {
        preisgestaltung: {
          paketKuendigungen: {
            sicherheit: { bis: "2026-11", zum: "2026-12", von: "Leitung", datum: "2026-11-10" },
          },
        },
      },
    });
    expect(modulGebucht(mGekuendigt, "posten", BRANCHENMODULE, HEUTE)).toBe(false);
    expect(gebuchteModulIds(mGekuendigt).size).toBe(0);
    const html = renderToStaticMarkup(h(BranchenModule, {
      sitz: { rolle: "kunde", zugangRolle: "leitung", person: mGekuendigt.personen[1], mandant: mGekuendigt },
      akt: { setzeEinstellung: () => {} },
      darf: () => true,
      kontext: { personenImDienst: () => [] },
    }));
    expect(html).not.toContain("POSTEN-BESETZUNG-01");
    expect(html).not.toContain("Betriebliche Regelwerte");

    const mAliasGekuendigt = betriebFuer(["krankenhaus"], {
      branchenmodule: alleModuleAn({ mitMb: true }),
      extra: {
        preisgestaltung: {
          paketKuendigungen: {
            krankenhaus: { bis: "2026-11", zum: "2026-12", von: "Leitung", datum: "2026-11-10" },
          },
        },
      },
    });
    expect(gebuchteModulIds(mAliasGekuendigt).size).toBe(0);
    expect(modulAktiv(mAliasGekuendigt, "bereitschaftsdienst", BRANCHENMODULE, new Set(), HEUTE)).toBe(false);
  });
});

describe("P29-W15: BetrVG § 87 Gate, disabled Buttons und BE-12 Schreibweg-Härtung", () => {
  it("verweigert Einschalten und Datenänderungen der § 87-Module ohne gültige Mitbestimmung (Server)", () => {
    for (const [paket, modId] of [["sicherheit", "wachbuch"], ["sicherheit", "objektbericht"], ["werk_objektschutz", "revierkontrolle"]]) {
      const alt = betriebFuer([paket]);
      for (const badMb of [undefined, { bestaetigt: false, grundlage: "BV" }, { bestaetigt: true, grundlage: "   " }]) {
        const neu = structuredClone(alt);
        neu.einstellungen.branchenmodule = { [modId]: { an: true, ...(badMb ? { mitbestimmung: badMb } : {}) } };
        const res = branchenmoduleZusammen(alt, neu, { person: "l1" }, true);
        expect(res.grund, `${modId} ${JSON.stringify(badMb)}`).toBeTruthy();
      }
      /* Wiederverwenden einer alten Bestätigung nach Ausschalten ist unzulässig */
      const altAus = betriebFuer([paket], {
        branchenmodule: { [modId]: { an: false, eingeschaltetAm: ZEIT, mitbestimmung: mbBestaetigt("BV alt") } },
      });
      const neuWieder = structuredClone(altAus);
      neuWieder.einstellungen.branchenmodule[modId] = { an: true, mitbestimmung: { bestaetigt: true, ...mbBestaetigt("BV alt") } };
      expect(branchenmoduleZusammen(altAus, neuWieder, { person: "l1" }, true).grund).toBeTruthy();
    }

    /* Direkte Schreibversuche ohne Mitbestimmung (Whitespace-Grundlage) */
    const mWbOhne = betriebFuer(["sicherheit"], {
      branchenmodule: { wachbuch: { an: true, eingeschaltetAm: ZEIT, mitbestimmung: { grundlage: "  ", bestaetigtAm: ZEIT } } },
    });
    const wbRes = wachbuchAnhaengen(
      mWbOhne,
      { personId: "p1", rolle: "mitarbeiter" },
      { datum: HEUTE, uhrzeit: "08:00", objektId: "o1", art: "hinweis", text: "Test" },
      { jetzt: ZEIT, id: "wb-12345678", heute: HEUTE },
    );
    expect("status" in wbRes && wbRes.status).toBe(403);

    const mRvOhne = betriebFuer(["werk_objektschutz"], {
      branchenmodule: { revierkontrolle: { an: true, eingeschaltetAm: ZEIT } },
    });
    const rvRes = revierkontrolleZusammen(mRvOhne, { ...mRvOhne, reviere: [] }, { rolle: "leitung", darfOrgEdit: true }, { module: BRANCHENMODULE });
    expect(rvRes.code).toBe("MITBESTIMMUNG_FEHLT");
    expect(revierkontrolleBefunde(mRvOhne, HEUTE, { module: BRANCHENMODULE })).toEqual([]);
    expect(modulSchreibwegeAnwenden(mRvOhne, { ...mRvOhne, reviere: [] }, { umfang: "voll", darfOrgEdit: true, sitzung: { person: "l1", rolle: "leitung" } }).grund).toBeTruthy();
  });

  it("rendert deaktivierte Einschalten-Buttons ohne Nachweis (BranchenModule, RevierkontrolleAnsicht, BetriebsratModule)", () => {
    const mAus = betriebFuer(["werk_objektschutz"], { branchenmodule: {} });
    const html = renderToStaticMarkup(h(BranchenModule, {
      sitz: { rolle: "kunde", zugangRolle: "leitung", person: mAus.personen[1], mandant: mAus },
      akt: { setzeEinstellung: () => {} },
      darf: () => true,
      kontext: { personenImDienst: () => [] },
    }));
    const karten = artikelMap(html);
    for (const name of ["Wachbuch", "Objektbericht", "Revierkontrolle & Werkschutz"]) {
      const card = karten.get(name) || "";
      expect(card, name).toContain(MITBESTIMMUNG_HINWEIS);
      const eins = knoepfe(card).filter((k) => k.text === "Einschalten");
      expect(eins, name).toHaveLength(1);
      expect(eins[0].disabled, name).toBe(true);
    }

    /* RevierkontrolleAnsicht: Buttons auch bei kannSchreiben=true disabled ohne Mitbestimmung */
    const rvOhneMb = betriebFuer(["werk_objektschutz"], {
      branchenmodule: { revierkontrolle: { an: true, eingeschaltetAm: ZEIT } },
    });
    const rvHtml = renderToStaticMarkup(h(RevierkontrolleAnsicht, {
      m: rvOhneMb,
      datum: HEUTE,
      kannSchreiben: true,
      kannPlanSchreiben: true,
      module: BRANCHENMODULE,
    }));
    expect(rvHtml).toContain("Inaktiv — Mitbestimmung (§ 87 Abs. 1 Nr. 6 BetrVG) oder Buchung offen");
    for (const btn of knoepfe(rvHtml).filter((k) => k.text === "Revier speichern" || k.text === "Zuordnung speichern")) {
      expect(btn.disabled, btn.text).toBe(true);
    }

    /* BetriebsratModule: rein lesend, keine Buttons/Eingaben, warnt bei fehlender Mitbestimmung */
    const brHtml = renderToStaticMarkup(h(BetriebsratModule, {
      sitz: { rolle: "kunde", zugangRolle: "betriebsrat", person: { id: "br1", vorname: "BR", nachname: "Test" }, mandant: rvOhneMb },
    }));
    expect(brHtml).toContain("Keine Bestätigung der Mitbestimmung gespeichert — das Modul wirkt nicht.");
    expect(knoepfe(brHtml)).toHaveLength(0);
    expect(brHtml).not.toMatch(/<(input|select|textarea)\b/);
  });

  it("MODUL_OBERFLAECHEN[].ansicht (index.js) gibt ohne aktives Modul keine Schreibrechte oder Callbacks weiter", () => {
    const fälle = [
      ["tourenplan", "pflege", false],
      ["lagerwellen", "industrie", false],
      ["revierkontrolle", "sicherheit", false],
      ["revierkontrolle", "werk_objektschutz", true], // an=true, aber ohne Mitbestimmung und ohne eingeschaltetAm!
      ["wechselschicht", "industrie", false],
    ];
    for (const [modId, paket, anOhneMb] of fälle) {
      const m = betriebFuer([paket], {
        branchenmodule: anOhneMb ? { [modId]: { an: true } } : {},
      });
      const eintrag = MODUL_OBERFLAECHEN.find((x) => x.modul === modId);
      expect(eintrag, modId).toBeTruthy();
      const el = eintrag.ansicht({ m, datum: HEUTE, heute: HEUTE, darf: () => true, akt: {} });
      const props = el.props;
      if (modId === "tourenplan") {
        expect(props.schreibrecht).toEqual({ touren: false, tourenPlan: false });
        expect(props.onSpeichernTouren).toBeUndefined();
        expect(props.onSpeichernPlan).toBeUndefined();
      } else if (modId === "lagerwellen") {
        expect(props.darfBereiche).toBe(false);
        expect(props.darfPlan).toBe(false);
        expect(props.onSpeichern).toBeUndefined();
      } else if (modId === "revierkontrolle") {
        expect(props.kannSchreiben).toBe(false);
        expect(props.kannPlanSchreiben).toBe(false);
        expect(props.aufSpeichern).toBeNull();
        expect(props.aufSpeichernPlan).toBeNull();
      } else if (modId === "wechselschicht") {
        expect(props.kannSchreiben).toBe(false);
        expect(props.onSpeichern).toBeUndefined();
      }
    }
  });

  it("BE-12 Schreib- & Befundwege isolieren Cross-Branch-Zugriffe fail-closed", () => {
    const auth = { rolle: "leitung", darfOrgEdit: true, darfPlanEditAll: true, darf: () => true };
    const mPflege = betriebFuer(["pflege"], { branchenmodule: alleModuleAn({ mitMb: true }) });
    const mIndustrie = betriebFuer(["industrie"], { branchenmodule: alleModuleAn({ mitMb: true }) });
    const mSicherheit = betriebFuer(["sicherheit"], { branchenmodule: alleModuleAn({ mitMb: true }) });

    expect(tourenplanZusammen(mPflege, { ...mPflege, touren: [] }, auth, { module: BRANCHENMODULE, pruefeModul: true }).code).toBe("MODUL_INAKTIV");
    expect(tourenplanBefunde(mPflege, HEUTE, { module: BRANCHENMODULE })).toEqual([]);

    expect(lagerwellenZusammen(mIndustrie, { ...mIndustrie, lagerbereiche: [] }, auth, { module: BRANCHENMODULE, pruefeModul: true, heute: HEUTE }).code).toBe("MODUL_INAKTIV");
    expect(lagerwellenBefunde(mIndustrie, HEUTE, { module: BRANCHENMODULE })).toEqual([]);

    expect(revierkontrolleZusammen(mSicherheit, { ...mSicherheit, reviere: [] }, auth, { module: BRANCHENMODULE }).code).toBe("MODUL_WIRKT_NICHT");
    expect(revierkontrolleBefunde(mSicherheit, HEUTE, { module: BRANCHENMODULE })).toEqual([]);

    expect(wechselschichtZusammen(mIndustrie, { ...mIndustrie, wechselgruppen: [] }, auth, { module: BRANCHENMODULE, pruefeModul: true }).code).toBe("MODUL_INAKTIV");
    expect(wechselschichtBefunde(mIndustrie, HEUTE, { module: BRANCHENMODULE })).toEqual([]);

    /* branchenBefunde für Industrie liefert keine Befunde anderer Branchen */
    const befunde = branchenBefunde(mIndustrie, mIndustrie.dienstarten[0], HEUTE, {
      personenImDienst: () => [],
      dienstAm: () => "F",
      qualGueltig: () => false,
      einheitAm: () => "e1",
      heute: HEUTE,
      module: BRANCHENMODULE,
    });
    for (const b of befunde) {
      expect(["anlagen", "maschinenqual", "kontimodelle"]).toContain(b.modul);
    }
  });

  it("Demo-Schema-Bestandsaufnahme (lesend): DEMO_KENNUNGEN enthält kein Klinik-Mandat", () => {
    expect(DEMO_KENNUNGEN).toEqual(["m-nordwacht", "m-lindenhof", "m-steinbach"]);
  });
});
