/* ==========================================================================
   PB-35 — Tarifeditor je Betrieb (BDSW & AVR Diakonie)
   Alle Werte in diesem Test sind SYNTHETISCH und dienen nur dem Nachweis der
   Abläufe (Befüllen → Belegen → Freigeben → Fassung → Aktivieren). Es werden
   keine echten Tarifwerte behauptet.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  istGrundgeruest,
  pruefeTarifvorlage,
  pruefeTarifvorlagenHistorie,
  tarifvorlageOffenePunkte,
  tarifvorlageParameterEintragen,
  tarifvorlageFreigeben,
  tarifvorlageNeueVersion,
  tarifvorlageZuschlagsregeln,
  tarifMandantZustandNeu,
  tarifMandantZustandFehler,
  tarifMandantEntwurfAnlegen,
  tarifMandantEntwurfVerwerfen,
  tarifMandantBearbeiten,
  tarifMandantAktivieren,
  tarifvorlagenWertFehler,
} from "../server/lib/tarifvorlagen.mjs";

const HEUTE = "2026-12-23";
const ALLE = [...TARIFVORLAGEN_GERUESTE, ...TARIFVORLAGEN_REGIONAL_ENTWUERFE];
const SYN_EINSTELLUNG = { wochenstunden: 38, urlaubsanspruch: 30, ruhezeit: 11, maxTagesstunden: 10, ausgleichWochen: 12, nachtVon: "22:00", nachtBis: "06:00" };
const SYN_PAUSE = { ab6h: 30, ab9h: 45 };

const beleg = (extra = {}) => ({
  quelle: "Synthetische Testquelle",
  fundstelle: "Testfundstelle § 1",
  quellenUrl: "https://example.org/test.pdf",
  gueltigAb: "2026-01-01",
  gueltigBis: null,
  geprueftAm: HEUTE,
  begruendung: "Synthetischer Testbeleg für den Editor.",
  durch: "tester-pb35",
  am: "2026-12-23T10:00:00.000Z",
  ...extra,
});

/** Baut aus einem offenen Punkt die passenden Angaben (synthetische Werte nur, wo der Wert offen ist). */
function angabenFuer(vorlage, punkt) {
  const { bereich, schluessel } = punkt.korrektur;
  if (bereich === "geltung") return beleg({ bereich, schluessel, wert: "Testgebiet" });
  if (bereich === "einstellungenVorlage") return beleg({ bereich, schluessel, wert: vorlage.einstellungenVorlage[schluessel] ?? SYN_EINSTELLUNG[schluessel] });
  if (bereich === "pausenVorlage") return beleg({ bereich, schluessel, wert: vorlage.pausenVorlage[schluessel] ?? SYN_PAUSE[schluessel] });
  if (bereich === "zuschlagssaetze") {
    const z = vorlage.zuschlagssaetze.find((x) => (x.id ?? x.art) === schluessel);
    return typeof z.wert === "number"
      ? beleg({ bereich, schluessel })
      : beleg({ bereich, schluessel, berechnungsart: "prozent", wert: 20, aktiv: true });
  }
  if (bereich === "bereitschaftsVorlage") {
    const b = vorlage.bereitschaftsVorlage.find((x) => x.stufe === schluessel);
    return beleg({ bereich, schluessel, wert: typeof b.faktor === "number" ? b.faktor : 0.25 });
  }
  if (bereich === "entgeltrunde") return beleg({ bereich, schluessel, wert: schluessel === "prozent" ? 3 : (schluessel === "wirksamAb" ? "2026-09-01" : undefined) });
  return beleg({ bereich, schluessel });
}

/** Befüllt, belegt und gibt eine Vorlage frei — ausschließlich über die öffentlichen Funktionen. */
function vollstaendig(basis) {
  let z = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), basis, { id: "test-kopie", durch: "tester-pb35", am: "2026-12-23T09:00:00.000Z" }, { heute: HEUTE });
  expect(z.ok).toBe(true);
  let zustand = z.zustand;
  for (let i = 0; i < 100; i++) {
    const v = zustand.vorlagen["test-kopie"].vorlage;
    const punkt = tarifvorlageOffenePunkte(v, { heute: HEUTE }).find((p) => p.bereich !== "freigabe");
    if (!punkt) break;
    const r = tarifMandantBearbeiten(zustand, "test-kopie", "parameter", angabenFuer(v, punkt), { heute: HEUTE });
    expect(r.ok, `${punkt.bereich}.${punkt.schluessel}: ${r.grund}`).toBe(true);
    zustand = r.zustand;
  }
  const v = zustand.vorlagen["test-kopie"].vorlage;
  expect(tarifvorlageOffenePunkte(v, { heute: HEUTE }).map((p) => p.bereich)).toEqual(["freigabe"]);
  const f = tarifMandantBearbeiten(zustand, "test-kopie", "freigeben", beleg({ erledigteFreigaben: v.offeneFreigaben }), { heute: HEUTE });
  expect(f.ok, f.grund).toBe(true);
  return f.zustand;
}

