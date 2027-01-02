/* ==========================================================================
   KUNDEN-KOMPONENTE: AUFBEWAHRUNGSFRISTEN & LÖSCHSPERREN (§ 10, S-9)

   Ermöglicht der Mandanten-Leitung (org.edit) die nachvollziehbare Pflege der
   Aufbewahrungsfristen innerhalb gesetzlicher Grenzen, eine rein lesende
   Auswirkungsvorschau vor jeder Änderung, das Zurücksetzen auf Standardwerte
   sowie das Anlegen und Aufheben von Löschsperren — geschützt durch frischen
   2FA-Code, Rechtsgrundlage und ausdrückliche Bestätigung.

   Invarianten:
   - 0 Inline-Styles (keine style-Attribute)
   - 0 Hex-/RGB-Farbliterale, 0 Form-Literale
   - Verständliche deutsche Beschriftungen (keine nackten internen Codes)
   - Tastatur-, Dialog-, Mobil- und Tablet-tauglich (44-px-Trefferflächen)
   ========================================================================== */
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import * as SP from "../speicher.js";
import { Btn, Card, CardHead, Leer, Pill } from "../ui/bausteine.jsx";
import { darf, nurPruefzugang } from "../lib/berechtigung.js";
import "../crystal15/betreiber-governance.css";
import "../crystal15/einsatz-auswertung-aktivierung.css";

const GRUPPE_LABEL = Object.freeze({
  kern: "Kerndaten",
  kommunikation: "Kommunikation und Meldungen",
  branchen_lohn: "Branchen, Qualifikation und Lohn",
  betrieb: "Betriebs- und Planungsdaten",
  personal: "Personal- und Stammdaten",
  gesundheit: "Gesundheits- und Schutzangaben",
  lohn: "Lohn- und Abrechnungsunterlagen",
  protokoll: "Protokolle und Nachweise",
  sicherung: "Sicherungen",
  system: "Technische Betriebsdaten",
});

const AKTION_LABEL = Object.freeze({
  fristen_setzen: "Fristen geändert",
  standard_zuruecksetzen: "Auf Standardwerte zurückgesetzt",
  sperre_anlegen: "Löschsperre angelegt",
  sperre_aufheben: "Löschsperre aufgehoben",
});

const UMFANG_OPTIONEN = Object.freeze([
  { wert: "klasse", label: "Ausgewählte Datenklassen" },
  { wert: "mandant", label: "Gesamter Betrieb" },
  { wert: "person", label: "Einzelperson" },
  { wert: "vorgang", label: "Einzelvorgang / Prüfung" },
]);

const ROLLE_OPTIONEN = Object.freeze([
  { wert: "leitung", label: "Betriebsleitung" },
  { wert: "datenschutz", label: "Datenschutzbeauftragte Stelle" },
  { wert: "recht", label: "Rechtsabteilung / Kanzlei" },
  { wert: "buchhaltung", label: "Lohn- und Finanzbuchhaltung" },
]);

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);

const sichereZahl = (wert) => {
  if (typeof wert === "number" && Number.isFinite(wert) && wert >= 0) return Math.floor(wert);
  return 0;
};

const formatiereDatum = (wert) => {
  if (typeof wert !== "string" || !wert.trim()) return "—";
  const kurz = wert.trim().slice(0, 10);
  const teile = /^(\d{4})-(\d{2})-(\d{2})$/.exec(kurz);
  if (!teile) return wert.trim().slice(0, 19).replace("T", " ");
  return `${teile[3]}.${teile[2]}.${teile[1]}`;
};

// Die *Monate-Felder sind historische API-Namen. Zahlen nie umrechnen.
const wertVon = (k) => (k && k.wert !== undefined ? k.wert : k?.wertMonate);
const standardVon = (k) => (k && k.standard !== undefined ? k.standard : k?.standardMonate);
const minVon = (k) => (k && k.min !== undefined ? k.min : k?.minMonate);
const maxVon = (k) => (k && k.max !== undefined ? k.max : k?.maxMonate);
const einheitText = (k, wert) => k && k.einheit === "tage"
  ? (wert === 1 ? "Tag" : "Tage")
  : (wert === 1 ? "Monat" : "Monate");
const formatiereFrist = (k, wert) => {
  if (Number.isFinite(wert)) return `${wert} ${einheitText(k, wert)}`;
  if (k && k.einheit === "flag") return "Feste Bindung";
  if (k && (k.editierbar === true || k.schluessel === "lohnunterlagenMonate" || k.klasse === "lohnunterlagenMonate")) {
    return "Nicht festgelegt";
  }
  return "Nicht frei wählbar";
};

const formatiereGruppe = (gruppe) => {
  if (typeof gruppe !== "string" || !gruppe.trim()) return "Sonstige Daten";
  const g = gruppe.trim().toLowerCase();
  return Object.hasOwn(GRUPPE_LABEL, g) ? GRUPPE_LABEL[g] : gruppe.trim();
};

const formatiereAktion = (aktion) => {
  if (typeof aktion === "string" && Object.hasOwn(AKTION_LABEL, aktion)) return AKTION_LABEL[aktion];
  return "Fristen aktualisiert";
};

function lesbareFehlermeldung(err, fallback) {
  if (err && err.status === 0) return "Keine Verbindung zum Server. Bitte Internetverbindung prüfen und erneut versuchen.";
  if (err && (err.zweifaktor === "erforderlich" || err.zweifaktor === "falsch" || err.zweifaktor === "code")) {
    return (err && err.message) || "Bitte einen aktuellen 6-stelligen Bestätigungscode aus der Authenticator-App eingeben.";
  }
  if (err && (err.zweifaktor === "neu-anmelden" || err.zweifaktor === "einrichten")) {
    return (err && err.message) || "Für diese Änderung ist ein eingerichteter zweiter Faktor und eine frische Anmeldung nötig.";
  }
  if (err && err.status === 409) {
    return (err && err.message) || "Der Stand wurde zwischenzeitlich geändert. Bitte Daten neu laden und erneut prüfen.";
  }
  if (err && err.status === 429) {
    return (err && err.message) || "Zu viele Anfragen in kurzer Zeit. Bitte einen Moment warten.";
  }
  return (err && err.message) || fallback;
}

