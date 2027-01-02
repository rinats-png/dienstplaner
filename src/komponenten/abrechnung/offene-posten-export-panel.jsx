/* Crystal-1.5-Komponente: Offene Posten, Mahnwesen, Storno/Gutschrift,
   Buchhaltungsexport & schreibgeschützte Freigabeschalter (WR-09 / W-R18 Teil 2).
   Reine UI-Komponente mit `.c15-abr-*`-Klassen (CSS über PR #923 / WR-08 `abrechnung-modul.css`).
   Alle 6 harten Freigabeschalter bleiben strikt geschlossen (nur lesend angezeigt).
   Keine Inline-Stile, keine Farb-/box-shadow-Literale, kein XSS, 0 Fetches im Demo-Modus. */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Sel, Field } from "../../ui/bausteine.jsx";
import { euroFormat } from "../../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { CODEFELD } from "../../lib/eingabefelder.js";
import { heute } from "../../lib/datum.js";

export const ABRECHNUNG_SCHALTER_STANDARD = Object.freeze({
  LIVE_ZAHLUNG_FREIGEGEBEN: false,
  SEPA_AUTO_EINZUG_ERLAUBT: false,
  BUCHUNG_AKTIV: false,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
});

export const EXPORT_ARTEN = Object.freeze([
  { id: "rechnungsjournal", label: "Rechnungsjournal" },
  { id: "zahlungsjournal", label: "Zahlungsjournal" },
  { id: "offene_posten", label: "Offene Posten" },
  { id: "monatsauswertung", label: "Monatsauswertung" },
  { id: "jahresauswertung", label: "Jahresauswertung" },
]);

const DATEV_AGGREGAT_ARTEN = new Set(["monatsauswertung", "jahresauswertung"]);

export const EXPORT_FORMATE = Object.freeze([
  { id: "csv", label: "UTF-8-BOM CSV", endung: "csv" },
  { id: "datev_extf", label: "DATEV EXTF CSV", endung: "csv" },
  { id: "xlsx", label: "XLSX", endung: "xlsx" },
  { id: "zip", label: "ZIP-Bündel", endung: "zip" },
]);

const MAHN_LABEL = {
  keine: "Keine Mahnung",
  info: "Hinweis (Entwurf)",
  erinnerung_1: "1. Erinnerung (Entwurf)",
  erinnerung_2: "2. Erinnerung (Entwurf)",
  lesen_export_hinweis: "Lesen/Export-Hinweis (Entwurf)",
  erinnerung: "Zahlungserinnerung (Entwurf)",
};

const KORREKTUR_ARTEN = [
  { id: "storno", label: "Storno" },
  { id: "gutschrift", label: "Gutschrift" },
  { id: "teilkorrektur", label: "Teilkorrektur" },
];

const ALTERUNG_STANDARD = Object.freeze([
  Object.freeze({ id: "0-14", label: "0–14 Tage", anzahl: 0, betragEuro: 0 }),
  Object.freeze({ id: "15-30", label: "15–30 Tage", anzahl: 0, betragEuro: 0 }),
  Object.freeze({ id: "31-60", label: "31–60 Tage", anzahl: 0, betragEuro: 0 }),
  Object.freeze({ id: "60+", label: "> 60 Tage", anzahl: 0, betragEuro: 0 }),
]);

const UST_SATZ_OPTIONEN = Object.freeze([
  Object.freeze({ wert: "", label: "Aus Originalrechnung" }),
  Object.freeze({ wert: "19", label: "19 %" }),
  Object.freeze({ wert: "7", label: "7 %" }),
  Object.freeze({ wert: "0", label: "0 %" }),
]);

function zahlOderNull(wert) {
  if (wert === null || wert === undefined || wert === "") return null;
  const n = Number(wert);
  return Number.isFinite(n) ? n : null;
}

const DE_BETRAG_KOMMA_RE = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{1,2})$/;
const EN_BETRAG_PUNKT_RE = /^(\d{1,3}(?:,\d{3})*|\d+)\.(\d{1,2})$/;
const GANZZAHL_BETRAG_RE = /^(\d+)$/;