const mandant = (extra = {}) => ({
  id: "m1",
  einstellungen: { wochenstunden: 40, sollWochenstunden: 40, nachtVon: "23:00", nachtBis: "06:00", pausen: { ab6h: 30, ab9h: 45 } },
  zuschlaege: [{ id: "z1", art: "nacht", name: "Alt", prozent: 25, aktiv: true }],
  bereitschaftStufen: [{ id: "b1", name: "Stufe A" }],
  monatsabschluss: {},
  ...extra,
});

describe("PB-35 Offene Punkte spiegeln istGrundgeruest", () => {
  it("meldet für jedes Gerüst und jeden Entwurf offene Punkte samt Korrekturaufruf und deckt sich mit istGrundgeruest", () => {
    for (const v of ALLE) {
      const punkte = tarifvorlageOffenePunkte(v, { heute: HEUTE });
      expect(istGrundgeruest(v, { heute: HEUTE }), v.id).toBe(true);
      expect(punkte.length, v.id).toBeGreaterThan(0);
      expect(punkte.at(-1).grund).toBe("freigabe_offen");
      for (const p of punkte) {
        expect(["wert_offen", "beleg_offen", "freigabe_offen"]).toContain(p.grund);
        expect(p.korrektur.bereich).toBeTruthy();
        expect(p.korrektur.schluessel).toBeTruthy();
      }
    }
    expect(tarifvorlageOffenePunkte(null)[0].grund).toBe("vorlage_ungueltig");
  });

  it("verlangt bei BDSW Bundesland/Tarifgebiet und bei AVR Diakonie Regionalverband/Anlage, nicht Träger", () => {
    const bdsw = tarifvorlageOffenePunkte(TARIFVORLAGEN_GERUESTE[0]).filter((p) => p.bereich === "geltung").map((p) => p.schluessel);
    const avr = tarifvorlageOffenePunkte(TARIFVORLAGEN_GERUESTE[1]).filter((p) => p.bereich === "geltung").map((p) => p.schluessel);
    expect(bdsw.sort()).toEqual(["bundesland", "tarifgebiet"]);
    expect(avr.sort()).toEqual(["anlage", "regionalverband"]);
  });
});

describe("PB-35 Vollständiger Weg: befüllen → belegen → freigeben (alle Vorlagen)", () => {
  for (const basis of ALLE) {
    it(`${basis.id}: alle offenen null-Felder lassen sich über den Editorweg schließen`, () => {
      const vorherJson = JSON.stringify(basis);
      const zustand = vollstaendig(basis);
      const e = zustand.vorlagen["test-kopie"];
      expect(JSON.stringify(basis)).toBe(vorherJson);
      expect(e.vorlage.pruefstatus).toBe("geprueft");
      expect(e.vorlage.grundgeruest).toBe(false);
      expect(e.vorlage.offeneFreigaben).toEqual([]);
      expect(istGrundgeruest(e.vorlage, { heute: HEUTE })).toBe(false);
      expect(tarifvorlageOffenePunkte(e.vorlage, { heute: HEUTE })).toEqual([]);
      expect(pruefeTarifvorlage(e.vorlage, { heute: HEUTE }).ok).toBe(true);
      expect(pruefeTarifvorlagenHistorie(e.historie).ok).toBe(true);
      expect(e.historie.at(-1).aktion).toBe("freigegeben");
      expect(tarifMandantZustandFehler(zustand)).toBeNull();
    });
  }
});