function initialisiereEntwurf(klassen) {
  const aus = {};
  for (const k of klassen) {
    if (k && k.editierbar && k.feld) {
      const w = wertVon(k);
      aus[k.feld] = w === null || w === undefined ? "" : String(w);
    }
  }
  return aus;
}

function fristenAusEntwurf(klassen, entwurf) {
  const aus = {};
  for (const k of klassen) {
    if (!k || !k.editierbar || !k.feld) continue;
    const roh = String(entwurf[k.feld] ?? "").trim();
    const std = standardVon(k);
    const akt = wertVon(k);
    if (roh === "") {
      if ((std === null || std === undefined) && typeof akt === "number") aus[k.feld] = null;
      continue;
    }
    const zahl = Number(roh);
    const min = minVon(k);
    const max = maxVon(k);
    if (!Number.isInteger(zahl)) return { fehler: `Bitte für „${k.label}“ eine ganze Zahl eingeben (${einheitText(k)}).` };
    if (typeof min === "number" && zahl < min) {
      return { fehler: `„${k.label}“ muss mindestens ${formatiereFrist(k, min)} betragen.` };
    }
    if (typeof max === "number" && zahl > max) {
      return { fehler: `„${k.label}“ darf höchstens ${formatiereFrist(k, max)} betragen.` };
    }
    aus[k.feld] = zahl;
  }
  return { fristen: aus };
}

function klasseZuLabelMap(klassen) {
  const m = new Map();
  for (const k of klassen) {
    if (k && k.schluessel) m.set(String(k.schluessel), String(k.label || k.schluessel));
  }
  return m;
}

/**
 * Kunden-Selbstverwaltung für Aufbewahrungsfristen und Löschsperren (§ 10).
 * @param {{
 *   sitz: any,
 *   ladeDaten?: () => Promise<any>,
 *   sendeAktion?: (payload: any) => Promise<any>,
 *   vorgabeDaten?: any,
 * }} props
 */
