/* ==========================================================================
   TARIFWECHSEL-KARTE (W63, Crystal 1.5 Light & Midnight Amber)

   Eigenständige, produktionsreife Komponente für Tarifstatus, Auslastung,
   interaktive Kapazitäts-/Tarifwechsel-Vorschau, Inklusivpakete und
   Jahresvorauszahlung.

   Architektur:
   - Liest ausschließlich aus src/preisgestaltung.js und src/stufen.js
     (einzige Rechenquelle: server/lib/preise.mjs — keine duplizierte Logik).
   - Keine Farb-Literale: alle Farben über C-Tokens (src/farben.js) und
     Crystal-Radien über CSS-Variablen (--v4-r-*).
   - Kein direkter Zugriff auf die Systemuhr: `stichtag` wird als Prop übergeben.

   Einbindung (z. B. in src/ansichten/einstellungen.jsx):
     import { TarifwechselKarte } from "../komponenten/tarifwechsel-karte.jsx";
     <TarifwechselKarte mandant={m} kennzahlen={{ aktiveMitarbeiter, standorte, planer }} stichtag={heute()} />
   ========================================================================== */
import { useState, useEffect, useCallback } from "react";
import { C } from "../farben.js";
import { Card, CardHead, Pill, Btn } from "../ui/bausteine.jsx";
import { NUM } from "../ui/thema.js";
import {
  PAKETE,
  PREISVERSION_1219,
  stufenFuer,
  inklusivPaketeAuswaehlen,
  inklusivPaketeVon,
} from "../stufen.js";
import { kanonischesPaket } from "../../server/lib/paketstand.mjs";
import {
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  rueckgangUnterGrenze,
  jahresVorauszahlungBerechnen,
} from "../preisgestaltung.js";
import {
  AKTUELLE_PREISVERSION,
  istVersionAb2027,
  preisversion,
  preisversionFuer,
} from "../../server/lib/preise.mjs";
import { WACHSTUMSSCHUTZ_STANDARD, wachstumsschutzBewerten, wachstumsschutzAnzeige } from "../../server/lib/wachstumsschutz.mjs";
import { eur } from "../lib/format.js";
import { heute } from "../lib/datum.js";
import { zugangsdaten } from "../speicher.js";
import "../crystal15/betreiber-mobil.css";
import "../crystal15/kaufmaennisch.css";

const paketName = (id) => {
  const kanonisch = kanonischesPaket(id);
  const treffer = PAKETE.find((p) => p.id === kanonisch);
  if (treffer) return treffer.name;
  return typeof id === "string" && id
    ? id.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
    : String(id || "");
};

const euro = (betrag) => {
  const n = Number(betrag);
  if (!Number.isFinite(n)) return "nach Angebot";
  return eur(n);
};

const euroDiff = (betrag) => {
  if (betrag === null || betrag === undefined) return "individuelles Angebot";
  const n = Number(betrag);
  if (!Number.isFinite(n)) return "individuelles Angebot";
  const vorzeichen = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${vorzeichen}${eur(Math.abs(n))} netto/Monat`;
};

const datumKurz = (iso) => {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return String(iso || "");
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
};

const tarifLabel = (id, stufen) => {
  if (id === "grosskunde") return "Großkunde (individuelles Angebot)";
  const gefunden = stufen.find((s) => s.id === id);
  return gefunden ? gefunden.name : String(id || "unbekannt");
};

const balkenTon = (ist, max) => {
  if (max === null || max === undefined || max <= 0) return C.info;
  if (ist > max) return C.danger;
  if (ist / max >= 0.85) return C.warn;
  return C.ok;
};

/** Barrierefreier Auslastungsbalken mit Klartext-Label und tabular-nums. */
function AuslastungsZeile({ label, wert, grenze, einheit = "", zusatz = null }) {
  const hatGrenze = grenze !== null && grenze !== undefined && grenze > 0;
  const prozent = hatGrenze ? Math.min(100, Math.round((wert / grenze) * 100)) : 0;
  const ton = balkenTon(wert, grenze);
  const wertText = hatGrenze
    ? `${wert} von ${grenze}${einheit ? ` ${einheit}` : ""} (${Math.round((wert / grenze) * 100)} %)`
    : `${wert}${einheit ? ` ${einheit}` : ""}, keine feste Obergrenze`;

  return (
    <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: C.dim }}>{label}</span>
        <span style={{ ...NUM, fontSize: 13.5, fontWeight: 620, color: C.text }}>
          {hatGrenze ? `${wert} / ${grenze}` : `${wert}`}
          {einheit ? ` ${einheit}` : ""}
        </span>
      </div>
      {hatGrenze ? (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={grenze}
          aria-valuenow={Math.min(wert, grenze)}
          aria-valuetext={wertText}
          style={{
            height: 8,
            borderRadius: "var(--v4-r-pille)",
            background: C.bg,
            border: `1px solid ${C.lineSoft}`,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${prozent}%`,
              background: ton,
              borderRadius: "var(--v4-r-pille)",
              transition: "width 160ms ease",
            }}
          />
        </div>
      ) : (
        <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.4 }}>
          Obergrenze in dieser Preisversion nicht festgelegt
        </div>
      )}
      {zusatz && (
        <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.4, overflowWrap: "anywhere" }}>{zusatz}</div>
      )}
    </div>
  );
}

const EREIGNIS_LABEL = Object.freeze({
  vorgemerkt: "Hochstufung vorgemerkt",
  grosskundengrenze_vorgemerkt: "Großkundengrenze vorgemerkt",
  zurueckgenommen: "Vormerkung zurückgenommen",
  automatisch_verworfen: "Vormerkung vor Stichtag verworfen",
  am_stichtag_verworfen: "Vormerkung am Stichtag verworfen",
  angewendet: "Tarifwechsel angewendet",
  rueckgang_hinweis: "Rückgangs-Hinweis erfasst",
  klaerung_faellig: "Großkunden-Klärung fällig",
});

