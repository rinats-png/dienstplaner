/* Crystal 1.5 — PlanungsreifeKarte (P0-A § 4.1, § 4.7)
   Eingebunden in heute -> start und planung -> plan; kein neuer Navigationspunkt. */
import { useEffect, useMemo, useRef, useState } from "react";
import { CrystalKarte, CrystalEinlass, CrystalHinweisKompakt } from "../../crystal15/CrystalFormen.jsx";
import { Btn, Pill } from "../../ui/bausteine.jsx";
import { darf } from "../../lib/berechtigung.js";
import { sitzungsKopf, zugangsdaten } from "../../speicher.js";
import { heute as heuteTag } from "../../lib/datum.js";
import { reifeFuerMonat } from "../planungsreife.jsx";
import { reifePunkteFuerAnzeige, reifeUrteilMitKonfig, sprungAusfuehren } from "../../lib/planungsreife-konfig.js";
import { planerWegFehler, VORSCHLAG_NEU_LADEN } from "../../lib/planer-oberflaeche.js";
import { BERICHT_STELLE_GRUND_TEXT } from "../../lib/planer-bericht.js";
import { PLANER_AN, planerModusWirksam } from "../../../server/lib/engine/planer.mjs";
import "../../crystal15/automatisierung-ui.css";

const TONE = {
  bereit: { tone: "ok", zeichen: "●", text: "Planungsbereit" },
  bereit_mit_hinweisen: { tone: "warn", zeichen: "◆", text: "Bereit mit Hinweisen" },
  nicht_bereit: { tone: "danger", zeichen: "▲", text: "Noch nicht bereit" },
};

const PRIO_PILL = {
  kritisch: { tone: "danger", zeichen: "▲", label: "Kritisch" },
  hoch: { tone: "warn", zeichen: "◆", label: "Wichtig" },
  hinweis: { tone: "neutral", zeichen: "●", label: "Hinweis" },
};

const AUTO_FEHLER_TEXT = {
  "entwurf-unbekannt": "Für diesen Monat liegt kein gespeicherter Auto-Entwurf vor. Es wurde nichts verändert.",
  "nicht-automatisch": "Die automatische Planung ist für diesen Betrieb nicht aktiviert. Es wurde nichts übernommen.",
};

const AUTO_ZUSTAND_TEXT = {
  wartet_debounce: "wartet kurz auf weitere Änderungen",
  laeuft: "Berechnung läuft bereits",
};

const OFFEN_GRUND_TEXT = Object.freeze({
  ...BERICHT_STELLE_GRUND_TEXT,
  ruhezeit: "Ruhezeit unterschritten",
});
const OFFEN_GRUND_UNBEKANNT = "Grund nicht näher bezeichnet";

const MAX_NAMEN = 6;
const MAX_ZEILEN = 8;
const MAX_ENTWURF_ZEILEN = 20;
const MAX_HINWEISE_OFFEN = 5;
const GUELTIGE_PLANER_MODI = new Set(["aus", "knopfdruck", "automatisch"]);

export function lesePlanerModus(autoStatus, m) {
  if (autoStatus && typeof autoStatus === "object") {
    return GUELTIGE_PLANER_MODI.has(autoStatus.modus) ? autoStatus.modus : "aus";
  }
  try {
    const wirksam = planerModusWirksam(m && m.einstellungen, PLANER_AN);
    return GUELTIGE_PLANER_MODI.has(wirksam) ? wirksam : "aus";
  } catch {
    return "aus";
  }
}

function modusText(modus) {
  if (modus === "automatisch") return "Aktiv (Entwurf)";
  if (modus === "knopfdruck" || modus === "manuell") return "Auf Knopfdruck";
  return "Deaktiviert";
}

