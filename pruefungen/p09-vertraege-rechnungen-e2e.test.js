/* ==========================================================================
   P09 — Synthetische E2E-Prüfung über IDs 05.02, 62, 63, 64-V4-A, 65, 67

   Prüft:
     - Harte Sperren bleiben strikt geschlossen (BUCHUNG_AKTIV=false,
       FREIGEGEBENE_UNTERLAGEN=null, SELBSTBUCHUNG_FREIGEGEBEN=false,
       LIVE_ZAHLUNG_FREIGEGEBEN=false, LOESCHUNG_DURCH_VERTRAGSENDE=false).
     - 64-V4-A: Kat.-A Vertragsmodell (Format 2, Gründungssperre, eindeutige
       Kennungen, externer 0600-Hash-Anker), Vertragsannahme-Anker inkl.
       TOCTOU/Symlink/Größenobergrenze (16 MiB) und Wächter.
     - 65: Unveränderliche Rechnungen (GoBD), Storno-Gegenbuchung, § 14 / § 19 /
       § 14c / § 27 Abs. 38 UStG, XSS-sicheres Rechnungs-HTML, B-20-Fristen und
       Laufzeit ohne automatische Jahresverlängerung.
     - 62: Rabattgrenzen (0..100 %), Nicht-Kumulation, EX-01 Kaskade & Ersetzen
       inkl. 0 %, EX-02 Freimonatsvarianten, Enterprise-Inklusivschutz,
       Rückwirkungsschutz, atomares KI-Guthaben, Ablaufbenachrichtigungen.
     - 63: 60-Tage-Pilot (M3/M4, § 11 D-07) vs. 30-Tage-Regulärtest, keine
       automatische Umwandlung, D-07-Textmuster-Sperre im Rechnungsausgang
       (inkl. Zusatz-Planer/Zusatzstandort/Basis-Tarif/CENTRIC Intelligence)
       und Zahlungsverzugsstufen (B-16).
     - 67 & 05.02: Taggenaue Jahres-Upgrade-Differenz ohne Doppelberechnung,
       Tarifwechsel ohne Rückwirkung, Selbstbuchungs-Rechner, Paketkündigung
       und digitale Kündigung/Rücknahme inkl. nachRuecknahmeNr.

   Ausschließlich synthetische Daten, keine Netzaufrufe, keine echten Buchungen.
   ========================================================================== */
// zeit-ok: deterministische Stichtage und synthetische Zeitstempel.
import { describe, it, expect, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, writeFile, chmod, symlink, open, readdir, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  BUCHUNG_AKTIV,
  LIVE_ZAHLUNG_FREIGEGEBEN,
} from "../server/lib/zahlungsadapter.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  freigegebeneUnterlagen,
  unterlagenFuerPruefungen,
  annehmen,
  kuendigen,
  kuendigungZuruecknehmen,
  offeneKuendigung,
  kettePruefen,
} from "../server/lib/vertragsannahme.mjs";
import {
  ANNAHME_ANKER_DATEI,
  ANKER_MAX_BYTES,
  ankerBegrenztLesen,
  ankerDateiRechtePruefen,
  annahmeAnkerLesen,
  annahmeAnkerSchreiben,
  annahmeAnkerSelbstpruefung,
  annahmeLesenVerankert,
  annahmeSchreibenVerankert,
  annahmeNachweisKettePruefen,
} from "../server/lib/vertragsannahme-anker.mjs";
import {
  vertragsannahmeAnkerKetteVerifizieren,
  vertragsannahmeAnkerWaechter,
  argumenteParsen,
} from "../server/lib/vertragsannahme-anker-pruef.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  kennungenAktualisieren,
  gruendungSetzen,
  abrechnungPruefen,
  vertragPruefen,
  folge as vertragFolge,
} from "../server/lib/vertragsstatus.mjs";
import {
  VERTRAG_ANKER_DATEI,
  vertragLesen,
  vertragSchreiben,
  vertragsKennungenPruefen,
  vertraegeAuflisten,
} from "../server/lib/vertragsstatus-ablage.mjs";
import {
  RECHNUNG_CODE,
  USTG_AUFBEWAHRUNG_JAHRE,
  altformFehler,
  rechnungenPruefen,
  ustg14PflichtfelderPruefen,
} from "../server/lib/rechnungsausgang.mjs";
import {
  testrechnungPositionenNormalisieren,
  testrechnungHtmlErzeugen,
} from "../server/lib/testrechnung-html.mjs";
import {
  vertragsendeFristen,
  EXPORT_BIS_TAG,
} from "../server/lib/vertragsfristen.mjs";
import {
  laufzeitAm,
  kuendigungZum,
} from "../server/lib/vertragslaufzeit.mjs";
import {
  preisankuendigungVorschau,
} from "../server/lib/vertragsankuendigung.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  selbstbuchungFreigegeben,
  buchungRechnen,
  buchungsAngebot,
} from "../server/lib/selbstbuchung.mjs";
import {
  TESTTAGE,
  PILOT_FREITAGE,
  testphaseRegel,
  testphaseTagAusDatum,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import {
  PREISVERSION_BE02,
  preisRechnen,
  tarifWechseln,
  tarifImMonat,
  jahresUpgradeDifferenzTaggenau,
} from "../server/lib/preise.mjs";
import {
  paketKuendigungenFehler,
  paketKuendigungenNachServerregel,
  pilotImZeitraum,
} from "../server/lib/paketstand.mjs";
import {
  postenAusPreisRechnung,
  basisKonditionenValidieren,
  abgeschlosseneMonateFuerMandant,
  istNullEuroRechnung,
  rabattKurztextAusErgebnis,
} from "../server/lib/rabatt-abrechnung.mjs";
import {
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenBerechnen,
  kiGuthabenVerbrauchen,
} from "../server/funktionen/rabatte.mjs";
import {
  verzugTermine,
  mandantVerzugAuswerten,
  zahlungsTermine,
} from "../server/lib/zahlungsverzug.mjs";

const SYNTH_PFEFFER = ["synth", "p09", "anker", "0".repeat(12)].join("-");
const SYNTH_PFEFFER_ALT = ["synth", "p09", "anders", "9".repeat(12)].join("-");
const SYNTH_UNTERLAGEN = {
  fassung: "SYNTH-P09-V1",
  dokumente: [
    { id: "agb", sha256: "a".repeat(64) },
    { id: "avv", sha256: "b".repeat(64) },
  ],
};

const tempDirs = [];
async function neuesVerz(name) {
  const dir = await mkdtemp(path.join(tmpdir(), `centric-p09-${name}-`));
  await chmod(dir, 0o700);
  tempDirs.push(dir);
  return dir;
}

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) { return daten.has(key) ? structuredClone(daten.get(key)) : null; },
    async setJSON(key, val) { daten.set(key, structuredClone(val)); },
    async delete(key) { daten.delete(key); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...daten.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })) };
    },
  };
}