describe("PB-35 Erweiterte Eintragung (Bereitschaft, Belegblöcke, Entgeltrunde)", () => {
  const avr = TARIFVORLAGEN_GERUESTE[1];
  const entwurfAvr = TARIFVORLAGEN_REGIONAL_ENTWUERFE.find((v) => v.id === "avr-dd-bundesrahmen-2026");
  const bdsw = TARIFVORLAGEN_REGIONAL_ENTWUERFE[0];
  const basis = { bereich: "bereitschaftsVorlage", schluessel: "schablone-a", wert: 0.25 };

  it("trägt einen Bereitschaftsfaktor mit Beleg ein und weist Bereich 0..1, undefined und null+Prüfdatum ab", () => {
    expect(tarifvorlageParameterEintragen(avr, [], beleg(basis), { heute: HEUTE }).ok).toBe(true);
    const erg = tarifvorlageParameterEintragen(avr, [], beleg(basis), { heute: HEUTE });
    const stufe = erg.vorlage.bereitschaftsVorlage[0];
    expect(stufe.faktor).toBe(0.25);
    expect(stufe.pruefstatus).toBe("geprueft");
    expect(Object.is(avr.bereitschaftsVorlage[0].faktor, null)).toBe(true);
    expect(erg.vorlage.grundgeruest).toBe(true);
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: 1.5 }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: -0.1 }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: "0.5" }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: undefined }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: null }), { heute: HEUTE }).code).toBe("PROVENIENZ_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, schluessel: "gibt-es-nicht" }), { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
    const offen = tarifvorlageParameterEintragen(avr, [], beleg({ ...basis, wert: null, geprueftAm: null }), { heute: HEUTE });
    expect(offen.ok).toBe(true);
    expect(offen.vorlage.bereitschaftsVorlage[0].pruefstatus).toBe("vorlaeufig");
  });

  it("bestätigt einen Belegblock erst, wenn die zugehörigen Werte stehen (fail-closed)", () => {
    const blockAngaben = beleg({ bereich: "einstellungsProvenienz", schluessel: "arbeitszeit" });
    const zuFrueh = tarifvorlageParameterEintragen(bdsw, [], blockAngaben, { heute: HEUTE });
    expect(zuFrueh.ok).toBe(false);
    expect(zuFrueh.code).toBe("WERT_OFFEN");
    expect(zuFrueh.offen).toContain("einstellungenVorlage.wochenstunden");
    // Ohne Prüfdatum darf der Beleg schon hinterlegt werden — bleibt aber vorläufig.
    const vorlaeufig = tarifvorlageParameterEintragen(bdsw, [], { ...blockAngaben, geprueftAm: null }, { heute: HEUTE });
    expect(vorlaeufig.ok).toBe(true);
    expect(vorlaeufig.vorlage.einstellungsProvenienz.arbeitszeit.pruefstatus).toBe("vorlaeufig");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...blockAngaben, wert: 5 }, { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...blockAngaben, schluessel: "constructor" }, { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
    expect(tarifvorlageParameterEintragen(bdsw, [], { ...blockAngaben, schluessel: "__proto__" }, { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
  });

  it("verlangt für die Entgeltrunde Prozentsatz und Datum vor der Bestätigung und prüft Wertebereiche", () => {
    expect(entwurfAvr.entgeltrunde.prozent).toBe(3);
    const ok = tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "beleg" }), { heute: HEUTE });
    expect(ok.ok).toBe(true);
    expect(ok.vorlage.entgeltrunde.pruefstatus).toBe("geprueft");
    expect(ok.vorlage.entgeltrunde.prozent).toBe(3);
    expect(ok.vorlage.entgeltrunde.bezeichnung).toBe(entwurfAvr.entgeltrunde.bezeichnung);
    const prozentOffen = tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "prozent", wert: null, geprueftAm: null }), { heute: HEUTE });
    expect(prozentOffen.ok).toBe(true);
    const verlauf = tarifvorlageParameterEintragen(prozentOffen.vorlage, prozentOffen.historie, beleg({ bereich: "entgeltrunde", schluessel: "beleg" }), { heute: HEUTE });
    expect(verlauf.code).toBe("WERT_OFFEN");
    expect(tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "prozent", wert: -1 }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "prozent", wert: Number.NaN }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "wirksamAb", wert: "2026-13-01" }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "beleg", wert: 3 }), { heute: HEUTE }).code).toBe("WERT_UNGUELTIG");
    expect(tarifvorlageParameterEintragen(entwurfAvr, [], beleg({ bereich: "entgeltrunde", schluessel: "unsinn" }), { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "entgeltrunde", schluessel: "beleg" }), { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "arbeitszeitOeffnung", schluessel: "beleg" }), { heute: HEUTE }).code).toBe("SCHLUESSEL_UNBEKANNT");
  });

  it("lehnt ArbZG-Untergrenzen weiterhin ab, auch über die neuen Bereiche (keine Umgehung über Belegblöcke)", () => {
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "einstellungenVorlage", schluessel: "ruhezeit", wert: 10 }), { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "einstellungenVorlage", schluessel: "maxTagesstunden", wert: 11 }), { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "pausenVorlage", schluessel: "ab6h", wert: 29 }), { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "pausenVorlage", schluessel: "ab9h", wert: 44 }), { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
    expect(tarifvorlageParameterEintragen(bdsw, [], beleg({ bereich: "einstellungenVorlage", schluessel: "ausgleichWochen", wert: 25 }), { heute: HEUTE }).code).toBe("ARBZG_UNTERGRENZE");
  });
});

