/* Crystal-1.5-Komponente: Rechnungsläufe, Rechnungsarchiv & Ausnahmen (WR-09 / W-R18 Teil 2).
   Reine UI-Komponente mit `.c15-abr-*`-Klassen (CSS über PR #923 / WR-08 `abrechnung-modul.css`).
   Harte Sperre: AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN bleibt geschlossen (Live-Lauf = LIVE_GESPERRT).
   Keine Inline-Stile, keine Farb-/box-shadow-Literale, kein XSS, 0 Fetches im Demo-Modus. */
import { useState, useEffect, useCallback, useRef, useId } from "react";
import { Card, CardHead, Btn, Pill, Inp, Sel, Field, Leer } from "../../ui/bausteine.jsx";
import { euroFormat } from "../../lib/testrechnung-html.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { CODEFELD } from "../../lib/eingabefelder.js";

export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;
export const AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false;

const MONATE = [
  { id: "", label: "Alle Monate" },
  { id: "01", label: "01 — Januar" },
  { id: "02", label: "02 — Februar" },
  { id: "03", label: "03 — März" },
  { id: "04", label: "04 — April" },
  { id: "05", label: "05 — Mai" },
  { id: "06", label: "06 — Juni" },
  { id: "07", label: "07 — Juli" },
  { id: "08", label: "08 — August" },
  { id: "09", label: "09 — September" },
  { id: "10", label: "10 — Oktober" },
  { id: "11", label: "11 — November" },
  { id: "12", label: "12 — Dezember" },
];

const STATUS_LABEL = {
  vorschau: "Vorschau",
  vorschau_gesperrt: "Vorschau (gesperrt)",
  laeuft: "Läuft",
  abgeschlossen: "Abgeschlossen",
  fehlgeschlagen: "Fehlgeschlagen",
  teilweise: "Teilweise fehlerhaft",
  offen: "Offen",
  in_arbeit: "In Arbeit",
  klaerung_erforderlich: "Klärung erforderlich",
  erledigt: "Erledigt",
  wiederholung_geplant: "Wiederholung geplant",
  geklaert: "Geklärt",
  leerlauf: "Bereit",
};

const STATUS_TON = {
  vorschau: "accent",
  vorschau_gesperrt: "neutral",
  laeuft: "accent",
  abgeschlossen: "ok",
  fehlgeschlagen: "danger",
  teilweise: "warn",
  offen: "warn",
  in_arbeit: "accent",
  klaerung_erforderlich: "warn",
  erledigt: "ok",
  wiederholung_geplant: "accent",
  geklaert: "ok",
  leerlauf: "neutral",
};

/** Normalisiert einen Archiveintrag (inkl. `archivSuchen`-Rückgabeformat). */
export function archivEintragNormalisieren(d) {
  if (!d || typeof d !== "object") return null;
  const id = d.archId || d.id || "";
  const rechnungsNummer = d.rechnungNummer || d.rechnungsNummer || id;
  const monatNorm = d.monat !== undefined && d.monat !== null && String(d.monat).trim()
    ? String(d.monat).trim().padStart(2, "0")
    : "";
  const zeitraum = d.zeitraum || (d.jahr && monatNorm ? `${String(d.jahr).trim()}-${monatNorm}` : "");
  return {
    ...d,
    id,
    mandantId: d.mandantId || "",
    rechnungsNummer,
    kunde: d.kunde || d.mandantId || "—",
    vertragId: d.vertragId || "—",
    zeitraum,
    version: d.version || 1,
    bruttoEuro: d.bruttoEuro !== undefined && d.bruttoEuro !== null ? d.bruttoEuro : null,
    sha256: d.pdfSha256 || d.sha256 || "",
    status: d.status || "abgeschlossen",
  };
}

/** Normalisiert Laufdaten inklusive echtem `RECHNUNGSLAUF_TEST_KEY`-Format (`laeufe: { [monat]: lauf }`). */
export function laeufeAusApiNormalisieren(laufDaten) {
  if (!laufDaten || typeof laufDaten !== "object") {
    return { aktiverLauf: null, laeufe: [], kundenfehler: [] };
  }
  let laeufe = [];
  if (Array.isArray(laufDaten.laeufe)) {
    laeufe = laufDaten.laeufe;
  } else if (laufDaten.test && laufDaten.test.laeufe && typeof laufDaten.test.laeufe === "object" && !Array.isArray(laufDaten.test.laeufe)) {
    laeufe = Object.entries(laufDaten.test.laeufe)
      .filter(([, lauf]) => lauf && typeof lauf === "object")
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([monat, lauf]) => {
        const kundenMap = lauf.kunden && typeof lauf.kunden === "object" && !Array.isArray(lauf.kunden) ? lauf.kunden : {};
        const werte = Object.values(kundenMap).filter((k) => k && typeof k === "object");
        const verarbeitet = werte.filter((k) => (
          k.status === "erstellt" || k.status === "uebersprungen" || k.status === "abgeschlossen"
        )).length;
        const fehlerAnzahl = werte.filter((k) => k.status === "fehler").length;
        const walStatus = lauf.walStatus
          || (lauf.status === "abgeschlossen" ? "abgeschlossen" : (lauf.lease ? "laeuft" : "leerlauf"));
        return {
          id: lauf.ausfuehrungsId || `test-${monat}`,
          monat: lauf.monat || monat,
          modus: lauf.modus || "test",
          abrechnungstag: lauf.abrechnungstag || null,
          anzahl: werte.length,
          verarbeitet,
          gesamt: werte.length,
          fehlerAnzahl,
          status: lauf.status || "offen",
          walStatus,
          zeitpunkt: lauf.abgeschlossenAm || lauf.gestartetAm || "",
          kunden: kundenMap,
        };
      });
  } else if (laufDaten.test && Array.isArray(laufDaten.test.monate)) {
    laeufe = laufDaten.test.monate;
  }

  let kundenfehler = Array.isArray(laufDaten.kundenfehler) ? laufDaten.kundenfehler : [];
  if (kundenfehler.length === 0) {
    const gesammelt = [];
    for (const lauf of laeufe) {
      if (!lauf || !lauf.kunden || typeof lauf.kunden !== "object") continue;
      for (const k of Object.values(lauf.kunden)) {
        if (!k || typeof k !== "object") continue;
        if (k.status === "fehler" || k.fehlerCode) {
          gesammelt.push({
            laufId: lauf.id,
            monat: lauf.monat || "",
            kundenId: k.mandantId || k.kundenId || "",
            kunde: k.kunde || k.mandantId || k.kundenId || "",
            raum: k.raum || "",
            fehlerCode: k.fehlerCode || "FEHLER",
            versuche: k.versuche || 1,
            meldung: k.fehler || k.meldung || "",
          });
        }
      }
    }
    kundenfehler = gesammelt;
  }

  const aktiverLauf = laufDaten.aktiverLauf || (laeufe.length > 0
    ? {
        id: laeufe[0].id,
        status: laeufe[0].status || "leerlauf",
        walStatus: laeufe[0].walStatus || "leerlauf",
        verarbeitet: Number(laeufe[0].verarbeitet) || 0,
        gesamt: Number(laeufe[0].gesamt ?? laeufe[0].anzahl) || 0,
        zeitpunkt: laeufe[0].zeitpunkt || "",
      }
    : null);

  return { aktiverLauf, laeufe, kundenfehler };
}