export function euroZuCent(wert) {
  if (typeof wert === "number") {
    if (!Number.isFinite(wert) || wert <= 0) return null;
    return euroZuCent(String(wert));
  }
  if (typeof wert !== "string") return null;
  const sauber = wert.trim().replace(/\s+/g, "");
  if (!sauber) return null;
  let ganz = "";
  let bruch = "";
  let m = DE_BETRAG_KOMMA_RE.exec(sauber);
  if (m) {
    ganz = m[1].replace(/\./g, "");
    bruch = m[2];
  } else if ((m = EN_BETRAG_PUNKT_RE.exec(sauber))) {
    ganz = m[1].replace(/,/g, "");
    bruch = m[2];
  } else if ((m = GANZZAHL_BETRAG_RE.exec(sauber))) {
    ganz = m[1];
  } else {
    return null;
  }
  const gesamt = BigInt(ganz) * 100n + BigInt(bruch.padEnd(2, "0"));
  if (gesamt <= 0n || gesamt > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(gesamt);
}

export function bruttoZuNettoCent(bruttoCent, ustSatzProzent) {
  if (!Number.isSafeInteger(bruttoCent) || bruttoCent < 0) return null;
  if (typeof ustSatzProzent !== "number" || !Number.isFinite(ustSatzProzent) || ustSatzProzent < 0 || ustSatzProzent > 100) {
    return null;
  }
  const bruttoBig = BigInt(bruttoCent);
  const satzBp = BigInt(Math.round(ustSatzProzent * 100));
  const nenner = 10000n + satzBp;
  return Number((2n * bruttoBig * 10000n + nenner) / (2n * nenner));
}

function alterungAusApiNormalisieren(alterung) {
  if (!Array.isArray(alterung) || alterung.length === 0) {
    return ALTERUNG_STANDARD.map((b) => ({ ...b }));
  }
  return alterung.map((b) => {
    const betragCent = zahlOderNull(b && b.betragCent);
    const betragEuro = betragCent !== null
      ? betragCent / 100
      : (zahlOderNull(b && b.betragEuro) ?? 0);
    const anzahlRoh = zahlOderNull(b && b.anzahl);
    return {
      id: String((b && b.id) || ""),
      label: String((b && b.label) || (b && b.id) || ""),
      anzahl: anzahlRoh !== null && anzahlRoh >= 0 ? Math.trunc(anzahlRoh) : 0,
      ...(betragCent !== null && Number.isSafeInteger(betragCent) ? { betragCent } : {}),
      betragEuro,
    };
  });
}

function exportJahrStandard(daten) {
  const stichtag = daten && typeof daten.stichtag === "string" ? daten.stichtag.trim() : "";
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(stichtag);
  if (m) return m[1];
  return heute().slice(0, 4);
}

export function sichererApiBasisPfad(apiBase) {
  if (typeof apiBase !== "string") return "/api/abrechnung";
  const sauber = apiBase.trim().replace(/\/+$/, "");
  return /^\/[A-Za-z0-9/_-]*$/.test(sauber) && !sauber.startsWith("//") ? sauber : "/api/abrechnung";
}

function dateinameSicher(wert, rueckfall) {
  const sauber = String(wert || "").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120);
  return sauber || rueckfall;
}

function euroText(wert) {
  const n = Number(wert);
  return euroFormat(Number.isFinite(n) ? n : 0);
}

const RECHNUNG_STATUS_LABEL = {
  offen: "offen",
  ueberfaellig: "überfällig",
  teilbezahlt: "teilbezahlt",
  bezahlt: "bezahlt",
  storniert: "storniert",
  erstattet: "erstattet",
  mahnstopp: "Mahnstopp",
  in_klaerung: "in Klärung",
};

const MAHNSTOPP_GRUND_MIN_ZEICHEN = 3;

function rechnungStatusLabel(r) {
  if (!r || typeof r !== "object") return "";
  const roh = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
  if (roh && RECHNUNG_STATUS_LABEL[roh]) return RECHNUNG_STATUS_LABEL[roh];
  if (roh) return roh;
  const offen = zahlOderNull(r.offenEuro);
  if (offen !== null) return offen <= 0 ? "bezahlt" : "offen";
  return "";
}

function rechnungAuswahlNormalisieren(eintrag) {
  if (!eintrag || typeof eintrag !== "object") return null;
  const id = String(eintrag.rechnungId || eintrag.id || "").trim();
  if (!id) return null;
  const offenEuroDirekt = zahlOderNull(eintrag.offenEuro);
  const offenerSaldoCent = zahlOderNull(eintrag.offenerSaldoCent);
  const offenEuro = offenEuroDirekt !== null
    ? offenEuroDirekt
    : (offenerSaldoCent !== null ? offenerSaldoCent / 100 : undefined);
  const bruttoEuroDirekt = zahlOderNull(eintrag.bruttoEuro);
  const bruttoCentRoh = zahlOderNull(eintrag.effektivesBruttoCent ?? eintrag.ursprungBruttoCent ?? eintrag.bruttoCent);
  const bruttoEuro = bruttoEuroDirekt !== null
    ? bruttoEuroDirekt
    : (bruttoCentRoh !== null ? bruttoCentRoh / 100 : undefined);
  const ustSatzProzent = zahlOderNull(eintrag.ustSatzProzent ?? eintrag.ustSatz ?? eintrag.mwstSatz ?? eintrag.steuersatz);
  const statusRoh = typeof eintrag.status === "string" && eintrag.status.trim()
    ? eintrag.status.trim().toLowerCase()
    : (eintrag.hatVollstorno === true
      ? "storniert"
      : (offenEuro !== undefined ? (offenEuro <= 0 ? "bezahlt" : "offen") : null));
  return {
    ...eintrag,
    id,
    rechnungsNummer: eintrag.rechnungsNummer || id,
    ...(offenEuro !== undefined ? { offenEuro } : {}),
    ...(bruttoEuro !== undefined ? { bruttoEuro } : {}),
    ...(statusRoh ? { status: statusRoh } : {}),
    ...(ustSatzProzent !== null ? { ustSatzProzent } : {}),
  };
}

function auswahlZusammenfuehren(primaerListe, offenePosten) {
  const primaer = Array.isArray(primaerListe)
    ? primaerListe.map(rechnungAuswahlNormalisieren).filter(Boolean)
    : [];
  const sekund = Array.isArray(offenePosten)
    ? offenePosten.map(rechnungAuswahlNormalisieren).filter(Boolean)
    : [];
  const ergebnis = [];
  const gesehen = new Set();
  for (const eintrag of [...primaer, ...sekund]) {
    if (gesehen.has(eintrag.id)) continue;
    gesehen.add(eintrag.id);
    ergebnis.push(eintrag);
  }
  return ergebnis;
}