/**
 * Eigenständige Tarifwechsel- und Kapazitätskarte (Crystal 1.5 Light & Midnight Amber).
 *
 * @param {{
 *   mandant?: { id?: string, tarif?: string, preisversion?: string },
 *   kennzahlen?: { aktiveMitarbeiter?: number, standorte?: number, planer?: number },
 *   stichtag?: string,
 *   pakete?: string[],
 *   berechenbar?: (id: string) => boolean,
 *   inklusivPaket?: string|null,
 *   inklusivPakete?: string[]|null,
 *   jahresvorauszahlungProzent?: number,
 *   proMaxMitarbeiter?: number|null,
 *   onWechselVorschlag?: (vorschau: object) => void,
 *   mitServer?: boolean,
 *   istBetreiber?: boolean,
 *   serverBasis?: string,
 *   fetchFn?: typeof fetch,
 *   authToken?: string,
 * }} props
 */
export function TarifwechselKarte({
  mandant = { tarif: "basis", preisversion: AKTUELLE_PREISVERSION },
  kennzahlen = { aktiveMitarbeiter: 0, standorte: 1, planer: 1 },
  stichtag = heute(),
  pakete = [],
  berechenbar = undefined,
  inklusivPaket = null,
  inklusivPakete = undefined,
  jahresvorauszahlungProzent = undefined,
  proMaxMitarbeiter = undefined,
  onWechselVorschlag = undefined,
  mitServer: mitServerProp = false,
  istBetreiber = false,
  serverBasis = "",
  fetchFn = undefined,
  authToken = undefined,
  wachstumsschutz = null,
  wachstumsschutzOverride = null,
  istNeukunde = false,
  demo = false,
}) {
  const istDemo = demo === true || !!(mandant && mandant.demo === true)
    || (typeof zugangsdaten === "function" && zugangsdaten()?.demo === true);
  const mitServer = Boolean(mitServerProp) && !istDemo;
  const [deltaMA, setDeltaMA] = useState(0);
  const [deltaStandorte, setDeltaStandorte] = useState(0);
  const [serverStand, setServerStand] = useState(null);
  const [serverVorschau, setServerVorschau] = useState(null);
  const [vorschauLaeuft, setVorschauLaeuft] = useState(false);
  const [zweifaktorCode, setZweifaktorCode] = useState("");
  const [laedt, setLaedt] = useState(false);
  const [aktionLaeuft, setAktionLaeuft] = useState(false);
  const [serverFehler, setServerFehler] = useState(null);
  const [serverMeldung, setServerMeldung] = useState(null);

  const mandantId = mandant && mandant.id ? mandant.id : undefined;

  const kopf = useCallback((mitJson = false) => {
    const h = {};
    if (mitJson) h["content-type"] = "application/json";
    if (authToken) h.authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const laden = useCallback(async () => {
    if (!mitServer) return;
    const f = fetchFn || (typeof fetch === "function" ? fetch : null);
    if (!f) return;
    setLaedt(true);
    setServerFehler(null);
    try {
      const q = mandantId ? `?mandantId=${encodeURIComponent(mandantId)}` : "";
      const res = await f(`${serverBasis}/api/tarifwechsel/status${q}`, { method: "GET", headers: kopf(false) });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerFehler(daten.fehler || `Fehler beim Laden (${res.status}).`);
        return;
      }
      setServerStand(daten);
    } catch {
      setServerFehler("Tarifwechsel-Status konnte nicht geladen werden.");
    } finally {
      setLaedt(false);
    }
  }, [mitServer, fetchFn, serverBasis, mandantId, kopf]);

  useEffect(() => {
    if (mitServer) laden();
  }, [mitServer, laden]);

  const serverVormerken = async (zielKennzahlen) => {
    const f = fetchFn || (typeof fetch === "function" ? fetch : null);
    if (!f) return;
    setAktionLaeuft(true);
    setServerFehler(null);
    setServerMeldung(null);
    const code = istBetreiber ? zweifaktorCode.trim() : "";
    try {
      const res = await f(`${serverBasis}/api/tarifwechsel/vormerken`, {
        method: "POST",
        headers: kopf(true),
        body: JSON.stringify({
          ...(mandantId ? { mandantId } : {}),
          tarif: aktuell.id,
          preisversion: versionId,
          kennzahlen: zielKennzahlen,
          stichtag,
          ...(proMaxMitarbeiter !== undefined ? { proMaxMitarbeiter } : {}),
          ...(code ? { zweifaktor: code } : {}),
        }),
      });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerFehler(daten.fehler || `Vormerkung fehlgeschlagen (${res.status}).`);
        return;
      }
      setServerMeldung(
        daten.status === "bereits_vorgemerkt"
          ? "Diese Hochstufung ist bereits vorgemerkt (idempotent)."
          : daten.status === "grosskundengrenze_vorgemerkt"
            ? "Großkundengrenze zur Klärung vorgemerkt."
            : daten.status === "rueckgang_hinweis"
              ? "Rückgangs-Hinweis gespeichert (keine automatische Rückstufung)."
              : daten.status === "vorgemerkt"
                ? "Hochstufung zum 1. des Folgemonats vorgemerkt."
                : "Tarifstatus geprüft und gespeichert.",
      );
      await laden();
    } catch {
      setServerFehler("Vormerkung konnte nicht gespeichert werden.");
    } finally {
      if (istBetreiber) setZweifaktorCode("");
      setAktionLaeuft(false);
    }
  };

  const serverZuruecknehmen = async () => {
    const f = fetchFn || (typeof fetch === "function" ? fetch : null);
    if (!f) return;
    setAktionLaeuft(true);
    setServerFehler(null);
    setServerMeldung(null);
    const code = istBetreiber ? zweifaktorCode.trim() : "";
    try {
      const res = await f(`${serverBasis}/api/tarifwechsel/zuruecknehmen`, {
        method: "POST",
        headers: kopf(true),
        body: JSON.stringify({
          ...(mandantId ? { mandantId } : {}),
          stichtag,
          grund: "Über Tarifwechsel-Karte zurückgenommen",
          ...(code ? { zweifaktor: code } : {}),
        }),
      });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerFehler(daten.fehler || `Rücknahme fehlgeschlagen (${res.status}).`);
        return;
      }
      setServerMeldung("Vormerkung erfolgreich zurückgenommen.");
      await laden();
    } catch {
      setServerFehler("Vormerkung konnte nicht zurückgenommen werden.");
    } finally {
      if (istBetreiber) setZweifaktorCode("");
      setAktionLaeuft(false);
    }
  };

  const serverVorschauPruefen = async (zielKennzahlen, vorschauSchluessel) => {
    const f = fetchFn || (typeof fetch === "function" ? fetch : null);
    if (!f) return;
    setVorschauLaeuft(true);
    setServerFehler(null);
    setServerVorschau(null);
    try {
      const res = await f(`${serverBasis}/api/tarifwechsel/vorschau`, {
        method: "POST",
        headers: kopf(true),
        body: JSON.stringify({
          ...(mandantId ? { mandantId } : {}),
          tarif: aktuell.id,
          preisversion: versionId,
          kennzahlen: zielKennzahlen,
          stichtag,
          ...(proMaxMitarbeiter !== undefined ? { proMaxMitarbeiter } : {}),
        }),
      });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerFehler(daten.fehler || `Server-Vorschau fehlgeschlagen (${res.status}).`);
        return;
      }
      setServerVorschau({ schluessel: vorschauSchluessel, ...daten });
    } catch {
      setServerFehler("Server-Vorschau konnte nicht geladen werden.");
    } finally {
      setVorschauLaeuft(false);
    }
  };

  const serverStichtagPruefen = async () => {
    if (!istBetreiber) return;
    const f = fetchFn || (typeof fetch === "function" ? fetch : null);
    if (!f) return;
    setAktionLaeuft(true);
    setServerFehler(null);
    setServerMeldung(null);
    const code = zweifaktorCode.trim();
    try {
      const res = await f(`${serverBasis}/api/tarifwechsel/stichtag-pruefen`, {
        method: "POST",
        headers: kopf(true),
        body: JSON.stringify({
          ...(mandantId ? { mandantId } : {}),
          stichtag,
          ...(code ? { zweifaktor: code } : {}),
        }),
      });
      const daten = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerFehler(daten.fehler || `Stichtagsprüfung fehlgeschlagen (${res.status}).`);
        return;
      }
      const nAn = Array.isArray(daten.angewendet) ? daten.angewendet.length : 0;
      const nKl = Array.isArray(daten.klaerungErforderlich) ? daten.klaerungErforderlich.length : 0;
      const nVw = Array.isArray(daten.verworfen) ? daten.verworfen.length : 0;
      const nUn = Array.isArray(daten.unveraendert) ? daten.unveraendert.length : 0;
      const nWarn = Array.isArray(daten.unveraendert)
        ? daten.unveraendert.filter((u) => u && (u.grund === "bestand_unlesbar" || u.grund === "bestand_konflikt" || u.grund === "tarifverlauf_unlesbar")).length
        : 0;
      setServerMeldung(
        `Stichtagsprüfung (${datumKurz(daten.stichtag || stichtag)}): ${nAn} angewendet, ${nKl} Klärung, ${nVw} verworfen, ${nUn} unverändert`
        + `${nWarn ? ` (${nWarn} wegen Lesefehler/Konflikt zurückgestellt)` : ""}.`,
      );
      await laden();
    } catch {
      setServerFehler("Stichtagsprüfung konnte nicht ausgeführt werden.");
    } finally {
      setZweifaktorCode("");
      setAktionLaeuft(false);
    }
  };

  const versionId = mandant && mandant.preisversion ? mandant.preisversion : preisversionFuer(mandant);
  const v = preisversion(versionId);
  const stufen = stufenFuer(versionId);
  const aktuell = stufen.find((s) => s.id === (mandant && mandant.tarif)) || stufen[0];

  const istMA = Math.max(0, Math.round(Number(kennzahlen && kennzahlen.aktiveMitarbeiter) || 0));
  const istStandorte = Math.max(0, Math.round(Number(kennzahlen && kennzahlen.standorte) || 0));
  const istPlaner = Math.max(0, Math.round(Number(kennzahlen && kennzahlen.planer) || 0));

  const simMA = Math.max(0, istMA + deltaMA);
  const simStandorte = Math.max(0, istStandorte + deltaStandorte);
  const simAktiv = deltaMA !== 0 || deltaStandorte !== 0;

  const engineOptions = {
    versionId,
    ...(proMaxMitarbeiter !== undefined ? { proMaxMitarbeiter } : {}),
  };
  const simKennzahlen = { aktiveMitarbeiter: simMA, standorte: simStandorte };
  const vorschauSchluessel = `${mandantId || ""}|${aktuell.id}|${versionId}|${simMA}|${simStandorte}|${stichtag}|${proMaxMitarbeiter ?? ""}`;
  const aktuelleServerVorschau = serverVorschau && serverVorschau.schluessel === vorschauSchluessel
    ? serverVorschau
    : null;
  const vorschau = tarifWechselVorschau(
    { tarif: aktuell.id, preisversion: versionId },
    simKennzahlen,
    { ...engineOptions, stichtag },
  );
  const hochstufung = automatischeHochstufungZumFolgemonat(
    { tarif: aktuell.id, preisversion: versionId },
    simKennzahlen,
    stichtag,
    engineOptions,
  );
  const rueckgang = rueckgangUnterGrenze(
    { tarif: aktuell.id, preisversion: versionId },
    simKennzahlen,
    stichtag,
    engineOptions,
  );

  const hatBetriebsleiter = Number(aktuell.kostenloseBetriebsleiter) > 0;
  const zusatzPlaner = Math.max(0, istPlaner - aktuell.planerInklusive);

  const inklAnzahl = Math.max(0, Number(aktuell.paketeFrei) || 0);
  const gebuchtePakete = [...new Set(
    (Array.isArray(pakete) ? pakete : []).map((id) => kanonischesPaket(id)),
  )].filter((id) => typeof id === "string" && Object.hasOwn(v.pakete, id));
  const zeigePakete = inklAnzahl > 0 || gebuchtePakete.length > 0;
  const inklListeRoh = inklusivPaketeVon({
    ...(inklusivPaket ? { inklusivPaket } : {}),
    ...(inklusivPakete !== undefined ? { preisgestaltung: { inklusivPakete } } : {}),
  });
  const inklListe = inklListeRoh ? [...new Set(inklListeRoh.map((id) => kanonischesPaket(id)))] : null;
  const paketAuswahl = zeigePakete
    ? inklusivPaketeAuswaehlen(v, gebuchtePakete, {
        inklPakete: inklAnzahl,
        berechenbar: typeof berechenbar === "function" ? berechenbar : () => true,
        ...(inklListe !== null ? { inklusivPakete: inklListe } : {}),
      })
    : null;

  const effektiverRabattProzent = jahresvorauszahlungProzent !== undefined
    ? jahresvorauszahlungProzent
    : (v.rabatte && typeof v.rabatte.jahresvorauszahlungProzent === "number"
        ? v.rabatte.jahresvorauszahlungProzent
        : 0);
  const monatsNetto = aktuell.grund + (paketAuswahl ? paketAuswahl.summe : 0);
  const jahresrechnung = jahresVorauszahlungBerechnen(monatsNetto, effektiverRabattProzent);

  const istGrosskunde = vorschau.istGrosskunde === true;
  const statusTon = istGrosskunde
    ? "danger"
    : hochstufung.hochstufung
      ? "warn"
      : rueckgang.unterGrenze
        ? "accent"
        : "ok";
  const statusText = istGrosskunde
    ? "Großkundengrenze"
    : hochstufung.hochstufung
      ? "Hochstufung zum Folgemonat"
      : rueckgang.unterGrenze
        ? "Rückgang unter Grenze"
        : "Im Tarifrahmen";
  const boxHintergrund = istGrosskunde
    ? C.dangerLight
    : hochstufung.hochstufung
      ? C.warnLight
      : rueckgang.unterGrenze
        ? C.infoLight
        : C.okLight;
  const boxRahmen = istGrosskunde
    ? C.danger
    : hochstufung.hochstufung
      ? C.warn
      : rueckgang.unterGrenze
        ? C.info
        : C.ok;

  const ist2027 = istVersionAb2027(versionId);
  const istHistorisch = versionId !== PREISVERSION_1219 && !ist2027;
  const wsBewertung = ist2027
    ? wachstumsschutzBewerten(wachstumsschutz, {
        versionId,
        tarifId: aktuell.id,
        aktiveMitarbeiter: simMA,
        stichtag,
        override: wachstumsschutzOverride,
        istNeukunde,
      })
    : null;
  const wsAnzeige = wsBewertung ? wachstumsschutzAnzeige(wsBewertung) : null;
  const wsProzent = wsAnzeige && wsAnzeige.schutzTage > 0
    ? Math.min(100, Math.round((wsAnzeige.verbrauchtTage / wsAnzeige.schutzTage) * 100))
    : 0;
  const wsKlasse = wsAnzeige
    ? (wsAnzeige.status === "toleranz_ueberschritten" || wsAnzeige.status === "tarifklaerung_erforderlich" || wsAnzeige.status === "individual_erforderlich"
        ? "c15-tw-ws-box c15-tw-ws-box--danger"
        : wsAnzeige.status === "wachstumsschutz_aktiv"
          ? "c15-tw-ws-box c15-tw-ws-box--warn"
          : "c15-tw-ws-box")
    : "c15-tw-ws-box";
  const serverEintrag = serverStand && Array.isArray(serverStand.eintraege) && serverStand.eintraege.length
    ? serverStand.eintraege[0]
    : null;
  const gespeicherteVormerkung = serverEintrag && serverEintrag.vorgemerkt ? serverEintrag.vorgemerkt : null;
  const gespeicherterRueckgang = serverEintrag && serverEintrag.rueckgangHinweis ? serverEintrag.rueckgangHinweis : null;
  const auditVerlauf = serverStand && Array.isArray(serverStand.audit) ? serverStand.audit.slice(-5).reverse() : [];
  const vormerkungIdentisch = !!gespeicherteVormerkung
    && gespeicherteVormerkung.zielTarif === hochstufung.zielTarif
    && gespeicherteVormerkung.wirksamAb === hochstufung.wirksamAb
    && gespeicherteVormerkung.grund === hochstufung.grund;

  return (
    <Card className="c15-tw-karte" style={{ minWidth: 0, overflow: "hidden" }} data-testid="tarifwechsel-karte">
      <CardHead
        right={
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", maxWidth: "100%" }}>
            <Pill ton={istHistorisch ? "neutral" : "accent"} size="sm">
              Preisversion {versionId}
            </Pill>
            <Pill ton="neutral" size="sm">
              <span><span style={NUM}>{euro(aktuell.grund)}</span> netto/Monat</span>
            </Pill>
          </div>
        }
      >
        <span>Tarif &amp; Kapazität · {aktuell.name}</span>
      </CardHead>

      <div className="c15-tw-body">
        {istHistorisch && (
          <div
            style={{
              padding: "10px 14px",
              borderRadius: "var(--v4-r-mittel)",
              background: C.flaecheStill,
              border: `1px solid ${C.lineSoft}`,
              fontSize: 12.5,
              color: C.dim,
              lineHeight: 1.5,
              overflowWrap: "anywhere",
            }}
          >
            Bestandsschutz: Dieser Vertrag rechnet unter der historischen Preisversion{" "}
            <strong style={{ color: C.text }}>{versionId}</strong> (keine automatische Mitarbeitergrenze).
          </div>
        )}

        {/* Auslastung & Kontingente */}
        <section aria-label="Aktuelle Auslastung">
          <div className="c15-tw-grid-ausl">
            <AuslastungsZeile
              label="Aktive Mitarbeitende"
              wert={simMA}
              grenze={aktuell.maxMitarbeiter !== undefined ? aktuell.maxMitarbeiter : null}
              einheit="MA"
              zusatz={simAktiv && deltaMA !== 0 ? `Basis: ${istMA} MA (Simulation ${deltaMA > 0 ? `+${deltaMA}` : deltaMA})` : null}
            />
            <AuslastungsZeile
              label="Standorte"
              wert={simStandorte}
              grenze={aktuell.standorteInklusive}
              zusatz={simAktiv && deltaStandorte !== 0 ? `Basis: ${istStandorte} (Simulation +${deltaStandorte})` : null}
            />
            <AuslastungsZeile
              label="Planer-Zugänge"
              wert={istPlaner}
              grenze={aktuell.planerInklusive}
              zusatz={zusatzPlaner > 0 ? `${zusatzPlaner} zusätzliche Planer über dem Kontingent` : "Im Grundtarif enthalten"}
            />
          </div>

          {hatBetriebsleiter && (
            <div
              style={{
                marginTop: 14,
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                fontSize: 13,
                color: C.text,
              }}
            >
              <Pill ton="ok" size="sm">inklusive</Pill>
              <span>
                <strong style={NUM}>{aktuell.kostenloseBetriebsleiter}</strong> kostenloser Betriebsleiter zusätzlich enthalten
              </span>
            </div>
          )}
        </section>

        {/* Interaktive Tarifwechsel- & Kapazitätsvorschau */}
        <section
          aria-label="Tarifwechsel- und Kapazitätsvorschau"
          style={{
            padding: "16px",
            borderRadius: "var(--v4-r-mittel)",
            background: boxHintergrund,
            border: "1px solid var(--c15-licht)",
            borderLeft: `3px solid ${boxRahmen}`,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            minWidth: 0,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
              <Pill ton={statusTon} size="sm" style={{ border: `1px solid ${boxRahmen}` }}>{statusText}</Pill>
              <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
                {simAktiv ? "Was-wäre-wenn-Vorschau" : "Aktuelle Bewertung"}
              </span>
            </div>
            <span style={{ ...NUM, fontSize: 12.5, color: C.dim }}>
              1. des Folgemonats: <strong style={{ color: C.text }}>{datumKurz(vorschau.wirksamAb)}</strong>
            </span>
          </div>

          <div role="status" aria-live="polite" style={{ fontSize: 13.5, color: C.text, lineHeight: 1.55, overflowWrap: "anywhere" }}>
            {ist2027 && wsAnzeige ? (
              <>
                {wsAnzeige.text}{" "}
                <strong>Keine automatische Umstellung, keine rückwirkenden Gebühren, keine Sperrung.</strong>
              </>
            ) : istGrosskunde ? (
              <>
                <strong>Großkundengrenze erreicht</strong> ({simMA} MA, {simStandorte} Standorte). Ab{" "}
                <strong style={NUM}>{datumKurz(vorschau.wirksamAb)}</strong> ist ein individuelles Angebot erforderlich
                (kein fester Listenpreis).
              </>
            ) : hochstufung.hochstufung ? (
              <>
                {aktuell.name} → <strong>{tarifLabel(hochstufung.zielTarif, stufen)}</strong> zum{" "}
                <strong style={NUM}>{datumKurz(hochstufung.wirksamAb)}</strong> ({hochstufung.grund === "standort_grenze" ? "Standortgrenze" : "Mitarbeitergrenze"}).{" "}
                Differenz: <strong style={NUM}>{euroDiff(hochstufung.monatlichePreisdifferenz)}</strong>.
              </>
            ) : rueckgang.unterGrenze ? (
              <>
                Nutzung liegt unter der Grenze von <strong>{tarifLabel(rueckgang.empfohlenerTarif, stufen)}</strong>.{" "}
                Keine automatische Rückstufung ohne Bestätigung — möglicher Wechsel frühestens ab{" "}
                <strong style={NUM}>{datumKurz(rueckgang.wirksamAb)}</strong> ({euroDiff(rueckgang.monatlichePreisdifferenz)}).
              </>
            ) : (
              <>
                Alle aktuellen Grenzwerte von <strong>{aktuell.name}</strong> sind eingehalten ({simMA} MA, {simStandorte} Standorte).
              </>
            )}
          </div>
          {ist2027 && wsAnzeige && (
            <div className={wsKlasse} data-testid="wachstumsschutz-kunde">
              <div className="c15-km-zeile">
                <strong>
                  Wachstumsschutz ({wsAnzeige.schutzTage} Tage · {wsBewertung.toleranzProzent} % Toleranz: {wsAnzeige.regulaerMax ?? "—"} / {wsAnzeige.toleranzMax ?? "—"} MA)
                </strong>
                <Pill
                  ton={
                    wsAnzeige.status === "im_tarif" || wsAnzeige.status === "kulanz_override"
                      ? "ok"
                      : (wsAnzeige.status === "toleranz_ueberschritten" || wsAnzeige.status === "tarifklaerung_erforderlich" || wsAnzeige.status === "individual_erforderlich"
                          ? "danger"
                          : "warn")
                  }
                  size="sm"
                >
                  {wsAnzeige.restTage} Resttage
                </Pill>
              </div>
              <div
                className="c15-km-meter"
                role="progressbar"
                aria-label="Wachstumsschutz Resttage"
                aria-valuemin={0}
                aria-valuemax={wsAnzeige.schutzTage}
                aria-valuenow={wsAnzeige.verbrauchtTage}
              >
                <span
                  className={`c15-km-meter-fill${wsAnzeige.status === "wachstumsschutz_aktiv" ? " c15-km-meter-fill--warn" : (wsAnzeige.status === "toleranz_ueberschritten" || wsAnzeige.status === "tarifklaerung_erforderlich" || wsAnzeige.status === "individual_erforderlich" ? " c15-km-meter-fill--danger" : "")}`}
                  style={{ width: `${wsProzent}%` }}
                />
              </div>
              <div className="c15-km-meta">
                Verbraucht: <strong>{wsAnzeige.verbrauchtTage}</strong> von <strong>{wsAnzeige.schutzTage}</strong> Tagen (rollierend 12 Monate)
                {wsAnzeige.naechsterHinweisTag ? ` · Nächster Hinweispunkt: Tag ${wsAnzeige.naechsterHinweisTag}` : ""}
              </div>
              <div className="c15-tw-hinweise">
                {(preisversion(versionId)?.wachstumsschutz?.hinweisTage || WACHSTUMSSCHUTZ_STANDARD.hinweisTage).map((tag) => (
                  <Pill key={tag} size="sm" ton={wsAnzeige.verbrauchtTage >= tag ? "warn" : "neutral"}>
                    Tag {tag}
                  </Pill>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Btn size="sm" kind="plain" onClick={() => setDeltaMA((x) => x + 1)} aria-label="+1 MA simulieren">
              +1 MA
            </Btn>
            <Btn size="sm" kind="plain" onClick={() => setDeltaMA((x) => x + 2)} aria-label="+2 MA simulieren">
              +2 MA
            </Btn>
            <Btn size="sm" kind="plain" onClick={() => setDeltaStandorte((x) => x + 1)} aria-label="+1 Standort simulieren">
              +1 Standort
            </Btn>
            {simAktiv && (
              <Btn
                size="sm"
                kind="quiet"
                onClick={() => {
                  setDeltaMA(0);
                  setDeltaStandorte(0);
                }}
              >
                Zurücksetzen
              </Btn>
            )}
            {onWechselVorschlag && (hochstufung.hochstufung || rueckgang.unterGrenze) && (
              <Btn size="sm" kind="primary" onClick={() => onWechselVorschlag(vorschau)}>
                Wechsel anfragen
              </Btn>
            )}
            {mitServer && (
              <Btn
                size="sm"
                kind="plain"
                disabled={aktionLaeuft || laedt || vorschauLaeuft}
                onClick={() => serverVorschauPruefen(simKennzahlen, vorschauSchluessel)}
                data-testid="tarifwechsel-server-vorschau-btn"
              >
                {vorschauLaeuft ? "Prüfe Vorschau …" : "Server-Vorschau prüfen"}
              </Btn>
            )}
            {mitServer && hochstufung.hochstufung && !vormerkungIdentisch && (
              <Btn
                size="sm"
                kind="primary"
                disabled={aktionLaeuft || laedt || vorschauLaeuft}
                onClick={() => serverVormerken(simKennzahlen)}
              >
                {istGrosskunde ? "Großkunden-Klärung vormerken" : "Hochstufung zum Folgemonat vormerken"}
              </Btn>
            )}
            {mitServer && gespeicherteVormerkung && (
              <Btn
                size="sm"
                kind="quiet"
                disabled={aktionLaeuft || laedt || vorschauLaeuft}
                onClick={serverZuruecknehmen}
              >
                Vormerkung zurücknehmen
              </Btn>
            )}
          </div>
          {mitServer && aktuelleServerVorschau && (
            <div
              role="status"
              aria-live="polite"
              data-testid="tarifwechsel-server-vorschau"
              style={{
                padding: "10px 12px",
                borderRadius: "var(--v4-r-klein)",
                background: C.flaecheStill,
                border: `1px solid ${C.lineSoft}`,
                fontSize: 12.5,
                color: C.text,
                lineHeight: 1.5,
                display: "flex",
                flexDirection: "column",
                gap: 4,
                overflowWrap: "anywhere",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Pill
                  ton={
                    aktuelleServerVorschau.hochstufung && aktuelleServerVorschau.hochstufung.istGrosskunde
                      ? "danger"
                      : aktuelleServerVorschau.hochstufung && aktuelleServerVorschau.hochstufung.hochstufung
                        ? "warn"
                        : aktuelleServerVorschau.rueckgang && aktuelleServerVorschau.rueckgang.unterGrenze
                          ? "accent"
                          : "ok"
                  }
                  size="sm"
                >
                  Server geprüft
                </Pill>
                <span>
                  {aktuelleServerVorschau.hochstufung && aktuelleServerVorschau.hochstufung.istGrosskunde ? (
                    <>Großkundengrenze bestätigt (ab <strong style={NUM}>{datumKurz(aktuelleServerVorschau.hochstufung.wirksamAb)}</strong> individuelles Angebot).</>
                  ) : aktuelleServerVorschau.hochstufung && aktuelleServerVorschau.hochstufung.hochstufung ? (
                    <>
                      {tarifLabel(aktuell.id, stufen)} → <strong>{tarifLabel(aktuelleServerVorschau.hochstufung.zielTarif, stufen)}</strong> ab{" "}
                      <strong style={NUM}>{datumKurz(aktuelleServerVorschau.hochstufung.wirksamAb)}</strong> ({euroDiff(aktuelleServerVorschau.hochstufung.monatlichePreisdifferenz)}).
                    </>
                  ) : aktuelleServerVorschau.rueckgang && aktuelleServerVorschau.rueckgang.unterGrenze ? (
                    <>
                      Empfehlung: <strong>{tarifLabel(aktuelleServerVorschau.rueckgang.empfohlenerTarif, stufen)}</strong> ab{" "}
                      <strong style={NUM}>{datumKurz(aktuelleServerVorschau.rueckgang.wirksamAb)}</strong> (keine automatische Rückstufung).
                    </>
                  ) : (
                    <>Tarifrahmen für <strong>{aktuell.name}</strong> bestätigt.</>
                  )}
                </span>
              </div>
              {aktuelleServerVorschau.upgradeDifferenz && (
                <div style={{ fontSize: 12, color: C.dim }}>
                  Anteilige Upgrade-Differenz (Jahresvorauszahlung, taggenau):{" "}
                  <strong style={NUM}>{euro(aktuelleServerVorschau.upgradeDifferenz.differenzEuro)}</strong>{" "}
                  netto für <span style={NUM}>{aktuelleServerVorschau.upgradeDifferenz.restTage}/{aktuelleServerVorschau.upgradeDifferenz.gesamtTagePeriode}</span> Tage
                  {aktuelleServerVorschau.upgradeDifferenz.anrechnungCent > 0
                    ? <> (Anrechnung Vorauszahlung: <span style={NUM}>{euro(aktuelleServerVorschau.upgradeDifferenz.anrechnungCent / 100)}</span>)</>
                    : null}
                  .
                </div>
              )}
              {aktuelleServerVorschau.zuordnungsHinweis && (
                <div style={{ fontSize: 12, color: C.dim }}>{aktuelleServerVorschau.zuordnungsHinweis}</div>
              )}
            </div>
          )}
        </section>

        {/* Persistenter Server-Status (nur wenn mitServer={true}) */}
        {mitServer && (
          <section
            aria-label="Gespeicherter Tarifwechsel-Status"
            aria-busy={laedt || aktionLaeuft}
            style={{
              padding: "14px 16px",
              borderRadius: "var(--v4-r-mittel)",
              background: C.flaecheStill,
              border: `1px solid ${C.lineSoft}`,
              display: "flex",
              flexDirection: "column",
              gap: 10,
              minWidth: 0,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 620, color: C.text }}>Gespeicherter Status &amp; Verlauf</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {(laedt || aktionLaeuft || vorschauLaeuft) && (
                  <Pill ton="neutral" size="sm">Aktualisiere …</Pill>
                )}
                {istBetreiber && (
                  <>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={8}
                      value={zweifaktorCode}
                      onChange={(e) => setZweifaktorCode(e.target.value)}
                      placeholder="2FA-Code"
                      aria-label="Zweiter Faktor für Stichtagsprüfung"
                      style={{
                        width: 96,
                        padding: "5px 8px",
                        borderRadius: "var(--v4-r-klein)",
                        border: `1px solid ${C.lineSoft}`,
                        background: C.bg,
                        color: C.text,
                        fontSize: 12.5,
                        ...NUM,
                      }}
                    />
                    <Btn
                      size="sm"
                      kind="plain"
                      disabled={aktionLaeuft || laedt || vorschauLaeuft}
                      onClick={serverStichtagPruefen}
                      data-testid="tarifwechsel-stichtag-pruefen-btn"
                    >
                      Stichtag prüfen
                    </Btn>
                  </>
                )}
              </div>
            </div>

            {serverFehler && (
              <div
                role="alert"
                style={{
                  padding: "8px 12px",
                  borderRadius: "var(--v4-r-klein)",
                  background: C.dangerLight,
                  border: "1px solid var(--c15-licht)",
                  borderLeft: "3px solid var(--v4-danger)",
                  color: C.danger,
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere",
                }}
              >
                {serverFehler}
              </div>
            )}

            {serverMeldung && (
              <div
                role="status"
                aria-live="polite"
                style={{
                  padding: "8px 12px",
                  borderRadius: "var(--v4-r-klein)",
                  background: C.okLight,
                  border: "1px solid var(--c15-licht)",
                  borderLeft: "3px solid var(--v4-ok)",
                  color: C.ok,
                  fontSize: 12.5,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere",
                }}
              >
                {serverMeldung}
              </div>
            )}

            {gespeicherteVormerkung && (
              <div style={{ fontSize: 12.5, color: C.text, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                <Pill ton={gespeicherteVormerkung.istGrosskunde ? "danger" : "warn"} size="sm" style={{ marginRight: 8 }}>
                  {gespeicherteVormerkung.istGrosskunde ? "Klärung vorgemerkt" : "Vorgemerkt"}
                </Pill>
                {gespeicherteVormerkung.istGrosskunde ? (
                  <>
                    Großkundengrenze erreicht — Klärung ab <strong style={NUM}>{datumKurz(gespeicherteVormerkung.wirksamAb)}</strong> erforderlich.
                  </>
                ) : (
                  <>
                    {tarifLabel(gespeicherteVormerkung.vonTarif, stufen)} →{" "}
                    <strong>{tarifLabel(gespeicherteVormerkung.zielTarif, stufen)}</strong> ab{" "}
                    <strong style={NUM}>{datumKurz(gespeicherteVormerkung.wirksamAb)}</strong>.
                  </>
                )}
              </div>
            )}

            {gespeicherterRueckgang && (
              <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                <Pill ton="accent" size="sm" style={{ marginRight: 8 }}>Rückgangs-Hinweis</Pill>
                Empfehlung: <strong>{tarifLabel(gespeicherterRueckgang.empfohlenerTarif, stufen)}</strong> ab{" "}
                <strong style={NUM}>{datumKurz(gespeicherterRueckgang.wirksamAb)}</strong> (keine automatische Rückstufung).
              </div>
            )}

            {!gespeicherteVormerkung && !gespeicherterRueckgang && !laedt && !serverFehler && (
              <div style={{ fontSize: 12.5, color: C.dim }}>
                Keine vorgemerkten Änderungen oder offenen Hinweise gespeichert.
              </div>
            )}

            {auditVerlauf.length > 0 && (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
                {auditVerlauf.map((a) => (
                  <li
                    key={a.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                      fontSize: 12,
                      color: C.dim,
                    }}
                  >
                    <span>
                      <strong style={{ color: C.text }}>{EREIGNIS_LABEL[a.ereignis] || a.ereignis}</strong>
                      {a.vonTarif && a.zuTarif ? ` (${tarifLabel(a.vonTarif, stufen)} → ${tarifLabel(a.zuTarif, stufen)})` : ""}
                    </span>
                    <span style={NUM}>{datumKurz(a.zeit)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* Inklusivpakete */}
        {paketAuswahl && (
          <section aria-label="Inklusivpakete" style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 620, color: C.text }}>
                {inklAnzahl > 0
                  ? `${inklAnzahl} frei wählbare${inklAnzahl === 1 ? "s Inklusivpaket" : " Inklusivpakete"}`
                  : "Gebuchte Branchenpakete"}
              </h3>
              <span style={{ ...NUM, fontSize: 12.5, color: C.dim }}>
                Paketsumme: <strong style={{ color: C.text }}>{euro(paketAuswahl.summe)}</strong>
              </span>
            </div>

            {inklAnzahl > 0 && (
              <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45, overflowWrap: "anywhere" }}>
                Automatische Wahl der {inklAnzahl === 1 ? "teuersten berechenbaren Option" : `${inklAnzahl} teuersten berechenbaren Pakete`}.{" "}
                Klinik enthält Pflege ohne Doppelberechnung; Pakete ohne Abrechnungsgrund verdrängen keinen Inklusivplatz.
              </div>
            )}

            {paketAuswahl.posten.length > 0 ? (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                {paketAuswahl.posten.map((p) => {
                  const ton = p.status === "inklusive" || p.status === "angerechnet"
                    ? "ok"
                    : p.status.startsWith("in ")
                      ? "accent"
                      : p.status === "berechnet"
                        ? "neutral"
                        : "warn";
                  const statusLabel = p.status === "angerechnet" && typeof p.anrechnung === "number"
                    ? `angerechnet (−${euro(p.anrechnung)})`
                    : p.status;
                  return (
                    <li
                      key={p.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        flexWrap: "wrap",
                        padding: "9px 12px",
                        borderRadius: "var(--v4-r-klein)",
                        background: C.flaecheStill,
                        border: `1px solid ${C.lineSoft}`,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
                          {paketName(p.id)}
                        </span>
                        <Pill ton={ton} size="sm">{statusLabel}</Pill>
                      </div>
                      <span style={{ ...NUM, fontSize: 13, fontWeight: 600, color: C.text }}>
                        {euro(p.betrag)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>
                Noch keine Branchenpakete ausgewählt ({inklAnzahl} {inklAnzahl === 1 ? "Inklusivplatz" : "Inklusivplätze"} frei).
              </div>
            )}
          </section>
        )}

        {/* Jahresvorauszahlung */}
        <section
          aria-label="Jahresvorauszahlung"
          style={{
            paddingTop: 14,
            borderTop: `1px solid ${C.lineSoft}`,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            minWidth: 0,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 620, color: C.text }}>Jahresvorauszahlung (12 Monate)</h3>
            <Pill ton={jahresrechnung.rabattProzent > 0 ? "ok" : "neutral"} size="sm">
              <span style={NUM}>{jahresrechnung.rabattProzent} % Rabatt</span>
            </Pill>
          </div>

          <div className="c15-tw-grid-jahr">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: C.dim }}>12 × Monatsnetto</div>
              <div style={{ ...NUM, fontSize: 13.5, fontWeight: 600, color: C.text }}>
                {euro(jahresrechnung.jahresNettoOhneRabatt)}
              </div>
            </div>
            {jahresrechnung.rabattProzent > 0 && (
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, color: C.dim }}>Ersparnis</div>
                <div style={{ ...NUM, fontSize: 13.5, fontWeight: 600, color: C.ok }}>
                  −{euro(jahresrechnung.rabattBetrag)}
                </div>
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: C.dim }}>Jahresbetrag netto</div>
              <div style={{ ...NUM, fontSize: 14.5, fontWeight: 700, color: C.text }}>
                {euro(jahresrechnung.jahresNetto)}
              </div>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, color: C.dim }}>Effektiv je Monat</div>
              <div style={{ ...NUM, fontSize: 13.5, fontWeight: 600, color: C.text }}>
                {euro(jahresrechnung.effektiverMonatsNetto)}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.45, overflowWrap: "anywhere" }}>
            Hinweis: Autorisierte Tarif-Upgrades auf einen höheren Tarif wirken sofort ab heute (bei laufender Jahresvorauszahlung mit taggenauer anteiliger Differenzberechnung ohne Doppelberechnung); Herabstufungen und automatische Schwellenwechsel gelten ab dem 1. des Folgemonats.
          </div>

          {jahresrechnung.rabattProzent === 0 && (
            <div style={{ fontSize: 12, color: C.dim, lineHeight: 1.45, overflowWrap: "anywhere" }}>
              0 % Rabatt hinterlegt — der finale Jahresvorauszahlungs-Rabatt für {versionId} steht bis zur Vorlage des
              Betreiberauftrags noch offen (kein geschätzter Rabattsatz).
            </div>
          )}
        </section>
      </div>
    </Card>
  );
}