describe("PB-35 Freigabe fail-closed", () => {
  const bdsw = TARIFVORLAGEN_REGIONAL_ENTWUERFE[0];
  const freigabe = (extra = {}) => beleg({ erledigteFreigaben: [...bdsw.offeneFreigaben], ...extra });

  it("verweigert die Freigabe einer unvollständigen Vorlage mit Liste der offenen Punkte und lässt alles unverändert", () => {
    const r = tarifvorlageFreigeben(bdsw, [], freigabe(), { heute: HEUTE });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("VORLAGE_UNVOLLSTAENDIG");
    expect(r.offenePunkte.some((p) => p.bereich === "einstellungenVorlage" && p.schluessel === "wochenstunden")).toBe(true);
    expect(bdsw.pruefstatus).toBe("vorlaeufig");
  });

  it("verlangt bestätigte Freigabepunkte, Prüfdatum, Provenienz und Herkunft", () => {
    const voll = vollstaendig(bdsw).vorlagen["test-kopie"];
    // Die vollständige Vorlage ist bereits freigegeben; für negative Pfade eine Vorstufe ohne Freigabe erzeugen.
    let zustand = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), bdsw, { id: "vorstufe", durch: "t", am: "2026-12-23T09:00:00.000Z" }, { heute: HEUTE }).zustand;
    for (let i = 0; i < 100; i++) {
      const v = zustand.vorlagen.vorstufe.vorlage;
      const p = tarifvorlageOffenePunkte(v, { heute: HEUTE }).find((x) => x.bereich !== "freigabe");
      if (!p) break;
      zustand = tarifMandantBearbeiten(zustand, "vorstufe", "parameter", angabenFuer(v, p), { heute: HEUTE }).zustand;
    }
    const { vorlage, historie } = zustand.vorlagen.vorstufe;
    expect(voll.vorlage.grundgeruest).toBe(false);
    const alle = [...vorlage.offeneFreigaben];
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle.slice(1) }), { heute: HEUTE }).code).toBe("FREIGABEPUNKTE_OFFEN");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: "alle" }), { heute: HEUTE }).code).toBe("FREIGABEPUNKTE_OFFEN");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, geprueftAm: null }), { heute: HEUTE }).code).toBe("PROVENIENZ_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, geprueftAm: "2026-12-24" }), { heute: HEUTE }).code).toBe("PROVENIENZ_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, fundstelle: "" }), { heute: HEUTE }).code).toBe("PROVENIENZ_FEHLT");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, quellenUrl: "http://example.org/x" }), { heute: HEUTE }).code).toBe("PROVENIENZ_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, begruendung: "kurz" }), { heute: HEUTE }).code).toBe("BEGRUENDUNG_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle, durch: "" }), { heute: HEUTE }).code).toBe("HERKUNFT_FEHLT");
    expect(tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle }), {}).code).toBe("DATUM_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, [{ nr: 7 }], beleg({ erledigteFreigaben: alle }), { heute: HEUTE }).code).toBe("HISTORIE_UNGUELTIG");
    expect(tarifvorlageFreigeben(vorlage, historie, null, { heute: HEUTE }).code).toBe("ANGABEN_UNGUELTIG");
    expect(vorlage.pruefstatus).toBe("vorlaeufig");
    const gut = tarifvorlageFreigeben(vorlage, historie, beleg({ erledigteFreigaben: alle }), { heute: HEUTE });
    expect(gut.ok).toBe(true);
    expect(gut.vorlage.geprueftAm).toBe(HEUTE);
    expect(gut.vorlage.gueltigVon).toBe("2026-01-01");
  });

  it("weist eine ArbZG-widrige Vorlage auch bei der Freigabe zurück (handgebaute Vorlage mit 9 h Ruhezeit)", () => {
    const voll = vollstaendig(bdsw).vorlagen["test-kopie"].vorlage;
    const kaputt = { ...JSON.parse(JSON.stringify(voll)), pruefstatus: "vorlaeufig", grundgeruest: true, offeneFreigaben: [] };
    kaputt.einstellungenVorlage.ruhezeit = 9;
    const r = tarifvorlageFreigeben(kaputt, [], beleg({ erledigteFreigaben: [] }), { heute: HEUTE });
    expect(r.ok).toBe(false);
    expect(r.code).toBe("ARBZG_UNTERGRENZE");
  });
});