export function FristenSelbstverwaltung({
  sitz,
  ladeDaten = SP.aufbewahrungVerwaltungLaden,
  sendeAktion = SP.aufbewahrungVerwaltungSenden,
  vorgabeDaten = undefined,
} = {}) {
  const erlaubt = Boolean(
    sitz
    && sitz.rolle !== "betreiber"
    && darf(sitz, "org.edit")
    && !sitz.demo
    && !sitz.nurSicherung
    && !sitz.intelligence
    && !sitz.platzhalter
    && !sitz.support
    && !nurPruefzugang(sitz),
  );

  const idPrefix = useId();
  const [daten, setDaten] = useState(vorgabeDaten === undefined ? null : vorgabeDaten);
  const [laeuft, setLaeuft] = useState(vorgabeDaten === undefined);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState(null);
  const [erfolg, setErfolg] = useState(null);

  /* Filterzustand */
  const [suche, setSuche] = useState("");
  const [gruppeFilter, setGruppeFilter] = useState("alle");
  const [statusFilter, setStatusFilter] = useState("alle");
  const [dauerFilter, setDauerFilter] = useState("alle");

  /* Entwurf für bearbeitbare Fristen & Speichern */
  const [entwurf, setEntwurf] = useState(() => (
    vorgabeDaten && Array.isArray(vorgabeDaten.klassen) ? initialisiereEntwurf(vorgabeDaten.klassen) : {}
  ));
  const [vorschau, setVorschau] = useState(null);
  const [vorschauToken, setVorschauToken] = useState(null);
  const [vorschauZielAktion, setVorschauZielAktion] = useState(null);
  const [rechtsgrundlage, setRechtsgrundlage] = useState("");
  const [bestaetigt, setBestaetigt] = useState(false);
  const [code, setCode] = useState("");

  const vorschauZuruecksetzen = useCallback(() => {
    setVorschau(null);
    setVorschauToken(null);
    setVorschauZielAktion(null);
    setBestaetigt(false);
  }, []);

  /* Löschsperre anlegen */
  const [sperreGrund, setSperreGrund] = useState("");
  const [sperreUmfang, setSperreUmfang] = useState("klasse");
  const [sperreKlassen, setSperreKlassen] = useState([]);
  const [sperreBezugsIds, setSperreBezugsIds] = useState("");
  const [sperreRolle, setSperreRolle] = useState("leitung");
  const [sperreGueltigBis, setSperreGueltigBis] = useState("");
  const [sperreWiedervorlage, setSperreWiedervorlage] = useState("");
  const [sperreCode, setSperreCode] = useState("");

  /* Löschsperre aufheben */
  const [aufhebenId, setAufhebenId] = useState(null);
  const [aufhebenGrund, setAufhebenGrund] = useState("");
  const [aufhebenCode, setAufhebenCode] = useState("");

  const laden = useCallback(async () => {
    if (!erlaubt) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const erg = await ladeDaten();
      const sicher = istObjekt(erg) ? erg : null;
      setDaten(sicher);
      if (sicher && Array.isArray(sicher.klassen)) {
        setEntwurf(initialisiereEntwurf(sicher.klassen));
      }
      vorschauZuruecksetzen();
    } catch (e) {
      setFehler(lesbareFehlermeldung(e, "Aufbewahrungsfristen konnten nicht geladen werden."));
    } finally {
      setLaeuft(false);
    }
  }, [erlaubt, ladeDaten, vorschauZuruecksetzen]);

  useEffect(() => {
    if (!erlaubt || vorgabeDaten !== undefined) return;
    laden();
  }, [erlaubt, vorgabeDaten]); // eslint-disable-line react-hooks/exhaustive-deps

  const klassen = useMemo(
    () => (daten && Array.isArray(daten.klassen) ? daten.klassen.filter(istObjekt) : []),
    [daten],
  );
  const labelMap = useMemo(() => klasseZuLabelMap(klassen), [klassen]);
  const gruppen = useMemo(
    () => Array.from(new Set(klassen.map((k) => String(k.gruppe || "betrieb")))),
    [klassen],
  );

  const gefilterteKlassen = useMemo(() => {
    const q = suche.trim().toLowerCase();
    return klassen.filter((k) => {
      if (gruppeFilter !== "alle" && String(k.gruppe || "betrieb") !== gruppeFilter) return false;
      const w = wertVon(k);
      const std = standardVon(k);
      const geaendert = Boolean(k.editierbar && (w ?? null) !== (std ?? null));
      if (statusFilter === "bearbeitbar" && !k.editierbar) return false;
      if (statusFilter === "fest" && k.editierbar) return false;
      if (statusFilter === "gesperrt" && !k.gesperrt) return false;
      if (statusFilter === "geaendert" && !geaendert) return false;
      if (dauerFilter === "tage" && k.einheit !== "tage") return false;
      const mon = k.einheit === "tage" ? null : w;
      if (dauerFilter === "kurz" && !(typeof mon === "number" && mon <= 6)) return false;
      if (dauerFilter === "mittel" && !(typeof mon === "number" && mon > 6 && mon <= 24)) return false;
      if (dauerFilter === "lang" && !(typeof mon === "number" && mon > 24)) return false;
      if (dauerFilter === "fest" && k.editierbar) return false;
      if (q) {
        const text = `${k.label || ""} ${k.beschreibung || ""} ${k.startEreignis || ""} ${k.rechtsgrundlage || ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [klassen, suche, gruppeFilter, statusFilter, dauerFilter]);

  const entwurfHatVerkuerzung = useMemo(() => {
    for (const k of klassen) {
      if (!k.editierbar || !k.feld) continue;
      const akt = wertVon(k);
      const std = standardVon(k);
      const roh = String(entwurf[k.feld] ?? "").trim();
      if (roh === "") {
        if ((std === null || std === undefined) && typeof akt === "number") return true;
        continue;
      }
      const zahl = Number(roh);
      if (!Number.isInteger(zahl)) continue;
      if (typeof akt === "number" && zahl < akt) return true;
    }
    return false;
  }, [klassen, entwurf]);

  if (!erlaubt) return null;

  const sperren = daten && Array.isArray(daten.loeschsperren) ? daten.loeschsperren.filter(istObjekt) : [];
  const aktiveSperren = sperren.filter((sp) => sp.status !== "aufgehoben");
  const historie = daten && Array.isArray(daten.historie) ? daten.historie.filter(istObjekt) : [];
  const nichtLoesch = daten && Array.isArray(daten.nichtLoeschgruende) ? daten.nichtLoeschgruende : [];
  const abgeschlossen = daten && istObjekt(daten.abgeschlosseneLoeschungen) ? daten.abgeschlosseneLoeschungen : null;
  const faelligeWv = daten ? sichereZahl(daten.faelligeWiedervorlagen) : 0;
  const hatFristenVorschau = Boolean(vorschauToken && vorschauZielAktion === "fristen_setzen");
  const hatStandardVorschau = Boolean(vorschauToken && vorschauZielAktion === "standard_zuruecksetzen");

  const vorschauUebernehmen = (erg, zielAktion, meldung) => {
    const v = erg && istObjekt(erg.vorschau) ? erg.vorschau : erg;
    if (!istObjekt(v) || v.ok === false) {
      vorschauZuruecksetzen();
      setFehler("Die Auswirkungen konnten nicht ermittelt werden.");
      return;
    }
    setBestaetigt(false);
    setVorschauToken(erg && typeof erg.vorschauToken === "string" ? erg.vorschauToken : null);
    setVorschauZielAktion(zielAktion);
    setVorschau({
      ...v,
      hatVerkuerzung: erg?.hatVerkuerzung === true || v.hatVerkuerzung === true,
      zusaetzlichFaellig: v.gesamtZusaetzlichFaellig ?? v.zusaetzlichFaellig,
      zurueckgehalten: v.gesamtGesperrt ?? v.zurueckgehalten,
    });
    setErfolg(meldung);
  };

  const vorschauPruefen = async () => {
    setFehler(null);
    setErfolg(null);
    const pruef = fristenAusEntwurf(klassen, entwurf);
    if (pruef.fehler) {
      setFehler(pruef.fehler);
      return;
    }
    setSpeichert(true);
    try {
      const erg = await sendeAktion({ aktion: "vorschau", zielAktion: "fristen_setzen", fristen: pruef.fristen });
      vorschauUebernehmen(
        erg,
        "fristen_setzen",
        "Auswirkungsvorschau wurde erstellt. Es wurden keine Daten geändert oder gelöscht.",
      );
    } catch (e) {
      vorschauZuruecksetzen();
      setFehler(lesbareFehlermeldung(e, "Die Auswirkungsvorschau konnte nicht berechnet werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const standardVorschauPruefen = async () => {
    setFehler(null);
    setErfolg(null);
    setSpeichert(true);
    try {
      const erg = await sendeAktion({ aktion: "vorschau", zielAktion: "standard_zuruecksetzen" });
      vorschauUebernehmen(
        erg,
        "standard_zuruecksetzen",
        "Vorschau für die Standardrücksetzung wurde erstellt. Es wurden keine Daten geändert oder gelöscht.",
      );
    } catch (e) {
      vorschauZuruecksetzen();
      setFehler(lesbareFehlermeldung(e, "Die Vorschau für die Standardrücksetzung konnte nicht berechnet werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const fristenSpeichern = async () => {
    setFehler(null);
    setErfolg(null);
    const pruef = fristenAusEntwurf(klassen, entwurf);
    if (pruef.fehler) {
      setFehler(pruef.fehler);
      return;
    }
    if (entwurfHatVerkuerzung && !hatFristenVorschau) {
      setFehler("Bei Verkürzungen oder Rücknahme einer gesetzten Frist bitte zuerst die Auswirkungsvorschau erstellen.");
      return;
    }
    if (rechtsgrundlage.trim().length < 5) {
      setFehler("Bitte eine nachvollziehbare Rechtsgrundlage (mindestens 5 Zeichen) angeben.");
      return;
    }
    if (!bestaetigt) {
      setFehler("Bitte vor dem Speichern die Bestätigung aktivieren.");
      return;
    }
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
      setFehler("Bitte den aktuellen 6-stelligen Bestätigungscode aus der Authenticator-App eingeben.");
      return;
    }
    setSpeichert(true);
    try {
      const erg = await sendeAktion({
        aktion: "fristen_setzen",
        fristen: pruef.fristen,
        rechtsgrundlage: rechtsgrundlage.trim(),
        bestaetigt: true,
        zweifaktor: code.replace(/\s/g, ""),
        ...(hatFristenVorschau ? { vorschauToken } : {}),
      });
      setDaten(erg);
      if (erg && Array.isArray(erg.klassen)) setEntwurf(initialisiereEntwurf(erg.klassen));
      vorschauZuruecksetzen();
      setCode("");
      setErfolg("Die neuen Aufbewahrungsfristen wurden gespeichert und im Verlauf festgehalten. Eine automatische Massenlöschung wurde nicht ausgelöst.");
    } catch (e) {
      if (e && (e.status === 409 || e.code === "VORSCHAU_ERFORDERLICH" || e.code === "VORSCHAU_VERALTET")) {
        vorschauZuruecksetzen();
      }
      setFehler(lesbareFehlermeldung(e, "Die Fristen konnten nicht gespeichert werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const aufStandardZuruecksetzen = async () => {
    setFehler(null);
    setErfolg(null);
    if (!hatStandardVorschau) {
      setFehler("Bitte vor dem Zurücksetzen auf Standardwerte zuerst die Vorschau für die Standardrücksetzung prüfen.");
      return;
    }
    if (rechtsgrundlage.trim().length < 5) {
      setFehler("Bitte eine Rechtsgrundlage oder Begründung für das Zurücksetzen (mindestens 5 Zeichen) angeben.");
      return;
    }
    if (!bestaetigt) {
      setFehler("Bitte vor dem Zurücksetzen die Bestätigung aktivieren.");
      return;
    }
    if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
      setFehler("Bitte den aktuellen 6-stelligen Bestätigungscode aus der Authenticator-App eingeben.");
      return;
    }
    setSpeichert(true);
    try {
      const erg = await sendeAktion({
        aktion: "standard_zuruecksetzen",
        rechtsgrundlage: rechtsgrundlage.trim(),
        bestaetigt: true,
        zweifaktor: code.replace(/\s/g, ""),
        vorschauToken,
      });
      setDaten(erg);
      if (erg && Array.isArray(erg.klassen)) setEntwurf(initialisiereEntwurf(erg.klassen));
      vorschauZuruecksetzen();
      setCode("");
      setErfolg("Die bearbeitbaren Fristen wurden auf die Standardwerte zurückgesetzt. Es wurden keine Daten automatisch gelöscht.");
    } catch (e) {
      if (e && (e.status === 409 || e.code === "VORSCHAU_ERFORDERLICH" || e.code === "VORSCHAU_VERALTET")) {
        vorschauZuruecksetzen();
      }
      setFehler(lesbareFehlermeldung(e, "Das Zurücksetzen auf Standardwerte ist fehlgeschlagen."));
    } finally {
      setSpeichert(false);
    }
  };

  const klasseUmschalten = (schluessel) => {
    setSperreKlassen((alt) => (
      alt.includes(schluessel) ? alt.filter((x) => x !== schluessel) : [...alt, schluessel]
    ));
  };

  const sperreAnlegenAbsenden = async () => {
    setFehler(null);
    setErfolg(null);
    if (sperreGrund.trim().length < 5) {
      setFehler("Bitte einen Sperrgrund (mindestens 5 Zeichen) eingeben.");
      return;
    }
    const brauchtBezugsIds = sperreUmfang === "person" || sperreUmfang === "vorgang";
    const bezugsIds = sperreBezugsIds.split(",").map((x) => x.trim()).filter(Boolean);
    if (sperreUmfang === "klasse" && sperreKlassen.length === 0) {
      setFehler("Bitte mindestens eine betroffene Datenklasse auswählen.");
      return;
    }
    if (brauchtBezugsIds && bezugsIds.length === 0) {
      setFehler("Bitte mindestens eine betroffene Vorgangs- oder Personenkennung angeben.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sperreWiedervorlage)) {
      setFehler("Bitte ein gültiges Wiedervorlagedatum auswählen.");
      return;
    }
    if (!/^\d{6}$/.test(sperreCode.replace(/\s/g, ""))) {
      setFehler("Bitte den aktuellen 6-stelligen Bestätigungscode aus der Authenticator-App eingeben.");
      return;
    }
    setSpeichert(true);
    try {
      const erg = await sendeAktion({
        aktion: "sperre_anlegen",
        grund: sperreGrund.trim(),
        umfang: sperreUmfang,
        klassen: sperreUmfang !== "klasse" && sperreKlassen.length === 0 ? [] : sperreKlassen,
        ...(bezugsIds.length > 0 ? { bezugsIds } : {}),
        verantwortlicheRolle: sperreRolle,
        ...(sperreGueltigBis ? { gueltigBis: sperreGueltigBis } : {}),
        wiedervorlageAm: sperreWiedervorlage,
        zweifaktor: sperreCode.replace(/\s/g, ""),
      });
      setDaten(erg);
      vorschauZuruecksetzen();
      setSperreGrund("");
      setSperreKlassen([]);
      setSperreBezugsIds("");
      setSperreGueltigBis("");
      setSperreWiedervorlage("");
      setSperreCode("");
      setErfolg("Die Löschsperre wurde angelegt. Gesperrte Daten werden nicht gelöscht.");
    } catch (e) {
      setFehler(lesbareFehlermeldung(e, "Die Löschsperre konnte nicht angelegt werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const sperreAufhebenAbsenden = async (sperreId) => {
    setFehler(null);
    setErfolg(null);
    if (aufhebenGrund.trim().length < 5) {
      setFehler("Bitte einen Grund für die Aufhebung (mindestens 5 Zeichen) angeben.");
      return;
    }
    if (!/^\d{6}$/.test(aufhebenCode.replace(/\s/g, ""))) {
      setFehler("Bitte den aktuellen 6-stelligen Bestätigungscode aus der Authenticator-App eingeben.");
      return;
    }
    setSpeichert(true);
    try {
      const erg = await sendeAktion({
        aktion: "sperre_aufheben",
        sperreId,
        aufhebungsgrund: aufhebenGrund.trim(),
        zweifaktor: aufhebenCode.replace(/\s/g, ""),
      });
      setDaten(erg);
      vorschauZuruecksetzen();
      setAufhebenId(null);
      setAufhebenGrund("");
      setAufhebenCode("");
      setErfolg("Die Löschsperre wurde aufgehoben und im Verlauf vermerkt.");
    } catch (e) {
      setFehler(lesbareFehlermeldung(e, "Die Löschsperre konnte nicht aufgehoben werden."));
    } finally {
      setSpeichert(false);
    }
  };

  const tasteImAufheben = (ev) => {
    if (ev.key === "Escape") {
      ev.stopPropagation();
      setAufhebenId(null);
      setAufhebenGrund("");
      setAufhebenCode("");
    }
  };

  const vorschauVerkuerzung = Boolean(
    vorschau
    && (vorschau.verkuerzung === true
      || vorschau.hatVerkuerzung === true
      || (Array.isArray(vorschau.verkuerzungen) && vorschau.verkuerzungen.length > 0)),
  );
  const vorschauAenderungen = vorschau && istObjekt(vorschau.klassen)
    ? Object.values(vorschau.klassen)
      .filter((a) => istObjekt(a) && a.vorherFrist !== a.nachherFrist)
      .map((a) => ({ ...a, label: a.titel, vorher: a.vorherFrist, nachher: a.nachherFrist }))
    : (vorschau && Array.isArray(vorschau.aenderungen) ? vorschau.aenderungen : []);

  return (
    <Card data-fristen-selbstverwaltung="" aria-busy={laeuft || speichert ? "true" : undefined}>
      <CardHead
        right={
          <div className="c15-bgov-aktionen">
            <Pill size="sm" tone={faelligeWv > 0 ? "warn" : "ok"}>
              {faelligeWv > 0 ? `${faelligeWv} Wiedervorlage fällig` : `${aktiveSperren.length} Löschsperren aktiv`}
            </Pill>
            <Pill size="sm">2FA für Änderungen</Pill>
            <Btn size="sm" disabled={laeuft || speichert} onClick={laden}>
              {laeuft ? "Lädt …" : "Neu laden"}
            </Btn>
          </div>
        }
      >
        Aufbewahrungsfristen und Löschsperren verwalten
      </CardHead>

      <div role="note" className="c15-bgov-hinweis">
        Hier sehen Sie alle gespeicherten Datenarten Ihres Betriebs mit aktiver Frist, Start-Ereignis, gesetzlichen
        Grenzen und laufenden Löschsperren. Friständerungen lösen keine automatische Massenlöschung aus und werden nur
        mit Rechtsgrundlage, ausdrücklicher Bestätigung und frischem Bestätigungscode gespeichert.
      </div>

      {fehler && <div role="alert" className="c15-bgov-fehler">{fehler}</div>}
      {erfolg && <div role="status" aria-live="polite" className="c15-bgov-ok">{erfolg}</div>}

      {!daten && !fehler && laeuft ? (
        <Leer titel="Aufbewahrungsfristen werden geladen." />
      ) : (
        <>
          {/* Filterleiste */}
          <div className="c15-bgov-abschnitt-kopf">Gespeicherte Datenarten filtern</div>
          <div className="c15-bgov-zeile">
            <label className="c15-bgov-feld" htmlFor={`${idPrefix}-suche`}>
              <span>Suche</span>
              <input
                id={`${idPrefix}-suche`}
                type="search"
                className="inp"
                value={suche}
                onChange={(ev) => setSuche(ev.target.value)}
                placeholder="Datenart, Anlass oder Gesetz …"
              />
            </label>
            <label className="c15-bgov-feld" htmlFor={`${idPrefix}-gruppe`}>
              <span>Bereich</span>
              <select
                id={`${idPrefix}-gruppe`}
                className="sel"
                value={gruppeFilter}
                onChange={(ev) => setGruppeFilter(ev.target.value)}
              >
                <option value="alle">Alle Bereiche ({klassen.length})</option>
                {gruppen.map((g) => (
                  <option key={g} value={g}>{formatiereGruppe(g)}</option>
                ))}
              </select>
            </label>
            <label className="c15-bgov-feld" htmlFor={`${idPrefix}-status`}>
              <span>Status</span>
              <select
                id={`${idPrefix}-status`}
                className="sel"
                value={statusFilter}
                onChange={(ev) => setStatusFilter(ev.target.value)}
              >
                <option value="alle">Alle Status</option>
                <option value="bearbeitbar">Bearbeitbar</option>
                <option value="fest">Fest vorgegeben</option>
                <option value="gesperrt">Durch Sperre geschützt</option>
                <option value="geaendert">Vom Standard abweichend</option>
              </select>
            </label>
            <label className="c15-bgov-feld" htmlFor={`${idPrefix}-dauer`}>
              <span>Fristdauer</span>
              <select
                id={`${idPrefix}-dauer`}
                className="sel"
                value={dauerFilter}
                onChange={(ev) => setDauerFilter(ev.target.value)}
              >
                <option value="alle">Alle Fristen</option>
                <option value="tage">Fristen in Tagen</option>
                <option value="kurz">Kurz (bis 6 Monate)</option>
                <option value="mittel">Mittel (7 bis 24 Monate)</option>
                <option value="lang">Lang (über 24 Monate)</option>
                <option value="fest">Feste Regel</option>
              </select>
            </label>
          </div>

          {/* Katalog der Datenklassen */}
          <div className="c15-bgov-abschnitt-kopf">
            {`Datenarten und Aufbewahrungsfristen (${gefilterteKlassen.length} von ${klassen.length})`}
          </div>
          {gefilterteKlassen.length === 0 ? (
            <div className="c15-bgov-hinweis">Keine Datenarten entsprechen dem gewählten Filter.</div>
          ) : (
            <div className="c15-bgov-schalter-liste" data-fristen-liste="">
              {gefilterteKlassen.map((k) => {
                const feldId = `${idPrefix}-frist-${k.schluessel}`;
                const grenzenHinweisId = `${feldId}-grenzen`;
                const aktivWert = wertVon(k);
                const stdWert = standardVon(k);
                const minWert = minVon(k);
                const maxWert = maxVon(k);
                const fallbackMax = k.einheit === "tage" ? 365 : 240;
                const hatGrenzen = minWert !== null || maxWert !== null;
                return (
                  <div key={k.schluessel} className="c15-bgov-schalter" data-frist-klasse={k.schluessel}>
                    <div className="c15-bgov-schalter-kopf">
                      <div className="c15-bgov-schalter-titel">
                        <strong>{k.label}</strong>
                        <span>{k.beschreibung || formatiereGruppe(k.gruppe)}</span>
                      </div>
                      <div className="c15-bgov-aktionen">
                        <Pill size="sm">{formatiereGruppe(k.gruppe)}</Pill>
                        <Pill size="sm" tone={k.gesperrt ? "warn" : (k.editierbar ? "ok" : undefined)}>
                          {k.gesperrt ? `Gesperrt (${k.aktiveSperrenAnzahl})` : (k.editierbar ? "Bearbeitbar" : "Feste Regel")}
                        </Pill>
                      </div>
                    </div>
                    <div className="c15-bgov-meta">
                      <span>{`Aktive Frist: ${formatiereFrist(k, aktivWert)}`}</span>
                      {stdWert !== null && stdWert !== undefined && <span>{`Standard: ${formatiereFrist(k, stdWert)}`}</span>}
                      {k.startEreignis && <span>{`Fristbeginn: ${k.startEreignis}`}</span>}
                      {k.naechsteBereinigung && <span>{`Nächste Bereinigung: ${formatiereDatum(k.naechsteBereinigung)}`}</span>}
                      {k.rechtsgrundlage && <span>{`Grundlage: ${k.rechtsgrundlage}`}</span>}
                    </div>
                    {k.editierbar && k.feld && (
                      <div className="c15-bgov-form-reihe">
                        <label className="c15-bgov-feld" htmlFor={feldId}>
                          <span>{`Neue Frist in ${k.einheit === "tage" ? "Tagen" : "Monaten"} (${k.label})`}</span>
                          <input
                            id={feldId}
                            type="number"
                            className="inp"
                            min={minWert ?? 1}
                            max={maxWert ?? fallbackMax}
                            step={1}
                            value={entwurf[k.feld] ?? ""}
                            aria-describedby={hatGrenzen ? grenzenHinweisId : undefined}
                            disabled={speichert || laeuft}
                            onChange={(ev) => {
                              const wert = ev.target.value;
                              setEntwurf((alt) => ({ ...alt, [k.feld]: wert }));
                              vorschauZuruecksetzen();
                            }}
                          />
                        </label>
                        {hatGrenzen && (
                          <span id={grenzenHinweisId} className="c15-bgov-code">
                            {`Zulässiger Rahmen: ${minWert ?? 1} bis ${formatiereFrist(k, maxWert ?? fallbackMax)}`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Vorschau & bestätigtes Speichern */}
          <div className="c15-bgov-abschnitt-kopf">Änderungen prüfen und freigeben</div>
          <div className="c15-bgov-schalter">
            <div className="c15-bgov-form">
              <div className="c15-ea-aktionen">
                <Btn size="sm" disabled={speichert || laeuft} onClick={vorschauPruefen}>
                  {speichert ? "Prüft …" : "Auswirkung prüfen (Vorschau, ohne 2FA)"}
                </Btn>
                <Btn size="sm" disabled={speichert || laeuft} onClick={standardVorschauPruefen}>
                  {speichert ? "Prüft …" : "Standardrücksetzung prüfen (Vorschau, ohne 2FA)"}
                </Btn>
              </div>

              {vorschau && (
                <div
                  role="region"
                  aria-live="polite"
                  aria-label="Auswirkungsvorschau der Friständerung"
                  className={vorschauVerkuerzung ? "c15-bgov-warn" : "c15-bgov-hinweis"}
                  data-fristen-vorschau=""
                >
                  <strong>
                    {vorschauVerkuerzung
                      ? "Achtung: Mindestens eine Frist wird verkürzt."
                      : "Vorschau der Friständerung (rein lesend)."}
                  </strong>
                  {typeof vorschau.hinweis === "string" && vorschau.hinweis && (
                    <div className="c15-bgov-meta"><span>{vorschau.hinweis}</span></div>
                  )}
                  <div className="c15-bgov-meta">
                    {vorschau.zusaetzlichFaellig !== undefined && (
                      <span>{`Zusätzlich fällige Datensätze: ${sichereZahl(vorschau.zusaetzlichFaellig)}`}</span>
                    )}
                    {vorschau.zurueckgehalten !== undefined && (
                      <span>{`Durch Sperren geschützt: ${sichereZahl(vorschau.zurueckgehalten)}`}</span>
                    )}
                    <span>Keine automatische Massenlöschung beim Speichern.</span>
                  </div>
                  {vorschauAenderungen.length > 0 && (
                    <ul className="c15-bgov-liste">
                      {vorschauAenderungen.map((a, idx) => {
                        const refId = a.klasse || a.feld;
                        const kRef = a.einheit
                          ? a
                          : (klassen.find((k) => k.feld === refId || k.schluessel === refId) || {});
                        return (
                          <li key={`${refId || idx}`}>
                            {`${a.label || labelMap.get(String(refId || "")) || "Datenklasse"}: `}
                            {formatiereFrist(kRef, a.vorher)}
                            {" → "}
                            {formatiereFrist(kRef, a.nachher)}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-rechtsgrundlage`}>
                  <span>Rechtsgrundlage oder Begründung (Pflicht, 5 bis 500 Zeichen)</span>
                  <input
                    id={`${idPrefix}-rechtsgrundlage`}
                    className="inp"
                    maxLength={500}
                    value={rechtsgrundlage}
                    onChange={(ev) => setRechtsgrundlage(ev.target.value)}
                    placeholder="z. B. Betriebsvereinbarung, steuerliche Prüfung oder Weisung"
                  />
                </label>
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-code`}>
                  <span>Frischer 2FA-Bestätigungscode</span>
                  <input
                    id={`${idPrefix}-code`}
                    className="inp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    value={code}
                    onChange={(ev) => setCode(ev.target.value)}
                    placeholder="6-stelliger Code"
                  />
                </label>
              </div>

              <label className="c15-ea-check" htmlFor={`${idPrefix}-bestaetigt`}>
                <input
                  id={`${idPrefix}-bestaetigt`}
                  type="checkbox"
                  disabled={speichert || laeuft}
                  checked={bestaetigt}
                  onChange={(ev) => setBestaetigt(ev.target.checked)}
                />
                <span>
                  Ich habe die Fristen und die Auswirkungen geprüft. Mir ist bewusst, dass Änderungen dokumentiert werden
                  und keine automatische Massenlöschung auslösen.
                </span>
              </label>

              <div className="c15-ea-aktionen">
                <Btn
                  size="sm"
                  kind="primary"
                  disabled={speichert || !bestaetigt || (entwurfHatVerkuerzung && !hatFristenVorschau)}
                  onClick={fristenSpeichern}
                >
                  {speichert ? "Speichert …" : "Fristen speichern"}
                </Btn>
                <Btn
                  size="sm"
                  disabled={speichert || !bestaetigt || !hatStandardVorschau}
                  onClick={aufStandardZuruecksetzen}
                >
                  Auf Standardwerte zurücksetzen
                </Btn>
              </div>
            </div>
          </div>

          {/* Aktive Löschsperren */}
          <div className="c15-bgov-abschnitt-kopf">Aktive Löschsperren und Wiedervorlagen</div>
          {aktiveSperren.length === 0 ? (
            <div className="c15-bgov-hinweis">Derzeit sind keine aktiven Löschsperren eingetragen.</div>
          ) : (
            <div className="c15-bgov-schalter-liste" data-loeschsperren-liste="">
              {aktiveSperren.map((sp) => {
                const klassenText = sp.klassen.length
                  ? sp.klassen.map((k) => labelMap.get(k) || k).join(", ")
                  : "Alle betroffenen Klassen";
                const istOffen = aufhebenId === sp.id;
                return (
                  <div key={sp.id} className="c15-bgov-schalter" onKeyDown={istOffen ? tasteImAufheben : undefined}>
                    <div className="c15-bgov-schalter-kopf">
                      <div className="c15-bgov-schalter-titel">
                        <strong>{sp.grund || "Aktive Löschsperre"}</strong>
                        <span>{`Datenarten: ${klassenText}`}</span>
                      </div>
                      <div className="c15-bgov-aktionen">
                        <Pill size="sm" tone={sp.wiedervorlageFaellig ? "danger" : "warn"}>
                          {sp.wiedervorlageFaellig ? "Wiedervorlage fällig" : "Sperre aktiv"}
                        </Pill>
                        <Btn
                          size="sm"
                          disabled={speichert}
                          aria-expanded={istOffen}
                          onClick={() => {
                            setAufhebenId(istOffen ? null : sp.id);
                            setAufhebenGrund("");
                            setAufhebenCode("");
                          }}
                        >
                          {istOffen ? "Abbrechen" : "Sperre aufheben"}
                        </Btn>
                      </div>
                    </div>
                    <div className="c15-bgov-meta">
                      <span>{`Verantwortlich: ${sp.verantwortlicheRolle}`}</span>
                      <span>{`Gültig ab: ${formatiereDatum(sp.gueltigAb)}`}</span>
                      {sp.gueltigBis && <span>{`Gültig bis: ${formatiereDatum(sp.gueltigBis)}`}</span>}
                      <span>{`Wiedervorlage am: ${formatiereDatum(sp.wiedervorlageAm)}`}</span>
                    </div>
                    {istOffen && (
                      <div className="c15-bgov-form" role="dialog" aria-modal="false" aria-label="Löschsperre aufheben">
                        <div className="c15-bgov-form-reihe">
                          <label className="c15-bgov-feld" htmlFor={`${idPrefix}-aufheben-grund-${sp.id}`}>
                            <span>Grund der Aufhebung (Pflicht)</span>
                            <input
                              id={`${idPrefix}-aufheben-grund-${sp.id}`}
                              className="inp"
                              maxLength={400}
                              value={aufhebenGrund}
                              onChange={(ev) => setAufhebenGrund(ev.target.value)}
                              placeholder="z. B. Prüfung oder Rechtsstreit abgeschlossen"
                            />
                          </label>
                          <label className="c15-bgov-feld" htmlFor={`${idPrefix}-aufheben-code-${sp.id}`}>
                            <span>Frischer 2FA-Bestätigungscode</span>
                            <input
                              id={`${idPrefix}-aufheben-code-${sp.id}`}
                              className="inp"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={12}
                              value={aufhebenCode}
                              onChange={(ev) => setAufhebenCode(ev.target.value)}
                              placeholder="6-stelliger Code"
                            />
                          </label>
                        </div>
                        <div className="c15-ea-aktionen">
                          <Btn size="sm" kind="danger" disabled={speichert} onClick={() => sperreAufhebenAbsenden(sp.id)}>
                            {speichert ? "Hebt auf …" : "Aufhebung bestätigen"}
                          </Btn>
                          <Btn
                            size="sm"
                            disabled={speichert}
                            onClick={() => {
                              setAufhebenId(null);
                              setAufhebenGrund("");
                              setAufhebenCode("");
                            }}
                          >
                            Schließen
                          </Btn>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Neue Löschsperre anlegen */}
          <div className="c15-bgov-abschnitt-kopf">Neue Löschsperre anlegen (2FA Pflicht)</div>
          <div className="c15-bgov-schalter">
            <div className="c15-bgov-form">
              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-grund`}>
                  <span>Grund der Sperre (Pflicht)</span>
                  <input
                    id={`${idPrefix}-sperre-grund`}
                    className="inp"
                    maxLength={400}
                    value={sperreGrund}
                    onChange={(ev) => setSperreGrund(ev.target.value)}
                    placeholder="z. B. Laufende Betriebsprüfung oder arbeitsrechtliches Verfahren"
                  />
                </label>
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-umfang`}>
                  <span>Umfang</span>
                  <select
                    id={`${idPrefix}-sperre-umfang`}
                    className="sel"
                    value={sperreUmfang}
                    onChange={(ev) => setSperreUmfang(ev.target.value)}
                  >
                    {UMFANG_OPTIONEN.map((o) => (
                      <option key={o.wert} value={o.wert}>{o.label}</option>
                    ))}
                  </select>
                </label>
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-rolle`}>
                  <span>Verantwortliche Stelle</span>
                  <select
                    id={`${idPrefix}-sperre-rolle`}
                    className="sel"
                    value={sperreRolle}
                    onChange={(ev) => setSperreRolle(ev.target.value)}
                  >
                    {ROLLE_OPTIONEN.map((o) => (
                      <option key={o.wert} value={o.wert}>{o.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {(sperreUmfang === "person" || sperreUmfang === "vorgang") && (
                <div className="c15-bgov-form-reihe">
                  <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-bezugsids`}>
                    <span>
                      {sperreUmfang === "person"
                        ? "Betroffene Personenkennungen (kommagetrennt, Pflicht)"
                        : "Betroffene Vorgangskennungen (kommagetrennt, Pflicht)"}
                    </span>
                    <input
                      id={`${idPrefix}-sperre-bezugsids`}
                      className="inp"
                      maxLength={400}
                      value={sperreBezugsIds}
                      onChange={(ev) => setSperreBezugsIds(ev.target.value)}
                      placeholder={sperreUmfang === "person" ? "z. B. p-101, p-204" : "z. B. vorgang-2027-01"}
                    />
                  </label>
                </div>
              )}

              <fieldset className="c15-ea-box">
                <legend>Betroffene Datenarten auswählen</legend>
                {klassen.map((k) => (
                  <label key={k.schluessel} className="c15-ea-check" htmlFor={`${idPrefix}-spk-${k.schluessel}`}>
                    <input
                      id={`${idPrefix}-spk-${k.schluessel}`}
                      type="checkbox"
                      checked={sperreKlassen.includes(k.schluessel)}
                      onChange={() => klasseUmschalten(k.schluessel)}
                    />
                    <span>{k.label}</span>
                  </label>
                ))}
              </fieldset>

              <div className="c15-bgov-form-reihe">
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-bis`}>
                  <span>Gültig bis (optional)</span>
                  <input
                    id={`${idPrefix}-sperre-bis`}
                    type="date"
                    className="inp"
                    value={sperreGueltigBis}
                    onChange={(ev) => setSperreGueltigBis(ev.target.value)}
                  />
                </label>
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-wv`}>
                  <span>Wiedervorlage am (Pflicht)</span>
                  <input
                    id={`${idPrefix}-sperre-wv`}
                    type="date"
                    className="inp"
                    value={sperreWiedervorlage}
                    onChange={(ev) => setSperreWiedervorlage(ev.target.value)}
                  />
                </label>
                <label className="c15-bgov-feld" htmlFor={`${idPrefix}-sperre-code`}>
                  <span>Frischer 2FA-Bestätigungscode</span>
                  <input
                    id={`${idPrefix}-sperre-code`}
                    className="inp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    value={sperreCode}
                    onChange={(ev) => setSperreCode(ev.target.value)}
                    placeholder="6-stelliger Code"
                  />
                </label>
              </div>

              <div className="c15-ea-aktionen">
                <Btn size="sm" kind="primary" disabled={speichert} onClick={sperreAnlegenAbsenden}>
                  {speichert ? "Speichert …" : "Löschsperre anlegen"}
                </Btn>
              </div>
            </div>
          </div>

          {/* Abgeschlossene Löschungen & Nicht-Lösch-Garantien */}
          <div className="c15-bgov-abschnitt-kopf">Abgeschlossene Löschungen und Schutzgarantien</div>
          <div className="c15-bgov-zeile">
            <span>{`Letzter Löschlauf: ${abgeschlossen ? formatiereDatum(abgeschlossen.zuletztGeraeumt) : "—"}`}</span>
            <span>{`Gezählte Löschläufe: ${abgeschlossen ? sichereZahl(abgeschlossen.laeufeGezaehlt) : 0}`}</span>
            {abgeschlossen && istObjekt(abgeschlossen.kategorien) && (
              <>
                <Pill size="sm">{`Plandaten: ${sichereZahl(abgeschlossen.kategorien.plandaten)}`}</Pill>
                <Pill size="sm">{`Stammdaten: ${sichereZahl(abgeschlossen.kategorien.stammdaten)}`}</Pill>
                <Pill size="sm">{`Gründe: ${sichereZahl(abgeschlossen.kategorien.gruende)}`}</Pill>
                <Pill size="sm">{`Übergaben: ${sichereZahl(abgeschlossen.kategorien.uebergaben)}`}</Pill>
              </>
            )}
          </div>
          {nichtLoesch.length > 0 && (
            <div className="c15-bgov-hinweis">
              <strong>Was bewusst nicht gelöscht wird:</strong>
              <ul className="c15-bgov-liste">
                {nichtLoesch.map((g, idx) => (
                  <li key={`${idx}-${typeof g === "string" ? g : (g && g.id) || idx}`}>
                    {typeof g === "string" ? g : (g && (g.label || g.beschreibung || g.titel)) || "Gesetzliche oder technische Schutzpflicht"}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Versionierter Änderungsverlauf */}
          <div className="c15-bgov-abschnitt-kopf">Änderungsverlauf der Aufbewahrungsfristen</div>
          {historie.length === 0 ? (
            <div className="c15-bgov-hinweis">Noch keine protokollierten Friständerungen vorhanden.</div>
          ) : (
            <div className="c15-bgov-verlauf" data-fristen-historie="">
              {historie.map((h) => (
                <div key={h.id} className="c15-bgov-verlauf-zeile">
                  <div className="c15-bgov-meta">
                    <strong>{`Version ${h.version} · ${formatiereAktion(h.aktion)}`}</strong>
                    <span>{formatiereDatum(h.zeitpunkt)}</span>
                    <span>{`Rolle: ${h.rolle === "leitung" ? "Betriebsleitung" : h.rolle}`}</span>
                  </div>
                  {h.rechtsgrundlage && <span>{`Grundlage: ${h.rechtsgrundlage}`}</span>}
                  {Array.isArray(h.aenderungen) && h.aenderungen.length > 0 && (
                    <ul className="c15-bgov-liste">
                      {h.aenderungen.map((a, idx) => {
                        const kRef = klassen.find((k) => k.feld === a.klasse || k.schluessel === a.klasse) || a;
                        return (
                          <li key={`${h.id}-${a.klasse || idx}`}>
                            {`${labelMap.get(String(a.klasse || "")) || a.klasse || "Datenklasse"}: `}
                            {formatiereFrist(kRef, a.vorher)}
                            {" → "}
                            {formatiereFrist(kRef, a.nachher)}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export default FristenSelbstverwaltung;
