/* ==========================================================================
   P28-C01 — PB-35 Vollständigkeit & Härtung
   Prüft:
     1. Alle 8 aktiven Z5-Branchenpakete (industrie, klinik, pflege, sicherheit,
        ambulante_pflege, logistik, werk_objektschutz, komplexe_wechselschicht)
        mit strikter Erhaltung von `wert: null`, `quelle: "betrieblich_zu_pflegen"`,
        `pruefstatus: "vorlaeufig"` und `grundgeruest: true`.
     2. Keine Umgehung der ArbZG-Grenzen durch Typvertauschung (`einheit`),
        fehlende Pflichtobjekte, `abschwaechbar: true`, `quelle`-Manipulation
        oder nicht-finite Zahlenwerte (`NaN`, `Infinity`).
     3. Validierung benutzerdefinierter Überschreibungen (`pruefstatus`,
        `grundgeruest`, `geltung`, `regionalStruktur`, `anlagenStruktur`,
        `zuschlaege`-Zeitfenster/`aktiv`, `qualifikationS34a`, `exportiertAm`).
     4. Planprüfung bei betrieblich erhöhter Mindestpause (< 6 h / < 9 h).
     5. Import-Härtung (`grundgeruest: true` erzwungen, ungültiges `maxBytes`).
     6. SSR-Prüfung `BranchenregelwerkeEditor.jsx` für alle 8 Pakete,
        Reset-/Abbrechen-UX, Fehlerhinweise, Labels/ARIA und Token-Regeln.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AKTIVE_Z5_BRANCHENPAKETE,
  BRANCHENREGELWERK_SCHEMA,
  BRANCHENREGELWERK_SCHEMA_VERSION,
  BRANCHENREGELWERK_VORLAGEN,
  QUELLE_BETRIEBLICH,
  QUELLE_GESETZ,
  Z5_BRANCHENPAKET_PROFILE,
  berechneRegelwerkPruefsumme,
  erkenneRegelwerkKonflikte,
  exportiereBranchenregelwerk,
  importiereBranchenregelwerk,
  istRegelwerkGrundgeruest,
  offenePflegefelderZaehlen,
  pruefePlanMitBranchenregelwerk,
  regelwerkZusammenfassung,
  validiereBranchenregelwerk,
  vorlageFuerBranchenpaket,
  vorlageKlonen,
} from "../server/lib/branchenregelwerke.mjs";
import { PAKET_MERKMALE } from "../server/lib/paketstand.mjs";
import { BranchenregelwerkeEditor } from "../src/ansichten/BranchenregelwerkeEditor.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEST_ISO = "2026-12-25T12:00:00.000Z";
const ERWARTETE_Z5 = [
  "industrie",
  "klinik",
  "pflege",
  "sicherheit",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];

function sammleAlleFelder(rw) {
  const out = [];
  const aus = (pfad, obj) => {
    if (!obj || typeof obj !== "object") return;
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === "object" && !Array.isArray(v) && "wert" in v && "quelle" in v) {
        out.push({ pfad: `${pfad}.${k}`, feld: v });
      }
    }
  };
  aus("zuschlaege", rw.zuschlaege);
  aus("schichtKorridore", rw.schichtKorridore);
  aus("pausenUndRuhezeit", rw.pausenUndRuhezeit);
  aus("rufbereitschaft", rw.rufbereitschaft);
  aus("ausgleich", rw.ausgleich);
  for (const s of rw.bereitschaftsdienstStufen || []) {
    aus(`bereitschaftsdienstStufen.${s.stufe}`, s);
  }
  if (rw.qualifikationS34a && rw.qualifikationS34a.pruefungAktivieren) {
    out.push({ pfad: "qualifikationS34a.pruefungAktivieren", feld: rw.qualifikationS34a.pruefungAktivieren });
  }
  return out;
}

describe("P28-C01 PB-35: Alle 8 aktiven Z5-Branchenpakete & Grundgerüst-Garantie", () => {
  it("deckt exakt die 8 aktiven Z5-Pakete aus paketstand.mjs ab", () => {
    const ausPaketstand = Object.keys(PAKET_MERKMALE).filter((k) => k !== "kern").sort();
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual([...ERWARTETE_Z5].sort());
    expect([...AKTIVE_Z5_BRANCHENPAKETE].sort()).toEqual(ausPaketstand);
    expect(Object.keys(Z5_BRANCHENPAKET_PROFILE).sort()).toEqual(ausPaketstand);
    expect(vorlageFuerBranchenpaket("unbekannt")).toBeNull();
    expect(vorlageFuerBranchenpaket("__proto__")).toBeNull();
    expect(vorlageFuerBranchenpaket("constructor")).toBeNull();
  });

  it("erhält für alle 8 Pakete und beide Basisvorlagen strikt wert: null und grundgeruest: true", () => {
    for (const v of BRANCHENREGELWERK_VORLAGEN) {
      expect(v.grundgeruest, v.id).toBe(true);
      expect(istRegelwerkGrundgeruest(v), v.id).toBe(true);
      expect(regelwerkZusammenfassung(v).grundgeruest, v.id).toBe(true);
    }

    for (const pid of ERWARTETE_Z5) {
      const rw = vorlageFuerBranchenpaket(pid);
      expect(rw, pid).toBeTruthy();
      expect(rw.branchen, pid).toEqual([pid]);
      expect(rw.pruefstatus, pid).toBe("vorlaeufig");
      expect(rw.grundgeruest, pid).toBe(true);
      expect(istRegelwerkGrundgeruest(rw), pid).toBe(true);

      const felder = sammleAlleFelder(rw);
      expect(felder.length, pid).toBeGreaterThan(15);
      for (const { pfad, feld } of felder) {
        if (feld.quelle === QUELLE_GESETZ) {
          expect(feld.hart, `${pid}:${pfad}`).toBe(true);
          expect(feld.abschwaechbar, `${pid}:${pfad}`).toBe(false);
        } else {
          expect(feld.wert, `${pid}:${pfad} muss null bleiben`).toBeNull();
          expect(feld.quelle, `${pid}:${pfad}`).toBe(QUELLE_BETRIEBLICH);
          expect(feld.hinweis.trim().length, `${pid}:${pfad}`).toBeGreaterThan(15);
        }
      }
      for (const z of Object.values(rw.zuschlaege)) {
        expect(z.aktiv, pid).toBe(false);
      }
      const val = validiereBranchenregelwerk(rw);
      expect(val.ok, `${pid}: ${JSON.stringify(val.fehler)}`).toBe(true);
      expect(offenePflegefelderZaehlen(rw).anzahl, pid).toBeGreaterThan(10);
    }

    expect(vorlageFuerBranchenpaket("logistik").hinweise.join(" ")).toContain("Fahrpersonalrecht");
    expect(vorlageFuerBranchenpaket("komplexe_wechselschicht").familie).toBe("gesetzlich");
    expect(vorlageFuerBranchenpaket("industrie").familie).toBe("gesetzlich");
  });

  it("behält grundgeruest: true fail-closed bei offenen Feldern oder Importen", () => {
    const rw = vorlageKlonen("bdsw-wach-sicherheit");
    rw.grundgeruest = false;
    expect(validiereBranchenregelwerk(rw).ok).toBe(false);
    expect(istRegelwerkGrundgeruest(rw)).toBe(true);

    const rw2 = vorlageKlonen("avr-diakonie-rahmen");
    rw2.grundgeruest = "nein";
    expect(validiereBranchenregelwerk(rw2).ok).toBe(false);
    expect(istRegelwerkGrundgeruest(rw2)).toBe(true);

    const rw3 = vorlageFuerBranchenpaket("industrie");
    rw3.pruefstatus = "geprueft";
    rw3.grundgeruest = true;
    const exp = exportiereBranchenregelwerk(rw3, { exportiertAm: FEST_ISO });
    expect(exp.ok).toBe(true);

    const imp = importiereBranchenregelwerk(exp.json, { maxBytes: -1 });
    expect(imp.ok).toBe(true);
    expect(imp.regelwerk.pruefstatus).toBe("vorlaeufig");
    expect(imp.regelwerk.grundgeruest).toBe(true);
  });
});

describe("P28-C01 PB-35: Härtung gegen ArbZG-Bypässe und ungültige Überschreibungen", () => {
  it("blockiert Typvertauschung, entfernte Gesetz-Objekte und abschwaechbar-Manipulation", () => {
    const typwechsel = vorlageKlonen("bdsw-wach-sicherheit");
    typwechsel.pausenUndRuhezeit.ruhezeitMinStunden.einheit = "boolean";
    typwechsel.pausenUndRuhezeit.ruhezeitMinStunden.wert = true;
    const tVal = validiereBranchenregelwerk(typwechsel);
    expect(tVal.ok).toBe(false);
    expect(tVal.arbzgVerstoesse.length).toBeGreaterThan(0);

    const entfernt = vorlageKlonen("bdsw-wach-sicherheit");
    delete entfernt.pausenUndRuhezeit.pauseAb6hMinuten;
    const eVal = validiereBranchenregelwerk(entfernt);
    expect(eVal.ok).toBe(false);
    expect(eVal.arbzgVerstoesse.length).toBeGreaterThan(0);

    const abschwaech = vorlageKlonen("avr-diakonie-rahmen");
    abschwaech.schichtKorridore.gesetzlichMaxTagMitAusgleichStunden.abschwaechbar = true;
    const aVal = validiereBranchenregelwerk(abschwaech);
    expect(aVal.ok).toBe(false);
    expect(aVal.arbzgVerstoesse.length).toBeGreaterThan(0);

    const ersatzNull = vorlageKlonen("bdsw-wach-sicherheit");
    ersatzNull.ausgleich.ersatzruhetagSonntagTage.wert = 0;
    const nVal = validiereBranchenregelwerk(ersatzNull);
    expect(nVal.ok).toBe(false);
    expect(nVal.arbzgVerstoesse.length).toBeGreaterThan(0);

    const optBypass = vorlageKlonen("bdsw-wach-sicherheit");
    optBypass.schichtKorridore.betrieblichMaxSchichtStunden.wert = "12";
    const oVal = validiereBranchenregelwerk(optBypass);
    expect(oVal.ok).toBe(false);
    expect(oVal.arbzgVerstoesse.length).toBeGreaterThan(0);

    const nonFinite = vorlageKlonen("bdsw-wach-sicherheit");
    nonFinite.zuschlaege.nacht.wert = Number.NaN;
    expect(validiereBranchenregelwerk(nonFinite).ok).toBe(false);

    const paket = {
      schema: BRANCHENREGELWERK_SCHEMA,
      schemaVersion: BRANCHENREGELWERK_SCHEMA_VERSION,
      pruefsumme: berechneRegelwerkPruefsumme(typwechsel),
      regelwerk: typwechsel,
    };
    expect(importiereBranchenregelwerk(JSON.stringify(paket)).code).toBe("ARBZG_VERLETZUNG");
  });

  it("validiert pruefstatus, geltung, Strukturfelder, Zuschlag-Zeiträume, § 34a und Export-Zeitstempel", () => {
    const fälle = [
      (r) => { r.pruefstatus = "freigegeben"; },
      (r) => { r.geltung.tarifgebiet = "Leistungsbewertung Nord"; },
      (r) => { r.geltung.sparte = 42; },
      (r) => { r.regionalStruktur = "nicht-liste"; },
      (r) => { r.regionalStruktur = [{ code: "BE", tarifgebiet: null, quelle: QUELLE_BETRIEBLICH }, { code: "BE", tarifgebiet: null, quelle: QUELLE_BETRIEBLICH }]; },
      (r) => { r.anlagenStruktur = [{ schluessel: "a1", bezeichnung: "" }]; },
      (r) => { r.zuschlaege.nacht.einheit = "unbekannt"; },
      (r) => { r.zuschlaege.nacht.aktiv = "ja"; },
      (r) => { r.zuschlaege.nacht.zeitraumVon = "25:00"; },
      (r) => { r.zuschlaege.nacht.zeitraumVon = "22:00"; r.zuschlaege.nacht.zeitraumBis = "22:00"; },
      (r) => { r.zuschlaege.nacht.fundstelle = "x".repeat(245); },
      (r) => { r.qualifikationS34a.pruefungAktivieren.wert = "ja"; },
      (r) => { r.qualifikationS34a.zusatzQualifikationen = [""]; },
    ];
    for (const mutieren of fälle) {
      const rw = vorlageKlonen("bdsw-wach-sicherheit");
      mutieren(rw);
      expect(validiereBranchenregelwerk(rw).ok).toBe(false);
    }

    const rwOk = vorlageKlonen("bdsw-wach-sicherheit");
    rwOk.zuschlaege.nacht.zeitraumVon = "22:00";
    rwOk.zuschlaege.nacht.zeitraumBis = null;
    rwOk.schichtKorridore.nachtfensterVon.wert = "22:00";
    rwOk.schichtKorridore.betrieblichMaxSchichtStunden.wert = 9.5;
    const konf = erkenneRegelwerkKonflikte(rwOk);
    expect(konf.map((k) => k.code)).toEqual(expect.arrayContaining([
      "ZUSCHLAG_ZEITRAUM_UNVOLLSTAENDIG",
      "NACHTFENSTER_UNVOLLSTAENDIG",
      "SCHICHT_AUSGLEICH_HINWEIS",
    ]));

    const avr = vorlageKlonen("avr-diakonie-rahmen");
    avr.schichtKorridore.optOutMaxWochenstunden.wert = 54;
    avr.bereitschaftsdienstStufen[0].einsatzanteilVonProzent.wert = 10;
    expect(erkenneRegelwerkKonflikte(avr).map((k) => k.code)).toEqual(expect.arrayContaining([
      "OPTOUT_EINWILLIGUNG_HINWEIS",
      "BEREITSCHAFT_BAND_UNVOLLSTAENDIG",
    ]));

    const badExp = exportiereBranchenregelwerk(vorlageKlonen("bdsw-wach-sicherheit"), { exportiertAm: "<script>" });
    expect(badExp.ok).toBe(false);
    expect(badExp.code).toBe("ZEITSTEMPEL_UNGUELTIG");
  });

  it("meldet bei Schichten <= 6 h keinen falschen Pausenverstoß trotz erhöhter Betriebspause", () => {
    const rw = vorlageFuerBranchenpaket("industrie");
    rw.pausenUndRuhezeit.betrieblichePauseAb6hMinuten.wert = 45;
    rw.pausenUndRuhezeit.betrieblichePauseAb9hMinuten.wert = 60;
    const kurz = pruefePlanMitBranchenregelwerk(rw, {
      ruhezeitStunden: 11,
      schichtStunden: 5,
      pausenMinuten: 0,
    });
    expect(kurz.status).toBe("erfuellt");
    expect(kurz.ok).toBe(true);
  });
});

describe("P28-C01 PB-35 UI: BranchenregelwerkeEditor (Pakete, Fehler, Reset, Barrierefreiheit)", () => {
  it("rendert alle 8 Branchenpakete, Grundgerüst-Kennzeichnung, Reset-UX und Fehlerhinweise barrierefrei", async () => {
    const html = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialVorlageId: "logistik",
      darfSchreibenOverride: true,
    }));
    expect(html).toContain("Branchenpaket (Grundgerüst)");
    expect(html).toContain("Paket-Grundgerüst laden");
    expect(html).toContain("Grundgerüst");
    expect(html).toContain("Änderungen verwerfen");
    expect(html).toContain("Auf Grundgerüst zurücksetzen");
    expect(html).toContain("role=\"tabpanel\"");
    expect(html).toContain("<label for=");
    expect(html).toContain("Logistik (ArbZG-Grundgerüst)");
    expect(html).not.toContain("Bereitschaftsdienststufen I bis III");
    expect(html).not.toContain("Qualifikationsverknüpfung");

    for (const pid of ERWARTETE_Z5) {
      expect(html, pid).toContain(Z5_BRANCHENPAKET_PROFILE[pid].label);
    }

    const kaputt = vorlageFuerBranchenpaket("sicherheit");
    kaputt.name = "";
    kaputt.pausenUndRuhezeit.betrieblicheRuhezeitStunden.wert = 8;
    const errHtml = renderToStaticMarkup(h(BranchenregelwerkeEditor, {
      initialRegelwerk: kaputt,
      darfSchreibenOverride: true,
    }));
    expect(errHtml).toContain("aria-invalid=\"true\"");
    expect(errHtml).toContain("role=\"alert\"");
    expect(errHtml).toContain("Bitte eine Bezeichnung eingeben.");
    expect(errHtml).toContain("Unterschreitet die gesetzliche Untergrenze (11)");
    expect(errHtml).toContain("ungültig");

    const quelle = await readFile(path.join(WURZEL, "src/ansichten/BranchenregelwerkeEditor.jsx"), "utf8");
    const ohneKommentar = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(ohneKommentar).not.toMatch(/style\s*=\s*\{\{/);
    expect(ohneKommentar).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(ohneKommentar).not.toMatch(/window\.(?:confirm|prompt)\s*\(/);
    expect(html).not.toMatch(/\b(?:PB-35|W12|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
    expect(errHtml).not.toMatch(/\b(?:PB-35|W12|Crystal\s+1\.\d|Version\s+\d|v\d+\.\d+)\b/i);
  });
});