function euroEingabeZuCent(roh) {
  const sauber = String(roh || "").trim().replace(/\s+/g, "");
  if (!sauber) return null;
  let norm;
  if (sauber.includes(",") && sauber.includes(".")) {
    norm = sauber.lastIndexOf(",") > sauber.lastIndexOf(".")
      ? sauber.replace(/\./g, "").replace(",", ".")
      : sauber.replace(/,/g, "");
  } else if (sauber.includes(",")) {
    norm = sauber.replace(",", ".");
  } else {
    norm = sauber;
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(norm);
  if (!m) return null;
  const euro = BigInt(m[1]);
  const cent = BigInt((m[2] || "").padEnd(2, "0"));
  const gesamt = euro * 100n + cent;
  if (gesamt <= 0n || gesamt > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(gesamt);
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

function tonFuer(status) {
  return STATUS_TON[status] || "neutral";
}

function labelFuer(status) {
  return STATUS_LABEL[status] || String(status || "Unbekannt");
}

function shaKurz(hash) {
  if (typeof hash !== "string" || !hash) return "—";
  return hash.length > 16 ? `${hash.slice(0, 12)}…${hash.slice(-6)}` : hash;
}

function euroText(wert) {
  const n = Number(wert);
  return euroFormat(Number.isFinite(n) ? n : 0);
}

function antwortZuBlob(payload, jsonRes) {
  if (payload && payload.kodierung === "base64" && typeof payload.inhaltBase64 === "string") {
    const bin = atob(payload.inhaltBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: payload.mime || "application/octet-stream" });
  }
  if (payload && payload.kodierung === "utf8" && typeof payload.inhalt === "string") {
    return new Blob([payload.inhalt], { type: payload.mime || "text/plain; charset=utf-8" });
  }
  return jsonRes.blob();
}

function standardDaten() {
  return {
    aktiverLauf: null,
    laeufe: [],
    kundenfehler: [],
    ausnahmen: [],
    archiv: [],
    versand: null,
    schalter: {
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
    },
  };
}

export function RechnungslaufArchivPanel({
  initialDaten = null,
  headers = null,
  demo = false,
  standardMonat = "",
  mandantId = "",
  apiBase = "/api/abrechnung",
  bereich = "alle",
  onDatenGeaendert = null,
}) {
  const basisId = useId();
  const basisPfad = sichererApiBasisPfad(apiBase);
  const istDemo = demo === true || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const hatInitialDaten = initialDaten !== null && initialDaten !== undefined;

  const [daten, setDaten] = useState(() => {
    if (!initialDaten) return standardDaten();
    const norm = laeufeAusApiNormalisieren(initialDaten);
    return {
      ...standardDaten(),
      ...initialDaten,
      aktiverLauf: norm.aktiverLauf,
      laeufe: norm.laeufe,
      kundenfehler: norm.kundenfehler,
      versand: initialDaten.versand || null,
    };
  });
  const [ladeStatus, setLadeStatus] = useState(istDemo ? "demo" : "bereit");
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);

  const [laufMonat, setLaufMonat] = useState(standardMonat || "");
  const [laufMonatManuell, setLaufMonatManuell] = useState(false);
  const [abrechnungstag, setAbrechnungstag] = useState("1");
  const [zweifaktorCode, setZweifaktorCode] = useState("");

  useEffect(() => {
    if (!laufMonatManuell) {
      setLaufMonat(standardMonat || "");
    }
  }, [standardMonat, laufMonatManuell]);

  const [filterMandant, setFilterMandant] = useState(mandantId || "");
  const [filterKunde, setFilterKunde] = useState("");
  const [filterVertrag, setFilterVertrag] = useState("");
  const [filterJahr, setFilterJahr] = useState("");
  const [filterMonat, setFilterMonat] = useState("");
  const [dokumentNummer, setDokumentNummer] = useState("");
  const [vorschauPdf, setVorschauPdf] = useState(null);
  const [zahlungRechnungId, setZahlungRechnungId] = useState("");
  const [zahlungBetragEuro, setZahlungBetragEuro] = useState("");
  const [zahlungReferenz, setZahlungReferenz] = useState("");
  const [zahlungDatum, setZahlungDatum] = useState("");
  const [zahlungEreignisId, setZahlungEreignisId] = useState("");

  const headersRef = useRef(headers);
  headersRef.current = headers;
  const filterMandantRef = useRef(filterMandant);
  filterMandantRef.current = filterMandant;
  const filterVertragRef = useRef(filterVertrag);
  filterVertragRef.current = filterVertrag;
  const filterJahrRef = useRef(filterJahr);
  filterJahrRef.current = filterJahr;
  const filterMonatRef = useRef(filterMonat);
  filterMonatRef.current = filterMonat;
  const vorschauUrlRef = useRef(null);

  useEffect(() => () => {
    if (vorschauUrlRef.current && typeof URL !== "undefined") {
      URL.revokeObjectURL(vorschauUrlRef.current);
      vorschauUrlRef.current = null;
    }
  }, []);

  const zeigeLaeufe = bereich === "alle" || bereich === "laeufe";
  const zeigeArchiv = bereich === "alle" || bereich === "archiv";
  const liveFreigegeben = AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN === true;
  const versandFreigegeben = AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN === true;

  const archivQueryBauen = useCallback((override = {}) => {
    const dokQuery = new URLSearchParams();
    const effMandantId = (override.mandantId !== undefined ? override.mandantId : (filterMandantRef.current || mandantId || "")).trim();
    const effVertragId = (override.vertragId !== undefined ? override.vertragId : (filterVertragRef.current || "")).trim();
    const effJahr = (override.jahr !== undefined ? override.jahr : (filterJahrRef.current || "")).trim();
    const effMonat = (override.monat !== undefined ? override.monat : (filterMonatRef.current || "")).trim();
    if (effMandantId) dokQuery.set("mandantId", effMandantId);
    if (effVertragId) dokQuery.set("vertragId", effVertragId);
    if (effJahr) dokQuery.set("jahr", effJahr);
    if (effMonat) dokQuery.set("monat", effMonat);
    return `${basisPfad}/dokumente${dokQuery.toString() ? `?${dokQuery.toString()}` : ""}`;
  }, [basisPfad, mandantId]);

  const laden = useCallback(async () => {
    if (istDemo || hatInitialDaten) return;
    setLadeStatus("laedt");
    setFehler(null);
    try {
      const kopf = sitzungsKopf(headersRef.current);
      const dokPfad = archivQueryBauen();
      const anfragen = [
        fetch(`${basisPfad}/rechnungslauf`, { headers: kopf, credentials: "same-origin" }),
        fetch(`${basisPfad}/ausnahmen`, { headers: kopf, credentials: "same-origin" }),
        fetch(dokPfad, { headers: kopf, credentials: "same-origin" }),
      ];
      if (zeigeArchiv) {
        anfragen.push(fetch(`${basisPfad}/dokumente?ansicht=versandstatus`, { headers: kopf, credentials: "same-origin" }));
      }
      const antworten = await Promise.all(anfragen);
      const [laufRes, ausnRes, dokRes, versandRes] = antworten;
      const [laufJson, ausnJson, dokJson, versandJson] = await Promise.all([
        laufRes.json().catch(() => null),
        ausnRes.json().catch(() => null),
        dokRes.json().catch(() => null),
        versandRes ? versandRes.json().catch(() => null) : Promise.resolve(null),
      ]);
      if (!laufRes.ok || !laufJson || laufJson.ok === false) {
        throw new Error((laufJson && laufJson.fehler) || "Rechnungsläufe konnten nicht geladen werden.");
      }
      if (!ausnRes.ok || !ausnJson || ausnJson.ok === false) {
        throw new Error((ausnJson && ausnJson.fehler) || "Ausnahmen konnten nicht geladen werden.");
      }
      if (!dokRes.ok || !dokJson || dokJson.ok === false) {
        throw new Error((dokJson && dokJson.fehler) || "Archiv konnte nicht geladen werden.");
      }
      const laufDaten = laufJson.daten && typeof laufJson.daten === "object" ? laufJson.daten : laufJson;
      const ausnDaten = ausnJson.daten && typeof ausnJson.daten === "object" ? ausnJson.daten : ausnJson;
      const dokDaten = dokJson.daten && typeof dokJson.daten === "object" ? dokJson.daten : dokJson;
      const versandDaten = versandRes && versandRes.ok && versandJson && versandJson.ok !== false
        ? (versandJson.daten && typeof versandJson.daten === "object" ? versandJson.daten : versandJson)
        : null;
      const normLaeufe = laeufeAusApiNormalisieren(laufDaten);
      setDaten({
        aktiverLauf: normLaeufe.aktiverLauf,
        laeufe: normLaeufe.laeufe,
        kundenfehler: normLaeufe.kundenfehler,
        ausnahmen: Array.isArray(ausnDaten.eintraege) ? ausnDaten.eintraege : [],
        archiv: Array.isArray(dokDaten.eintraege)
          ? dokDaten.eintraege.map(archivEintragNormalisieren).filter(Boolean)
          : [],
        versand: versandDaten,
        schalter: laufJson.sperren || {
          AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
          AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
        },
      });
      setLadeStatus("geladen");
    } catch (e) {
      setLadeStatus("fehler");
      setFehler(e.message || "Rechnungsläufe und Archiv konnten nicht geladen werden.");
    }
  }, [archivQueryBauen, basisPfad, istDemo, hatInitialDaten, zeigeArchiv]);

  useEffect(() => {
    if (!istDemo && !hatInitialDaten) laden();
  }, [istDemo, hatInitialDaten, laden]);

  const rechnungslaufStarten = async (zielModus) => {
    if (istDemo || laeuft) return;
    const istTestLauf = zielModus === "test";
    const tagNum = Number(abrechnungstag);
    if (!Number.isInteger(tagNum) || tagNum < 1 || tagNum > 28) {
      setFehler("Bitte einen Abrechnungstag zwischen 1 und 28 wählen.");
      return;
    }
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const nutzlast = istTestLauf
        ? {
            aktion: "testlauf",
            monat: laufMonat || undefined,
            abrechnungstag: tagNum,
            modus: "test",
            vorschau: false,
            zweifaktorCode: zweifaktorCode.trim() || undefined,
          }
        : {
            aktion: "vorschau",
            monat: laufMonat || undefined,
            abrechnungstag: tagNum,
            modus: "vorschau",
            zweifaktorCode: zweifaktorCode.trim() || undefined,
          };
      const res = await fetch(`${basisPfad}/rechnungslauf`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify(nutzlast),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false || (json.daten && json.daten.ok === false)) {
        throw new Error(
          (json && json.daten && json.daten.fehler)
          || (json && json.fehler)
          || (istTestLauf
            ? "Test-Rechnungslauf konnte nicht gestartet werden."
            : "Vorschau-Rechnungslauf konnte nicht gestartet werden."),
        );
      }
      const erg = json.daten && typeof json.daten === "object" ? json.daten : json;
      const laufKennung = erg.ausfuehrungsId || erg.lauf?.id || json.vorgangId || "";
      setZweifaktorCode("");
      if (istTestLauf) {
        const erstellt = typeof erg.erstellt === "number" && Number.isFinite(erg.erstellt) ? erg.erstellt : null;
        const bereitsErledigt = typeof erg.bereitsErledigt === "number" && Number.isFinite(erg.bereitsErledigt) && erg.bereitsErledigt > 0
          ? erg.bereitsErledigt
          : 0;
        const fehlerAnz = typeof erg.fehler === "number" && Number.isFinite(erg.fehler) && erg.fehler > 0
          ? erg.fehler
          : 0;
        const fehlerTeil = fehlerAnz ? `, ${fehlerAnz} Fehler` : "";
        let zusammenfassung;
        if (erstellt !== null && bereitsErledigt > 0) {
          const neuErstellt = Math.max(0, erstellt - bereitsErledigt);
          zusammenfassung = ` (${neuErstellt} neue TEST-Rechnung(en) erstellt, ${bereitsErledigt} bereits erledigt${fehlerTeil}, kein Live-Versand)`;
        } else if (erstellt !== null) {
          zusammenfassung = ` (${erstellt} TEST-Rechnung(en) erstellt${fehlerTeil}, kein Live-Versand)`;
        } else if (bereitsErledigt > 0) {
          zusammenfassung = ` (${bereitsErledigt} bereits erledigt${fehlerTeil}, kein Live-Versand)`;
        } else {
          zusammenfassung = ` erstellt (TEST-*${fehlerTeil}, kein Live-Versand)`;
        }
        setMeldung(`Test-Rechnungslauf ${laufKennung}${zusammenfassung}.`);
        if (typeof onDatenGeaendert === "function") onDatenGeaendert();
      } else {
        setMeldung(`Trockenlauf ${laufKennung} erstellt (keine Live-Erstellung, kein Versand).`);
      }
      await laden();
    } catch (e) {
      setFehler(
        e.message
        || (istTestLauf
          ? "Test-Rechnungslauf konnte nicht gestartet werden."
          : "Vorschau-Rechnungslauf konnte nicht gestartet werden."),
      );
    } finally {
      setLaeuft(false);
    }
  };

  const vorschauStarten = async (ev) => {
    ev.preventDefault();
    await rechnungslaufStarten("vorschau");
  };

  const testlaufStarten = async () => {
    await rechnungslaufStarten("test");
  };

  const kundenRetry = async (laufId, kundenId, raum = "", fehlerMonat = "") => {
    if (istDemo) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${basisPfad}/rechnungslauf`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "einzelkunde",
          modus: "test",
          monat: fehlerMonat || laufMonat || undefined,
          laufId,
          kunde: { raum, mandantId: kundenId },
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Gezielter Wiederholungsversuch fehlgeschlagen.");
      }
      setZweifaktorCode("");
      setMeldung(`Wiederholungsversuch für ${kundenId} vorgemerkt.`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Gezielter Wiederholungsversuch fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const ausnahmeStatusSetzen = async (ausnahmeId, zielStatus) => {
    if (istDemo) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    const aktion = zielStatus === "erledigt"
      ? "erledigen"
      : (zielStatus === "klaerung_erforderlich" ? "klaerung" : "wiederholen");
    try {
      const res = await fetch(`${basisPfad}/ausnahmen`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion,
          ausnahmeId,
          status: zielStatus,
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Status der Ausnahme konnte nicht aktualisiert werden.");
      }
      setZweifaktorCode("");
      setMeldung(`Ausnahme ${ausnahmeId} auf „${labelFuer(zielStatus)}“ gesetzt.`);
      await laden();
    } catch (e) {
      setFehler(e.message || "Status der Ausnahme konnte nicht aktualisiert werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const antwortZuDatei = async (res, dateinameFallback) => {
    const contentType = res.headers && typeof res.headers.get === "function"
      ? (res.headers.get("content-type") || "")
      : "";
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      throw new Error((json && json.fehler) || "Dokument konnte nicht geladen werden.");
    }
    if (contentType.includes("application/json")) {
      const json = await res.json().catch(() => null);
      if (!json || json.ok === false) {
        throw new Error((json && json.fehler) || "Dokument konnte nicht geladen werden.");
      }
      const payload = json.daten && typeof json.daten === "object" ? json.daten : json;
      const blob = await antwortZuBlob(payload, res);
      const zielName = payload && typeof payload.dateiname === "string" && payload.dateiname
        ? payload.dateiname
        : dateinameFallback;
      return { blob, dateiname: zielName, payload };
    }
    return { blob: await res.blob(), dateiname: dateinameFallback, payload: null };
  };

  const dokumentLaden = async (pfad, dateinameFallback, optionen = {}) => {
    if (istDemo || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const methode = optionen.methode || "GET";
      const res = await fetch(`${basisPfad}${pfad}`, {
        method: methode,
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        ...(methode === "POST" ? { body: JSON.stringify(optionen.body || {}) } : {}),
      });
      const { blob, dateiname } = await antwortZuDatei(res, dateinameFallback);
      if (typeof URL === "undefined" || typeof document === "undefined") return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = dateinameSicher(dateiname, "dokument.bin");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setFehler(e.message || "Dokument konnte nicht heruntergeladen werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const pdfVorschauSchliessen = () => {
    if (vorschauUrlRef.current && typeof URL !== "undefined") {
      URL.revokeObjectURL(vorschauUrlRef.current);
      vorschauUrlRef.current = null;
    }
    setVorschauPdf(null);
  };

  const pdfVorschauOeffnen = async (pfad, titel) => {
    if (istDemo || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    try {
      const res = await fetch(`${basisPfad}${pfad}`, {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const { blob, payload } = await antwortZuDatei(res, "vorschau.pdf");
      if (typeof URL === "undefined") return;
      if (vorschauUrlRef.current) URL.revokeObjectURL(vorschauUrlRef.current);
      const url = URL.createObjectURL(blob);
      vorschauUrlRef.current = url;
      setVorschauPdf({
        url,
        titel,
        sha256: payload && typeof payload.sha256 === "string"
          ? payload.sha256
          : (payload?.metadaten?.pdfSha256 || ""),
        quelle: payload && payload.quelle === "archiv" ? "Archiv" : "Direkt erzeugt",
      });
    } catch (e) {
      setFehler(e.message || "PDF-Vorschau konnte nicht geladen werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const dokumentErzeugen = async () => {
    const nummer = dokumentNummer.trim();
    if (istDemo || laeuft || !nummer) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const res = await fetch(`${basisPfad}/dokumente`, {
        method: "POST",
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
        body: JSON.stringify({
          aktion: "erzeugen",
          rechnungNummer: nummer,
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "PDF und XRechnung konnten nicht erzeugt werden.");
      }
      const erg = json.daten && typeof json.daten === "object" ? json.daten : json;
      setZweifaktorCode("");
      setMeldung(`PDF und XRechnung für ${nummer} archiviert (Version ${erg.version || 1}, SHA-256: ${shaKurz(erg.pdfSha256)}).`);
      await laden();
    } catch (e) {
      setFehler(e.message || "PDF und XRechnung konnten nicht erzeugt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const archivSuchenAusfuehren = async () => {
    if (istDemo || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const dokRes = await fetch(archivQueryBauen(), {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const dokJson = await dokRes.json().catch(() => null);
      if (!dokRes.ok || !dokJson || dokJson.ok === false) {
        throw new Error((dokJson && dokJson.fehler) || "Archivsuche fehlgeschlagen.");
      }
      const dokDaten = dokJson.daten && typeof dokJson.daten === "object" ? dokJson.daten : dokJson;
      const eintraege = Array.isArray(dokDaten.eintraege)
        ? dokDaten.eintraege.map(archivEintragNormalisieren).filter(Boolean)
        : [];
      setDaten((alt) => ({ ...alt, archiv: eintraege }));
      setMeldung(`${eintraege.length} Archivdokument(e) geladen.`);
    } catch (e) {
      setFehler(e.message || "Archivsuche fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const versandstatusPruefen = async () => {
    if (istDemo || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    setMeldung(null);
    try {
      const q = new URLSearchParams({ ansicht: "versandstatus" });
      const effMandant = (filterMandant.trim() || mandantId || "").trim();
      const effNummer = dokumentNummer.trim();
      if (effMandant && effNummer) {
        q.set("mandantId", effMandant);
        q.set("rechnungNummer", effNummer);
      }
      const res = await fetch(`${basisPfad}/dokumente?${q.toString()}`, {
        headers: sitzungsKopf(headersRef.current),
        credentials: "same-origin",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Versandstatus konnte nicht geladen werden.");
      }
      const versandDaten = json.daten && typeof json.daten === "object" ? json.daten : json;
      setDaten((alt) => ({ ...alt, versand: versandDaten }));
      const einzelHinweis = effNummer && !effMandant
        ? " Hinweis: Für den Status einer einzelnen Rechnung zusätzlich „Mandant filtern“ angeben."
        : "";
      setMeldung(`Versandstatus aktualisiert (Live-Versand bleibt gesperrt).${einzelHinweis}`);
    } catch (e) {
      setFehler(e.message || "Versandstatus konnte nicht geladen werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const testZahlungErfassen = async (ev) => {
    ev.preventDefault();
    if (istDemo || laeuft) return;
    const betragCent = euroEingabeZuCent(zahlungBetragEuro);
    if (!zahlungRechnungId.trim() || !zahlungReferenz.trim() || !betragCent) {
      setFehler("Bitte Rechnungs-ID, positiven Betrag (EUR) und Referenz angeben.");
      return;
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
          aktion: "zahlung",
          modus: "test",
          quelle: "manuell",
          rechnungId: zahlungRechnungId.trim(),
          betragCent,
          referenz: zahlungReferenz.trim(),
          ...(zahlungDatum.trim() ? { datum: zahlungDatum.trim() } : {}),
          ...(zahlungEreignisId.trim() ? { ereignisId: zahlungEreignisId.trim() } : {}),
          zweifaktorCode: zweifaktorCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.fehler) || "Testzahlung konnte nicht verbucht werden.");
      }
      const erg = json.daten && typeof json.daten === "object" ? json.daten : json;
      setZweifaktorCode("");
      setZahlungBetragEuro("");
      setZahlungReferenz("");
      setZahlungEreignisId("");
      setMeldung(`Testzahlung erfasst (Beleg ${erg.buchung?.id || "gespeichert"}, Status: ${erg.saldo?.status || "aktualisiert"}).`);
      if (typeof onDatenGeaendert === "function") onDatenGeaendert();
    } catch (e) {
      setFehler(e.message || "Testzahlung konnte nicht verbucht werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const aktiverLauf = daten.aktiverLauf || null;
  const laeufe = Array.isArray(daten.laeufe) ? daten.laeufe : [];
  const kundenfehler = Array.isArray(daten.kundenfehler) ? daten.kundenfehler : [];
  const ausnahmen = Array.isArray(daten.ausnahmen) ? daten.ausnahmen : [];
  const archivRoh = Array.isArray(daten.archiv)
    ? daten.archiv.map(archivEintragNormalisieren).filter(Boolean)
    : [];

  const mandantNorm = filterMandant.trim().toLowerCase();
  const kundeNorm = filterKunde.trim().toLowerCase();
  const vertragNorm = filterVertrag.trim().toLowerCase();
  const jahrNorm = filterJahr.trim();
  const archivGefiltert = archivRoh.filter((d) => {
    if (!d || typeof d !== "object") return false;
    if (mandantNorm && !String(d.mandantId || d.kunde || "").toLowerCase().includes(mandantNorm)) return false;
    if (kundeNorm && !String(d.kunde || "").toLowerCase().includes(kundeNorm)) return false;
    if (vertragNorm && !String(d.vertragId || "").toLowerCase().includes(vertragNorm)) return false;
    const zeitraum = String(d.zeitraum || "");
    if (jahrNorm && !zeitraum.startsWith(jahrNorm)) return false;
    if (filterMonat && zeitraum.slice(5, 7) !== filterMonat) return false;
    return true;
  });

  const fortschrittGesamt = Number(aktiverLauf?.gesamt) > 0 ? Number(aktiverLauf.gesamt) : 0;
  const fortschrittWert = Math.min(Number(aktiverLauf?.verarbeitet) || 0, fortschrittGesamt || 0);

  const zipAuftrag = {
    aktion: "zip",
    ...(filterMandant.trim() ? { mandantId: filterMandant.trim() } : (mandantId.trim() ? { mandantId: mandantId.trim() } : {})),
    ...(filterVertrag.trim() ? { vertragId: filterVertrag.trim() } : {}),
    ...(jahrNorm ? { jahr: jahrNorm } : {}),
    ...(filterMonat ? { monat: filterMonat } : {}),
    ...(zweifaktorCode.trim() ? { zweifaktorCode: zweifaktorCode.trim() } : {}),
  };
  const versandVoraus = daten.versand && daten.versand.voraussetzungen && typeof daten.versand.voraussetzungen === "object"
    ? daten.versand.voraussetzungen
    : null;
  const versandEnv = versandVoraus && versandVoraus.erforderlicheUmgebungsvariablen && typeof versandVoraus.erforderlicheUmgebungsvariablen === "object"
    ? versandVoraus.erforderlicheUmgebungsvariablen
    : null;
  const versandEinzel = daten.versand && daten.versand.status && typeof daten.versand.status === "object"
    ? daten.versand.status
    : null;

  return (
    <Card className="c15-abr-karte">
      <CardHead>
        {bereich === "archiv"
          ? "Rechnungsarchiv & Dokumente"
          : bereich === "laeufe"
            ? "Rechnungsläufe & Ausnahmen (Vorschau / gesperrt)"
            : "Rechnungsläufe, Archiv & Ausnahmen"}
      </CardHead>

      <div className="c15-abr-kopf">
        <div className="c15-abr-kopf-gruppe">
          <Pill tone={liveFreigegeben ? "danger" : "ok"}>
            {`AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: ${liveFreigegeben ? "offen" : "geschlossen"}`}
          </Pill>
          <Pill tone="neutral">{liveFreigegeben ? "Live" : "Nur Vorschau / LIVE_GESPERRT"}</Pill>
        </div>
        {!istDemo && !hatInitialDaten && (
          <Btn size="sm" kind="quiet" disabled={laeuft || ladeStatus === "laedt"} onClick={laden}>
            Aktualisieren
          </Btn>
        )}
      </div>

      {istDemo && (
        <p className="c15-abr-hinweis" role="status">
          Demo-Ansicht: Keine Serverabfragen und keine Live-Rechnungsläufe. Alle Sperren sind geschlossen.
        </p>
      )}
      {fehler && <p className="c15-abr-fehler" role="alert">{fehler}</p>}
      {meldung && <p className="c15-abr-ok" role="status" aria-live="polite">{meldung}</p>}

      {zeigeLaeufe && (
        <>
          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-lauf-steuerung`}>
            <h3 id={`${basisId}-lauf-steuerung`} className="c15-abr-titel">
              Rechnungslauf planen (Vorschau / Testlauf)
            </h3>
            <form className="c15-abr-form" onSubmit={vorschauStarten}>
              <div className="c15-abr-form-reihe">
                <Field label="Abrechnungsmonat">
                  <Inp
                    type="month"
                    value={laufMonat}
                    disabled={istDemo}
                    onChange={(e) => {
                      setLaufMonatManuell(true);
                      setLaufMonat(e.target.value);
                    }}
                  />
                </Field>
                <Field label="Abrechnungstag (1–28)">
                  <Inp
                    type="number"
                    min={1}
                    max={28}
                    value={abrechnungstag}
                    disabled={istDemo}
                    onChange={(e) => setAbrechnungstag(e.target.value)}
                  />
                </Field>
                {!istDemo && (
                  <Field label="2FA-Bestätigungscode">
                    <Inp
                      {...CODEFELD}
                      value={zweifaktorCode}
                      maxLength={16}
                      placeholder="6-stelliger Code"
                      onChange={(e) => setZweifaktorCode(e.target.value)}
                    />
                  </Field>
                )}
              </div>
              <div className="c15-abr-aktionen">
                <Btn type="submit" size="sm" disabled={istDemo || laeuft} aria-busy={laeuft ? "true" : undefined}>
                  Vorschau / Trockenlauf starten
                </Btn>
                <Btn
                  type="button"
                  size="sm"
                  kind="primary"
                  disabled={istDemo || laeuft}
                  aria-busy={laeuft ? "true" : undefined}
                  onClick={testlaufStarten}
                >
                  Test-Rechnungslauf starten (TEST-*)
                </Btn>
                <Btn type="button" size="sm" kind="quiet" disabled>
                  Live-Rechnungslauf gesperrt (LIVE_GESPERRT)
                </Btn>
              </div>
            </form>
          </section>

          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-wal`}>
            <h3 id={`${basisId}-wal`} className="c15-abr-titel">
              Fortschritt &amp; WAL-Status
            </h3>
            <div className="c15-abr-kpis">
              <div className="c15-abr-kachel">
                <span className="c15-abr-kachel-label">Aktiver / letzter Lauf</span>
                <span className="c15-abr-kachel-wert">{aktiverLauf?.id || "Kein Lauf"}</span>
                <Pill tone={tonFuer(aktiverLauf?.status || "leerlauf")}>
                  {labelFuer(aktiverLauf?.status || "leerlauf")}
                </Pill>
              </div>
              <div className="c15-abr-kachel">
                <span className="c15-abr-kachel-label">WAL-Status</span>
                <span className="c15-abr-kachel-wert">{labelFuer(aktiverLauf?.walStatus || "leerlauf")}</span>
                <span className="c15-abr-kachel-sub">{aktiverLauf?.zeitpunkt || "Noch keine Protokolldatei"}</span>
              </div>
              <div className="c15-abr-kachel">
                <span className="c15-abr-kachel-label">Fortschritt</span>
                <span className="c15-abr-kachel-wert">{`${fortschrittWert} / ${fortschrittGesamt}`}</span>
                <progress
                  className="c15-abr-fortschritt"
                  aria-label="Fortschritt des Rechnungslaufs"
                  value={fortschrittWert}
                  max={fortschrittGesamt || 1}
                />
              </div>
            </div>

            {laeufe.length > 0 && (
              <div className="c15-abr-liste">
                {laeufe.map((lauf) => (
                  <div key={lauf.id} className="c15-abr-zeile">
                    <div className="c15-abr-zeile-info">
                      <strong>{`${lauf.id} · ${lauf.monat || "—"}`}</strong>
                      <span className="c15-abr-zeile-meta">
                        {`Tag ${lauf.abrechnungstag || "—"} · ${lauf.anzahl || 0} Kunden · WAL: ${labelFuer(lauf.walStatus || "leerlauf")}`}
                      </span>
                    </div>
                    <Pill tone={tonFuer(lauf.status)}>{labelFuer(lauf.status)}</Pill>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-kundenfehler`}>
            <h3 id={`${basisId}-kundenfehler`} className="c15-abr-titel">
              Kundenbezogene Fehlerliste &amp; gezielter Retry
            </h3>
            {kundenfehler.length === 0 ? (
              <p className="c15-abr-hinweis">Keine kundenbezogenen Fehler im aktuellen Lauf.</p>
            ) : (
              <div className="c15-abr-liste">
                {kundenfehler.map((kf) => (
                  <div key={`${kf.laufId}-${kf.kundenId}`} className="c15-abr-zeile">
                    <div className="c15-abr-zeile-info">
                      <strong>{kf.kunde || kf.kundenId}</strong>
                      <span className="c15-abr-zeile-meta">
                        {`Lauf ${kf.laufId} · Code: ${kf.fehlerCode || "FEHLER"} · Versuche: ${kf.versuche || 1} · ${kf.meldung || ""}`}
                      </span>
                    </div>
                    <div className="c15-abr-aktionen">
                      <Pill tone="danger">{kf.fehlerCode || "Fehler"}</Pill>
                      <Btn
                        type="button"
                        size="sm"
                        disabled={istDemo || laeuft}
                        onClick={() => kundenRetry(kf.laufId, kf.kundenId, kf.raum, kf.monat)}
                      >
                        Erneut versuchen
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="c15-abr-bereich" aria-labelledby={`${basisId}-ausnahmen`}>
            <h3 id={`${basisId}-ausnahmen`} className="c15-abr-titel">
              Ausnahmen &amp; fehlgeschlagene Vorgänge
            </h3>
            {ausnahmen.length === 0 ? (
              <p className="c15-abr-hinweis">Keine offenen Ausnahmen in der Warteschlange.</p>
            ) : (
              <div className="c15-abr-liste">
                {ausnahmen.map((ax) => (
                  <div key={ax.id} className="c15-abr-zeile">
                    <div className="c15-abr-zeile-info">
                      <strong>{`${ax.typ || "Vorgang"} · ${ax.kunde || ax.id}`}</strong>
                      <span className="c15-abr-zeile-meta">
                        {`${ax.zeitpunkt || "—"} · ${ax.fehlerCode || "—"} · ${ax.meldung || ""}`}
                      </span>
                    </div>
                    <div className="c15-abr-aktionen">
                      <Pill tone={tonFuer(ax.status)}>{labelFuer(ax.status)}</Pill>
                      <Btn
                        type="button"
                        size="sm"
                        kind="quiet"
                        disabled={istDemo || laeuft || ax.status === "erledigt" || ax.status === "in_arbeit" || ax.status === "klaerung_erforderlich" || ax.status === "wiederholung_geplant"}
                        onClick={() => ausnahmeStatusSetzen(ax.id, "wiederholung_geplant")}
                      >
                        Retry planen
                      </Btn>
                      <Btn
                        type="button"
                        size="sm"
                        kind="quiet"
                        disabled={istDemo || laeuft || ax.status === "erledigt"}
                        onClick={() => ausnahmeStatusSetzen(ax.id, "erledigt")}
                      >
                        Als erledigt markieren
                      </Btn>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {zeigeArchiv && (
        <section className="c15-abr-bereich" aria-labelledby={`${basisId}-archiv`}>
          <h3 id={`${basisId}-archiv`} className="c15-abr-titel">
            Rechnungsarchiv (Versionen, SHA-256 &amp; Downloads)
          </h3>
          <div className="c15-abr-form-reihe">
            <Field label="Mandant filtern">
              <Inp
                value={filterMandant}
                placeholder="Mandant-ID (leer = alle)"
                onChange={(e) => setFilterMandant(e.target.value)}
              />
            </Field>
            <Field label="Kunde filtern">
              <Inp
                value={filterKunde}
                placeholder="Name oder ID"
                onChange={(e) => setFilterKunde(e.target.value)}
              />
            </Field>
            <Field label="Vertrag filtern">
              <Inp
                value={filterVertrag}
                placeholder="Vertragsnummer"
                onChange={(e) => setFilterVertrag(e.target.value)}
              />
            </Field>
            <Field label="Jahr">
              <Inp
                type="number"
                min={2020}
                max={2099}
                value={filterJahr}
                placeholder="JJJJ"
                onChange={(e) => setFilterJahr(e.target.value)}
              />
            </Field>
            <Field label="Monat">
              <Sel value={filterMonat} onChange={(e) => setFilterMonat(e.target.value)}>
                {MONATE.map((m) => (
                  <option key={m.id || "alle"} value={m.id}>{m.label}</option>
                ))}
              </Sel>
            </Field>
          </div>

          <div className="c15-abr-aktionen">
            <Btn
              type="button"
              size="sm"
              disabled={istDemo || laeuft}
              onClick={archivSuchenAusfuehren}
            >
              Archiv suchen
            </Btn>
            <Btn
              type="button"
              size="sm"
              kind="quiet"
              disabled={istDemo || laeuft}
              onClick={versandstatusPruefen}
            >
              Versandstatus prüfen
            </Btn>
          </div>

          <div className="c15-abr-form-reihe">
            <Field label="Rechnungsnummer (PDF & XRechnung)">
              <Inp
                value={dokumentNummer}
                disabled={istDemo}
                placeholder="z. B. TEST-2026-000001"
                onChange={(e) => setDokumentNummer(e.target.value)}
              />
            </Field>
            {!zeigeLaeufe && !istDemo && (
              <Field label="2FA-Bestätigungscode">
                <Inp
                  {...CODEFELD}
                  value={zweifaktorCode}
                  maxLength={16}
                  placeholder="6-stelliger Code"
                  onChange={(e) => setZweifaktorCode(e.target.value)}
                />
              </Field>
            )}
          </div>

          <div className="c15-abr-aktionen">
            <Btn
              type="button"
              size="sm"
              disabled={istDemo || laeuft || !dokumentNummer.trim()}
              onClick={dokumentErzeugen}
            >
              PDF &amp; XRechnung erzeugen
            </Btn>
            <Btn
              type="button"
              size="sm"
              kind="quiet"
              disabled={istDemo || laeuft || !dokumentNummer.trim()}
              onClick={() => pdfVorschauOeffnen(
                `/rechnungen?nummer=${encodeURIComponent(dokumentNummer.trim())}&format=pdf`,
                `PDF-Vorschau ${dokumentNummer.trim()}`,
              )}
            >
              PDF-Vorschau
            </Btn>
            <Btn
              type="button"
              size="sm"
              kind="quiet"
              disabled={istDemo || laeuft || !dokumentNummer.trim()}
              onClick={() => dokumentLaden(
                `/rechnungen?nummer=${encodeURIComponent(dokumentNummer.trim())}&format=pdf`,
                `${dokumentNummer.trim()}.pdf`,
              )}
            >
              PDF laden
            </Btn>
            <Btn
              type="button"
              size="sm"
              kind="quiet"
              disabled={istDemo || laeuft || !dokumentNummer.trim()}
              onClick={() => dokumentLaden(
                `/rechnungen?nummer=${encodeURIComponent(dokumentNummer.trim())}&format=xrechnung`,
                `${dokumentNummer.trim()}.xml`,
              )}
            >
              XRechnung laden
            </Btn>
            <Btn
              type="button"
              size="sm"
              disabled={istDemo || laeuft || archivGefiltert.length === 0}
              onClick={() => dokumentLaden("/dokumente", "rechnungsarchiv.zip", { methode: "POST", body: zipAuftrag })}
            >
              Batch-ZIP herunterladen
            </Btn>
          </div>

          {vorschauPdf && (
            <div className="c15-abr-vorschau" role="region" aria-label={vorschauPdf.titel}>
              <div className="c15-abr-vorschau-kopf">
                <div className="c15-abr-zeile-info">
                  <strong>{vorschauPdf.titel}</strong>
                  <span className="c15-abr-zeile-meta">
                    {`Quelle: ${vorschauPdf.quelle}${vorschauPdf.sha256 ? ` · SHA-256: ${shaKurz(vorschauPdf.sha256)}` : ""}`}
                  </span>
                </div>
                <Btn type="button" size="sm" kind="quiet" onClick={pdfVorschauSchliessen}>
                  Vorschau schließen
                </Btn>
              </div>
              <iframe
                className="c15-abr-vorschau-rahmen"
                title={vorschauPdf.titel}
                src={vorschauPdf.url}
              />
            </div>
          )}

          {archivGefiltert.length === 0 ? (
            <Leer
              titel="Keine archivierten Dokumente"
              text="Gefilterte Rechnungsdokumente erscheinen hier mit Versionsstand, SHA-256-Prüfsumme, PDF und XRechnung."
            />
          ) : (
            <div className="c15-abr-liste">
              {archivGefiltert.map((doc) => (
                <div key={`${doc.id}-v${doc.version || 1}`} className="c15-abr-zeile">
                  <div className="c15-abr-zeile-info">
                    <strong>{`${doc.rechnungsNummer || doc.id} · v${doc.version || 1}`}</strong>
                    <span className="c15-abr-zeile-meta">
                      {`${doc.kunde || "—"} · Vertrag ${doc.vertragId || "—"} · ${doc.zeitraum || "—"}${doc.bruttoEuro !== null && doc.bruttoEuro !== undefined ? ` · ${euroText(doc.bruttoEuro)}` : ""}`}
                    </span>
                    <span className="c15-abr-zeile-meta" title={doc.sha256 || ""}>
                      {`SHA-256: ${shaKurz(doc.sha256)}`}
                    </span>
                  </div>
                  <div className="c15-abr-aktionen">
                    <Pill tone={tonFuer(doc.status || "abgeschlossen")}>
                      {labelFuer(doc.status || "abgeschlossen")}
                    </Pill>
                    <Btn
                      type="button"
                      size="sm"
                      kind="quiet"
                      disabled={istDemo || laeuft}
                      onClick={() => pdfVorschauOeffnen(
                        `/dokumente?archId=${encodeURIComponent(doc.id)}&mandantId=${encodeURIComponent(doc.mandantId || filterMandant.trim() || mandantId || "")}&format=pdf`,
                        `PDF-Vorschau ${doc.rechnungsNummer || doc.id}`,
                      )}
                    >
                      Vorschau
                    </Btn>
                    <Btn
                      type="button"
                      size="sm"
                      disabled={istDemo || laeuft}
                      onClick={() => dokumentLaden(
                        `/dokumente?archId=${encodeURIComponent(doc.id)}&mandantId=${encodeURIComponent(doc.mandantId || filterMandant.trim() || mandantId || "")}&format=pdf`,
                        `${doc.rechnungsNummer || doc.id}.pdf`,
                      )}
                    >
                      PDF
                    </Btn>
                    <Btn
                      type="button"
                      size="sm"
                      kind="quiet"
                      disabled={istDemo || laeuft}
                      onClick={() => dokumentLaden(
                        `/dokumente?archId=${encodeURIComponent(doc.id)}&mandantId=${encodeURIComponent(doc.mandantId || filterMandant.trim() || mandantId || "")}&format=xrechnung`,
                        `${doc.rechnungsNummer || doc.id}.xml`,
                      )}
                    >
                      XRechnung
                    </Btn>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="c15-abr-bereich" aria-labelledby={`${basisId}-versandstatus`}>
            <h3 id={`${basisId}-versandstatus`} className="c15-abr-titel">
              Versandstatus &amp; Voraussetzungen
            </h3>
            <div className="c15-abr-kopf-gruppe">
              <Pill tone={versandFreigegeben ? "danger" : "ok"}>
                {versandFreigegeben
                  ? "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=true"
                  : "Versand gesperrt (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false)"}
              </Pill>
              <Pill tone="neutral">
                {`Mailweg: ${versandVoraus?.aktiverMailweg || "nicht abgefragt"}`}
              </Pill>
              {versandVoraus?.smtpStatus && (
                <Pill tone={versandVoraus.smtpStatus === "fehlerhaft" ? "danger" : "neutral"}>
                  {`SMTP: ${versandVoraus.smtpStatus}`}
                </Pill>
              )}
            </div>
            {versandEnv ? (
              <div className="c15-abr-liste">
                <div className="c15-abr-zeile">
                  <div className="c15-abr-zeile-info">
                    <strong>Erforderliche Umgebungsvariablen (Resend)</strong>
                    <span className="c15-abr-zeile-meta">
                      {`${Array.isArray(versandEnv.alternativResend) ? versandEnv.alternativResend.join(", ") : "—"} · Fehlend: ${Array.isArray(versandEnv.fehlendResend) && versandEnv.fehlendResend.length ? versandEnv.fehlendResend.join(", ") : "keine"}`}
                    </span>
                  </div>
                </div>
                <div className="c15-abr-zeile">
                  <div className="c15-abr-zeile-info">
                    <strong>Erforderliche Umgebungsvariablen (SMTP)</strong>
                    <span className="c15-abr-zeile-meta">
                      {`${Array.isArray(versandEnv.alternativSmtp) ? versandEnv.alternativSmtp.join(", ") : "—"} · Fehlend: ${Array.isArray(versandEnv.fehlendSmtp) && versandEnv.fehlendSmtp.length ? versandEnv.fehlendSmtp.join(", ") : "keine"}`}
                    </span>
                  </div>
                </div>
                {Array.isArray(versandEnv.optionaleSmtp) && versandEnv.optionaleSmtp.length > 0 && (
                  <p className="c15-abr-hinweis">
                    {`Optionale SMTP-Variablen: ${versandEnv.optionaleSmtp.join(", ")}`}
                  </p>
                )}
              </div>
            ) : (
              <p className="c15-abr-hinweis">
                {istDemo
                  ? "Demo-Ansicht: Keine Abfrage von Versandvoraussetzungen."
                  : "Noch keine Versandvoraussetzungen geladen. „Versandstatus prüfen“ abfragen."}
              </p>
            )}
            {versandEinzel && (
              <p className="c15-abr-hinweis" role="status">
                {`Dokumentstatus: ${versandEinzel.status || "unbekannt"} · Versuche: ${versandEinzel.versuche ?? 0} / ${versandEinzel.maxVersuche ?? "—"}${versandEinzel.empfaengerHash ? ` · Empfänger-Hash: ${shaKurz(versandEinzel.empfaengerHash)}` : ""}`}
              </p>
            )}
          </div>

          <div className="c15-abr-bereich" aria-labelledby={`${basisId}-testzahlung`}>
            <h3 id={`${basisId}-testzahlung`} className="c15-abr-titel">
              Manuelle Zahlung erfassen (nur Test / ohne Bankabruf)
            </h3>
            <form className="c15-abr-form" onSubmit={testZahlungErfassen}>
              <div className="c15-abr-form-reihe">
                <Field label="Rechnungs-ID (Zahlung)">
                  <Inp
                    value={zahlungRechnungId}
                    disabled={istDemo}
                    placeholder="z. B. TEST-2026-000001"
                    onChange={(e) => setZahlungRechnungId(e.target.value)}
                  />
                </Field>
                <Field label="Betrag (EUR)">
                  <Inp
                    value={zahlungBetragEuro}
                    disabled={istDemo}
                    inputMode="decimal"
                    placeholder="z. B. 119,00"
                    onChange={(e) => setZahlungBetragEuro(e.target.value)}
                  />
                </Field>
                <Field label="Zahlungsreferenz">
                  <Inp
                    value={zahlungReferenz}
                    disabled={istDemo}
                    placeholder="z. B. TEST-REF-001"
                    onChange={(e) => setZahlungReferenz(e.target.value)}
                  />
                </Field>
                <Field label="Buchungsdatum">
                  <Inp
                    type="date"
                    value={zahlungDatum}
                    disabled={istDemo}
                    onChange={(e) => setZahlungDatum(e.target.value)}
                  />
                </Field>
                <Field label="Ereignis-ID (optional, Idempotenz)">
                  <Inp
                    value={zahlungEreignisId}
                    disabled={istDemo}
                    placeholder="automatisch"
                    onChange={(e) => setZahlungEreignisId(e.target.value)}
                  />
                </Field>
              </div>
              <div className="c15-abr-aktionen">
                <Btn type="submit" size="sm" disabled={istDemo || laeuft}>
                  Zahlung erfassen (Test)
                </Btn>
              </div>
            </form>
          </div>
        </section>
      )}
    </Card>
  );
}