describe("PB-35 Versionierung", () => {
  it("legt eine neue Fassung an: vorläufig, alle Belege offen, Freigabe erneut nötig, Kette intakt", () => {
    const zustand = vollstaendig(TARIFVORLAGEN_REGIONAL_ENTWUERFE[1]);
    const alt = zustand.vorlagen["test-kopie"];
    const angaben = { version: "2027-fassung-2", begruendung: "Neue Fassung nach Tarifrunde (synthetisch).", durch: "tester-pb35", am: "2027-01-02T08:00:00.000Z" };
    const r = tarifMandantBearbeiten(zustand, "test-kopie", "neueVersion", angaben, { heute: HEUTE });
    expect(r.ok, r.grund).toBe(true);
    const v = r.zustand.vorlagen["test-kopie"];
    expect(v.vorlage.version).toBe("2027-fassung-2");
    expect(v.vorlage.pruefstatus).toBe("vorlaeufig");
    expect(v.vorlage.grundgeruest).toBe(true);
    expect(istGrundgeruest(v.vorlage, { heute: HEUTE })).toBe(true);
    expect(v.vorlage.offeneFreigaben.at(-1)).toContain("2027-fassung-2");
    expect(v.vorlage.einstellungenVorlage).toEqual(alt.vorlage.einstellungenVorlage);
    const punkte = tarifvorlageOffenePunkte(v.vorlage, { heute: HEUTE });
    expect(punkte.every((p) => p.grund !== "wert_offen")).toBe(true);
    expect(punkte.some((p) => p.grund === "beleg_offen")).toBe(true);
    expect(v.historie).toHaveLength(alt.historie.length + 1);
    expect(v.historie.at(-1).aktion).toBe("neue-version");
    expect(pruefeTarifvorlagenHistorie(v.historie).ok).toBe(true);
    expect(v.historie.some((e) => e.version === alt.vorlage.version)).toBe(true);
    expect(tarifMandantZustandFehler(r.zustand)).toBeNull();
  });

  it("lehnt doppelte, leere und zu lange Fassungen sowie fehlende Begründung ab", () => {
    const zustand = vollstaendig(TARIFVORLAGEN_REGIONAL_ENTWUERFE[1]);
    const { vorlage, historie } = zustand.vorlagen["test-kopie"];
    const basis = { version: "x-2", begruendung: "Neue Fassung (synthetisch).", durch: "t", am: "2027-01-02T08:00:00.000Z" };
    expect(tarifvorlageNeueVersion(vorlage, historie, { ...basis, version: vorlage.version }, { heute: HEUTE }).code).toBe("VERSION_VERGEBEN");
    expect(tarifvorlageNeueVersion(vorlage, historie, { ...basis, version: " " }, { heute: HEUTE }).code).toBe("VERSION_UNGUELTIG");
    expect(tarifvorlageNeueVersion(vorlage, historie, { ...basis, version: "v".repeat(65) }, { heute: HEUTE }).code).toBe("VERSION_UNGUELTIG");
    expect(tarifvorlageNeueVersion(vorlage, historie, { ...basis, begruendung: "kurz" }, { heute: HEUTE }).code).toBe("BEGRUENDUNG_UNGUELTIG");
    expect(tarifvorlageNeueVersion(vorlage, historie, { ...basis, durch: "" }, { heute: HEUTE }).code).toBe("HERKUNFT_FEHLT");
    const erste = tarifvorlageNeueVersion(vorlage, historie, basis, { heute: HEUTE });
    expect(erste.ok).toBe(true);
    // Auch eine in der Historie schon vergebene frühere Fassung darf nicht wieder verwendet werden.
    expect(tarifvorlageNeueVersion(erste.vorlage, erste.historie, { ...basis, version: vorlage.version }, { heute: HEUTE }).code).toBe("VERSION_VERGEBEN");
  });
});