function basisRechnung(overrides = {}) {
  return {
    nummer: "RE-2027-001",
    art: "rechnung",
    monat: "2027-01",
    mandantId: "m-p09",
    mandant: "Pflegeheim Nord GmbH",
    anschrift: "Testweg 1, 20095 Hamburg",
    zeitraum: "01.01.2027 – 31.01.2027",
    betreiber: {
      firma: "CENTRIC Software GmbH",
      anschrift: "Beispielallee 10, 10115 Berlin",
      steuernummer: "27/123/45678",
      zahlungsziel: 14,
      kulanzTage: 14,
      kleinunternehmer: false,
      gruendungsstatus: "gegruendet",
    },
    positionen: [
      { text: "Grundtarif Pro", menge: "1", einzel: "199,00 €", betrag: "199,00 €" },
    ],
    netto: 199,
    steuersatz: 19,
    steuer: 37.81,
    brutto: 236.81,
    datum: "2027-01-31",
    faellig: "2027-02-14",
    ...overrides,
  };
}

afterEach(() => {
  unterlagenFuerPruefungen(null);
});

afterAll(async () => {
  for (const d of tempDirs) {
    await rm(d, { recursive: true, force: true });
  }
});

describe("P09 Harte Produktiv-Gates (05.02, 64-V4-A, 67)", () => {
  it("hält alle harten Zahlungs-, Buchungs- und Vertragsunterlagen-Sperren strikt geschlossen", async () => {
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);

    const abweisung = annehmen([], {
      person: "l1",
      am: "2027-01-10T09:00:00.000Z",
      fassung: SYNTH_UNTERLAGEN.fassung,
      dokumente: SYNTH_UNTERLAGEN.dokumente,
      vertretungsberechtigt: true,
    });
    expect(abweisung).toMatchObject({ ok: false, code: "NICHT_FREIGEGEBEN", status: 409 });

    const waechter = await vertragsannahmeAnkerWaechter({
      raum: "r-p09",
      mandantId: "m-p09",
      kette: [],
      pfeffer: SYNTH_PFEFFER,
    });
    expect(waechter).toMatchObject({
      ok: false,
      erlaubt: false,
      code: "UNTERLAGEN_NICHT_FREIGEGEBEN",
    });

    expect(argumenteParsen(["--schreiben"]).ok).toBe(false);
    expect(argumenteParsen(["--trocken", "--json"]).ok).toBe(true);
  });
});