function schalterEintragAktiv(wert) {
  if (wert === true) return true;
  if (wert && typeof wert === "object" && !Array.isArray(wert)) {
    return wert.aktiv === true && wert.freigegeben !== false && wert.wert !== false;
  }
  return false;
}

function freigabenIstNotAus(freigabenRoh) {
  return !!freigabenRoh && typeof freigabenRoh === "object" && !Array.isArray(freigabenRoh)
    && (freigabenRoh.notAus === true || freigabenRoh.integritaetOk === false);
}

function schalterAusFreigaben(freigabenRoh) {
  if (!freigabenRoh || typeof freigabenRoh !== "object" || Array.isArray(freigabenRoh)) return null;
  if (freigabenIstNotAus(freigabenRoh)) return { ...ABRECHNUNG_SCHALTER_STANDARD };
  const quelle = freigabenRoh.schalter && typeof freigabenRoh.schalter === "object" && !Array.isArray(freigabenRoh.schalter)
    ? freigabenRoh.schalter
    : freigabenRoh;
  const ergebnis = { ...ABRECHNUNG_SCHALTER_STANDARD };
  for (const name of Object.keys(ABRECHNUNG_SCHALTER_STANDARD)) {
    if (Object.hasOwn(quelle, name)) {
      ergebnis[name] = schalterEintragAktiv(quelle[name]);
    }
  }
  return ergebnis;
}

export function postenAusApiNormalisieren(payload, sperren, freigaben = null) {
  if (!payload || typeof payload !== "object") return standardDaten();
  const stichtag = typeof payload.stichtag === "string" ? payload.stichtag : null;
  const sperrenIstObjekt = sperren && typeof sperren === "object" && !Array.isArray(sperren);
  const freigabenQuelle = freigaben && typeof freigaben === "object" && !Array.isArray(freigaben)
    ? freigaben
    : (payload.freigaben && typeof payload.freigaben === "object" && !Array.isArray(payload.freigaben)
      ? payload.freigaben
      : (sperrenIstObjekt && sperren.schalter && typeof sperren.schalter === "object" ? sperren : null));
  const sperrenQuelle = sperrenIstObjekt && !(sperren.schalter && typeof sperren.schalter === "object")
    ? sperren
    : (payload.schalter && typeof payload.schalter === "object" && !Array.isArray(payload.schalter) ? payload.schalter : null);
  const schalter = { ...ABRECHNUNG_SCHALTER_STANDARD };
  if (sperrenQuelle) {
    for (const name of Object.keys(ABRECHNUNG_SCHALTER_STANDARD)) {
      if (Object.hasOwn(sperrenQuelle, name)) {
        schalter[name] = sperrenQuelle[name];
      }
    }
  }
  if (freigabenQuelle) {
    if (freigabenIstNotAus(freigabenQuelle)) {
      for (const name of Object.keys(ABRECHNUNG_SCHALTER_STANDARD)) {
        schalter[name] = false;
      }
    } else {
      const norm = schalterAusFreigaben(freigabenQuelle);
      if (norm) {
        for (const name of Object.keys(ABRECHNUNG_SCHALTER_STANDARD)) {
          schalter[name] = sperrenQuelle && Object.hasOwn(sperrenQuelle, name)
            ? (sperrenQuelle[name] === true && norm[name] === true)
            : norm[name] === true;
        }
      }
    }
  }
  if (Array.isArray(payload.offenePosten)) {
    const offenePosten = payload.offenePosten.map((op) => {
      if (!op || typeof op !== "object") return op;
      return {
        ...op,
        inKlaerung: op.inKlaerung === true || op.stoppGrund === "in_klaerung",
        mahnstopp: op.mahnstopp === true || op.stoppGrund === "mahnstopp",
        ...(typeof op.mahnstoppGrund === "string" && op.mahnstoppGrund.trim()
          ? { mahnstoppGrund: op.mahnstoppGrund.trim() }
          : {}),
      };
    });
    const auswahlQuelle = Array.isArray(payload.rechnungenAuswahl) && payload.rechnungenAuswahl.length > 0
      ? payload.rechnungenAuswahl
      : (Array.isArray(payload.alleRechnungen) && payload.alleRechnungen.length > 0 ? payload.alleRechnungen : []);
    return {
      ...payload,
      stichtag,
      alterung: alterungAusApiNormalisieren(payload.alterung),
      offenePosten,
      rechnungenAuswahl: auswahlZusammenfuehren(auswahlQuelle, offenePosten),
      schalter,
    };
  }
  const posten = Array.isArray(payload.posten) ? payload.posten : [];
  const offenePosten = posten.map((p) => {
    const ustSatzProzent = zahlOderNull(p.ustSatzProzent ?? p.ustSatz ?? p.mwstSatz ?? p.steuersatz);
    const ursprungNettoCent = zahlOderNull(p.ursprungNettoCent ?? p.nettoCent);
    const ursprungBruttoCent = zahlOderNull(p.ursprungBruttoCent ?? p.bruttoCent);
    return {
      id: p.rechnungId || p.id || "",
      rechnungsNummer: p.rechnungsNummer || p.rechnungId || p.id || "",
      kunde: p.mandantId || p.kunde || "—",
      faelligAm: p.faelligAm || "—",
      ueberfaelligTage: Number(p.tageUeberfaellig) || 0,
      offenEuro: Number.isFinite(Number(p.offenerSaldoCent)) ? Number(p.offenerSaldoCent) / 100 : 0,
      mahnstufe: p.naechsteMahnstufe && p.naechsteMahnstufe.schluessel ? p.naechsteMahnstufe.schluessel : "keine",
      mahngebuehrEuro: Number.isFinite(Number(p.mahngebuehrCent)) ? Number(p.mahngebuehrCent) / 100 : 0,
      mahnstopp: p.mahnstopp === true || p.stoppGrund === "mahnstopp",
      mahnstoppGrund: typeof p.mahnstoppGrund === "string" && p.mahnstoppGrund.trim() ? p.mahnstoppGrund.trim() : null,
      inKlaerung: p.inKlaerung === true || p.stoppGrund === "in_klaerung",
      status: typeof p.status === "string" && p.status.trim() ? p.status.trim() : "offen",
      ...(ustSatzProzent !== null ? { ustSatzProzent } : {}),
      ...(ursprungNettoCent !== null && Number.isSafeInteger(ursprungNettoCent) ? { ursprungNettoCent } : {}),
      ...(ursprungBruttoCent !== null && Number.isSafeInteger(ursprungBruttoCent) ? { ursprungBruttoCent } : {}),
    };
  });
  const auswahlQuelle = Array.isArray(payload.rechnungenAuswahl) && payload.rechnungenAuswahl.length > 0
    ? payload.rechnungenAuswahl
    : (Array.isArray(payload.alleRechnungen) && payload.alleRechnungen.length > 0 ? payload.alleRechnungen : []);
  return {
    stichtag,
    alterung: alterungAusApiNormalisieren(payload.alterung),
    offenePosten,
    rechnungenAuswahl: auswahlZusammenfuehren(auswahlQuelle, offenePosten),
    schalter,
  };
}