describe("PB-35 Aktivierung je Betrieb", () => {
  const WIRKSAM = "2027-01-01";
  const angaben = { wirksamAb: WIRKSAM, durch: "leitung-pb35", am: "2026-12-23T12:00:00.000Z" };

  it("aktiviert nur eine vollständig freigegebene Arbeitskopie und übernimmt Werte, Pausen und Prozent-Zuschläge", () => {
    const zustand = vollstaendig(TARIFVORLAGEN_REGIONAL_ENTWUERFE[0]);
    const m = mandant();
    const mVorher = JSON.stringify(m);
    const r = tarifMandantAktivieren(zustand, m, "test-kopie", angaben, { heute: HEUTE });
    expect(r.ok, r.grund).toBe(true);
    expect(JSON.stringify(m)).toBe(mVorher);
    expect(r.mandant.einstellungen.wochenstunden).toBe(38);
    expect(r.mandant.einstellungen.sollWochenstunden).toBe(38);
    expect(r.mandant.einstellungen.urlaubsanspruch).toBe(30);
    expect(r.mandant.einstellungen.nachtVon).toBe("22:00");
    expect(r.mandant.einstellungen.pausen).toEqual({ ab6h: 30, ab9h: 45 });
    expect(r.mandant.bereitschaftStufen).toEqual(m.bereitschaftStufen);
    expect(r.mandant.tarifwerk.id).toBe("test-kopie");
    expect(r.mandant.tarifwerk.angewendet).toBe(HEUTE);
    expect(r.mandant.zuschlaege.length).toBeGreaterThan(0);
    expect(r.mandant.zuschlaege.every((z) => typeof z.prozent === "number" && ["nacht", "sonntag", "feiertag", "samstag"].includes(z.art))).toBe(true);
    expect(r.ersetzteZuschlagsregeln).toBe(1);
    expect(r.zustand.aktiv.vorlageId).toBe("test-kopie");
    expect(r.zustand.aktiv.wirksamAb).toBe("2027-01");
    expect(r.zustand.aktivierungen).toHaveLength(1);
    expect(pruefeTarifvorlagenHistorie(r.zustand.aktivierungen).ok).toBe(true);
    expect(tarifMandantZustandFehler(r.zustand)).toBeNull();
    // Verwerfen der aktiven Vorlage ist nicht möglich.
    expect(tarifMandantEntwurfVerwerfen(r.zustand, "test-kopie").code).toBe("VORLAGE_AKTIV");
  });

  it("verweigert fail-closed: Entwurf/Gerüst mit offenen Punkten, unbekannte Kennung, ungültiges Datum, abgeschlossener Monat", () => {
    const entwurf = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), TARIFVORLAGEN_REGIONAL_ENTWUERFE[0], { id: "offen", durch: "t", am: "2026-12-23T09:00:00.000Z" }, { heute: HEUTE }).zustand;
    const m = mandant();
    const r = tarifMandantAktivieren(entwurf, m, "offen", angaben, { heute: HEUTE });
    expect(r.ok).toBe(false);
    expect(["NICHT_ANWENDBAR", "VORLAGE_UNGUELTIG"]).toContain(r.code);
    expect(entwurf.aktiv).toBeNull();
    expect(tarifMandantAktivieren(entwurf, m, "gibt-es-nicht", angaben, { heute: HEUTE }).code).toBe("VORLAGE_UNBEKANNT");

    const zustand = vollstaendig(TARIFVORLAGEN_REGIONAL_ENTWUERFE[0]);
    expect(tarifMandantAktivieren(zustand, m, "test-kopie", angaben, {}).code).toBe("DATUM_UNGUELTIG");
    expect(tarifMandantAktivieren(zustand, m, "test-kopie", { ...angaben, wirksamAb: "2027-13" }, { heute: HEUTE }).code).toBe("DATUM_UNGUELTIG");
    expect(tarifMandantAktivieren(zustand, null, "test-kopie", angaben, { heute: HEUTE }).code).toBe("MANDANT_UNGUELTIG");
    const geschlossen = mandant({ monatsabschluss: { "2026-12": { abgeschlossen: true, am: "2027-01-01T00:00:00.000Z" } } });
    const blockiert = tarifMandantAktivieren(zustand, geschlossen, "test-kopie", { ...angaben, wirksamAb: "2026-11" }, { heute: HEUTE });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe("MONAT_ABGESCHLOSSEN");
    // Stichtag vor Gültigkeitsbeginn der Vorlage → nicht anwendbar.
    expect(tarifMandantAktivieren(zustand, m, "test-kopie", { ...angaben, wirksamAb: "2025-06" }, { heute: HEUTE }).code).toBe("NICHT_ANWENDBAR");
    // Ohne Historieneintrag der Aktivierung (Aufruf ohne durch) wird nichts übernommen.
    expect(tarifMandantAktivieren(zustand, m, "test-kopie", { wirksamAb: WIRKSAM, am: angaben.am }, { heute: HEUTE }).ok).toBe(false);
  });

  it("benennt nicht abbildbare Zuschläge (Festbetrag, mehrfache Anlässe, fremde Anlässe) statt sie still zu übernehmen", () => {
    const vorlage = {
      quelle: "q", gueltigAb: "2026-01-01",
      zuschlagssaetze: [
        { id: "n", art: "nacht", name: "Nacht", berechnungsart: "prozent", wert: 15, aktiv: true },
        { id: "s1", art: "sonntag", name: "So A", berechnungsart: "prozent", wert: 25, aktiv: true },
        { id: "s2", art: "sonntag", name: "So B", berechnungsart: "prozent", wert: 30, aktiv: true },
        { id: "f", art: "feiertag", name: "Fest", berechnungsart: "festbetrag_je_std", wert: 2, aktiv: true },
        { id: "b", art: "bereitschaftsdienst_nacht", name: "BD", berechnungsart: "prozent", wert: 5, aktiv: true },
      ],
    };
    const { regeln, nichtUebernommen } = tarifvorlageZuschlagsregeln(vorlage);
    expect(regeln.map((z) => z.art)).toEqual(["nacht"]);
    expect(regeln[0]).toMatchObject({ id: "z1", prozent: 15, aktiv: true, quelle: "q", gueltigAb: "2026-01-01" });
    expect(nichtUebernommen.map((n) => n.name).sort()).toEqual(["BD", "Fest", "So A", "So B"]);
    expect(nichtUebernommen.every((n) => typeof n.grund === "string" && n.grund.length > 10)).toBe(true);
  });
});

