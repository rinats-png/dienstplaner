/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useRef } from "react";
import { betreiberSicht, stat, BRANCHEN, STATUS } from "../lib/fachlogik.js";
import { H1, Btn, KpiRow, Kpi, Card, CardHead, Pill, Sel, Field, Inp } from "../ui/bausteine.jsx";
import { eur0, zahl, eur } from "../lib/format.js";
import { C } from "../farben.js";
import { fDatum } from "../lib/datum.js";
import { ROLLEN } from "../lib/rollen.js";
import { lesbar, NUM } from "../ui/thema.js";
import { MandantAnlegen } from "../ansichten/mandantanlegen.jsx";
import { stufenFuer, tarifAusserhalb } from "../stufen.js";
import { preisversionFuer } from "../../server/lib/preise.mjs";
import { AKTUELLE_PREISVERSION, tarifImMonat, istTarifUpgrade } from "../../server/lib/preise.mjs";
import { PILOT_FREITAGE, datumGueltig, pilotVertragsbeginn, pilotrabattZulaessig, testphaseZustand, preisversion } from "../../server/lib/preise.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { CODEFELD } from "../lib/eingabefelder.js";
import { RaumZugaenge } from "../komponenten/raum-zugaenge.jsx";
import { paketKuendigung, paketGekuendigtZum, paketTag, pilotAktiv, pilotModusVon } from "../../server/lib/paketstand.mjs";
import "../crystal15/betreiber-mobil.css";
import { eigeneDatenraeumeAusProtokoll } from "../lib/eigene-datenraeume.js";

/* ==========================================================================
   BETREIBERANSICHT
   Zeigt ausschließlich Zahlen. Keine Namen, keine E-Mail-Adressen, keine Pläne.
   ========================================================================== */
/* W89 (F2, dunkel hinter CENTRIC_TARIFWECHSEL_ZUSTIMMUNG): Tarifwechsel über den eigenen Weg (POST /api/tarifwechsel) statt der
   Tarifauswahl — nur wenn die Betreibersicht den Verlauf trägt (Schalter an). Vorhandene Bausteine, kein Radius, keine Farbe außer
   C.*. Tarif aus der aktuellen Preisversion, Bezug auf die Zustimmung des Kunden, Wirkung nur ab dem Folgemonat (bis zwölf Monate
   danach, Betriebstag Europe/Berlin wie der Server), frischer Code. Der Server prüft alles; jeder Code gilt einmal. */