function exportBlobAusPayload(payload) {
  if (payload && payload.kodierung === "base64" && typeof payload.inhaltBase64 === "string") {
    const bin = atob(payload.inhaltBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: payload.mime || "application/octet-stream" });
  }
  if (payload && payload.kodierung === "utf8" && typeof payload.inhalt === "string") {
    return new Blob([payload.inhalt], { type: payload.mime || "text/plain; charset=utf-8" });
  }
  return null;
}

function standardDaten() {
  return {
    stichtag: null,
    alterung: ALTERUNG_STANDARD.map((b) => ({ ...b })),
    offenePosten: [],
    rechnungenAuswahl: [],
    schalter: { ...ABRECHNUNG_SCHALTER_STANDARD },
  };
}

export function OffenePostenExportPanel({
  initialDaten = null,
  headers = null,
  demo = false,
  apiBase = "/api/abrechnung",
  bereich = "alle",
  sperren = null,
  freigaben = null,
}) {
  const basisId = useId();
  const basisPfad = sichererApiBasisPfad(apiBase);
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const hatInitialDaten = initialDaten !== null && initialDaten !== undefined;

  const [daten, setDaten] = useState(() => (initialDaten ? postenAusApiNormalisieren(initialDaten, sperren, freigaben) : standardDaten()));
  const [serverFreigaben, setServerFreigaben] = useState(null);
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : "bereit");
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const [korrekturArt, setKorrekturArt] = useState("storno");
  const [korrekturRechnungId, setKorrekturRechnungId] = useState("");
  const [korrekturBetrag, setKorrekturBetrag] = useState("");
  const [korrekturUstSatz, setKorrekturUstSatz] = useState("");
  const [korrekturGrund, setKorrekturGrund] = useState("");
  const [mahnstoppZweifaktorCode, setMahnstoppZweifaktorCode] = useState("");
  const [korrekturZweifaktorCode, setKorrekturZweifaktorCode] = useState("");
  const [mahnstoppGruende, setMahnstoppGruende] = useState({});

  const [exportJahr, setExportJahr] = useState(() => exportJahrStandard(initialDaten));
  const [exportMonat, setExportMonat] = useState("");

  const headersRef = useRef(headers);
  headersRef.current = headers;

  const zeigeOp = bereich === "alle" || bereich === "offene-posten";
  const zeigeExport = bereich === "alle" || bereich === "export";
  const zeigeEinstellungen = bereich === "alle" || bereich === "einstellungen";

  const laden = useCallback(async () => {
    if (istDemo || hatInitialDaten) return true;
    setLadeStatus("laedt");
    setFehler(null);
    try {
      const res = await fetch(`${basisPfad}/mahnwesen`, {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Offene Posten konnten nicht geladen werden.");
      }
      const payload = json.daten && typeof json.daten === "object" ? json.daten : json;
      setDaten(postenAusApiNormalisieren(payload, json.sperren, json.freigaben));
      const hatAntwortSchalter = Boolean(
        (json.sperren && typeof json.sperren === "object" && !Array.isArray(json.sperren))
        || (json.freigaben && typeof json.freigaben === "object" && !Array.isArray(json.freigaben))
        || (payload.schalter && typeof payload.schalter === "object" && !Array.isArray(payload.schalter))
        || (payload.freigaben && typeof payload.freigaben === "object" && !Array.isArray(payload.freigaben)),
      );
      if (!hatAntwortSchalter && sperren === null && freigaben === null) {
        try {
          const frRes = await fetch("/api/betreiber/freigaben", {
            headers: sitzungsKopf(headersRef.current),
            credentials: "same-origin",
          });
          const frJson = frRes && frRes.ok ? await frRes.json().catch(() => null) : null;
          setServerFreigaben(frJson && frJson.ok !== false ? frJson : null);
        } catch {
          setServerFreigaben(null);
        }
      } else {
        setServerFreigaben(null);
      }
      setLadeStatus("geladen");
      return true;
    } catch (e) {
      setLadeStatus("fehler");
      setMeldung(null);
      setFehler(e.message || "Offene Posten konnten nicht geladen werden.");
      return false;
    }
  }, [basisPfad, istDemo, hatInitialDaten, sperren, freigaben]);

  useEffect(() => {
    if (!istDemo && !hatInitialDaten && (zeigeOp || zeigeEinstellungen)) laden();
  }, [istDemo, hatInitialDaten, zeigeOp, zeigeEinstellungen, laden]);

  const mahnstoppUmschalten = async (rechnungId, aktion) => {
    if (istDemo || laeuft) return;
    if (aktion !== "mahnstopp" && aktion !== "mahnstopp_aufheben") return;
    const grund = String(mahnstoppGruende[rechnungId] || "").trim();
    if (grund.length < MAHNSTOPP_GRUND_MIN_ZEICHEN) {
      setFehler(`Bitte eine Mahnstopp-Begründung mit mindestens ${MAHNSTOPP_GRUND_MIN_ZEICHEN} Zeichen angeben.`);
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${basisPfad}/mahnwesen`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion,
          rechnungId,
          grund,
          zweifaktorCode: mahnstoppZweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Mahnstopp konnte nicht aktualisiert werden.");
      }
      setMahnstoppZweifaktorCode("");
      setMahnstoppGruende((alt) => {
        const neu = { ...alt };
        delete neu[rechnungId];
        return neu;
      });
      const geladenOk = await laden();
      if (geladenOk !== false) {
        setMeldung(
          aktion === "mahnstopp"
            ? `Mahnstopp für Rechnung ${rechnungId} gesetzt.`
            : `Mahnstopp für Rechnung ${rechnungId} aufgehoben.`,
        );
      }
    } catch (e) {
      setFehler(e.message || "Mahnstopp konnte nicht aktualisiert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const mahnentwurfAnlegen = async (rechnungId) => {
    if (istDemo || laeuft || !rechnungId) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${basisPfad}/mahnwesen`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "entwurf",
          rechnungId,
          zweifaktorCode: mahnstoppZweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Mahnentwurf konnte nicht angelegt werden.");
      }
      setMahnstoppZweifaktorCode("");
      const geladenOk = await laden();
      if (geladenOk !== false) {
        setMeldung(`Mahnentwurf für Rechnung ${rechnungId} angelegt (kein Versand; Live-Mahnversand bleibt gesperrt).`);
      }
    } catch (e) {
      setFehler(e.message || "Mahnentwurf konnte nicht angelegt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const korrekturSpeichern = async (ev) => {
    ev.preventDefault();
    if (istDemo || laeuft) return;
    if (!korrekturRechnungId) {
      setFehler("Bitte zuerst die Originalrechnung auswählen.");
      return;
    }
    if (korrekturGrund.trim().length < 10) {
      setFehler("Bitte eine dokumentierte Begründung mit mindestens 10 Zeichen angeben.");
      return;
    }
    let betragBruttoCent;
    let ustSatzProzent;
    if (korrekturArt !== "storno") {
      betragBruttoCent = euroZuCent(korrekturBetrag);
      if (betragBruttoCent === null) {
        setFehler(`Für eine ${korrekturArt === "gutschrift" ? "Gutschrift" : "Teilkorrektur"} ist ein gültiger Betrag größer 0,00 € erforderlich.`);
        return;
      }
      if (korrekturUstSatz !== "") {
        const satz = zahlOderNull(korrekturUstSatz);
        if (satz !== null) {
          ustSatzProzent = satz;
        }
      } else {
        const gewaehlt = auswahl.find((r) => String(r.id) === String(korrekturRechnungId));
        const rechnungUst = gewaehlt ? zahlOderNull(gewaehlt.ustSatzProzent ?? gewaehlt.ustSatz ?? gewaehlt.mwstSatz ?? gewaehlt.steuersatz) : null;
        if (rechnungUst !== null) ustSatzProzent = rechnungUst;
      }
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${basisPfad}/korrekturen`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: korrekturArt,
          art: korrekturArt,
          rechnungId: korrekturRechnungId,
          ...(betragBruttoCent !== undefined ? { betragBruttoCent } : {}),
          ...(ustSatzProzent !== undefined ? { ustSatzProzent } : {}),
          grund: korrekturGrund.trim(),
          zweifaktorCode: korrekturZweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Korrekturbeleg konnte nicht erstellt werden.");
      }
      setKorrekturZweifaktorCode("");
      setKorrekturGrund("");
      setKorrekturBetrag("");
      setKorrekturUstSatz("");
      const geladenOk = await laden();
      if (geladenOk !== false) {
        setMeldung(`Korrektur (${korrekturArt}) zur Rechnung ${korrekturRechnungId} als Entwurf protokolliert.`);
      }
    } catch (e) {
      setFehler(e.message || "Korrekturbeleg konnte nicht erstellt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const exportStarten = async (art, formatObj) => {
    if (istDemo || laeuft) return;
    const jahrText = exportJahr.trim();
    const monatText = exportMonat.trim();
    if (jahrText) {
      const jahrNum = Number(jahrText);
      if (!Number.isInteger(jahrNum) || jahrNum < 2020 || jahrNum > 2099) {
        setFehler("Bitte ein gültiges Export-Jahr zwischen 2020 und 2099 eingeben.");
        return;
      }
    }
    if (monatText) {
      if (art === "jahresauswertung") {
        setFehler("Für die Jahresauswertung das Feld „Export-Monat“ leer lassen.");
        return;
      }
      if (!jahrText) {
        setFehler("Für einen Monatsexport bitte auch das Export-Jahr (2020–2099) angeben.");
        return;
      }
      const monatNum = Number(monatText);
      if (!Number.isInteger(monatNum) || monatNum < 1 || monatNum > 12) {
        setFehler("Bitte einen gültigen Export-Monat zwischen 1 und 12 eingeben.");
        return;
      }
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const q = new URLSearchParams({ art, format: formatObj.id });
      if (monatText) {
        q.set("monat", `${jahrText}-${String(Number(monatText)).padStart(2, "0")}`);
      } else if (jahrText) {
        q.set("jahr", jahrText);
      }
      const res = await fetch(`${basisPfad}/export?${q.toString()}`, {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const contentType = res.headers && typeof res.headers.get === "function"
        ? (res.headers.get("content-type") || "")
        : "";
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error((json && json.fehler) || "Export konnte nicht erstellt werden.");
      }
      if (typeof URL === "undefined" || typeof document === "undefined") return;
      let blob;
      let dateiname = `${art}-${jahrText || "alle"}.${formatObj.endung}`;
      if (contentType.includes("application/json")) {
        const json = await res.json().catch(() => null);
        if (!json || json.ok === false) {
          throw new Error((json && json.fehler) || "Export konnte nicht erstellt werden.");
        }
        const payload = json.daten && typeof json.daten === "object" ? json.daten : json;
        blob = exportBlobAusPayload(payload);
        if (!blob) throw new Error("Exportdaten konnten nicht gelesen werden.");
        if (typeof payload.dateiname === "string" && payload.dateiname) dateiname = payload.dateiname;
      } else {
        blob = await res.blob();
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = dateinameSicher(dateiname, `export.${formatObj.endung}`);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMeldung(`Export „${art}“ (${formatObj.label}) heruntergeladen.`);
    } catch (e) {
      setFehler(e.message || "Export konnte nicht erstellt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const alterung = Array.isArray(daten.alterung) && daten.alterung.length > 0
    ? daten.alterung
    : ALTERUNG_STANDARD;
  const offenePosten = Array.isArray(daten.offenePosten) ? daten.offenePosten : [];
  const auswahl = Array.isArray(daten.rechnungenAuswahl) && daten.rechnungenAuswahl.length > 0
    ? daten.rechnungenAuswahl
    : offenePosten;

  /* Harte Sperren werden nur lesend aus dem Server-Status / Props gespiegelt (ohne Aktionsfreigabe; fehlend/ungültig/Not-Aus = geschlossen). */
  const schalterDaten = daten && daten.schalter && typeof daten.schalter === "object"
    ? daten.schalter
    : {};
  const schalterAusPropSperren = schalterAusFreigaben(sperren);
  const schalterAusPropFreigaben = schalterAusFreigaben(freigaben);
  const schalterAusServerFreigaben = schalterAusFreigaben(serverFreigaben);
  const notAusAktiv = freigabenIstNotAus(freigaben) || freigabenIstNotAus(sperren) || freigabenIstNotAus(serverFreigaben);
  const schalterAnzeige = Object.keys(ABRECHNUNG_SCHALTER_STANDARD).map((name) => {
    if (notAusAktiv) return { name, offen: false };
    let offen = schalterDaten[name] === true;
    if (schalterAusPropSperren) offen = schalterAusPropSperren[name] === true;
    if (schalterAusPropFreigaben) {
      offen = schalterAusPropSperren ? (offen && schalterAusPropFreigaben[name] === true) : schalterAusPropFreigaben[name] === true;
    } else if (!schalterAusPropSperren && schalterAusServerFreigaben) {
      offen = schalterAusServerFreigaben[name] === true;
    }
    return { name, offen };
  });
  const autoMahnungFrei = schalterAnzeige.some((s) => s.name === "AUTO_MAHNUNG_LIVE_FREIGEGEBEN" && s.offen);

  return (
    <Card className="c15-abr-karte">
      <CardHead>
        {bereich === "einstellungen"
          ? "Abrechnungseinstellungen & Freigabeschalter (nur lesend)"
          : bereich === "export"
            ? "Buchhaltungsexport"
            : bereich === "offene-posten"
              ? "Offene Posten, Mahnwesen & Korrekturen"
              : "Offene Posten, Buchhaltungsexport & Freigabeschalter"}
      </CardHead>

      {istDemo && (
        <p className="c15-abr-hinweis" role="status">
          Demo-Ansicht: Keine Serverabfragen, kein Live-Mahnversand und keine Buchhaltungsbuchungen.
        </p>
      )}
      {fehler && <p className="c15-abr-fehler" role="alert">{fehler}</p>}
      {meldung && <p className="c15-abr-ok" role="status" aria-live="polite">{meldung}</p>}

      {zeigeOp && (
        <>
          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-op`}>
            <div className="c15-abr-kopf">
              <h3 id={`${basisId}-op`} className="c15-abr-titel">
                Offene Posten &amp; Fälligkeitsalterung (Mahnwesen)
              </h3>
              {!istDemo && !hatInitialDaten && (
                <Btn size="sm" kind="quiet" disabled={laeuft || ladeStatus === "laedt"} onClick={laden}>
                  Aktualisieren
                </Btn>
              )}
            </div>

            <div className="c15-abr-kpis">
              {alterung.map((stufe) => (
                <div key={stufe.id} className="c15-abr-kachel">
                  <span className="c15-abr-kachel-label">{stufe.label}</span>
                  <span className="c15-abr-kachel-wert">{euroText(stufe.betragEuro)}</span>
                  <span className="c15-abr-kachel-sub">{`${stufe.anzahl || 0} Posten`}</span>
                </div>
              ))}
            </div>

            <div className="c15-abr-aktionen">
              <Pill tone="neutral">Standard-Mahngebühr: 0,00 €</Pill>
              <Btn
                type="button"
                size="sm"
                kind="quiet"
                disabled
              >
                {autoMahnungFrei ? "Live-Mahnversand aktiv (Serverstatus)" : "Live-Mahnversand gesperrt"}
              </Btn>
            </div>
            <p className="c15-abr-hinweis">
              Mahnstufen entstehen ausschließlich als Entwurf. Standard-Mahngebühr ist 0,00 € (keine automatische Gebührenfestsetzung).
            </p>

            {!istDemo && offenePosten.length > 0 && (
              <div className="c15-abr-form-reihe">
                <Field label="2FA-Code (Mahnstopp & Entwurf)">
                  <Inp
                    {...CODEFELD}
                    value={mahnstoppZweifaktorCode}
                    maxLength={16}
                    placeholder="6-stelliger Code"
                    onChange={(e) => setMahnstoppZweifaktorCode(e.target.value)}
                  />
                </Field>
              </div>
            )}

            {offenePosten.length === 0 ? (
              <p className="c15-abr-hinweis">Keine offenen Posten vorhanden.</p>
            ) : (
              <div className="c15-abr-liste">
                {offenePosten.map((op) => {
                  const istMahnstopp = op.mahnstopp === true;
                  return (
                    <div key={op.id} className="c15-abr-zeile">
                      <div className="c15-abr-zeile-info">
                        <strong>{`${op.rechnungsNummer || op.id} · ${op.kunde || "—"}`}</strong>
                        <span className="c15-abr-zeile-meta">
                          {`Fällig: ${op.faelligAm || "—"} · ${op.ueberfaelligTage || 0} Tage überfällig · Gebühr: ${euroText(op.mahngebuehrEuro ?? 0)}`}
                        </span>
                        {istMahnstopp && op.mahnstoppGrund && (
                          <span className="c15-abr-zeile-meta">{`Mahnstopp-Grund: ${op.mahnstoppGrund}`}</span>
                        )}
                      </div>
                      <div className="c15-abr-aktionen">
                        {istMahnstopp && <Pill tone="warn">Mahnstopp aktiv</Pill>}
                        {op.inKlaerung === true && <Pill tone="warn">In Klärung</Pill>}
                        <Pill tone={op.mahnstufe && op.mahnstufe !== "keine" ? "warn" : "neutral"}>
                          {MAHN_LABEL[op.mahnstufe] || op.mahnstufe || "Keine Mahnung"}
                        </Pill>
                        <span className="c15-abr-betrag">{euroText(op.offenEuro)}</span>
                      </div>
                      <div className="c15-abr-zeile-steuer">
                        <Field label={`Begründung Mahnstopp (${op.rechnungsNummer || op.id})`}>
                          <Inp
                            type="text"
                            maxLength={500}
                            value={mahnstoppGruende[op.id] || ""}
                            disabled={istDemo}
                            placeholder="z. B. Kundenrückfrage offen"
                            onChange={(e) => {
                              const wert = e.target.value;
                              setMahnstoppGruende((alt) => ({ ...alt, [op.id]: wert }));
                            }}
                          />
                        </Field>
                        <Btn
                          type="button"
                          size="sm"
                          kind="quiet"
                          disabled={istDemo || laeuft || !op.id}
                          onClick={() => mahnstoppUmschalten(op.id, istMahnstopp ? "mahnstopp_aufheben" : "mahnstopp")}
                        >
                          {istMahnstopp ? "Mahnstopp aufheben" : "Mahnstopp setzen"}
                        </Btn>
                        <Btn
                          type="button"
                          size="sm"
                          kind="quiet"
                          disabled={istDemo || laeuft || !op.id || istMahnstopp || op.inKlaerung === true}
                          onClick={() => mahnentwurfAnlegen(op.id)}
                        >
                          Mahnentwurf anlegen
                        </Btn>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-korrektur`}>
            <h3 id={`${basisId}-korrektur`} className="c15-abr-titel">
              Storno, Gutschrift &amp; Teilkorrektur
            </h3>
            <form className="c15-abr-form" onSubmit={korrekturSpeichern}>
              <div className="c15-abr-form-reihe">
                <Field label="Korrekturart">
                  <Sel value={korrekturArt} onChange={(e) => setKorrekturArt(e.target.value)} disabled={istDemo}>
                    {KORREKTUR_ARTEN.map((k) => (
                      <option key={k.id} value={k.id}>{k.label}</option>
                    ))}
                  </Sel>
                </Field>
                <Field label="Originalrechnung (verknüpft)">
                  <Sel
                    value={korrekturRechnungId}
                    disabled={istDemo}
                    onChange={(e) => setKorrekturRechnungId(e.target.value)}
                  >
                    <option value="">Bitte Rechnung wählen</option>
                    {auswahl.map((r) => {
                      const betrag = r.offenEuro !== undefined && r.offenEuro !== null && Number(r.offenEuro) > 0
                        ? r.offenEuro
                        : (r.bruttoEuro ?? r.offenEuro);
                      const statusText = rechnungStatusLabel(r);
                      return (
                        <option key={r.id} value={r.id}>
                          {`${r.rechnungsNummer || r.id} (${euroText(betrag)}${statusText ? ` · ${statusText}` : ""})`}
                        </option>
                      );
                    })}
                  </Sel>
                </Field>
                {korrekturArt !== "storno" && (
                  <>
                    <Field label="Korrekturbetrag (EUR)">
                      <Inp
                        type="text"
                        inputMode="decimal"
                        value={korrekturBetrag}
                        disabled={istDemo}
                        placeholder="z. B. 50,00"
                        onChange={(e) => setKorrekturBetrag(e.target.value)}
                      />
                    </Field>
                    <Field label="USt-Satz">
                      <Sel
                        value={korrekturUstSatz}
                        disabled={istDemo}
                        onChange={(e) => setKorrekturUstSatz(e.target.value)}
                      >
                        {UST_SATZ_OPTIONEN.map((opt) => (
                          <option key={opt.wert || "auto"} value={opt.wert}>{opt.label}</option>
                        ))}
                      </Sel>
                    </Field>
                  </>
                )}
                {!istDemo && (
                  <Field label="2FA-Bestätigungscode">
                    <Inp
                      {...CODEFELD}
                      value={korrekturZweifaktorCode}
                      maxLength={16}
                      placeholder="6-stelliger Code"
                      onChange={(e) => setKorrekturZweifaktorCode(e.target.value)}
                    />
                  </Field>
                )}
              </div>
              <Field label="Pflichtbegründung (mind. 10 Zeichen)">
                <textarea
                  className="inp"
                  rows={2}
                  maxLength={500}
                  value={korrekturGrund}
                  disabled={istDemo}
                  placeholder="z. B. Vertragsänderung rückwirkend zum Monatsbeginn dokumentiert"
                  onChange={(e) => setKorrekturGrund(e.target.value)}
                />
              </Field>
              <div className="c15-abr-aktionen">
                <Btn type="submit" size="sm" disabled={istDemo || laeuft}>
                  Korrekturbeleg als Entwurf anlegen
                </Btn>
              </div>
            </form>
          </section>
        </>
      )}

      {zeigeExport && (
        <section className="c15-abr-bereich" aria-labelledby={`${basisId}-export`}>
          <h3 id={`${basisId}-export`} className="c15-abr-titel">
            Buchhaltungsexport (UTF-8-BOM CSV, DATEV EXTF, XLSX, ZIP)
          </h3>
          <div className="c15-abr-form-reihe">
            <Field label="Export-Jahr">
              <Inp
                type="number"
                min={2020}
                max={2099}
                value={exportJahr}
                onChange={(e) => setExportJahr(e.target.value)}
              />
            </Field>
            <Field label="Export-Monat (optional)">
              <Inp
                type="number"
                min={1}
                max={12}
                value={exportMonat}
                placeholder="1–12"
                onChange={(e) => setExportMonat(e.target.value)}
              />
            </Field>
          </div>

          <div className="c15-abr-liste">
            {EXPORT_ARTEN.map((art) => (
              <div key={art.id} className="c15-abr-zeile">
                <div className="c15-abr-zeile-info">
                  <strong>{art.label}</strong>
                </div>
                <div className="c15-abr-aktionen">
                  {EXPORT_FORMATE.map((fmt) => {
                    const datevGesperrt = fmt.id === "datev_extf" && DATEV_AGGREGAT_ARTEN.has(art.id);
                    return (
                      <Btn
                        key={`${art.id}-${fmt.id}`}
                        type="button"
                        size="sm"
                        kind={fmt.id === "zip" ? "quiet" : undefined}
                        disabled={istDemo || laeuft || datevGesperrt}
                        title={datevGesperrt ? "DATEV EXTF ist für aggregierte Monats- und Jahresauswertungen nicht zulässig." : undefined}
                        onClick={() => exportStarten(art.id, fmt)}
                      >
                        {fmt.label}
                      </Btn>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <p className="c15-abr-hinweis">
            Hinweis: DATEV EXTF CSV ist für aggregierte Monats- und Jahresauswertungen nicht zulässig (CSV, XLSX oder ZIP verwenden).
          </p>
        </section>
      )}

      {zeigeEinstellungen && (
        <section className="c15-abr-bereich" aria-labelledby={`${basisId}-schalter`}>
          <h3 id={`${basisId}-schalter`} className="c15-abr-titel">
            Harte Freigabeschalter (nur lesend)
          </h3>
          <div className="c15-abr-liste">
            {schalterAnzeige.map((s) => (
              <div key={s.name} className="c15-abr-zeile">
                <div className="c15-abr-zeile-info">
                  <strong>{s.name}</strong>
                  <span className="c15-abr-zeile-meta">Nur über Code-Freigabe und Betreiber-Abnahme änderbar.</span>
                </div>
                <Pill tone={s.offen ? "danger" : "ok"}>{s.offen ? "offen" : "geschlossen"}</Pill>
              </div>
            ))}
          </div>
        </section>
      )}
    </Card>
  );
}