function formatDatumKurz(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

function formatZeitpunkt(iso) {
  if (typeof iso !== "string" || !iso) return "";
  try {
    const t = new Date(iso);
    if (!Number.isFinite(t.getTime())) return iso.slice(0, 16);
    return t.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso.slice(0, 16);
  }
}

function autoWegFehler(status, daten, schreibend = false) {
  const code = daten && typeof daten.code === "string" ? daten.code : null;
  if (code && Object.prototype.hasOwnProperty.call(AUTO_FEHLER_TEXT, code)) {
    return { code, text: AUTO_FEHLER_TEXT[code], neuLaden: code === "entwurf-unbekannt" };
  }
  return planerWegFehler(status, daten, { schreibend });
}

function entwurfStatusMeta(entwurf) {
  if (entwurf.uebernommen === true) return { tone: "ok", zeichen: "●", text: "Übernommen" };
  if (entwurf.aktuell === false) return { tone: "danger", zeichen: "▲", text: "Veraltet" };
  if (entwurf.status === "teilplan" || entwurf.teilplan === true) return { tone: "warn", zeichen: "◆", text: "Teilplan bereit" };
  return { tone: "accent", zeichen: "●", text: "Entwurf bereit" };
}

function entwurfWarnungen(entwurf, diensteMap) {
  const warnungen = [];
  if (entwurf.aktuell === false && entwurf.uebernommen !== true) {
    warnungen.push({
      id: "veraltet",
      prioritaet: "kritisch",
      titel: "Plan oder Regeln wurden nach der Erstellung geändert",
      detail: "Dieser Auto-Entwurf ist veraltet und kann nicht übernommen werden. Bitte einen neuen Auto-Entwurf anstoßen.",
    });
  }
  if (entwurf.rang && ((Number(entwurf.rang.gesetz) || 0) > 0 || (Number(entwurf.rang.muss) || 0) > 0)) {
    warnungen.push({
      id: "regelkonflikt",
      prioritaet: "kritisch",
      titel: "Regelverstoß im Entwurf gemeldet",
      detail: `Gesetz: ${Number(entwurf.rang.gesetz) || 0}, Pflichtvorgaben: ${Number(entwurf.rang.muss) || 0}. Bitte vor einer Übernahme prüfen.`,
    });
  }
  const ausgeschlObj = entwurf.ausgeschlosseneIds && typeof entwurf.ausgeschlosseneIds === "object" ? entwurf.ausgeschlosseneIds : null;
  const ausgeschl = ausgeschlObj && Array.isArray(ausgeschlObj.personen) ? ausgeschlObj.personen.length : 0;
  const ausgeschlAbw = ausgeschlObj && Array.isArray(ausgeschlObj.abwesenheiten) ? ausgeschlObj.abwesenheiten.length : 0;
  const ausgeschlVorg = ausgeschlObj && Array.isArray(ausgeschlObj.vorgaben) ? ausgeschlObj.vorgaben.length : 0;
  const voraussetzungen = Array.isArray(entwurf.voraussetzungen) ? entwurf.voraussetzungen : [];
  if (entwurf.status === "teilplan" || entwurf.teilplan === true || ausgeschl > 0 || ausgeschlAbw > 0 || ausgeschlVorg > 0) {
    const gruende = voraussetzungen.map((v) => (v && v.text ? String(v.text) : "")).filter(Boolean).slice(0, 3);
    const teile = [
      ...(ausgeschl > 0 ? [`${ausgeschl} Person${ausgeschl === 1 ? "" : "en"}`] : []),
      ...(ausgeschlAbw > 0 ? [`${ausgeschlAbw} Abwesenheit${ausgeschlAbw === 1 ? "" : "en"}`] : []),
      ...(ausgeschlVorg > 0 ? [`${ausgeschlVorg} Vorgabe${ausgeschlVorg === 1 ? "" : "n"}`] : []),
    ];
    warnungen.push({
      id: "teilplan",
      prioritaet: "hoch",
      titel: teile.length > 0 ? `Teilplan: ${teile.join(", ")} vorerst ausgeklammert` : "Teilplan mit offenen Voraussetzungen",
      detail: gruende.length ? gruende.join(" · ") : "Einige Voraussetzungen fehlten bei der Berechnung.",
    });
  }
  const offen = Array.isArray(entwurf.offen) ? entwurf.offen : [];
  if (offen.length > 0) {
    const beispiele = offen.slice(0, MAX_HINWEISE_OFFEN).map((o) => {
      if (!o || typeof o !== "object") return "";
      const tag = formatDatumKurz(o.datum);
      const dienst = diensteMap.get(String(o.dienstId)) || String(o.dienstId || "Dienst");
      const grundText = typeof o.grund === "string" && o.grund.trim()
        ? (Object.hasOwn(OFFEN_GRUND_TEXT, o.grund) ? OFFEN_GRUND_TEXT[o.grund] : OFFEN_GRUND_UNBEKANNT)
        : "";
      const grund = grundText ? ` (${grundText})` : "";
      return [tag, dienst].filter(Boolean).join(" ") + grund;
    }).filter(Boolean);
    const rest = offen.length - beispiele.length;
    warnungen.push({
      id: "offen",
      prioritaet: "hoch",
      titel: `${offen.length} offene Stelle${offen.length === 1 ? "" : "n"} unbesetzt`,
      detail: beispiele.length
        ? `${beispiele.join(" · ")}${rest > 0 ? ` · und ${rest} weitere` : ""}`
        : "Die offenen Stellen wurden ohne Regelverstoß belassen.",
    });
  }
  if ((Number(entwurf.ursachenUnvollstaendig) || 0) > 0) {
    warnungen.push({
      id: "ursachen",
      prioritaet: "hinweis",
      titel: `Ursachenanalyse für ${Number(entwurf.ursachenUnvollstaendig)} Stelle${Number(entwurf.ursachenUnvollstaendig) === 1 ? "" : "n"} unvollständig`,
      detail: "Die Detailprüfung erreichte ihre Rechengrenze.",
    });
  }
  if (entwurf.bericht && entwurf.bericht.zusammenfassung && entwurf.bericht.zusammenfassung.konflikte
    && entwurf.bericht.zusammenfassung.konflikte.abgeschnitten === true) {
    warnungen.push({
      id: "abgeschnitten",
      prioritaet: "hinweis",
      titel: "Konfliktliste im Bericht gekürzt",
      detail: "Es liegen mehr Konflikte vor, als einzeln aufgeführt werden.",
    });
  }
  const nichtBewertet = Array.isArray(entwurf.nichtBewertet) ? entwurf.nichtBewertet.filter(Boolean) : [];
  if (nichtBewertet.length > 0) {
    warnungen.push({
      id: "nicht-bewertet",
      prioritaet: "hinweis",
      titel: "Nicht vollständig bewertete Kriterien",
      detail: nichtBewertet.slice(0, 4).join(", "),
    });
  }
  return warnungen;
}

export function AutoEntwurfBereich({
  m,
  entwurf,
  entwurfZiel = "plan",
  darfUebernehmen = false,
  pruefStand = null,
  laeuft = false,
  meldung = "",
  onPruefen = null,
  onBestaetigen = null,
  onAbbrechen = null,
  onNeuLaden = null,
}) {
  if (!entwurf || typeof entwurf !== "object") return null;

  const gesetzt = Array.isArray(entwurf.gesetzt) ? entwurf.gesetzt : [];
  const offen = Array.isArray(entwurf.offen) ? entwurf.offen : [];
  const zuordnungen = new Map(
    (Array.isArray(entwurf.tageszuordnungen) ? entwurf.tageszuordnungen : [])
      .filter((z) => z && typeof z === "object")
      .map((z) => [`${z.personId}|${z.datum}`, String(z.einheitId || "")]),
  );
  const personenMap = new Map(
    (m && Array.isArray(m.personen) ? m.personen : [])
      .map((p) => [String(p.id), `${p.vorname || ""} ${p.nachname || ""}`.trim() || String(p.id)]),
  );
  const diensteMap = new Map(
    (m && Array.isArray(m.dienstarten) ? m.dienstarten : [])
      .map((d) => [String(d.id), d.name || String(d.id)]),
  );
  const einheitenMap = new Map(
    (m && Array.isArray(m.einheiten) ? m.einheiten : [])
      .map((e) => [String(e.id), e.name || String(e.id)]),
  );

  const daten = gesetzt.map((g) => (g && typeof g.datum === "string" ? g.datum : "")).filter(Boolean).sort();
  const zeitraumText = daten.length
    ? `${formatDatumKurz(daten[0])} – ${formatDatumKurz(daten[daten.length - 1])}`
    : String(entwurf.ym || "");
  const erzeugtText = formatZeitpunkt(entwurf.erzeugtAm);
  const uebernommenText = formatZeitpunkt(entwurf.uebernommenAm);
  const meta = entwurfStatusMeta(entwurf);
  const warnungen = entwurfWarnungen(entwurf, diensteMap);
  const stellen = entwurf.bericht && entwurf.bericht.zusammenfassung ? entwurf.bericht.zusammenfassung.stellen : null;
  const zielText = entwurfZiel === "entwurf"
    ? "Unveröffentlichter Monatsentwurf"
    : "Monatsplan (geschützt bis zur Freigabe)";

  const pruefPassend = !!(
    pruefStand
    && pruefStand.aufgabeId === entwurf.aufgabeId
    && pruefStand.basis === entwurf.basis
    && (pruefStand.entwurfHash ?? null) === (entwurf.entwurfHash ?? null)
  );
  const kannPruefen = !!(darfUebernehmen && entwurf.uebernommen !== true && entwurf.aktuell !== false
    && gesetzt.length > 0 && entwurf.aufgabeId && entwurf.basis);

  const vorschauEintraege = gesetzt.slice(0, MAX_ENTWURF_ZEILEN);
  const weitereEintraege = Math.max(0, gesetzt.length - vorschauEintraege.length);

  return (
    <CrystalEinlass
      className="p0-auto-entwurf"
      role="region"
      aria-label={`Gespeicherter Auto-Entwurf ${entwurf.ym || ""}`.trim()}
      data-testid="auto-entwurf-bereich"
    >
      <div className="p0-auto-kopf">
        <div className="p0-titelgruppe">
          <h3 className="p0-auto-titel">Auto-Entwurf{entwurf.ym ? ` · ${entwurf.ym}` : ""}</h3>
          <p className="p0-unter">
            {zeitraumText ? <>Zeitraum: <b>{zeitraumText}</b>{" · "}</> : null}
            {erzeugtText ? `Erstellt: ${erzeugtText} · ` : ""}
            {`Ziel: ${zielText}`}
          </p>
        </div>
        <div className="p0-auto-pills">
          <Pill tone={meta.tone} size="sm">
            <span aria-hidden="true">{meta.zeichen} </span>{meta.text}
          </Pill>
          <Pill tone={entwurf.veroeffentlicht === true ? "warn" : "neutral"} size="sm">
            <span aria-hidden="true">{entwurf.veroeffentlicht === true ? "◆ " : "● "}</span>
            {entwurf.veroeffentlicht === true ? "Veröffentlicht" : "Nicht veröffentlicht"}
          </Pill>
        </div>
      </div>

      <div className="p0-kennzahlen" aria-label="Besetzungsdaten des Auto-Entwurfs">
        <div className="p0-wert">
          <small>Eingeplant</small>
          <b>{gesetzt.length}</b>
        </div>
        <div className="p0-wert">
          <small>Offene Stellen</small>
          <b>{offen.length}</b>
        </div>
        <div className="p0-wert">
          <small>Fixiert (geschützt)</small>
          <b>{Number(entwurf.angeheftet) || 0}</b>
        </div>
        <div className="p0-wert">
          <small>Besetzte Stellen</small>
          <b>{stellen ? `${Number(stellen.voll) || 0} / ${Number(stellen.gesamt) || 0}` : "—"}</b>
        </div>
      </div>

      {warnungen.length > 0 && (
        <ul className="p0-liste" aria-label="Konflikt- und Warnhinweise zum Auto-Entwurf">
          {warnungen.map((w) => {
            const prio = PRIO_PILL[w.prioritaet] || PRIO_PILL.hinweis;
            return (
              <li key={w.id} className="p0-zeile" data-prio={w.prioritaet}>
                <div className="p0-zeile-text">
                  <div className="p0-zeile-meta">
                    <Pill tone={prio.tone} size="sm">
                      <span aria-hidden="true">{prio.zeichen} </span>{prio.label}
                    </Pill>
                  </div>
                  <b>{w.titel}</b>
                  {w.detail && <small>{w.detail}</small>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {vorschauEintraege.length > 0 && (
        <details className="p0-details">
          <summary>Geplante Einteilungen anzeigen ({gesetzt.length})</summary>
          <ul className="p0-auto-eintraege" aria-label="Vorgeschlagene Einteilungen">
            {vorschauEintraege.map((g, idx) => {
              const pName = personenMap.get(String(g.personId)) || "Beschäftigte Person";
              const dName = diensteMap.get(String(g.dienstId)) || String(g.dienstId || "");
              const eId = zuordnungen.get(`${g.personId}|${g.datum}`);
              const eName = eId ? (einheitenMap.get(eId) || eId) : "";
              return (
                <li key={`${g.personId}|${g.datum}|${g.dienstId}|${idx}`} className="p0-auto-eintrag">
                  <span><b>{formatDatumKurz(g.datum)}</b> · {pName}</span>
                  <span>{dName}{eName ? ` · ${eName}` : ""}</span>
                </li>
              );
            })}
          </ul>
          {weitereEintraege > 0 && (
            <p className="p0-hinweis" style={{ marginTop: 6 }}>
              Und {weitereEintraege} weitere Einteilung{weitereEintraege === 1 ? "" : "en"} in diesem Entwurf.
            </p>
          )}
        </details>
      )}

      {entwurf.uebernommen === true && (
        <p className="p0-hinweis" role="status">
          Dieser Auto-Entwurf wurde{uebernommenText ? ` am ${uebernommenText}` : ""} übernommen
          {Number.isInteger(entwurf.uebernommenAnzahl) ? ` (${entwurf.uebernommenAnzahl} Einteilungen)` : ""}.
          Für Beschäftigte bleibt er bis zur Freigabe unsichtbar.
        </p>
      )}

      {entwurf.uebernommen === true && onNeuLaden && (
        <div className="p0-aktionen">
          <Btn size="sm" kind="quiet" onClick={onNeuLaden}>Ansicht neu laden</Btn>
        </div>
      )}

      {kannPruefen && !pruefPassend && (
        <div className="p0-aktionen">
          <Btn size="sm" kind="primary" disabled={laeuft} onClick={onPruefen}>
            {laeuft ? "Wird geprüft …" : "Auto-Entwurf prüfen"}
          </Btn>
        </div>
      )}

      {kannPruefen && pruefPassend && (
        <div className="p0-auto-bestaetigung" role="region" aria-label="Übernahme bestätigen">
          <p className="p0-hinweis">
            <b>Prüfung bestanden:</b> {pruefStand.anzahl} Einteilung{pruefStand.anzahl === 1 ? "" : "en"} können
            in <b>{pruefStand.ziel === "entwurf" ? "den unveröffentlichten Monatsentwurf" : "den Monatsplan (geschützt bis zur Freigabe)"}</b> übernommen werden.
            Es wurde noch nichts geschrieben.
          </p>
          <div className="p0-aktionen">
            <Btn size="sm" kind="primary" disabled={laeuft} onClick={onBestaetigen}>
              {laeuft ? "Wird übernommen …" : `Übernahme bestätigen (${pruefStand.anzahl})`}
            </Btn>
            <Btn size="sm" kind="quiet" disabled={laeuft} onClick={onAbbrechen}>
              Abbrechen
            </Btn>
          </div>
        </div>
      )}

      {meldung && (
        <p className="p0-hinweis" role="status" aria-live="polite">{meldung}</p>
      )}
    </CrystalEinlass>
  );
}

export function PlanungsreifeKarte({ sitz, ym, gehZu, nurBeiLuecken = false, aktuelleAnsicht = null }) {
  const m = sitz && sitz.mandant;
  const mId = m && m.id;
  const z = zugangsdaten();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSicherung = !!(sitz && sitz.nurSicherung === true) || !!(z && z.nurSicherung === true);
  const serverRolle = (sitz && sitz.zugangRolle) || (z && z.rolle)
    || (sitz && sitz.rolle === "betreiber" ? "betreiber" : null)
    || (sitz && sitz.person && sitz.person.rolle) || null;
  const darfSehen = darf(sitz, "plan.view.unit") || darf(sitz, "org.edit");
  /* Exakter Abgleich mit server/lib/planer-aktion.mjs (planerAktionErlaubt):
     nur leitung/planer mit plan.edit.all, nie demo oder Sicherungsschlüssel. */
  const darfAutoStatus = !!(sitz && !istDemo && !istSicherung
    && ["leitung", "planer"].includes(serverRolle) && darf(sitz, "plan.edit.all"));
  const monat = ym || heuteTag().slice(0, 7);
  const [autoStatus, setAutoStatus] = useState(null);
  const [autoMeldung, setAutoMeldung] = useState("");
  const [entwurfMeldung, setEntwurfMeldung] = useState("");
  const [pruefStand, setPruefStand] = useState(null);
  const [autoLaeuft, setAutoLaeuft] = useState(false);
  const [ladeZaehler, setLadeZaehler] = useState(0);
  const sperreRef = useRef(false);
  const epocheRef = useRef(0);

  useEffect(() => {
    epocheRef.current += 1;
    sperreRef.current = false;
    setAutoLaeuft(false);
    setAutoStatus(null);
    setAutoMeldung("");
    setEntwurfMeldung("");
    setPruefStand(null);
  }, [mId, monat, darfAutoStatus]);

  useEffect(() => {
    if (!mId || !darfAutoStatus || typeof fetch !== "function") return;
    let aktiv = true;
    const ep = epocheRef.current;
    fetch(`/api/planer-auto-status?ym=${encodeURIComponent(monat)}`, { method: "GET", credentials: "same-origin", headers: sitzungsKopf() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (aktiv && epocheRef.current === ep && d && d.ok === true) setAutoStatus(d); })
      .catch(() => {});
    return () => { aktiv = false; };
  }, [mId, monat, darfAutoStatus, ladeZaehler]);

  const statusNeuLaden = () => setLadeZaehler((n) => n + 1);

  const ausloesen = async () => {
    if (sperreRef.current || autoLaeuft) return;
    sperreRef.current = true;
    const ep = epocheRef.current;
    const gilt = () => epocheRef.current === ep;
    setAutoLaeuft(true);
    setAutoMeldung("");
    try {
      const r = await fetch("/api/planer-auto-ausloesen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({ ym: monat }),
      });
      const d = await r.json().catch(() => ({}));
      if (!gilt()) return;
      if (r.ok && d.ok === true) {
        const zText = typeof d.zustand === "string" && Object.hasOwn(AUTO_ZUSTAND_TEXT, d.zustand)
          ? AUTO_ZUSTAND_TEXT[d.zustand]
          : "";
        setAutoMeldung(zText ? `Auto-Lauf vorgemerkt (${zText}).` : "Auto-Lauf vorgemerkt.");
        statusNeuLaden();
      } else {
        setAutoMeldung(autoWegFehler(r.status, d).text);
      }
    } catch {
      if (gilt()) setAutoMeldung("Server derzeit nicht erreichbar. Es wurde nichts verändert.");
    } finally {
      if (gilt()) {
        sperreRef.current = false;
        setAutoLaeuft(false);
      }
    }
  };

  const entwurfPruefen = async () => {
    const entwurf = autoStatus && autoStatus.entwurf;
    if (!entwurf || sperreRef.current || autoLaeuft) return;
    sperreRef.current = true;
    const ep = epocheRef.current;
    const gilt = () => epocheRef.current === ep;
    setAutoLaeuft(true);
    setEntwurfMeldung("");
    try {
      const r = await fetch("/api/planer-auto-uebernehmen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({
          ym: monat,
          aufgabeId: entwurf.aufgabeId,
          basis: entwurf.basis,
          entwurfHash: entwurf.entwurfHash ?? null,
          bestaetigt: false,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!gilt()) return;
      if (!r.ok || d.ok !== true) {
        const f = autoWegFehler(r.status, d, false);
        setPruefStand(null);
        setEntwurfMeldung(f.text);
        if (f.neuLaden || (f.code && VORSCHLAG_NEU_LADEN.includes(f.code))) statusNeuLaden();
        return;
      }
      setPruefStand({
        aufgabeId: d.aufgabeId,
        basis: d.basis,
        entwurfHash: d.entwurfHash ?? null,
        anzahl: d.anzahl,
        ziel: d.ziel || (autoStatus && autoStatus.entwurfZiel) || "plan",
      });
    } catch {
      if (gilt()) {
        setPruefStand(null);
        setEntwurfMeldung("Server derzeit nicht erreichbar. Es wurde nichts verändert.");
      }
    } finally {
      if (gilt()) {
        sperreRef.current = false;
        setAutoLaeuft(false);
      }
    }
  };

  const entwurfUebernehmen = async () => {
    const entwurf = autoStatus && autoStatus.entwurf;
    if (!entwurf || !pruefStand || sperreRef.current || autoLaeuft) return;
    if (pruefStand.aufgabeId !== entwurf.aufgabeId || pruefStand.basis !== entwurf.basis) {
      setPruefStand(null);
      setEntwurfMeldung("Der Entwurf hat sich geändert. Bitte erneut prüfen.");
      return;
    }
    sperreRef.current = true;
    const ep = epocheRef.current;
    const gilt = () => epocheRef.current === ep;
    setAutoLaeuft(true);
    setEntwurfMeldung("");
    try {
      const r = await fetch("/api/planer-auto-uebernehmen", {
        method: "POST",
        credentials: "same-origin",
        headers: sitzungsKopf(),
        body: JSON.stringify({
          ym: monat,
          aufgabeId: pruefStand.aufgabeId,
          basis: pruefStand.basis,
          entwurfHash: pruefStand.entwurfHash ?? null,
          bestaetigt: true,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!gilt()) return;
      if (!r.ok || d.ok !== true) {
        const f = autoWegFehler(r.status, d, true);
        setPruefStand(null);
        setEntwurfMeldung(f.text);
        if (f.neuLaden || (f.code && VORSCHLAG_NEU_LADEN.includes(f.code))) statusNeuLaden();
        return;
      }
      setPruefStand(null);
      setAutoStatus((alt) => (alt && alt.entwurf ? {
        ...alt,
        entwurf: {
          ...alt.entwurf,
          uebernommen: true,
          uebernommenAnzahl: d.anzahl,
          uebernahmeId: d.uebernahme,
        },
      } : alt));
      setEntwurfMeldung(`${d.anzahl} Einteilung${d.anzahl === 1 ? "" : "en"} wurden übernommen. Bitte die Ansicht neu laden, um den aktualisierten Plan zu sehen.`);
      statusNeuLaden();
    } catch {
      if (gilt()) {
        setPruefStand(null);
        setEntwurfMeldung(autoWegFehler(0, null, true).text);
      }
    } finally {
      if (gilt()) {
        sperreRef.current = false;
        setAutoLaeuft(false);
      }
    }
  };

  const erg = useMemo(() => {
    if (!m || !darfSehen) return null;
    try { return reifeFuerMonat(m, monat, heuteTag()); } catch { return null; }
  }, [m, monat, darfSehen]);

  if (!erg || !erg.reife) return null;
  const r = erg.reife;
  const anzeige = reifePunkteFuerAnzeige(r, m, { max: MAX_ZEILEN });
  const urteil = reifeUrteilMitKonfig(r, m);
  const entwurf = darfAutoStatus && autoStatus && autoStatus.entwurf ? autoStatus.entwurf : null;
  if (nurBeiLuecken && urteil === "bereit" && anzeige.gesamt === 0 && !entwurf) return null;

  const personenMap = new Map((m && Array.isArray(m.personen) ? m.personen : []).map((p) => [p.id, `${p.vorname || ""} ${p.nachname || ""}`.trim()]));
  const namen = (ids) => {
    const n = (ids || []).map((id) => personenMap.get(id)).filter(Boolean);
    if (!n.length) return "";
    return n.slice(0, MAX_NAMEN).join(", ") + (n.length > MAX_NAMEN ? ` und ${n.length - MAX_NAMEN} weitere` : "");
  };

  const st = TONE[urteil] || TONE.nicht_bereit;
  const modus = lesePlanerModus(autoStatus, m);
  const ansichtNeuLaden = typeof window !== "undefined" && window.location && typeof window.location.reload === "function"
    ? () => window.location.reload()
    : null;

  return (
    <CrystalKarte className="p0-karte" aria-label="Planungsbereitschaft">
      <div className="p0-kopf">
        <div className="p0-titelgruppe">
          <h2 className="p0-titel">Planungsbereitschaft · {monat}</h2>
          <p className="p0-unter">
            Automatische Planung: <b>{modusText(modus)}</b>
            {" · "}Veröffentlichte Pläne und manuelle Fixierungen bleiben geschützt.
          </p>
        </div>
        <Pill tone={st.tone} size="sm">
          <span aria-hidden="true">{st.zeichen} </span>{st.text}
        </Pill>
      </div>

      {anzeige.eintraege.length > 0 && (
        <ul className="p0-liste" aria-label="Offene Punkte vor der Planung">
          {anzeige.eintraege.map((eintrag) => {
            const prio = PRIO_PILL[eintrag.prioritaet] || PRIO_PILL.kritisch;
            const sprung = eintrag.sprung;
            const erlaubt = darf(sitz, sprung.recht);
            const n = namen(eintrag.ids);
            return (
              <li key={eintrag.id} className="p0-zeile" data-prio={eintrag.prioritaet}>
                <div className="p0-zeile-text">
                  <div className="p0-zeile-meta">
                    <Pill tone={prio.tone} size="sm">
                      <span aria-hidden="true">{prio.zeichen} </span>{prio.label}
                    </Pill>
                    <span className="p0-feldtag">Feld: {sprung.feldLabel}</span>
                  </div>
                  <b>{eintrag.text}{n ? ` (${n})` : ""}</b>
                  {eintrag.detail && <small>{eintrag.detail}</small>}
                </div>
                <div className="p0-zeile-aktion">
                  {gehZu && erlaubt && (!aktuelleAnsicht || sprung.view !== aktuelleAnsicht) ? (
                    <Btn
                      size="sm"
                      kind={eintrag.prioritaet === "kritisch" ? "primary" : "quiet"}
                      aria-label={`${sprung.label}: ${sprung.feldLabel}`}
                      onClick={() => sprungAusfuehren(gehZu, sprung)}
                    >
                      {sprung.label}
                    </Btn>
                  ) : !erlaubt ? (
                    <span className="p0-zeile-rechtehinweis">Änderung durch die Leitung</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {anzeige.weitere > 0 && (
        <p className="p0-hinweis" role="status">
          Und {anzeige.weitere} weitere{anzeige.weitere === 1 ? "r Punkt" : " Punkte"} vor der vollständigen Planung.
        </p>
      )}

      {urteil === "bereit" && (
        <CrystalHinweisKompakt titel="Alle Pflichtvoraussetzungen erfüllt" detailsLabel="Schutzregeln">
          Neue Vorschläge entstehen als unveröffentlichter Entwurf — für Beschäftigte unsichtbar bis zur Freigabe.
        </CrystalHinweisKompakt>
      )}

      {entwurf && (
        <AutoEntwurfBereich
          m={m}
          entwurf={entwurf}
          entwurfZiel={autoStatus.entwurfZiel || "plan"}
          darfUebernehmen={darfAutoStatus}
          pruefStand={pruefStand}
          laeuft={autoLaeuft}
          meldung={entwurfMeldung}
          onPruefen={entwurfPruefen}
          onBestaetigen={entwurfUebernehmen}
          onAbbrechen={() => { setPruefStand(null); setEntwurfMeldung(""); }}
          onNeuLaden={ansichtNeuLaden}
        />
      )}

      {modus === "automatisch" && urteil !== "nicht_bereit" && darfAutoStatus && (
        <div className="p0-aktionen">
          <Btn size="sm" kind="quiet" disabled={autoLaeuft} onClick={ausloesen}>
            {autoLaeuft ? "Wird vorgemerkt …" : "Auto-Entwurf anstoßen"}
          </Btn>
        </div>
      )}
      {autoMeldung && <p className="p0-hinweis" role="status" aria-live="polite">{autoMeldung}</p>}
    </CrystalKarte>
  );
}