const monatPlus = (monat, n) => {
  const z = Number(monat.slice(0, 4)) * 12 + Number(monat.slice(5, 7)) - 1 + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
export function TarifwechselFormular({ s, akt, offenVorgabe = false }) {
  if (!s || typeof s !== "object") s = /** @type {any} */ ({});
  const laufend = betriebstag().slice(0, 7);
  const monate = Array.from({ length: 13 }, (_, i) => monatPlus(laufend, i + 1));
  const aktuellTarif = tarifImMonat(s, laufend);
  const tarife = stufenFuer(AKTUELLE_PREISVERSION).filter((t) => t.id !== aktuellTarif);
  const [offen, setOffen] = useState(offenVorgabe);
  const [zu, setZu] = useState(tarife[0] ? tarife[0].id : "");
  const [zustimmung, setZustimmung] = useState("");
  const [ab, setAb] = useState(monate[0]);
  const [sofort, setSofort] = useState(false);
  const [code, setCode] = useState("");
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  const istUpgrade = istTarifUpgrade(AKTUELLE_PREISVERSION, aktuellTarif || "", zu);
  const vorgemerkt = (s.tarifVerlauf || []).find((e) => e && typeof e.ab === "string" && e.ab > laufend);
  const stufen = stufenFuer(preisversionFuer(s));
  const name = (stufen.find((t) => t.id === aktuellTarif) || { name: aktuellTarif || "—" }).name;
  const zielName = vorgemerkt ? (stufen.find((t) => t.id === vorgemerkt.zu_tarif) || { name: vorgemerkt.zu_tarif || "—" }).name : null;
  const senden = async () => {
    if (sperreRef.current) return;
    sperreRef.current = true;
    setFehler(null); setLaeuft(true);
    try {
      const effSofort = istUpgrade && sofort;
      await akt.tarifWechseln(s.id, { zu, zustimmung: zustimmung.trim(), ab: effSofort ? laufend : ab, ...(effSofort ? { sofort: true } : {}), zweifaktor: code.trim() });
      setOffen(false); setZustimmung(""); setSofort(false);
    } catch (e) { setFehler(e.message); } finally { sperreRef.current = false; setCode(""); setLaeuft(false); }
  };
  if (!offen) return (<>
    <Pill size="sm">{vorgemerkt ? `${zielName} ab ${vorgemerkt.ab}` : name}</Pill>
    <Btn size="sm" disabled={!!vorgemerkt} onClick={() => setOffen(true)}>Tarif wechseln</Btn>
  </>);
  return (
    <section aria-label={`Tarifwechsel ${s?.name || ""}`} style={{ flexBasis: "100%", display: "grid", gap: 12, maxWidth: 460 }}>
      <Field label="Neuer Tarif" hint={`Preisversion ${AKTUELLE_PREISVERSION}; vereinbart ist ${name}.`}>
        <Sel value={zu} onChange={(e) => setZu(e.target.value)}>
          {tarife.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel></Field>
      <Field label="Bezug auf die Zustimmung des Kunden" hint="Freitext oder Aktenzeichen, keine weiteren Personendaten (höchstens 120 Zeichen).">
        <Inp value={zustimmung} maxLength={120} onChange={(e) => setZustimmung(e.target.value)} /></Field>
      <Field label="Wirkt ab" hint={istUpgrade ? "Upgrades können sofort (ab heute, bei Jahresvorauszahlung taggenau anteilig) oder ab einem Monatsersten wirken." : "Herabstufungen wirken frühestens ab dem Folgemonat, nie rückwirkend."}>
        <Sel value={ab} disabled={istUpgrade && sofort} onChange={(e) => setAb(e.target.value)}>
          {monate.map((m) => <option key={m} value={m}>{m}</option>)}</Sel></Field>
      {istUpgrade && (
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: C.text }}>
          <input type="checkbox" checked={sofort} onChange={(e) => setSofort(e.target.checked)} />
          <span>Sofort wirksam (ab heute, Upgrade auf höheren Tarif)</span>
        </label>
      )}
      <Field label="Code aus der Authenticator-App (zweiter Faktor)" hint="Jeder Code gilt nur einmal.">
        <Inp {...CODEFELD} value={code} maxLength={16} onChange={(e) => setCode(e.target.value)} placeholder="6-stelliger Code" /></Field>
      {fehler && <div role="alert" style={{ fontSize: 13.5, color: C.danger, lineHeight: 1.5 }}>{fehler}</div>}
      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
        <Btn kind="quiet" disabled={laeuft} onClick={() => { setOffen(false); setFehler(null); setCode(""); setZustimmung(""); setSofort(false); setZu(tarife[0] ? tarife[0].id : ""); setAb(monate[0]); }}>Abbrechen</Btn>
        <Btn kind="primary" disabled={laeuft || !zu || !zustimmung.trim() || !code.trim()} onClick={senden}>Tarif wechseln</Btn>
      </div>
    </section>);
}