describe("PB-35 Arbeitskopien je Betrieb und Wertform", () => {
  const bdsw = TARIFVORLAGEN_REGIONAL_ENTWUERFE[0];
  const herkunft = { durch: "leitung", am: "2026-12-23T09:00:00.000Z" };

  it("legt Arbeitskopien mit eigener Hash-Kette an, trennt Betriebe und lehnt ungültige/doppelte Kennungen ab", () => {
    const a = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), bdsw, herkunft, { heute: HEUTE });
    expect(a.ok).toBe(true);
    expect(a.zustand.vorlagen[bdsw.id].historie[0].aktion).toBe("entwurf-angelegt");
    expect(a.offenePunkte.length).toBeGreaterThan(0);
    expect(tarifMandantEntwurfAnlegen(a.zustand, bdsw, herkunft, { heute: HEUTE }).code).toBe("ID_VERGEBEN");
    for (const id of ["A", "x", "mit leerzeichen", "../x", "__proto__", "a".repeat(64)]) {
      expect(tarifMandantEntwurfAnlegen(a.zustand, bdsw, { ...herkunft, id }, { heute: HEUTE }).code, id).toBe("ID_UNGUELTIG");
    }
    expect(tarifMandantEntwurfAnlegen(a.zustand, bdsw, { ...herkunft, id: "zweite-kopie" }, { heute: HEUTE }).ok).toBe(true);
    expect(tarifMandantEntwurfAnlegen(a.zustand, bdsw, { ...herkunft, id: "x1", durch: "" }, { heute: HEUTE }).ok).toBe(false);
    expect(tarifMandantEntwurfAnlegen(a.zustand, bdsw, { ...herkunft, id: "x1" }, {}).code).toBe("DATUM_UNGUELTIG");
    // Der Eingangszustand und die Basis bleiben unverändert.
    expect(Object.keys(a.zustand.vorlagen)).toEqual([bdsw.id]);
    expect(Object.isFrozen(bdsw)).toBe(true);
    const verworfen = tarifMandantEntwurfVerwerfen(a.zustand, bdsw.id);
    expect(verworfen.ok).toBe(true);
    expect(Object.keys(verworfen.zustand.vorlagen)).toEqual([]);
    expect(tarifMandantEntwurfVerwerfen(a.zustand, "gibt-es-nicht").code).toBe("VORLAGE_UNBEKANNT");
  });

  it("begrenzt die Zahl der Arbeitskopien", () => {
    let z = tarifMandantZustandNeu();
    for (let i = 0; i < 50; i++) {
      const r = tarifMandantEntwurfAnlegen(z, bdsw, { ...herkunft, id: `kopie-${i}` }, { heute: HEUTE });
      expect(r.ok).toBe(true);
      z = r.zustand;
    }
    expect(tarifMandantEntwurfAnlegen(z, bdsw, { ...herkunft, id: "kopie-zu-viel" }, { heute: HEUTE }).code).toBe("ZU_VIELE_VORLAGEN");
  });

  it("lehnt unbekannte Aktionen und Bearbeitung unbekannter Kopien ab", () => {
    const z = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), bdsw, herkunft, { heute: HEUTE }).zustand;
    expect(tarifMandantBearbeiten(z, bdsw.id, "loeschen", {}, { heute: HEUTE }).code).toBe("AKTION_UNBEKANNT");
    expect(tarifMandantBearbeiten(z, bdsw.id, "constructor", {}, { heute: HEUTE }).code).toBe("AKTION_UNBEKANNT");
    expect(tarifMandantBearbeiten(z, "gibt-es-nicht", "parameter", {}, { heute: HEUTE }).code).toBe("VORLAGE_UNBEKANNT");
  });

  it("erkennt Manipulation: veränderte Vorlage ohne Historie, gebrochene Kette, Freigabe-Flag bei offenen Feldern, manipulierte aktive Vorlage", () => {
    const gut = vollstaendig(bdsw);
    expect(tarifMandantZustandFehler(gut)).toBeNull();
    expect(tarifMandantZustandFehler(null)).toBeNull();
    expect(tarifMandantZustandFehler(undefined)).toBeNull();
    expect(tarifMandantZustandFehler("x")).toMatch(/Form/);
    expect(tarifMandantZustandFehler({ ...gut, version: 2 })).toMatch(/Form/);

    const veraendert = JSON.parse(JSON.stringify(gut));
    veraendert.vorlagen["test-kopie"].vorlage.einstellungenVorlage.wochenstunden = 35;
    expect(tarifMandantZustandFehler(veraendert)).toMatch(/Historie passt nicht/);

    const kette = JSON.parse(JSON.stringify(gut));
    kette.vorlagen["test-kopie"].historie[0].durch = "jemand-anderes";
    expect(tarifMandantZustandFehler(kette)).toMatch(/Historie/);

    const schluessel = JSON.parse(JSON.stringify(gut));
    schluessel.vorlagen.fremd = schluessel.vorlagen["test-kopie"];
    expect(tarifMandantZustandFehler(schluessel)).toMatch(/Kennung/);

    const frisch = tarifMandantEntwurfAnlegen(tarifMandantZustandNeu(), bdsw, herkunft, { heute: HEUTE }).zustand;
    const gelogen = JSON.parse(JSON.stringify(frisch));
    gelogen.vorlagen[bdsw.id].vorlage.grundgeruest = false;
    expect(tarifMandantZustandFehler(gelogen)).toMatch(/Historie passt nicht/);

    const aktiviert = tarifMandantAktivieren(gut, mandant(), "test-kopie", { wirksamAb: "2027-01-01", durch: "l", am: "2026-12-23T12:00:00.000Z" }, { heute: HEUTE }).zustand;
    expect(tarifMandantZustandFehler(aktiviert)).toBeNull();
    const aktivManip = JSON.parse(JSON.stringify(aktiviert));
    aktivManip.aktiv.vorlage.einstellungenVorlage.urlaubsanspruch = 99;
    expect(tarifMandantZustandFehler(aktivManip)).toMatch(/aktiven? Vorlage/);
    const ohneKette = JSON.parse(JSON.stringify(aktiviert));
    ohneKette.aktivierungen = [];
    expect(tarifMandantZustandFehler(ohneKette)).toMatch(/Aktivierungsverlauf/);
    const arbzg = JSON.parse(JSON.stringify(gut));
    arbzg.vorlagen["test-kopie"].vorlage.einstellungenVorlage.ruhezeit = 8;
    expect(tarifMandantZustandFehler(arbzg)).toBeTruthy();
    const gross = JSON.parse(JSON.stringify(gut));
    gross.vorlagen["test-kopie"].vorlage.hinweise = ["x".repeat(1_600_000)];
    expect(tarifMandantZustandFehler(gross)).toMatch(/umfangreich/);
  });

  it("Schreibweg-Wertform: ungültige Änderung wird abgelehnt, unveränderter Altwert und fehlendes Feld blockieren nichts", () => {
    const gut = vollstaendig(bdsw);
    const kaputt = JSON.parse(JSON.stringify(gut));
    kaputt.vorlagen["test-kopie"].vorlage.einstellungenVorlage.wochenstunden = 35;
    const best = (t) => ({ mandanten: [{ id: "m1", tarifvorlagen: t }] });
    expect(tarifvorlagenWertFehler(best(gut), best(gut))).toBeNull();
    expect(tarifvorlagenWertFehler(null, best(gut))).toBeNull();
    expect(tarifvorlagenWertFehler(best(gut), best(kaputt))).toMatch(/Historie passt nicht/);
    expect(tarifvorlagenWertFehler(null, best(kaputt))).toMatch(/Historie passt nicht/);
    // Ein bereits (alt) defekter, aber unverändert zurückgeschriebener Wert blockiert andere Speicherungen nicht.
    expect(tarifvorlagenWertFehler(best(kaputt), best(kaputt))).toBeNull();
    expect(tarifvorlagenWertFehler(best(gut), { mandanten: [{ id: "m1" }] })).toBeNull();
    expect(tarifvorlagenWertFehler(best(gut), {})).toBeNull();
    expect(tarifvorlagenWertFehler(best(gut), best("kaputt"))).toMatch(/Form/);
  });
});