describe("P09 ID 64-V4-A: Kat.-A Verträge, Gründungssperre, Kennungseindeutigkeit & Anker-Härtung", () => {
  it("steuert Format-2-Vertrag inkl. Gründungssperre, Kennungs-Eindeutigkeit und 0600-Statusanker fail-closed", async () => {
    const verz = await neuesVerz("status");
    const store = speicherAttrappe();
    const ankerOpt = { mitAnker: true, zustandVerz: verz, pfeffer: SYNTH_PFEFFER };

    const angelegt = vertragAnlegen({
      raum: "r-p09",
      mandantId: "m-1",
      heute: "2027-01-05",
      durch: "betreiber-p09",
      kaufmaennischeRef: "REF-P09-1",
      kundenId: "KD-P09-100",
      vertragsId: "VT-P09-100",
      gruendungInVorbereitung: true,
      startStatus: "entwurf",
    });
    expect(angelegt.ok).toBe(true);
    let v1 = angelegt.vertrag;
    expect(vertragPruefen(v1).ok).toBe(true);
    expect(abrechnungPruefen(v1)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    // Aktivierung trotz explizitem false-Flag über statusWechseln bleibt gesperrt
    expect(statusWechseln(v1, {
      nach: "aktiv",
      am: "2027-01-05",
      heute: "2027-01-05",
      durch: "betreiber-p09",
      vertragsbeginn: "2027-01-05",
      gruendungInVorbereitung: false,
    })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    // Kennungsänderung & Gründungssperre lösen mit Pflichtvermerk
    const kUpd = kennungenAktualisieren(v1, {
      vertragsId: "VT-P09-101",
      am: "2027-01-06",
      heute: "2027-01-06",
      durch: "betreiber-p09",
      vermerk: "Vertragsnummer nach Pruefung angepasst",
    });
    expect(kUpd.ok).toBe(true);
    v1 = kUpd.vertrag;

    const gUpd = gruendungSetzen(v1, {
      gruendungInVorbereitung: false,
      am: "2027-01-07",
      heute: "2027-01-07",
      durch: "betreiber-p09",
      vermerk: "Handelsregistereintrag liegt vollstaendig vor",
    });
    expect(gUpd.ok).toBe(true);
    v1 = gUpd.vertrag;

    const aktiv = statusWechseln(v1, {
      nach: "aktiv",
      am: "2027-01-07",
      heute: "2027-01-07",
      durch: "betreiber-p09",
      vertragsbeginn: "2027-01-07",
      vermerk: "Produktivvertrag nach Pruefung aktiviert",
    });
    expect(aktiv.ok).toBe(true);
    v1 = aktiv.vertrag;
    expect(abrechnungPruefen(v1)).toEqual({ ok: true });
    expect(vertragFolge(v1).loeschung).toBe(false);

    // Nachträgliches Setzen von gruendungInVorbereitung auf aktivem Vertrag gesperrt
    expect(gruendungSetzen(v1, {
      gruendungInVorbereitung: true,
      am: "2027-01-08",
      heute: "2027-01-08",
      durch: "betreiber-p09",
      vermerk: "Unzulaessiger Rueckschritt auf aktivem Vertrag",
    })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG", status: 409 });

    await vertragSchreiben(store, v1, ankerOpt);
    expect((await vertragLesen(store, "r-p09", "m-1", ankerOpt)).ok).toBe(true);
    expect((await vertragLesen(store, "r-p09", "m-1", { ...ankerOpt, pfeffer: SYNTH_PFEFFER_ALT })).ok).toBe(false);

    // Groß-/Kleinschreibungs-Duplikate bei kundenId / vertragsId werden fail-closed abgewiesen
    expect(await vertragsKennungenPruefen(store, {
      raum: "r-p09", mandantId: "m-2", kundenId: "kd-p09-100",
    }, ankerOpt)).toMatchObject({ ok: false, code: "KUNDEN_ID_VERGEBEN", status: 409 });
    expect(await vertragsKennungenPruefen(store, {
      raum: "r-p09", mandantId: "m-2", vertragsId: "vt-p09-101",
    }, ankerOpt)).toMatchObject({ ok: false, code: "VERTRAGS_ID_VERGEBEN", status: 409 });
    expect(await vertragsKennungenPruefen(store, {
      raum: "r-p09", mandantId: "m-2", kundenId: "KD-P09-200", vertragsId: "VT-P09-200",
    }, ankerOpt)).toEqual({ ok: true });

    // Kürzung / Rollback im Store wird gegen den externen Anker erkannt
    const vorherStand = v1.historie[0];
    await store.setJSON("vertrag:r-p09:m-1", {
      ...v1,
      status: vorherStand.nach,
      historie: [vorherStand],
    });
    expect((await vertragLesen(store, "r-p09", "m-1", ankerOpt)).ok).toBe(false);
    expect(await vertraegeAuflisten(store, ankerOpt)).toMatchObject({ unlesbar: 1 });
    expect(await vertragsKennungenPruefen(store, {
      raum: "r-p09", mandantId: "m-2", kundenId: "KD-P09-999",
    }, ankerOpt)).toMatchObject({ ok: false, code: "BESTAND_UNLESBAR", status: 503 });

    // Ankerdatei selbst vorhanden unter erwartetem Namen
    const statusAnkerPfad = path.join(verz, VERTRAG_ANKER_DATEI);
    const statRes = await open(statusAnkerPfad, "r");
    try {
      const st = await statRes.stat();
      if (process.platform !== "win32") expect(st.mode & 0o777).toBe(0o600);
    } finally {
      await statRes.close();
    }
  });

  it("härtet Vertragsannahme-Anker mit Größenobergrenze (16 MiB), Symlink-Sperre, 0600-Rechten und Wächter", async () => {
    const verz = await neuesVerz("annahme");
    const store = speicherAttrappe();
    const opt = { mitAnker: true, zustandVerz: verz, pfeffer: SYNTH_PFEFFER };
    unterlagenFuerPruefungen(SYNTH_UNTERLAGEN);

    const a1 = annehmen([], {
      person: "l-p09",
      am: "2027-01-10T10:00:00.000Z",
      fassung: SYNTH_UNTERLAGEN.fassung,
      dokumente: SYNTH_UNTERLAGEN.dokumente,
      vertretungsberechtigt: true,
    });
    expect(a1.ok).toBe(true);
    await annahmeSchreibenVerankert(store, "r-p09", "m-1", a1.kette, { ...opt, am: "2027-01-10T10:00:00.000Z" });

    const gelesen = await annahmeLesenVerankert(store, "r-p09", "m-1", opt);
    expect(gelesen).toMatchObject({ ok: true, verankert: true });
    expect(await annahmeAnkerSelbstpruefung({ ...opt, store })).toMatchObject({
      ok: true, stufe: "ok", code: "ANKER_OK", eintraege: 1, nachweise: 1,
    });
    const ankerObj = await annahmeAnkerLesen(opt);
    expect(annahmeNachweisKettePruefen(Object.values(ankerObj.annahmen)[0].nachweise).ok).toBe(true);

    // Wächter erlaubt bei (in Vitest simulierter) Unterlagenfreigabe + intaktem Anker
    expect(await vertragsannahmeAnkerWaechter({
      ...opt, store, raum: "r-p09", mandantId: "m-1", kette: a1.kette,
    })).toMatchObject({ ok: true, erlaubt: true, code: "ANKER_OK" });

    // Symlink-Angriff wird fail-closed abgewiesen
    const symVerz = await neuesVerz("sym");
    const symPfad = path.join(symVerz, ANNAHME_ANKER_DATEI);
    await symlink(path.join(verz, ANNAHME_ANKER_DATEI), symPfad);
    await expect(annahmeAnkerLesen({ ankerPfad: symPfad, pfeffer: SYNTH_PFEFFER })).rejects.toThrow();
    expect(await vertragsannahmeAnkerKetteVerifizieren({ ankerPfad: symPfad, pfeffer: SYNTH_PFEFFER }))
      .toMatchObject({ ok: false, code: "ANKER_SYMLINK" });

    // Exakte Größenobergrenze (=== 16 MiB) wird eingelesen (danach JSON-Fehler), +1 Byte sofort als ANKER_ZU_GROSS abgewiesen
    const exaktVerz = await neuesVerz("exakt");
    const exaktPfad = path.join(exaktVerz, ANNAHME_ANKER_DATEI);
    const fhExakt = await open(exaktPfad, "w", 0o600);
    try {
      await fhExakt.truncate(ANKER_MAX_BYTES);
    } finally {
      await fhExakt.close();
    }
    await expect(annahmeAnkerLesen({ ankerPfad: exaktPfad, pfeffer: SYNTH_PFEFFER }))
      .rejects.toThrow(/beschädigt/);
    expect(await annahmeAnkerSelbstpruefung({ ankerPfad: exaktPfad, pfeffer: SYNTH_PFEFFER }))
      .toMatchObject({ ok: false, stufe: "kritisch", code: "ANKER_BESCHAEDIGT" });

    // Chunk-Lesegrenze inkl. Multi-Byte-UTF-8 (Byte-Länge entscheidet, nicht Zeichenanzahl)
    const utf8Verz = await neuesVerz("utf8");
    const utf8Pfad = path.join(utf8Verz, "utf8.txt");
    const utf8Text = "ä".repeat(32); // 32 Zeichen, 64 Bytes
    await writeFile(utf8Pfad, utf8Text, { mode: 0o600 });
    const fhUtf8 = await open(utf8Pfad, "r");
    try {
      expect(await ankerBegrenztLesen(fhUtf8, 63)).toEqual({ ok: false, code: "ANKER_ZU_GROSS", inhalt: null });
    } finally {
      await fhUtf8.close();
    }
    const fhUtf8Ok = await open(utf8Pfad, "r");
    try {
      expect(await ankerBegrenztLesen(fhUtf8Ok, 64)).toEqual({ ok: true, inhalt: utf8Text });
    } finally {
      await fhUtf8Ok.close();
    }

    // Zu große Ankerdatei (> 16 MiB, als Sparse-Datei) wird fail-closed in allen drei Lesepfaden abgewiesen
    const grossVerz = await neuesVerz("gross");
    const grossPfad = path.join(grossVerz, ANNAHME_ANKER_DATEI);
    const fh = await open(grossPfad, "w", 0o600);
    try {
      await fh.truncate(ANKER_MAX_BYTES + 1);
    } finally {
      await fh.close();
    }
    await expect(annahmeAnkerLesen({ ankerPfad: grossPfad, pfeffer: SYNTH_PFEFFER }))
      .rejects.toThrow(/Größenobergrenze/);
    expect(await annahmeAnkerSelbstpruefung({ ankerPfad: grossPfad, pfeffer: SYNTH_PFEFFER }))
      .toMatchObject({ ok: false, stufe: "kritisch", code: "ANKER_ZU_GROSS" });
    expect(await vertragsannahmeAnkerKetteVerifizieren({ ankerPfad: grossPfad, pfeffer: SYNTH_PFEFFER }))
      .toMatchObject({ ok: false, code: "ANKER_ZU_GROSS" });

    // Manipuliertes Siegel schlägt im Wächter fehl
    const badVerz = await neuesVerz("bad");
    const badPfad = path.join(badVerz, ANNAHME_ANKER_DATEI);
    await writeFile(badPfad, JSON.stringify({ ...ankerObj, aktualisiert: "2027-01-11T00:00:00.000Z" }), { mode: 0o600 });
    expect(await vertragsannahmeAnkerWaechter({
      ankerPfad: badPfad, pfeffer: SYNTH_PFEFFER, store, raum: "r-p09", mandantId: "m-1", kette: a1.kette,
    })).toMatchObject({ ok: false, erlaubt: false, code: "ANKER_SIEGEL_UNGUELTIG" });

    // Offene/ungültige Dateirechte (0644, 0400, 0700) und fremder Besitzer werden einheitlich abgelehnt
    if (process.platform !== "win32") {
      await chmod(path.join(verz, ANNAHME_ANKER_DATEI), 0o644);
      expect(await vertragsannahmeAnkerWaechter({
        ...opt, store, raum: "r-p09", mandantId: "m-1", kette: a1.kette,
      })).toMatchObject({ ok: false, erlaubt: false, code: "ANKER_DATEIRECHTE_ZU_OFFEN" });
      await expect(annahmeAnkerLesen(opt)).rejects.toThrow(/zu lockere Dateirechte/);
      await chmod(path.join(verz, ANNAHME_ANKER_DATEI), 0o400);
      await expect(annahmeAnkerLesen(opt)).rejects.toThrow(/ANKER_DATEIRECHTE_UNGUELTIG/);
      await chmod(path.join(verz, ANNAHME_ANKER_DATEI), 0o700);
      await expect(annahmeAnkerLesen(opt)).rejects.toThrow(/ANKER_DATEIRECHTE_UNGUELTIG/);
      await chmod(path.join(verz, ANNAHME_ANKER_DATEI), 0o600);
      if (typeof process.getuid === "function") {
        expect(ankerDateiRechtePruefen(/** @type {any} */ ({ mode: 0o100600, uid: process.getuid() + 1 })))
          .toMatchObject({ ok: false, code: "ANKER_DATEIBESITZER_FALSCH" });
      }
    }

    // Fehler beim Rename hinterlässt keine verwaiste .tmp-Datei
    const failVerz = await neuesVerz("tmpfail");
    const failZiel = path.join(failVerz, ANNAHME_ANKER_DATEI);
    await mkdir(failZiel, { mode: 0o700 });
    await expect(annahmeAnkerSchreiben("r-p09", "m-1", a1.kette, { ankerPfad: failZiel, pfeffer: SYNTH_PFEFFER }))
      .rejects.toThrow();
    const restDateien = (await readdir(failVerz)).filter((n) => n.endsWith(".tmp"));
    expect(restDateien).toEqual([]);

    // Direktes annahmeAnkerSchreiben mit fremdem Pfeffer verweigert Überschreiben
    await expect(annahmeAnkerSchreiben("r-p09", "m-1", a1.kette, { ...opt, pfeffer: SYNTH_PFEFFER_ALT }))
      .rejects.toThrow();

    // Multi-Byte-UTF-8-Prüfung in altformFehler (<= 2048 Zeichen, > 2048 Bytes)
    const mbAlt = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}`, "ä".repeat(120)]));
    expect(JSON.stringify(mbAlt).length).toBeLessThanOrEqual(2048);
    expect(Buffer.byteLength(JSON.stringify(mbAlt), "utf8")).toBeGreaterThan(2048);
    expect(altformFehler(mbAlt)?.code).toBe(RECHNUNG_CODE.FORM);
  });
});

describe("P09 ID 65: Unveränderliche Rechnungen (GoBD), Storno, § 14/§ 19/§ 27 Abs. 38 UStG & Fristen", () => {
  it("erzwingt Unveränderlichkeit, centgenaues Einzelstorno, § 19/§ 14c-Schutz und Klinik⊃Pflege-Guard", () => {
    const mandant = {
      id: "m-p09",
      status: "aktiv",
      preisversion: PREISVERSION_BE02,
      tarif: "pro",
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2026-12-01", preis: 79, intervall: "monatlich", von: "Leitung" },
        { paket: "pflege", datum: "2026-12-01", preis: 39, intervall: "monatlich", von: "Leitung" },
      ],
    };
    const m2 = { id: "m-anderer", status: "aktiv", preisversion: PREISVERSION_BE02, tarif: "basis", pakete: [] };
    const ctx = { mandanten: [mandant, m2], heute: "2027-02-01", jetzt: "2027-02-01T08:00:00.000Z" };

    // Serverfelder vom Client -> 422 RECHNUNG_SERVERFELD
    expect(rechnungenPruefen([basisRechnung({ lfd: 99 })], [], ctx).fehler?.code).toBe(RECHNUNG_CODE.SERVERFELD);
    // Unbekanntes Feld -> RECHNUNG_FORM
    expect(rechnungenPruefen([basisRechnung({ bezahlt: true })], [], ctx).fehler?.code).toBe(RECHNUNG_CODE.FORM);
    // § 19 UStG Kleinunternehmer mit 19 % USt -> abgelehnt (§ 14c UStG)
    const kuFehler = basisRechnung({
      betreiber: { ...basisRechnung().betreiber, kleinunternehmer: true },
    });
    expect(rechnungenPruefen([kuFehler], [], ctx).fehler?.code).toBe(RECHNUNG_CODE.FORM);

    // Doppelberechnung Klinik + Pflege -> RECHNUNG_PAKET
    const doppelPaket = basisRechnung({
      positionen: [
        { text: "Branchenpaket Klinik", paketId: "klinik", menge: "1", einzel: "79,00 €", betrag: "79,00 €" },
        { text: "Branchenpaket Pflege", paketId: "pflege", menge: "1", einzel: "39,00 €", betrag: "39,00 €" },
      ],
      netto: 118, steuer: 22.42, brutto: 140.42,
    });
    expect(rechnungenPruefen([doppelPaket], [], ctx).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Reguläre Rechnung buchen: Server setzt datum/faellig/lfd/erstellt
    const gebucht = rechnungenPruefen([basisRechnung({ datum: "2026-01-01", faellig: "2026-01-15" })], [], ctx);
    expect("fehler" in gebucht).toBe(false);
    const gespeichert = gebucht.rechnungen;
    expect(gespeichert[0]).toMatchObject({ lfd: 1, datum: "2027-02-01", faellig: "2027-02-15" });

    // Rückdatierung an gespeicherter Rechnung wird ignoriert (Serverwerte bleiben)
    const unveraendert = rechnungenPruefen([{ ...gespeichert[0], datum: "2020-01-01" }], gespeichert, ctx);
    expect(unveraendert).toMatchObject({ neu: 0, geaendert: false });
    expect(unveraendert.rechnungen[0].datum).toBe("2027-02-01");

    // Ändern oder Löschen -> RECHNUNG_UNVERAENDERLICH
    expect(rechnungenPruefen([{ ...gespeichert[0], netto: 1, steuer: 0.19, brutto: 1.19 }], gespeichert, ctx).fehler?.code)
      .toBe(RECHNUNG_CODE.UNVERAENDERLICH);
    expect(rechnungenPruefen([], gespeichert, ctx).fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    // Centgenauer Storno funktioniert genau einmal; Doppel-/Fremd-/Abweichungs-/Storno-auf-Storno gesperrt
    const storno = basisRechnung({
      nummer: "ST-2027-001",
      art: "storno",
      bezug: "RE-2027-001",
      netto: -199,
      steuer: -37.81,
      brutto: -236.81,
      datum: undefined,
      faellig: undefined,
    });
    expect(rechnungenPruefen([{ ...storno, mandantId: "m-anderer" }, ...gespeichert], gespeichert, ctx).fehler?.code)
      .toBe(RECHNUNG_CODE.STORNO);
    expect(rechnungenPruefen([{ ...storno, netto: -198.99, steuer: -37.81, brutto: -236.8 }, ...gespeichert], gespeichert, ctx).fehler?.code)
      .toBe(RECHNUNG_CODE.STORNO);

    const mitStorno = rechnungenPruefen([storno, ...gespeichert], gespeichert, ctx);
    expect("fehler" in mitStorno).toBe(false);
    expect(mitStorno.rechnungen[0]).toMatchObject({ lfd: 2, art: "storno", bezug: "RE-2027-001" });

    expect(rechnungenPruefen([{ ...storno, nummer: "ST-2027-002" }, ...mitStorno.rechnungen], mitStorno.rechnungen, ctx).fehler?.code)
      .toBe(RECHNUNG_CODE.STORNO);
    expect(rechnungenPruefen([{ ...storno, nummer: "ST-2027-003", bezug: "ST-2027-001", netto: 199, steuer: 37.81, brutto: 236.81 }, ...mitStorno.rechnungen], mitStorno.rechnungen, ctx).fehler?.code)
      .toBe(RECHNUNG_CODE.FORM);

    // § 14 UStG / BEG IV 8 Jahre / E-Rechnungspflicht 2027 & 2028
    expect(USTG_AUFBEWAHRUNG_JAHRE).toBe(8);
    expect(ustg14PflichtfelderPruefen(gespeichert[0], { vorjahresUmsatzEuro: 900000, istErechnung: false }))
      .toMatchObject({ ok: true, eRechnungPflicht: true, konformFuerProduktion: false, aufbewahrungJahre: 8 });
    expect(ustg14PflichtfelderPruefen(gespeichert[0], { vorjahresUmsatzEuro: 200000 }))
      .toMatchObject({ ok: true, eRechnungPflicht: false, konformFuerProduktion: true });
    expect(ustg14PflichtfelderPruefen(basisRechnung({ betreiber: { ...basisRechnung().betreiber, firma: "Muster GmbH" } })))
      .toMatchObject({ ok: true, konformFuerProduktion: false });

    // Rechnungs-HTML escaped XSS und nullt Pflege neben Klinik
    const norm = testrechnungPositionenNormalisieren([
      { text: "Klinik", paketId: "klinik", betragEuro: 79 },
      { text: "Pflege", paketId: "pflege", betragEuro: 39 },
    ]);
    expect(norm.find((p) => p.paketId === "pflege")?.betragEuro).toBe(0);
    const html = testrechnungHtmlErzeugen({
      rechnungsNummer: "RE-<script>alert(1)</script>",
      mandantName: "<img src=x onerror=alert(1)>",
      istTestrechnung: true,
      positionen: norm,
    });
    expect(html).toContain("TESTRECHNUNG — KEINE ZAHLUNGSFORDERUNG");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");

    // B-20-Fristen und Laufzeit ohne automatische erneute Jahresbindung (Tag 30 einschließlich)
    expect(EXPORT_BIS_TAG).toBe(30);
    expect(vertragsendeFristen("2027-01-31", "2027-03-01")).toMatchObject({ tageSeitEnde: 29, lage: "export_vorgesehen" });
    expect(vertragsendeFristen("2027-01-31", "2027-03-02")).toMatchObject({ tageSeitEnde: 30, lage: "export_vorgesehen" });
    expect(vertragsendeFristen("2027-01-31", "2027-03-03")).toMatchObject({ tageSeitEnde: 31, lage: "export_beendet" });
    expect(vertragsendeFristen("2027-01-31", "2027-04-01")).toMatchObject({ tageSeitEnde: 60, lage: "loeschpruefung" });
    expect(laufzeitAm({ vertragsbeginn: "2027-01-01", jahresAb: "2027-01-01" }, "2027-12-31"))
      .toMatchObject({ art: "jahr", jahresbindungAbgelaufen: false });
    expect(laufzeitAm({ vertragsbeginn: "2027-01-01", jahresAb: "2027-01-01" }, "2028-01-01"))
      .toMatchObject({ art: "monat", jahresbindungAbgelaufen: true });
    expect(kuendigungZum({ vertragsbeginn: "2027-01-01", jahresAb: "2027-01-01" }, "2027-06-15"))
      .toMatchObject({ ok: true, wirksamZum: "2027-12-31" });
    expect(preisankuendigungVorschau({ heute: "2027-06-01", jahresAb: "2027-01-01" }))
      .toMatchObject({ fruehestensAb: "2028-01-01", bezahltBis: "2027-12-31" });
  });
});

describe("P09 ID 62: Rabattgrenzen, EX-01/EX-02, Rückwirkungsschutz, KI-Guthaben & Overbilling-Guard", () => {
  it("erzwingt Prozentgrenzen, Nicht-Kumulation, Kaskade, 0-%-Ersetzen, Freimonatskonflikt & KI-Atomarität", async () => {
    const base = { mandantId: "m-p09", begruendung: "Synthetischer Prueffall" };
    expect(konditionValidieren({ ...base, art: "prozentnachlass", prozent: -1, anwendungsbereich: "gesamt" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, art: "prozentnachlass", prozent: 101, anwendungsbereich: "gesamt" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, art: "prozentnachlass", prozent: Number.NaN, anwendungsbereich: "gesamt" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "additiv", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, art: "freimonate", startMonat: "2027-01", anzahlMonate: 2, freimonateVariante: "preisreduzierung", laufzeitVerlaengert: true }).ok).toBe(false);
    expect(basisKonditionenValidieren([{ id: "preismodell:bad", art: "prozentnachlass", prozent: 101, anwendungsbereich: "gesamt" }], "2027-02").ok).toBe(false);
    expect(basisKonditionenValidieren([{ id: "preismodell:bad", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", kombinationsModus: "zusaetzlich" }], "2027-02").ok).toBe(false);

    // Nicht-Kumulation (20 % Pilot vs. 10 % Jahresrabatt -> 20 %, nicht 30 %) + BE-02 Ausschluss nicht rabattfähiger Posten
    const posten = [
      { text: "Grundtarif Pro", art: "grundtarif", betragEuro: 100 },
      { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", inklusiv: true, betragEuro: 0 },
      { text: "Branchenpaket Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 100 },
      { text: "Intelligence Assist", art: "intelligence", betragEuro: 19 },
    ];
    const stdErgebnis = rabatteAufPostenAnwenden(posten, [
      { id: "k-pilot", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
      { id: "k-jahr", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
      { id: "k-akt", art: "aktionspaket", status: "aktiv", paketId: "pflege", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
    ], "2027-03", { preisversion: PREISVERSION_BE02 });
    expect(stdErgebnis.rabattBetragEuro).toBe(40); // 20 % von 200 € (nicht 219 €; Intelligence unrabattiert)
    expect(stdErgebnis.endsummeEuro).toBe(179);
    expect(stdErgebnis.aktionspaketeAktiv[0]["verdrängtInklusivplatz"]).toBe(false);
    expect(rabattKurztextAusErgebnis(stdErgebnis, 60).length).toBeLessThanOrEqual(60);

    // Kaskade "zusaetzlich" (20 % dann 10 % -> 28 %, nie additiv 30 %)
    const kaskade = rabatteAufPostenAnwenden([{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }], [
      { id: "k-std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
      { id: "k-zus", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", erstelltAm: "2027-01-02T00:00:00Z", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
    ], "2027-03", { preisversion: PREISVERSION_BE02 });
    expect(kaskade.rabattBetragEuro).toBe(28);
    expect(kaskade.endsummeEuro).toBe(72);

    // Ersetzen mit 0 % unterdrückt Standardrabatt vollständig
    const ers0 = rabatteAufPostenAnwenden([{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }], [
      { id: "k-std", art: "prozentnachlass", status: "aktiv", prozent: 15, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
      { id: "k-ers", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
    ], "2027-03", { preisversion: PREISVERSION_BE02 });
    expect(ers0.rabattBetragEuro).toBe(0);
    expect(ers0.endsummeEuro).toBe(100);

    // Widersprüchliche Freimonate-Varianten -> fail-closed
    const konflikt = rabatteAufPostenAnwenden([{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }], [
      { id: "f1", art: "freimonate", status: "aktiv", startMonat: "2027-03", anzahlMonate: 1, freimonateVariante: "preisreduzierung", gueltigAb: "2027-03-01", gueltigBis: "2027-03-31" },
      { id: "f2", art: "freimonate", status: "aktiv", startMonat: "2027-03", anzahlMonate: 1, freimonateVariante: "laufzeitverlaengerung", gueltigAb: "2027-03-01", gueltigBis: "2027-03-31" },
    ], "2027-03", { preisversion: PREISVERSION_BE02 });
    expect(konflikt.doppelteVerguenstigungAbgelehnt).toBe(true);
    expect(konflikt.endsummeEuro).toBe(100);

    // Rückwirkungsschutz für abgeschlossene Monate
    const gesperrt = rabatteAufPostenAnwenden(posten, [
      { id: "k-std", art: "prozentnachlass", status: "aktiv", prozent: 50, anwendungsbereich: "gesamt", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" },
    ], "2027-01", { abgeschlosseneMonate: abgeschlosseneMonateFuerMandant([{ mandantId: "m-p09", monat: "2027-01" }], "m-p09") });
    expect(gesperrt.rueckwirkendGesperrt).toBe(true);
    expect(gesperrt.rabattBetragEuro).toBe(0);
    expect(istNullEuroRechnung({ art: "rechnung", netto: 0, brutto: 0 })).toBe(true);

    // Atomares KI-Guthaben: niemals negativ
    const store = speicherAttrappe();
    const kiK = konditionValidieren({ ...base, art: "kiGuthaben", kontingent: 100, gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }).kondition;
    await store.setJSON("rabatte:zustand", { version: 1, konditionen: [kiK], benachrichtigungen: [], audit: [] });
    expect(await kiGuthabenVerbrauchen(store, { mandantId: "m-p09", einheiten: 70, jetztIso: "2027-02-01T10:00:00.000Z" }))
      .toMatchObject({ ok: true, verbleibend: 30 });
    expect(await kiGuthabenVerbrauchen(store, { mandantId: "m-p09", einheiten: 31, jetztIso: "2027-02-01T10:00:00.000Z" }))
      .toMatchObject({ ok: false, status: 409, verbleibend: 30 });

    // Ablaufbenachrichtigungen sind über dedupKey idempotent
    const kAbl = { ...base, id: "rk-abl", art: "prozentnachlass", status: "aktiv", gueltigBis: "2027-03-15" };
    const erste = ablaufBenachrichtigungenBerechnen([kAbl], [], "2027-03-01T08:00:00.000Z");
    expect(erste).toHaveLength(1);
    expect(erste[0].stufe).toBe(14);
    expect(ablaufBenachrichtigungenBerechnen([kAbl], erste, "2027-03-01T09:00:00.000Z")).toHaveLength(0);
  });
});

describe("P09 ID 63: 60-Tage-Pilot (M3/M4, D-07), Rechnungs-Guard & Zahlungsverzug (B-16)", () => {
  it("grenzt Pilot (60 Tage) und Regulärtest (30 Tage) sauber ab, verhindert Auto-Umwandlung und blockiert Umgehungs-Positionstexte", () => {
    expect(PILOT_FREITAGE).toBe(60);
    expect(TESTTAGE).toBe(30);
    expect(testphaseRegel({ istPilot: true, modus: "regulaer" }).tage).toBe(60);
    expect(testphaseRegel({ istPilot: false, modus: "pilot" }).tage).toBe(30);
    expect(testphaseTagAusDatum("2028-01-01", "2028-02-29")).toBe(60); // Schaltjahr
    expect(testphaseTagAusDatum("2028-01-01", "2028-03-01")).toBe(61);
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-02-30", stichtag: "2027-03-01" }).aktiv).toBe(false);

    // Pilot Tag 60 aktiv, Tag 61 ohne Umwandlung weiter 0 € für Pilot-Posten (nur separate Posten bleiben berechenbar)
    const eingabePilot = {
      tarif: "pro",
      planer: 3,
      betriebsleiter: 2,
      standortPersonen: [20, 20],
      pakete: ["pflege"],
      intelligence: "intelligence",
      einmalig: [{ art: "einrichtung", text: "Einrichtungspauschale", betrag: 199 }],
      testphase: { istPilot: true, startDatum: "2027-01-01" },
    };
    const tag60 = preisRechnen(PREISVERSION_BE02, { ...eingabePilot, stichtag: "2027-03-01" });
    expect(tag60.testphase).toMatchObject({ modus: "pilot", tagNr: 60, aktiv: true, abgelaufen: false, automatischeUmwandlung: false });
    expect(tag60.gesamt).toBe(199);

    const tag61 = preisRechnen(PREISVERSION_BE02, { ...eingabePilot, stichtag: "2027-03-02" });
    expect(tag61.testphase).toMatchObject({ modus: "pilot", tagNr: 61, aktiv: false, abgelaufen: true, status: "klaerung_erforderlich" });
    expect(tag61.gesamt).toBe(199);
    const nachBruecke = postenAusPreisRechnung(tag61);
    expect(nachBruecke.every((p) => p.art === "einrichtung")).toBe(true);

    const tag61Umgewandelt = preisRechnen(PREISVERSION_BE02, {
      ...eingabePilot,
      stichtag: "2027-03-02",
      testphase: { istPilot: true, startDatum: "2027-01-01", ausdruecklicheUmwandlung: true },
    });
    expect(tag61Umgewandelt.testphase.status).toBe("umgewandelt");
    expect(tag61Umgewandelt.gesamt).toBeGreaterThan(199);

    // Rechnungsausgang D-07-Textmuster-Guard (inkl. gehärteter Aliase)
    const mPilot = {
      id: "m-pilot",
      status: "aktiv",
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilot M3" } },
    };
    expect(pilotImZeitraum(mPilot, "2027-02-01")).toBe(true);
    const mRegTest = { id: "m-test", status: "test", preisversion: PREISVERSION_BE02 };
    const ctx = { mandanten: [mPilot, mRegTest], heute: "2027-02-01", jetzt: "2027-02-01T08:00:00.000Z" };

    for (const verboten of [
      "Grundtarif – Pro",
      "Grundtarif: Basis",
      "Grundtarif Monat",
      "Basis-Tarif",
      "Basis–Tarif",
      "CENTRIC Intelligence Pro",
      "Intelligence – Pro",
      "Intelligence Paket",
      "Intelligence Monat",
      "Intelligence intel_enterprise",
      "Zusatz-Planer",
      "Zusatzplaner",
      "Zusatz-Standort",
      "Zusatz-Betriebsleiter",
      "Zusätzliche Betriebsleitung",
      "Zusatz–Betriebsleitungen",
      "2x Zusatz-Planer",
      "2× Zusätzliche Betriebsleitung",
      "2 Zusatz-Planer",
      "Zusaetzliche Planer",
      "Standorte über dem Kontingent",
    ]) {
      const rg = basisRechnung({
        mandantId: "m-pilot",
        positionen: [{ text: verboten, menge: "1", einzel: "29,00 €", betrag: "29,00 €" }],
        netto: 29, steuer: 5.51, brutto: 34.51,
      });
      expect(rechnungenPruefen([rg], [], ctx).fehler?.code, verboten).toBe(RECHNUNG_CODE.PAKET);
    }

    // Erlaubte separate Positionen, Einrichtung und Schulung dürfen im Pilot weiterhin fakturiert werden
    for (const erlaubt of [
      "Zusatzcredits (500 Credits)",
      "KI-Nachbuchung 500 Einheiten",
      "Einrichtungspauschale",
      "Grundtarif Basis Einrichtung",
      "Basis-Tarif Einrichtung",
      "Tarif Basis Einrichtung",
      "Intelligence-Einrichtung",
      "Zusatzplaner-Schulung",
    ]) {
      const rg = basisRechnung({
        mandantId: "m-pilot",
        positionen: [{ text: erlaubt, menge: "1", einzel: "29,00 €", betrag: "29,00 €" }],
        netto: 29, steuer: 5.51, brutto: 34.51,
      });
      expect("fehler" in rechnungenPruefen([rg], [], ctx), erlaubt).toBe(false);
    }

    // Regulärer Test: Basis-Tarif gesperrt
    const rgTestGrund = basisRechnung({
      mandantId: "m-test",
      positionen: [{ text: "Basis-Tarif (Monat)", menge: "1", einzel: "69,00 €", betrag: "69,00 €" }],
      netto: 69, steuer: 13.11, brutto: 82.11,
    });
    expect(rechnungenPruefen([rgTestGrund], [], ctx).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Zahlungsverzug B-16: Stufen 0/3/7/14, Kulanzverlängerung, Testrechnungen sperren nie, > 2 Einzelfall
    expect(verzugTermine("2027-02-01", "2027-02-14")).toMatchObject({ aktuelleStufe: 7, leseUndExportNur: false });
    expect(verzugTermine("2027-02-01", "2027-02-15")).toMatchObject({ aktuelleStufe: 14, leseUndExportNur: true });
    const verzug = mandantVerzugAuswerten([
      { id: "r1", rechnungsNummer: "RE-1", mandantId: "m-p09", status: "offen", faelligAm: "2027-01-01", brutto: 100 },
      { id: "r2", rechnungsNummer: "RE-2", mandantId: "m-p09", status: "ueberfaellig", faelligAm: "2027-01-05", brutto: 100 },
      { id: "r3", rechnungsNummer: "RE-3", mandantId: "m-p09", status: "offen", faelligAm: "2027-01-10", brutto: 100 },
      { id: "r4", rechnungsNummer: "TR-1", mandantId: "m-p09", status: "offen", faelligAm: "2026-01-01", istTestrechnung: true, brutto: 100 },
    ], "m-p09", "2027-02-01");
    expect(verzug).toMatchObject({
      offeneUeberfaellige: 3,
      leseUndExportNur: true,
      betreiberEinzelfallEntscheidung: true,
    });
    expect(zahlungsTermine([
      { nummer: "RE-1", mandantId: "m-p09", brutto: 119, faellig: "2027-01-15" },
      { nummer: "ST-1", art: "storno", bezug: "RE-1", mandantId: "m-p09", brutto: -119, faellig: "2027-01-20" },
    ], "m-p09", "2027-02-15")).toBeNull();
  });
});

describe("P09 IDs 67 & 05.02: Tarifwechsel, Upgrade-Differenz, Selbstbuchung & Kündigungsablauf", () => {
  it("berechnet taggenaue Jahres-Upgrade-Differenz ohne Doppelberechnung und schützt Wechsel/Kündigung", () => {
    // Jahres-Upgrade mit Vorauszahlung & Anti-Doppelberechnung
    const upg = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 69,
      neuMonatsNetto: 199,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      rabattProzent: 10,
    });
    expect(upg.differenzCent).toBe(70777); // (round(19900*12*0.9*184/365)=108343) - (round(6900*12*0.9*184/365)=37566)
    expect(upg.differenzEuro).toBe(707.77);
    const upgDoppelt = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 69,
      neuMonatsNetto: 199,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      rabattProzent: 10,
      bereitsAbgerechnetCent: upg.differenzCent,
    });
    expect(upgDoppelt.differenzCent).toBe(0);
    expect(() => jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 199,
      neuMonatsNetto: 69,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
    })).toThrow();

    // Tarifwechsel nur ab Folgemonat, keine Rückwirkung, Historie bleibt erhalten
    const m = {
      id: "m-p09",
      status: "aktiv",
      preisversion: PREISVERSION_BE02,
      tarif: "basis",
      standorte: [{ id: "s1" }],
      einheiten: [{ id: "e1", standortId: "s1" }],
      personen: [{ id: "p1", rolle: "mitarbeiter", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }] }],
      pakete: [],
      preisgestaltung: {},
    };
    const tw = tarifWechseln(m, { zu: "pro", zustimmung: "Kundenfreigabe Aktenzeichen P09" }, { heute: "2027-01-15", von: "Betreiber" });
    expect(tw.ok).toBe(true);
    const mWechsel = { ...m, ...tw.felder };
    expect(tarifImMonat(mWechsel, "2027-01")).toBe("basis");
    expect(tarifImMonat(mWechsel, "2027-02")).toBe("pro");
    expect(tarifWechseln(mWechsel, { zu: "enterprise", zustimmung: "Zweite Buchung" }, { heute: "2027-01-20", von: "Betreiber" }))
      .toMatchObject({ ok: false, status: 409 });

    // Selbstbuchung: reguläre Paketbuchung & -kündigung, Sonderfall-Sperre bei Jahresvorauszahlung und Pilot
    const buchungsKontext = { heute: "2027-01-15", von: "Leitung P09", tarifwechsel: false };
    const angebot = buchungsAngebot(m, buchungsKontext);
    expect(angebot.optionen.map((o) => `${o.bereich}:${o.zu ?? ""}:${o.aktion ?? ""}`).sort()).toEqual([
      "intelligence:intelligence:",
      "intelligence:max:",
      "intelligence:plus:",
      "paket:ambulante_pflege:buchen",
      "paket:industrie:buchen",
      "paket:klinik:buchen",
      "paket:komplexe_wechselschicht:buchen",
      "paket:logistik:buchen",
      "paket:pflege:buchen",
      "paket:sicherheit:buchen",
      "paket:werk_objektschutz:buchen",
    ]);

    const bPaket = buchungRechnen(m, { bereich: "paket", zu: "pflege", aktion: "buchen" }, buchungsKontext);
    expect(bPaket.ok).toBe(true);
    const mMitPaket = { ...m, ...bPaket.felder };
    const kPaket = buchungRechnen(mMitPaket, { bereich: "paket", zu: "pflege", aktion: "abbestellen" }, buchungsKontext);
    expect(kPaket.ok).toBe(true);
    expect(paketKuendigungenFehler({ ...mMitPaket, ...kPaket.felder }, mMitPaket, "2027-01-15")).toBeNull();
    expect(paketKuendigungenFehler({
      ...mMitPaket,
      preisgestaltung: { paketKuendigungen: { pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-01" } } },
    }, mMitPaket, "2027-01-15")).not.toBeNull();
    const pgBereinigt = paketKuendigungenNachServerregel(kPaket.felder.preisgestaltung, {}, mMitPaket.pakete, "2027-01-15");
    expect(pgBereinigt.paketKuendigungen.pflege.datum).toBe("2027-01-15");

    // Jahresvorauszahlung sperrt Herabstufung/Abbestellen über Selbstbuchung
    const mJahr = { ...mMitPaket, preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } } };
    expect(buchungRechnen(mJahr, { bereich: "paket", zu: "pflege", aktion: "abbestellen" }, buchungsKontext))
      .toMatchObject({ ok: false, code: "BETREIBERFREIGABE", sonderfall: true, status: 409 });

    // Aktiver Pilot sperrt Selbstbuchung als Sonderfall
    const mPilot = { ...m, preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilot M4" } } };
    expect(buchungRechnen(mPilot, { bereich: "paket", zu: "pflege", aktion: "buchen" }, buchungsKontext))
      .toMatchObject({ ok: false, code: "BETREIBERFREIGABE", sonderfall: true, status: 409 });

    // Digitale Vertragskündigung, Rücknahme, Stichtags-Sperre und erneute Kündigung nach Betreiber-Rücknahme (nachRuecknahmeNr)
    const v0 = vertragAnlegen({ raum: "r-p09", mandantId: "m-p09", heute: "2026-10-01", durch: "betreiber-p09" }).vertrag;
    const vAktiv = statusWechseln(v0, { nach: "aktiv", am: "2026-10-01", heute: "2026-10-01", durch: "betreiber-p09", vertragsbeginn: "2026-10-01" }).vertrag;
    const k1 = kuendigen([], { person: "l-p09", am: "2026-11-10T09:00:00.000Z", heute: "2026-11-10", vertrag: vAktiv, jahresAb: null, vertretungsberechtigt: true });
    expect(k1.ok).toBe(true);
    expect(k1.kette[0].wirksamZum).toBe("2026-11-30");
    expect(offeneKuendigung(k1.kette, vAktiv, "2026-11-15")).not.toBeNull();

    // Rücknahme am Stichtag (2026-11-30) -> STICHTAG_ERREICHT
    expect(kuendigungZuruecknehmen(k1.kette, {
      person: "l-p09", am: "2026-11-30T08:00:00.000Z", heute: "2026-11-30", vertrag: vAktiv, vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "STICHTAG_ERREICHT", status: 409 });

    // Rücknahme vor Stichtag funktioniert
    const kr1 = kuendigungZuruecknehmen(k1.kette, {
      person: "l-p09", am: "2026-11-12T08:00:00.000Z", heute: "2026-11-12", vertrag: vAktiv, vertretungsberechtigt: true,
    });
    expect(kr1.ok).toBe(true);
    expect(offeneKuendigung(kr1.kette, vAktiv, "2026-11-12")).toBeNull();

    // Betreiber nimmt Kündigung taggleich zurück (gekuendigt -> aktiv), Leitung kündigt danach erneut
    const vGek = statusWechseln(vAktiv, { nach: "gekuendigt", am: "2026-11-15", heute: "2026-11-15", durch: "betreiber-p09", vertragsendeAm: "2026-11-30", vermerk: "Kundenkuendigung eingetragen" }).vertrag;
    const vWieder = statusWechseln(vGek, { nach: "aktiv", am: "2026-11-15", heute: "2026-11-15", durch: "betreiber-p09", vermerk: "Kundenkuendigung taggleich zurueckgenommen" }).vertrag;
    const k2 = kuendigen(kr1.kette, { person: "l-p09", am: "2026-11-15T12:00:00.000Z", heute: "2026-11-15", vertrag: vWieder, jahresAb: null, vertretungsberechtigt: true });
    expect(k2.ok).toBe(true);
    expect(k2.kette[k2.kette.length - 1].nachRuecknahmeNr).toBe(vWieder.historie[vWieder.historie.length - 1].nr);
    expect(offeneKuendigung(k2.kette, vWieder, "2026-11-15")).not.toBeNull();
    expect(kettePruefen(k2.kette)).toBe(true);
  });
});