/* Über „Neuer Mandant“ angelegte Betriebe liegen in eigenen Datenräumen, nicht in db.mandanten. */
function eigRaumStatusInfo(r) {
  const roh = typeof r?.status === "string" ? r.status.trim() : "";
  if (!roh) return { label: "Status im Datenraum", tone: undefined, vermerkt: false };
  const bekannt = STATUS.find((x) => x.id === roh);
  return bekannt ? { label: bekannt.label, tone: bekannt.tone, vermerkt: true } : { label: roh, tone: undefined, vermerkt: true };
}
function eigRaumTarifInfo(r) {
  const roh = typeof r?.tarif === "string" ? r.tarif.trim() : "";
  if (!roh) return { label: "Tarif im Datenraum", tone: "warn", vermerkt: false };
  const pv = typeof r?.preisversion === "string" && r.preisversion.trim() ? r.preisversion.trim() : AKTUELLE_PREISVERSION;
  let stufen = [];
  try { stufen = stufenFuer(pv); } catch { stufen = []; }
  const st = stufen.find((t) => t.id === roh);
  return { label: st ? `Tarif ${st.name}` : `Tarif ${roh}`, tone: undefined, vermerkt: true };
}
const istPilotObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/* Einheitliche 60-Tage-Pilotstatus- und Vertragsverknüpfungs-Ableitung (ID 63, fail-closed, ohne personenbezogene Daten). */
export function pilotStatusInfo(m, stichtag = betriebstag()) {
  const obj = istPilotObjekt(m) ? m : null;
  if (!obj) {
    return {
      hatBezug: false,
      zustand: "keiner",
      label: "Kein Pilotbetrieb",
      tone: undefined,
      detail: "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
      verknuepfung: "noch nicht mit Vertrag verknüpft",
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }
  const pg = istPilotObjekt(obj.preisgestaltung) ? obj.preisgestaltung : {};
  const pilotRoh = istPilotObjekt(pg.pilot) ? pg.pilot : null;
  const aktiv = pilotAktiv(obj);
  const hist = Array.isArray(pg.pilotHistorie)
    ? pg.pilotHistorie.filter((h) => istPilotObjekt(h) && datumGueltig(h.seit))
    : [];
  const letzterHist = hist.length
    ? [...hist].sort((a, b) => a.seit.localeCompare(b.seit)).at(-1)
    : null;
  const prRoh = istPilotObjekt(pg.pilotrabatt) ? pg.pilotrabatt : null;
  const versionId = preisversionFuer(obj);
  const version = preisversion(versionId);
  const prGueltig = !!(prRoh && datumGueltig(prRoh.seit) && pilotrabattZulaessig(prRoh.nummer, version));
  const prNummer = prRoh && Number.isInteger(prRoh.nummer) && prRoh.nummer >= 1 ? prRoh.nummer : null;
  const modus = aktiv ? pilotModusVon(obj) : null;
  const modusText = modus === "fuehrend" ? " · führend" : modus === "parallelbetrieb" ? " · Parallelbetrieb" : "";

  const seit = aktiv ? pg.pilot.seit : (letzterHist ? letzterHist.seit : null);
  const bis = !aktiv && letzterHist && datumGueltig(letzterHist.bis) ? letzterHist.bis : null;
  const vertragsbeginn = seit ? pilotVertragsbeginn(versionId, seit) : null;
  const bezugstag = typeof stichtag === "string" && datumGueltig(stichtag) ? stichtag : betriebstag();

  const verknuepfung = (() => {
    if (prGueltig) {
      if (vertragsbeginn && prRoh.seit === vertragsbeginn) {
        return `Verknüpft mit Pilotvertrag #${prRoh.nummer} (ab ${fDatum(prRoh.seit)})`;
      }
      if (vertragsbeginn) {
        return `Pilotvertrag #${prRoh.nummer} ab ${fDatum(prRoh.seit)} (weicht von ${fDatum(vertragsbeginn)} ab)`;
      }
      return `Pilotrabatt #${prRoh.nummer} ab ${fDatum(prRoh.seit)}`;
    }
    if (prRoh) {
      return prNummer !== null
        ? `Pilotrabatt-Verknüpfung #${prNummer} unvollständig — noch nicht gültig mit Vertrag verknüpft`
        : "Pilotrabatt-Verknüpfung unvollständig — noch nicht gültig mit Vertrag verknüpft";
    }
    return "noch nicht mit Vertrag verknüpft";
  })();

  if (aktiv && seit) {
    if (!vertragsbeginn) {
      return {
        hatBezug: true,
        zustand: "aktiv_ohne_60",
        label: `Pilotbetrieb aktiv${modusText}`,
        tone: "accent",
        detail: `Pilotstart ${fDatum(seit)} · Preisversion ${versionId} ohne 60-Tage-Frist hinterlegt · ${verknuepfung}.`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn: null,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: null,
        modus,
      };
    }
    const z = testphaseZustand({ istPilot: true, startDatum: seit, stichtag: bezugstag });
    if (z.tagNr === 0) {
      return {
        hatBezug: true,
        zustand: "geplant",
        label: `Pilot geplant${modusText}`,
        tone: "accent",
        detail: `60-Tage-Pilotphase startet am ${fDatum(seit)} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: null,
        tagNr: 0,
        modus,
      };
    }
    if (z.aktiv) {
      const restLabel = z.restTage === 0
        ? `letzter Tag (${z.tagNr}/${PILOT_FREITAGE})`
        : `noch ${z.restTage} Tag${z.restTage === 1 ? "" : "e"} (${z.tagNr}/${PILOT_FREITAGE})`;
      return {
        hatBezug: true,
        zustand: "aktiv",
        label: `Pilot · ${restLabel}`,
        tone: z.restTage <= 7 ? "warn" : "accent",
        detail: `Seit ${fDatum(seit)}${modusText} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: z.restTage,
        tagNr: z.tagNr,
        modus,
      };
    }
    if (z.abgelaufen) {
      return {
        hatBezug: true,
        zustand: "abgelaufen",
        label: "Pilot · 60 Tage abgelaufen",
        tone: "warn",
        detail: `Seit ${fDatum(seit)}${modusText} · 60-Tage-Frist beendet · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung} (keine automatische Umwandlung).`,
        verknuepfung,
        seit,
        bis: null,
        vertragsbeginn,
        pilotNummer: prGueltig ? prRoh.nummer : null,
        restTage: 0,
        tagNr: z.tagNr,
        modus,
      };
    }
    return {
      hatBezug: true,
      zustand: "aktiv_ohne_60",
      label: `Pilotbetrieb aktiv${modusText}`,
      tone: "accent",
      detail: `Pilotstart ${fDatum(seit)} · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)} · ${verknuepfung}.`,
      verknuepfung,
      seit,
      bis: null,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus,
    };
  }

  if (letzterHist && seit) {
    const vbTeil = vertragsbeginn
      ? ` · möglicher Vertragsbeginn ${fDatum(vertragsbeginn)}`
      : ` · Preisversion ${versionId} ohne 60-Tage-Frist`;
    return {
      hatBezug: true,
      zustand: "beendet",
      label: "Pilotphase beendet",
      tone: "neutral",
      detail: `Pilotzeitraum ${fDatum(seit)}${bis ? ` bis ${fDatum(bis)}` : ""}${vbTeil} · ${verknuepfung}.`,
      verknuepfung,
      seit,
      bis,
      vertragsbeginn,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (pilotRoh) {
    return {
      hatBezug: true,
      zustand: "unvollstaendig",
      label: "Pilotstart unvollständig",
      tone: "warn",
      detail: `Eintrag im Pilotfeld unvollständig (Startdatum/Grund erforderlich) · ${verknuepfung}.`,
      verknuepfung,
      seit: datumGueltig(pilotRoh.seit) ? pilotRoh.seit : null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  if (prRoh) {
    return {
      hatBezug: true,
      zustand: "nur_rabatt",
      label: prGueltig ? `Pilotrabatt #${prRoh.nummer}` : "Pilotrabatt unvollständig",
      tone: prGueltig ? "accent" : "warn",
      detail: `Kein 60-Tage-Pilotstart hinterlegt · ${verknuepfung}.`,
      verknuepfung,
      seit: null,
      bis: null,
      vertragsbeginn: null,
      pilotNummer: prGueltig ? prRoh.nummer : null,
      restTage: null,
      tagNr: null,
      modus: null,
    };
  }

  return {
    hatBezug: obj.status === "test",
    zustand: "keiner",
    label: obj.status === "test" ? "Noch nicht mit Vertrag verknüpft" : "Kein Pilotbetrieb",
    tone: undefined,
    detail: obj.status === "test"
      ? "Kein 60-Tage-Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft."
      : "Kein Pilotstart hinterlegt — noch nicht mit Vertrag verknüpft.",
    verknuepfung: "noch nicht mit Vertrag verknüpft",
    seit: null,
    bis: null,
    vertragsbeginn: null,
    pilotNummer: null,
    restTage: null,
    tagNr: null,
    modus: null,
  };
}

function eigRaumPilot(r) {
  return r?.pilot === true
    || (!!r?.pilot && typeof r.pilot === "object"
      && (r.pilot.aktiv === true || (typeof r.pilot.seit === "string" && r.pilot.seit.trim() !== "")));
}
function eigRaumPilotStatus(r, stichtag) {
  if (!eigRaumPilot(r)) return null;
  const pObj = istPilotObjekt(r?.pilot) ? r.pilot : null;
  const pv = typeof r?.preisversion === "string" ? r.preisversion.trim() : "";
  if (pObj && datumGueltig(pObj.seit)) {
    const mSynth = {
      ...(pv ? { preisversion: pv } : {}),
      preisgestaltung: {
        pilot: pObj,
        ...(istPilotObjekt(r?.pilotrabatt) ? { pilotrabatt: r.pilotrabatt } : {}),
      },
    };
    if (pv && preisversionFuer(mSynth) === pv && pilotAktiv(mSynth)) {
      return pilotStatusInfo(mSynth, stichtag);
    }
    return {
      label: "Pilotstatus im Datenraum",
      tone: "warn",
      detail: `Pilotstart im Vermerk: ${fDatum(pObj.seit)} — 60-Tage-Frist und Vertragsverknüpfung im Datenraum prüfen (keine Schätzung).`,
      vertragsbeginn: null,
    };
  }
  return {
    label: "Pilotstatus im Datenraum",
    tone: "warn",
    detail: "60-Tage-Pilotstatus und Vertragsverknüpfung im Datenraum prüfen (im Protokollvermerk nicht hinterlegt).",
    vertragsbeginn: null,
  };
}
function EigeneDatenraeume({ protokoll }) {
  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);
  const heuteTag = betriebstag();
  if (!raeume.length) return null;
  return (
    <Card style={{ marginTop: 20 }}>
      <CardHead>Betriebe in eigenen Datenräumen</CardHead>
      <div style={{ padding: "14px var(--pad-x)", fontSize: 13, color: C.dim, lineHeight: 1.55 }}>
        Über „Neuer Mandant“ angelegt. Sie stehen nicht in der Liste oben und zählen nicht in die Kennzahlen.
        {" "}Tarif-, Pilot- und Statusdaten liegen isoliert im jeweiligen Datenraum und werden hier nur angezeigt, sofern sie im Protokollvermerk stehen — niemals geschätzt.
      </div>
      {raeume.map((r) => {
        const st = eigRaumStatusInfo(r);
        const tf = eigRaumTarifInfo(r);
        const istPilot = eigRaumPilot(r);
        const pilotInfo = eigRaumPilotStatus(r, heuteTag);
        const fehlend = [!tf.vermerkt ? "Tarif" : null, !st.vermerkt ? "Status" : null].filter(Boolean);
        return (
        <div key={r.raum} style={{ padding: "14px var(--pad-x)", borderTop: `1px solid ${C.lineSoft}` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 15, fontWeight: 620 }}>{r.name}</span>
            <Pill size="sm" tone={st.tone}>{st.label}</Pill>
            <Pill size="sm" tone={tf.tone}>{tf.label}</Pill>
            {istPilot && <Pill size="sm" tone="warn">Pilot</Pill>}
          </div>
          <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4 }}>
            {(BRANCHEN.find((b) => b[0] === r.branche) || [])[1] || r.branche} · angelegt {typeof r.angelegt === "string" ? fDatum(r.angelegt.slice(0, 10)) : "—"} ·
            {" "}{zahl(r.zugaenge)} Zugänge · Datenraum <code style={{ ...NUM }}>{r.raum}</code>
          </div>
          {pilotInfo && (
            <div style={{ fontSize: 12.5, color: C.dim, marginTop: 6, lineHeight: 1.45 }}>
              <Pill size="sm" tone={pilotInfo.tone}>{pilotInfo.label}</Pill>{" "}
              <span>{pilotInfo.detail}</span>
            </div>
          )}
          <div style={{ fontSize: 12, color: C.dimmer, marginTop: 4, lineHeight: 1.45 }}>
            {fehlend.length > 0
              ? <>Hinweis: {fehlend.join(" und ")} {fehlend.length === 1 ? "ist" : "sind"} im Protokollvermerk nicht hinterlegt. Für verbindliche Vertragsdaten oder eine Tarifzuweisung bitte direkt im Datenraum prüfen (mit Betreiber-Sitzung und zweitem Faktor).</>
              : <>Aus Protokollvermerk; verbindliche Tarif-, Pilot- und Statusänderungen nur im Datenraum (mit Betreiber-Sitzung und zweitem Faktor).</>}
          </div>
          <RaumZugaenge raum={r.raum} />
        </div>);
      })}
    </Card>);
}

/* Preis-Kurzhinweis je Rollenkarte nach der tatsächlichen Preisversion des Mandanten
   (ab 2026-12-19: 1. BL kostenlos und nicht gegen die 15/16-Großkundenschwelle,
   weitere BL und Sub-Planer mit eigenen Planungsrechten zählen als Planer; Altversionen bleiben „kostenfrei“). */
export function rollenPreisHinweis(rolleId, s) {
  const preis = (s && s.preis) || {};
  const pz = preis.planerZaehlung;
  const freiBL = pz ? pz.kostenloseBetriebsleiter : (Number(preis.stufe && preis.stufe.kostenloseBetriebsleiter) || 0);
  if (rolleId === "planer") {
    return preis.zusatzPlaner > 0 ? `${preis.zusatzPlaner} zusätzlich` : "im Kontingent";
  }
  if (freiBL <= 0) return "kostenfrei";
  if (rolleId === "leitung") {
    const bl = pz ? pz.betriebsleiter : ((s && s.zugaenge && s.zugaenge.leitung) || 0);
    const blZaehlt = Math.max(0, bl - freiBL);
    return blZaehlt > 0 ? `${freiBL} frei, ${blZaehlt} als Planer` : "1. kostenlos, ab 2. Planer";
  }
  if (rolleId === "subplaner") {
    const mitRecht = pz ? pz.subplaner : 0;
    const ohneRecht = pz ? pz.subplanerOhneRecht : 0;
    if (mitRecht > 0 && ohneRecht > 0) return `${mitRecht} als Planer, ${ohneRecht} frei`;
    if (mitRecht > 0) return "als Planer gezählt";
    if (ohneRecht > 0) return "ohne Planungsrecht frei";
    return "mit Planungsrecht gezählt";
  }
  if (rolleId === "mitarbeiter") return "zählt zur Tarifstufe";
  return "kostenfrei";
}

export function BetreiberMandanten({ db, akt, oeffne }) {
  const [neu, setNeu] = useState(false);
  const heuteTag = betriebstag();
  const monat = paketTag().slice(0, 7);
  const mandanten = Array.isArray(db?.mandanten) ? db.mandanten.filter((m) => m && typeof m === "object") : [];
  const hatPaketKuendigung = (s) => {
    const m = mandanten.find((x) => x.id === s.id);
    return !!m && (Array.isArray(m.pakete) ? m.pakete : [])
      .some((id) => paketKuendigung(m, id) !== null && !paketGekuendigtZum(m, id, monat));
  };
  const sichten = mandanten.map((m) => betreiberSicht(db,
    Array.isArray(m.personen) && Array.isArray(m.einheiten) && Array.isArray(m.dienstarten)
      ? m : { ...m, personen: Array.isArray(m.personen) ? m.personen : [], einheiten: Array.isArray(m.einheiten) ? m.einheiten : [], dienstarten: Array.isArray(m.dienstarten) ? m.dienstarten : [] }));
  const mrr = sichten.reduce((a, s) => a + (Number.isFinite(Number(s?.preis?.wirksam)) ? Number(s.preis.wirksam) : 0), 0);
  const zusatzPlaner = sichten.reduce((a, s) => a + (s?.preis?.zusatzPlaner || 0), 0);
  const zuschlagsstandorte = sichten.reduce((a, s) => a + (Array.isArray(s?.preis?.standortzuschlaege?.posten) ? s.preis.standortzuschlaege.posten.length : 0), 0);

  return (
    <div className="c15-bm-seite">
      <H1 sub="Je Kunde ein Mandant und eine Stufe. Was den Preis bewegt, entscheidet der Kunde selbst — ein zusätzlicher Planer-Zugang oder ein Standort über dem Kontingent. Identitätsklärung der Leitungen: unter „Selbststarts“."
        right={<Btn kind="primary" onClick={() => setNeu(true)}>Mandant anlegen</Btn>}>Mandanten</H1>

      <div className="c15-bm-kpis">
      <KpiRow min={150}>
        <Kpi label="Wiederkehrender Umsatz" value={eur0(mrr)} unit="/ Monat" tone="accent"
          sub={`${sichten.filter((s) => s.preis?.zahlt).length} von ${sichten.length} zahlend`} />
        <Kpi label="Zusatz-Planer" value={zahl(zusatzPlaner)} sub="über alle Mandanten hinweg" />
        <Kpi label="Zuschlagspflichtige Standorte" value={zahl(zuschlagsstandorte)} sub="über dem jeweiligen Kontingent" />
        <Kpi label="Jahreswert" value={eur0(mrr * 12)} sub="bei unverändertem Bestand" />
      </KpiRow>
      </div>

      <div style={{ display: "grid", gap: 16, marginTop: 20 }}>
        {sichten.map((s, idx) => {
          const st = stat(s.status);
          const pilotInfo = pilotStatusInfo(mandanten[idx], heuteTag);
          return (
            <Card key={s.id} hover style={{ padding: 22 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 18, flexWrap: "wrap" }}>
                <div style={{ minWidth: 210, flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 5 }}>
                    <span style={{ fontSize: 18, fontWeight: 620, letterSpacing: "-.02em" }}>{s.name}</span>
                    <Pill size="sm" tone={st.tone}>{st.label}</Pill>
                  </div>
                  <div style={{ fontSize: 12.5, color: C.dimmer }}>
                    {(BRANCHEN.find((b) => b[0] === s.branche) || [])[1]} · seit {fDatum(s.seit)}
                    {s.stichtag ? ` · Stichtag ${fDatum(s.stichtag)}` : ""} · {s.kontakt}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center" }}>
                  <Sel value={s.status} aria-label={`Status für ${s.name}`} onChange={(e) => akt.setzeStatus(s.id, e.target.value)} style={{ width: 146 }}>
                    {STATUS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Sel>
                  {/* W89 (F2, dunkel): trägt die Sicht den Tarifverlauf (Schalter an), ersetzt der eigene Weg die Tarifauswahl. */}
                  {Array.isArray(s.tarifVerlauf) ? <TarifwechselFormular s={s} akt={akt} /> : <Sel value={s.tarif ?? ""} aria-label={`Tarif für ${s.name}`} onChange={(e) => akt.setzeTarif(s.id, e.target.value)} style={{ width: 152 }}>
                    {tarifAusserhalb(s.tarif, preisversionFuer(s)) && <option value={tarifAusserhalb(s.tarif, preisversionFuer(s)).id} disabled>
                      {tarifAusserhalb(s.tarif, preisversionFuer(s)).name}</option>}
                    {stufenFuer(preisversionFuer(s)).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Sel>}
                  <Btn size="sm" onClick={() => oeffne(s.id)}>Details</Btn>
                </div>
              </div>

              {pilotInfo.hatBezug && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.lineSoft}`, display: "grid", gap: 4 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Pill size="sm" tone={pilotInfo.tone}>{pilotInfo.label}</Pill>
                    {pilotInfo.vertragsbeginn && (
                      <span style={{ fontSize: 12, color: C.dim, ...NUM }}>
                        Vertragsbeginn {fDatum(pilotInfo.vertragsbeginn)}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.45 }}>{pilotInfo.detail}</div>
                </div>
              )}

              <div style={{ display: "grid", gap: 12, marginTop: 20 }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 154px),1fr))", gap: 12 }}>
                {ROLLEN.filter((r) => !r.extern).map((r) => {
                  const z = s.zugaenge?.[r.id] || 0;
                  return (
                    <div key={r.id} className="karte" style={{ padding: "12px 11px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 7 }}>
                        <span style={{ width: 21, height: 21, flexShrink: 0, borderRadius: "var(--v4-r-klein)", background: `${r.farbe}1E`, color: lesbar(r.farbe),
                          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700 }}>{r.kurz}</span>
                        <span style={{ fontSize: 11.5, color: C.dim, minWidth: 0, overflowWrap: "anywhere", hyphens: "auto", lineHeight: 1.25 }}>{r.label}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 5 }}>
                        <span style={{ fontSize: 22, fontWeight: 650, ...NUM }}>{z}</span>
                        <span style={{ fontSize: 11, color: C.dimmer, ...NUM }}>
                          {rollenPreisHinweis(r.id, s)}</span>
                      </div>
                    </div>);
                })}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 220px),1fr))", gap: 12 }}>
                <div className="karte" style={{ padding: "12px 14px" }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Standorte</div>
                  <div style={{ fontSize: 22, fontWeight: 650,
                    color: Array.isArray(s.preis?.standortzuschlaege?.posten) && s.preis.standortzuschlaege.posten.length ? C.warn : C.text, ...NUM }}>
                    {s.standorte}<span style={{ fontSize: 12, color: C.dimmer, fontWeight: 400 }}>
                      /{s.preis?.stufe?.standorteInklusive ?? "—"} inkl.</span></div>
                </div>
                <div className="karte" style={{ padding: "12px 14px", background: C.bg }}>
                  <div style={{ fontSize: 11.5, color: C.dim, marginBottom: 7 }}>Monatspreis</div>
                  <div style={{ fontSize: 20, fontWeight: 650, color: s.preis?.zahlt ? C.accent : C.dimmer, ...NUM }}>{eur(s.preis?.gesamt)}</div>
                  <div style={{ fontSize: 10.5, color: C.dimmer, marginTop: 3, ...NUM }}>
                    {eur(s.preis?.grund)} Grund
                    {s.preis?.summePlaner > 0 ? ` + ${eur(s.preis.summePlaner)} Planer` : ""}
                    {s.preis?.summeStandorte > 0 ? ` + ${eur(s.preis.summeStandorte)} Standort` : ""}
                    {s.preis?.summePakete > 0 ? ` + ${eur(s.preis.summePakete)} Paket` : ""}
                    {hatPaketKuendigung(s) ? " · Kündigung vorgemerkt" : ""}</div>
                </div>
                </div>
              </div>
            </Card>);
        })}
      </div>

      <EigeneDatenraeume protokoll={db?.protokoll} />

      <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 18, lineHeight: 1.55, maxWidth: 760 }}>
        Diese Ansicht enthält keine personenbezogenen Daten. Sichtbar sind Anzahl und Art der vergebenen
        Zugänge, nicht die Personen dahinter. Vergibt ein Planer im Betrieb einen weiteren Zugang, ändert
        sich hier unmittelbar die Zahl und der Monatspreis.
      </div>

      {neu && <MandantAnlegen db={db} akt={akt} onClose={() => setNeu(false)} />}
    </div>);
}
