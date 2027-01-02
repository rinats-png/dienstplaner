/* ==========================================================================
   ALTPLAN-VERGLEICH (ALT-07, Crystal 1.5)

   Einheitliche Vergleichsoberfläche für erkannte Altpläne (§ 6):
   - Desktop: nebeneinander (`Originalausschnitt` vs. `Erkannter Wert`) inkl.
     Status, Zuordnungsgrund und Quellenangabe (Blatt/Seite/Zelle/Bereich).
   - Mobil (<= 599 px): sofortiger Umschalter (`Original` / `Erkannt`).
   - Übersicht über verarbeitete Blätter/Seiten/Bereiche (mit Umschalter),
     eindeutige Treffer, Unklarheiten, Konflikte, bewusst übersprungene
     Bereiche mit Grund sowie explizite Vollständigkeitswarnung.
   - Sprung zur Quelle (tastaturbedienbar, Fokushervorhebung ohne Animation).
   - Sammelkorrektur identischer unbekannter/unklarer Codes mit Auswirkungs-
     vorschau vor ausdrücklicher Bestätigung.

   Invarianten:
   - Ausschließlich Crystal-1.5-Tokens (`--v4-*`) und bestehende Bausteine.
   - 0 Hex-/RGB-Farbliterale, 0 `transition`, 0 `outline: none`.
   - 0 literale Sonderpfeile/Haken/Kreuze (Icons über `@tabler/icons-react`).
   - Keine Klartext-Abwesenheitsarten oder ungeschwärzte Rohkürzel.
   ========================================================================== */
import { useId, useMemo, useRef, useState } from "react";
import { Btn, Card, Pill, Seg, Sel } from "../ui/bausteine.jsx";
import { Icon } from "../gestalt/icons.jsx";
import { altplanQuelleFormatieren } from "../lib/altplan-datei.js";

const ALTPLAN_VERGLEICH_STIL = `
:root[data-v4-app] .apv-wurzel{display:flex; flex-direction:column; gap:var(--v4-abstand-3); min-width:0; max-width:100%;}
:root[data-v4-app] .apv-kpis{display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:var(--v4-abstand-2); min-width:0;}
:root[data-v4-app] .apv-kpi{padding:var(--v4-abstand-2) var(--v4-abstand-3); border-radius:var(--v4-r-mittel); border:1px solid var(--v4-line-soft); background:var(--v4-flaeche-still); display:flex; flex-direction:column; gap:2px; min-width:0; box-sizing:border-box;}
:root[data-v4-app] .apv-kpi-zahl{font-size:20px; font-weight:640; font-variant-numeric:tabular-nums; color:var(--v4-text); line-height:1.15;}
:root[data-v4-app] .apv-kpi-label{font-size:12px; color:var(--v4-dim); overflow-wrap:anywhere;}
:root[data-v4-app] .apv-kpi.ok{border-color:var(--v4-ok);}
:root[data-v4-app] .apv-kpi.warn{border-color:var(--v4-warn);}
:root[data-v4-app] .apv-kpi.danger{border-color:var(--v4-danger);}
:root[data-v4-app] .apv-bereich-leiste{display:flex; flex-wrap:wrap; align-items:center; gap:var(--v4-abstand-2); min-width:0;}
:root[data-v4-app] .apv-bereich-knopf{display:inline-flex; flex-wrap:wrap; align-items:center; gap:6px; min-height:36px; max-width:100%; padding:6px 12px; border-radius:var(--v4-r-pille); border:1px solid var(--v4-steuer); background:var(--v4-flaeche); color:var(--v4-text); font:inherit; font-size:12.5px; cursor:pointer; overflow-wrap:anywhere; box-sizing:border-box;}
:root[data-v4-app] .apv-bereich-knopf[aria-pressed="true"]{border-color:var(--v4-accent); background:var(--v4-accent-light); color:var(--v4-text); font-weight:620;}
:root[data-v4-app] .apv-mobil-schalter{display:none;}
:root[data-v4-app] .apv-zeile-fokus{outline:2px solid var(--v4-accent); outline-offset:-2px; background:var(--v4-accent-light);}
:root[data-v4-app] .apv-quelle-zeile{display:flex; flex-direction:column; gap:2px; min-width:0; overflow-wrap:anywhere;}
:root[data-v4-app] .apv-original-zelle{font-size:12.5px; color:var(--v4-dim); overflow-wrap:anywhere;}
:root[data-v4-app] .apv-erkannt-zelle{font-size:13px; color:var(--v4-text); font-weight:560; overflow-wrap:anywhere;}
:root[data-v4-app] .apv-sammel{display:flex; flex-direction:column; gap:var(--v4-abstand-3); padding:var(--v4-abstand-3); border-radius:var(--v4-r-mittel); border:1px solid var(--v4-line); background:var(--v4-flaeche-still); min-width:0; max-width:100%; box-sizing:border-box;}
:root[data-v4-app] .apv-sammel-zeile{display:flex; flex-wrap:wrap; align-items:flex-end; gap:var(--v4-abstand-2); min-width:0;}
:root[data-v4-app] .apv-sammel-feld{display:flex; flex-direction:column; gap:4px; min-width:0; flex:1 1 180px; max-width:100%;}
:root[data-v4-app] .apv-sammel-vorschau{display:flex; flex-direction:column; gap:var(--v4-abstand-2); padding:var(--v4-abstand-3); border-radius:var(--v4-r-klein); border:1px solid var(--v4-warn); background:var(--v4-flaeche); min-width:0; box-sizing:border-box; overflow-wrap:anywhere;}
:root[data-v4-app] .apv-vorgemerkt-zeile{display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:var(--v4-abstand-2); padding:6px 0; border-bottom:1px solid var(--v4-line-soft); min-width:0;}
:root[data-v4-app] .apv-vorgemerkt-zeile:last-child{border-bottom:0; padding-bottom:0;}
:root[data-v4-app] .apv-aktionswahl{display:flex; flex-direction:column; gap:var(--v4-abstand-3); padding:var(--v4-abstand-3); border-radius:var(--v4-r-mittel); border:1px solid var(--v4-line); background:var(--v4-flaeche-still); min-width:0; max-width:100%; box-sizing:border-box;}
:root[data-v4-app] .apv-modus-liste{display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:var(--v4-abstand-2); min-width:0;}
:root[data-v4-app] .apv-modus-option{display:flex; align-items:flex-start; gap:8px; padding:var(--v4-abstand-2) var(--v4-abstand-3); border-radius:var(--v4-r-klein); border:1px solid var(--v4-steuer); background:var(--v4-flaeche); color:var(--v4-text); cursor:pointer; min-width:0; box-sizing:border-box; font-size:13px; line-height:1.4;}
:root[data-v4-app] .apv-modus-option[data-aktiv="true"]{border-color:var(--v4-accent); background:var(--v4-accent-light);}
:root[data-v4-app] .apv-modus-option[data-gesperrt="true"]{color:var(--v4-dim); background:var(--v4-flaeche-still); cursor:not-allowed;}
:root[data-v4-app] .apv-modus-option input{margin:2px 0 0 0; flex:0 0 auto;}
:root[data-v4-app] .apv-aktion-zeile{display:flex; flex-wrap:wrap; gap:var(--v4-abstand-2); min-width:0;}
:root[data-v4-app] .apv-liste{margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; font-size:13px; overflow-wrap:anywhere;}
:root[data-v4-app] .apv-hinweis{margin:0; padding:var(--v4-abstand-2) var(--v4-abstand-3); border-radius:var(--v4-r-klein); border:1px solid var(--v4-warn); background:var(--v4-flaeche-still); color:var(--v4-text); font-size:13px; line-height:1.45; display:flex; align-items:flex-start; gap:8px; min-width:0; max-width:100%; box-sizing:border-box; overflow-wrap:anywhere;}
:root[data-v4-app] .apv-hinweis.ok{border-color:var(--v4-ok);}
:root[data-v4-app] .apv-hinweis.danger{border-color:var(--v4-danger);}
:root[data-v4-app] .apv-sprung{min-height:34px; white-space:nowrap;}
@media (pointer: coarse){
  :root[data-v4-app] .apv-bereich-knopf, :root[data-v4-app] .apv-sprung, :root[data-v4-app] .apv-modus-option{min-height:44px;}
}
@media (max-width: 599px){
  :root[data-v4-app] .apv-mobil-schalter{display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-start; min-width:0; max-width:100%;}
  :root[data-v4-app] .apv-wurzel[data-ansicht="original"] .apv-sp-erkannt{display:none;}
  :root[data-v4-app] .apv-wurzel[data-ansicht="erkannt"] .apv-sp-original{display:none;}
  :root[data-v4-app] .apv-sammel-feld{flex:1 1 100%;}
  :root[data-v4-app] .apv-modus-liste{grid-template-columns:1fr;}
  :root[data-v4-app] .apv-sprung{white-space:normal;}
  :root[data-v4-app] .apv-tabelle thead{display:none;}
  :root[data-v4-app] .apv-tabelle, :root[data-v4-app] .apv-tabelle tbody, :root[data-v4-app] .apv-tabelle tr, :root[data-v4-app] .apv-tabelle th, :root[data-v4-app] .apv-tabelle td{display:block; width:100%; max-width:100%; box-sizing:border-box; overflow-wrap:anywhere;}
  :root[data-v4-app] .apv-tabelle tr{border:1px solid var(--v4-line-soft); border-radius:var(--v4-r-klein); padding:var(--v4-abstand-2); margin-bottom:var(--v4-abstand-2); background:var(--v4-flaeche);}
  :root[data-v4-app] .apv-tabelle th, :root[data-v4-app] .apv-tabelle td{border-bottom:0; padding:4px 0;}
  :root[data-v4-app] .apv-tabelle td::before{content:attr(data-label) ": "; font-weight:620; color:var(--v4-dim);}
  :root[data-v4-app] .apv-tabelle td.apv-sp-aktion::before{content:"";}
}
`;

const GRUPPE_TON = Object.freeze({
  sicher: "ok",
  unklar: "warn",
  konflikt: "danger",
  abwesend: "neutral",
  uebersprungen: "neutral",
});

const GRUPPE_TEXT = Object.freeze({
  sicher: "Sicher",
  unklar: "Unklar",
  konflikt: "Konflikt",
  abwesend: "Abwesenheit",
  uebersprungen: "Übersprungen",
});

const BEREICH_STATUS_TEXT = Object.freeze({
  verarbeitet: "verarbeitet",
  teilweise: "teilweise",
  uebersprungen: "übersprungen",
});

/**
 * Gruppiert Einträge mit identischem `sammelSchluessel` für die Sammelkorrektur.
 * Nutzt ausschließlich den maskierten `sammelLabel`, niemals rohe Kürzel oder Klarnamen.
 */
export function sammleKorrekturGruppen(eintraege) {
  const map = new Map();
  for (const e of Array.isArray(eintraege) ? eintraege : []) {
    if (!e || typeof e.sammelSchluessel !== "string" || !e.sammelSchluessel.trim()) continue;
    const key = e.sammelSchluessel.trim();
    if (!map.has(key)) {
      map.set(key, {
        schluessel: key,
        label: (typeof e.sammelLabel === "string" && e.sammelLabel.trim()) || "Unklare Zuordnung",
        eintraege: [],
      });
    }
    map.get(key).eintraege.push(e);
  }
  return [...map.values()];
}

/**
 * Berechnet die Auswirkungsvorschau vor einer Sammelkorrektur (fail-closed ohne Bestätigung).
 * @returns {null | { schluessel: string, gruppenLabel: string, zielId: string, zielLabel: string, anzahl: number, blaetter: string[], zeitraum: string, eintraegeIds: string[], vorschauText: string, betroffene: Array<{ id: string, quelleLabel: string, datumText: string }> }}
 */
export function baueSammelkorrekturVorschau(eintraege, schluessel, zielId, optionen = []) {
  if (!schluessel || !zielId) return null;
  const gruppe = sammleKorrekturGruppen(eintraege).find((g) => g.schluessel === schluessel);
  if (!gruppe || !gruppe.eintraege.length) return null;
  const ziel = (Array.isArray(optionen) ? optionen : []).find((o) => String(o.id) === String(zielId));
  if (!ziel) return null;
  const blaetter = [...new Set(
    gruppe.eintraege.map((e) => {
      const q = e.quelle || {};
      if (typeof q.blatt === "string" && q.blatt.trim()) {
        const b = q.blatt.trim();
        return /^Blatt\s+/i.test(b) ? b : `Blatt ${b}`;
      }
      if (Number.isInteger(q.seite) && q.seite > 0) return `Seite ${q.seite}`;
      if (typeof q.bereich === "string" && q.bereich.trim()) {
        const r = q.bereich.trim();
        return /^Bereich\s+/i.test(r) ? r : `Bereich ${r}`;
      }
      return "Eingelesene Tabelle";
    }),
  )];
  const zeiten = [...new Set(gruppe.eintraege.map((e) => e.zeitraum || e.datumText).filter(Boolean))];
  const zeitraumText = zeiten.length === 0 ? "nicht eingegrenzt" : zeiten.length === 1 ? zeiten[0] : `${zeiten[0]} bis ${zeiten[zeiten.length - 1]}`;
  const n = gruppe.eintraege.length;
  const ortText = blaetter.join(", ");
  const vorschauText = `Wirkt auf ${n} ${n === 1 ? "Eintrag" : "Einträge"} in ${ortText} / Zeitraum ${zeitraumText}: „${gruppe.label}“ als „${ziel.label}“.`;
  return {
    schluessel,
    gruppenLabel: gruppe.label,
    zielId: String(ziel.id),
    zielLabel: ziel.label,
    anzahl: n,
    blaetter,
    zeitraum: zeitraumText,
    eintraegeIds: gruppe.eintraege.map((e) => String(e.id)),
    vorschauText,
    betroffene: gruppe.eintraege.map((e) => ({
      id: String(e.id),
      quelleLabel: altplanQuelleFormatieren(e.quelle),
      datumText: e.datumText || e.zeitraum || "–",
    })),
  };
}

function passtBereich(eintrag, bereichId) {
  if (!bereichId || bereichId === "ALLE") return true;
  if (eintrag.bereichId && String(eintrag.bereichId) === String(bereichId)) return true;
  const q = eintrag.quelle || {};
  return String(q.blatt || q.bereich || (q.seite ? `seite-${q.seite}` : "")) === String(bereichId);
}

function VergleichTabelle({ titel, zeilen, leer, aktiverId, onSprung, zeilenRefs, tabId }) {
  if (!zeilen.length) return leer ? <p className="leise">{leer}</p> : null;
  return (
    <div className="altplan-rollfeld" role="region" aria-label={titel} tabIndex={0}>
      <table className="altplan-tabelle apv-tabelle" data-altplan-tabelle={tabId || titel.toLowerCase()}>
        <caption>{titel}</caption>
        <thead>
          <tr>
            <th scope="col">Quelle</th>
            <th scope="col" className="apv-sp-original">Originalausschnitt</th>
            <th scope="col" className="apv-sp-erkannt">Erkannter Wert</th>
            <th scope="col">Status</th>
            <th scope="col">Zuordnungsgrund</th>
            {onSprung && <th scope="col" className="apv-sp-aktion">Aktion</th>}
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => {
            const qLabel = altplanQuelleFormatieren(z.quelle);
            const fokus = aktiverId === String(z.id);
            const ton = GRUPPE_TON[z.gruppe] || "neutral";
            return (
              <tr
                key={z.id}
                ref={(el) => {
                  if (!zeilenRefs || !zeilenRefs.current) return;
                  if (el) zeilenRefs.current.set(String(z.id), el);
                  else zeilenRefs.current.delete(String(z.id));
                }}
                tabIndex={-1}
                data-altplan-zeile-id={String(z.id)}
                data-altplan-fokus={fokus ? "true" : undefined}
                className={fokus ? "apv-zeile-fokus" : undefined}
              >
                <th scope="row">
                  <div className="apv-quelle-zeile">
                    <span>{qLabel}</span>
                    {z.personText && <span className="apv-original-zelle">{z.personText}</span>}
                  </div>
                </th>
                <td data-label="Originalausschnitt" className="apv-sp-original apv-original-zelle">
                  {z.originalText || "Geschwärzter Bereich"}
                </td>
                <td data-label="Erkannter Wert" className="apv-sp-erkannt apv-erkannt-zelle">
                  {z.erkannterWert || "–"}
                </td>
                <td data-label="Status">
                  <Pill size="sm" tone={ton}>{z.statusText || GRUPPE_TEXT[z.gruppe] || "Hinweis"}</Pill>
                </td>
                <td data-label="Zuordnungsgrund">
                  {z.grund || "–"}
                </td>
                {onSprung && (
                  <td data-label="Aktion" className="apv-sp-aktion">
                    <Btn
                      kind="quiet"
                      size="sm"
                      className="apv-sprung"
                      aria-label={`Zur Quelle springen: ${qLabel}`}
                      onClick={() => onSprung(z)}
                    >
                      <Icon n="suche" size={14} />
                      <span>Zur Quelle</span>
                    </Btn>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Wiederverwendbare Crystal-1.5-Vergleichskomponente für Altpläne (ALT-07, § 6).
 */
const FOLGE_AKTIONEN = Object.freeze([
  {
    id: "analysieren",
    label: "Nur analysieren",
    beschreibung: "Vergleicht den Altplan ohne Änderung am gespeicherten Dienstplan.",
  },
  {
    id: "entwurf",
    label: "In Entwurf übernehmen",
    beschreibung: "Übernimmt erst nach ausdrücklicher Bestätigung in einen getrennten Entwurf.",
  },
  {
    id: "optimierung",
    label: "Optimierung separat berechnen",
    beschreibung: "Startet einen eigenen Optimierungslauf (nie automatisch beim Einlesen).",
  },
]);

export function AltplanVergleich({
  eintraege = [],
  bereiche = [],
  uebersprungen = [],
  vollstaendigkeit = null,
  zusammenfassung = null,
  korrekturOptionen = [],
  sammelZuordnung = null,
  onSprungZurQuelle = null,
  onSammelkorrektur = null,
  onSammelZuruecksetzen = null,
  onAnalysieren = null,
  onUebernahmeEntwurf = null,
  onOptimierungBerechnen = null,
  aktionswahlAnzeigen = false,
  statusHinweis = "",
  zeigeEinzelnGruppen = true,
}) {
  const bereichGruppeId = useId();
  const sammelGruppeId = useId();
  const sammelZielId = useId();
  const aktionsGruppeId = useId();
  const zeilenRefs = useRef(new Map());

  const [mobilAnsicht, setMobilAnsicht] = useState("erkannt");
  const [aktiverBereich, setAktiverBereich] = useState("ALLE");
  const [fokusId, setFokusId] = useState(null);
  const [sprungMeldung, setSprungMeldung] = useState("");
  const [sammelSchluessel, setSammelSchluessel] = useState("");
  const [sammelZiel, setSammelZiel] = useState("");
  const [sammelVorschau, setSammelVorschau] = useState(null);
  const [sammelBestaetigt, setSammelBestaetigt] = useState("");
  const [folgeAktion, setFolgeAktion] = useState("analysieren");
  const [aktionHinweis, setAktionHinweis] = useState("");

  const sichereEintraege = useMemo(() => (Array.isArray(eintraege) ? eintraege : []), [eintraege]);
  const sichereBereiche = useMemo(() => (Array.isArray(bereiche) ? bereiche : []), [bereiche]);
  const sichereUebersprungen = useMemo(() => (Array.isArray(uebersprungen) ? uebersprungen : []), [uebersprungen]);
  const sichereOptionen = Array.isArray(korrekturOptionen) ? korrekturOptionen : [];
  const aktiveVormerkungen = sammelZuordnung && typeof sammelZuordnung === "object" && !Array.isArray(sammelZuordnung)
    ? Object.entries(sammelZuordnung)
    : [];

  const gefiltert = useMemo(
    () => sichereEintraege.filter((e) => passtBereich(e, aktiverBereich)),
    [sichereEintraege, aktiverBereich],
  );
  const gefilterteUebersprungen = useMemo(
    () => sichereUebersprungen.filter((u) => aktiverBereich === "ALLE" || !u.bereichId || String(u.bereichId) === String(aktiverBereich)),
    [sichereUebersprungen, aktiverBereich],
  );

  const gruppen = useMemo(() => {
    const konflikt = [], unklar = [], sicher = [], abwesend = [];
    for (const e of gefiltert) {
      if (e.gruppe === "konflikt") konflikt.push(e);
      else if (e.gruppe === "unklar" || e.gruppe === "uebersprungen") unklar.push(e);
      else if (e.gruppe === "sicher") sicher.push(e);
      else if (e.gruppe === "abwesend") abwesend.push(e);
    }
    return { konflikt, unklar, sicher, abwesend };
  }, [gefiltert]);

  const bereichStatistik = useMemo(() => {
    let verarbeitet = 0, teilweise = 0, uebersprungenAnzahl = 0;
    for (const b of sichereBereiche) {
      if (b.status === "uebersprungen") uebersprungenAnzahl += 1;
      else if (b.status === "teilweise") teilweise += 1;
      else verarbeitet += 1;
    }
    return { gesamt: sichereBereiche.length, verarbeitet, teilweise, uebersprungen: uebersprungenAnzahl };
  }, [sichereBereiche]);

  const summen = useMemo(() => {
    if (zusammenfassung && typeof zusammenfassung === "object" && aktiverBereich === "ALLE") {
      return {
        sicher: Number(zusammenfassung.sicher) || 0,
        unklar: Number(zusammenfassung.unklar) || 0,
        konflikt: Number(zusammenfassung.konflikt) || 0,
        abwesend: Number(zusammenfassung.abwesend) || 0,
        uebersprungen: Number(zusammenfassung.uebersprungen) || sichereUebersprungen.length,
      };
    }
    return {
      sicher: gruppen.sicher.length,
      unklar: gruppen.unklar.length,
      konflikt: gruppen.konflikt.length,
      abwesend: gruppen.abwesend.length,
      uebersprungen: gefilterteUebersprungen.length,
    };
  }, [zusammenfassung, aktiverBereich, gruppen, sichereUebersprungen.length, gefilterteUebersprungen.length]);

  const sammelGruppen = useMemo(() => sammleKorrekturGruppen(gefiltert), [gefiltert]);
  const unvollstaendig = !!(vollstaendigkeit && (vollstaendigkeit.abgeschnitten === true || vollstaendigkeit.vollstaendig === false));
  const aktivBereichObj = sichereBereiche.find((b) => String(b.id) === String(aktiverBereich)) || null;
  const sprungAktiv = typeof onSprungZurQuelle === "function" || gefiltert.length > 0;
  const optionLabel = (id) => {
    const t = sichereOptionen.find((o) => String(o.id) === String(id));
    return t ? t.label : String(id);
  };
  const gruppenLabelZu = (schluessel) => {
    const t = sammleKorrekturGruppen(sichereEintraege).find((g) => g.schluessel === schluessel);
    return t ? t.label : schluessel;
  };
  const entwurfAktiv = typeof onUebernahmeEntwurf === "function";
  const optimierungAktiv = typeof onOptimierungBerechnen === "function";
  const effektiveFolgeAktion = (folgeAktion === "entwurf" && !entwurfAktiv) || (folgeAktion === "optimierung" && !optimierungAktiv)
    ? "analysieren"
    : folgeAktion;
  const zeigeAktionswahl = aktionswahlAnzeigen || entwurfAktiv || optimierungAktiv || typeof onAnalysieren === "function";

  const zurQuelle = (eintrag) => {
    const id = String(eintrag.id);
    setFokusId(id);
    const qLabel = altplanQuelleFormatieren(eintrag.quelle);
    setSprungMeldung(`Quelle markiert: ${qLabel}`);
    const el = zeilenRefs.current.get(id);
    if (el && typeof el.focus === "function") el.focus();
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "nearest" });
    if (typeof onSprungZurQuelle === "function") onSprungZurQuelle(eintrag);
  };

  const aktionAusfuehren = () => {
    const sichereZuordnung = sammelZuordnung && typeof sammelZuordnung === "object" && !Array.isArray(sammelZuordnung)
      ? sammelZuordnung
      : {};
    if (effektiveFolgeAktion === "analysieren") {
      if (typeof onAnalysieren === "function") {
        onAnalysieren({ bereich: aktiverBereich, sammelZuordnung: sichereZuordnung });
      }
      setAktionHinweis("Analyse-Vorschau aktiv — am gespeicherten Plan wurde nichts geändert.");
      return;
    }
    if (effektiveFolgeAktion === "entwurf") {
      onUebernahmeEntwurf({ bereich: aktiverBereich, sammelZuordnung: sichereZuordnung });
      setAktionHinweis("Entwurfsübernahme wurde ausdrücklich angefordert.");
      return;
    }
    if (effektiveFolgeAktion === "optimierung") {
      onOptimierungBerechnen({ bereich: aktiverBereich, sammelZuordnung: sichereZuordnung });
      setAktionHinweis("Separate Optimierungsberechnung wurde ausdrücklich angefordert.");
    }
  };

  const sammelPruefen = () => {
    const v = baueSammelkorrekturVorschau(gefiltert, sammelSchluessel, sammelZiel, sichereOptionen);
    setSammelVorschau(v);
    setSammelBestaetigt("");
  };

  const sammelBest = () => {
    if (!sammelVorschau) return;
    if (typeof onSammelkorrektur === "function") {
      onSammelkorrektur({
        schluessel: sammelVorschau.schluessel,
        zielId: sammelVorschau.zielId,
        bereich: aktiverBereich,
        eintraegeIds: sammelVorschau.eintraegeIds,
        betroffene: sammelVorschau.betroffene,
      });
    }
    setSammelBestaetigt(`Sammelkorrektur vorgemerkt: ${sammelVorschau.vorschauText}`);
    setSammelVorschau(null);
  };

  return (
    <div className="apv-wurzel" data-altplan-vergleich data-ansicht={mobilAnsicht}>
      <style>{ALTPLAN_VERGLEICH_STIL}</style>

      {statusHinweis && <p role="status">{statusHinweis}</p>}

      {unvollstaendig && (
        <div role="alert" className="apv-hinweis warn" data-altplan-unvollstaendig>
          <Icon n="warnung" size={18} />
          <div>
            <strong>Unvollständige Vorschau (abgeschnitten):</strong>{" "}
            <span>
              {(vollstaendigkeit && vollstaendigkeit.hinweis)
                || "Es wurde nicht der gesamte Inhalt geprüft oder angezeigt. Dieses Ergebnis ist kein vollständiger Import."}
            </span>
          </div>
        </div>
      )}

      <div className="apv-kpis" role="region" aria-label="Zusammenfassung des Altplan-Vergleichs">
        <div className="apv-kpi ok">
          <span className="apv-kpi-zahl">{summen.sicher}</span>
          <span className="apv-kpi-label">Eindeutige Treffer</span>
        </div>
        <div className="apv-kpi warn">
          <span className="apv-kpi-zahl">{summen.unklar}</span>
          <span className="apv-kpi-label">Offene Unklarheiten</span>
        </div>
        <div className="apv-kpi danger">
          <span className="apv-kpi-zahl">{summen.konflikt}</span>
          <span className="apv-kpi-label">Konflikte</span>
        </div>
        <div className="apv-kpi">
          <span className="apv-kpi-zahl">{summen.abwesend}</span>
          <span className="apv-kpi-label">Abwesenheit (geschützt)</span>
        </div>
        <div className="apv-kpi">
          <span className="apv-kpi-zahl">{summen.uebersprungen}</span>
          <span className="apv-kpi-label">Übersprungene Bereiche</span>
        </div>
      </div>

      {sichereBereiche.length > 0 && (
        <section aria-labelledby={bereichGruppeId} data-altplan-bereiche>
          <div id={bereichGruppeId} className="rubrik">
            {`Verarbeitete Blätter, Seiten und Bereiche (${bereichStatistik.gesamt}: ${bereichStatistik.verarbeitet} verarbeitet, ${bereichStatistik.teilweise} teilweise, ${bereichStatistik.uebersprungen} übersprungen)`}
          </div>
          <div className="apv-bereich-leiste" role="group" aria-label="Blatt oder Bereich auswählen">
            {sichereBereiche.length > 1 && (
              <button
                type="button"
                className="apv-bereich-knopf"
                aria-pressed={aktiverBereich === "ALLE"}
                onClick={() => { setAktiverBereich("ALLE"); setSammelVorschau(null); }}
              >
                <span>Alle Bereiche</span>
              </button>
            )}
            {sichereBereiche.map((b) => (
              <button
                key={b.id}
                type="button"
                className="apv-bereich-knopf"
                aria-pressed={String(aktiverBereich) === String(b.id)}
                disabled={b.status === "uebersprungen" && !b.anzahl}
                onClick={() => { setAktiverBereich(String(b.id)); setSammelVorschau(null); }}
              >
                <span>{b.label}</span>
                <Pill size="sm" tone={b.status === "uebersprungen" ? "warn" : b.status === "teilweise" ? "warn" : "ok"}>
                  {BEREICH_STATUS_TEXT[b.status] || b.status}
                </Pill>
                {Number.isInteger(b.anzahl) && <span>{`(${b.anzahl})`}</span>}
              </button>
            ))}
          </div>
          {aktivBereichObj && aktivBereichObj.grund && (
            <p className="leise">{`${aktivBereichObj.label}: ${aktivBereichObj.grund}`}</p>
          )}
        </section>
      )}

      {gefilterteUebersprungen.length > 0 && (
        <section className="apv-hinweis" aria-label="Bewusst übersprungene oder ausgeschlossene Bereiche" data-altplan-uebersprungen>
          <Icon n="info" size={18} />
          <div>
            <strong>Übersprungene oder ausgeschlossene Bereiche ({gefilterteUebersprungen.length}):</strong>
            <ul className="apv-liste">
              {gefilterteUebersprungen.map((u) => (
                <li key={u.id}>
                  <strong>{u.quelleLabel}</strong>: {u.grund}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {gefiltert.length > 0 && (
        <div className="apv-mobil-schalter" data-altplan-mobil-toggle>
          <Seg
            label="Ansicht auf schmalem Bildschirm"
            value={mobilAnsicht}
            onChange={setMobilAnsicht}
            options={[
              { id: "original", label: "Original" },
              { id: "erkannt", label: "Erkannt" },
            ]}
          />
        </div>
      )}

      {sprungMeldung && (
        <p role="status" aria-live="polite" className="leise" data-altplan-sprung-status>{sprungMeldung}</p>
      )}

      {zeigeEinzelnGruppen ? (
        <>
          <VergleichTabelle
            titel="Konflikt"
            tabId="konflikt"
            zeilen={gruppen.konflikt}
            leer="Keine Zeile mit Konflikt."
            aktiverId={fokusId}
            onSprung={sprungAktiv ? zurQuelle : null}
            zeilenRefs={zeilenRefs}
          />
          <VergleichTabelle
            titel="Unklar"
            tabId="unklar"
            zeilen={gruppen.unklar}
            leer="Keine unklare Zeile."
            aktiverId={fokusId}
            onSprung={sprungAktiv ? zurQuelle : null}
            zeilenRefs={zeilenRefs}
          />
          {gruppen.sicher.length > 0 && (
            <details>
              <summary>{`Sicher zugeordnet (${gruppen.sicher.length})`}</summary>
              <VergleichTabelle
                titel="Sicher"
                tabId="sicher"
                zeilen={gruppen.sicher}
                aktiverId={fokusId}
                onSprung={sprungAktiv ? zurQuelle : null}
                zeilenRefs={zeilenRefs}
              />
            </details>
          )}
        </>
      ) : (
        <VergleichTabelle
          titel="Vergleich"
          tabId="vergleich"
          zeilen={gefiltert}
          leer="Keine Vergleichszeile vorhanden."
          aktiverId={fokusId}
          onSprung={sprungAktiv ? zurQuelle : null}
          zeilenRefs={zeilenRefs}
        />
      )}

      {sammelGruppen.length > 0 && sichereOptionen.length > 0 && (
        <Card className="apv-sammel" role="region" aria-label="Sammelkorrektur mit Vorschau" data-altplan-sammelkorrektur>
          <div className="apv-quelle-zeile">
            <strong>Sammelkorrektur für identische unklare Codes</strong>
            <span className="apv-original-zelle">
              Änderungen werden erst nach Auswirkungsvorschau und ausdrücklicher Bestätigung vorgemerkt.
            </span>
          </div>
          <div className="apv-sammel-zeile">
            <div className="apv-sammel-feld">
              <label htmlFor={sammelGruppeId}>Code-Gruppe</label>
              <Sel
                id={sammelGruppeId}
                value={sammelSchluessel}
                onChange={(ev) => { setSammelSchluessel(ev.target.value); setSammelVorschau(null); }}
              >
                <option value="">Bitte wählen …</option>
                {sammelGruppen.map((g) => (
                  <option key={g.schluessel} value={g.schluessel}>
                    {`${g.label} (${g.eintraege.length})`}
                  </option>
                ))}
              </Sel>
            </div>
            <div className="apv-sammel-feld">
              <label htmlFor={sammelZielId}>Zielzuordnung</label>
              <Sel
                id={sammelZielId}
                value={sammelZiel}
                onChange={(ev) => { setSammelZiel(ev.target.value); setSammelVorschau(null); }}
              >
                <option value="">Bitte wählen …</option>
                {sichereOptionen.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Sel>
            </div>
            <Btn
              kind="plain"
              disabled={!sammelSchluessel || !sammelZiel}
              onClick={sammelPruefen}
            >
              <span>Auswirkung prüfen</span>
            </Btn>
          </div>

          {sammelVorschau && (
            <div className="apv-sammel-vorschau" role="region" aria-live="polite" aria-label="Auswirkungsvorschau der Sammelkorrektur" data-altplan-sammel-vorschau>
              <strong>{sammelVorschau.vorschauText}</strong>
              <ul className="apv-liste">
                {sammelVorschau.betroffene.slice(0, 10).map((b) => (
                  <li key={b.id}>{`${b.quelleLabel} (${b.datumText})`}</li>
                ))}
                {sammelVorschau.betroffene.length > 10 && (
                  <li>{`… und ${sammelVorschau.betroffene.length - 10} weitere Einträge`}</li>
                )}
              </ul>
              <div className="apv-aktion-zeile">
                <Btn kind="primary" onClick={sammelBest}>
                  <Icon n="haken" size={16} />
                  <span>Bestätigen</span>
                </Btn>
                <Btn kind="quiet" onClick={() => setSammelVorschau(null)}>
                  <Icon n="x" size={16} />
                  <span>Abbrechen</span>
                </Btn>
              </div>
            </div>
          )}

          {sammelBestaetigt && (
            <p role="status" aria-live="polite" className="apv-hinweis ok" data-altplan-sammel-status>
              <Icon n="kreis-haken" size={16} />
              <span>{sammelBestaetigt}</span>
            </p>
          )}
        </Card>
      )}

      {aktiveVormerkungen.length > 0 && (
        <Card className="apv-sammel" role="region" aria-label="Vorgemerkte Sammelkorrekturen" data-altplan-sammel-vormerkungen>
          <div className="rubrik">Vorgemerkte Sammelkorrekturen</div>
          {aktiveVormerkungen.map(([schluessel, wert]) => {
            const zielId = typeof wert === "string"
              ? wert
              : (wert && typeof wert === "object" && typeof wert.zielId === "string" ? wert.zielId : "");
            const anzahl = wert && typeof wert === "object" && Array.isArray(wert.eintraegeIds) && wert.eintraegeIds.length > 0
              ? ` (${wert.eintraegeIds.length} ${wert.eintraegeIds.length === 1 ? "Eintrag" : "Einträge"})`
              : "";
            const bereichText = wert && typeof wert === "object" && typeof wert.bereich === "string" && wert.bereich && wert.bereich !== "ALLE"
              ? ` [${wert.bereich}]`
              : "";
            if (!zielId) return null;
            return (
              <div key={schluessel} className="apv-vorgemerkt-zeile">
                <span className="apv-erkannt-zelle">{`${gruppenLabelZu(schluessel)}${bereichText}: ${optionLabel(zielId)}${anzahl}`}</span>
                {typeof onSammelZuruecksetzen === "function" && (
                  <Btn
                    kind="quiet"
                    size="sm"
                    className="apv-sprung"
                    aria-label={`Sammelkorrektur zurücksetzen: ${gruppenLabelZu(schluessel)}`}
                    onClick={() => {
                      onSammelZuruecksetzen(schluessel);
                      setSammelBestaetigt(`Vormerkung zurückgesetzt: ${gruppenLabelZu(schluessel)}`);
                    }}
                  >
                    <span>Zurücksetzen</span>
                  </Btn>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {zeigeAktionswahl && (
        <Card className="apv-aktionswahl" role="region" aria-labelledby={aktionsGruppeId} data-altplan-aktionswahl>
          <div className="apv-quelle-zeile">
            <strong id={aktionsGruppeId}>Nächsten Schritt ausdrücklich wählen</strong>
            <span className="apv-original-zelle">
              Analyse, Entwurfsübernahme und Optimierung bleiben strikt getrennt. Nichts läuft automatisch.
            </span>
          </div>
          <div className="apv-modus-liste" role="radiogroup" aria-labelledby={aktionsGruppeId}>
            {FOLGE_AKTIONEN.map((opt) => {
              const gesperrt = (opt.id === "entwurf" && !entwurfAktiv) || (opt.id === "optimierung" && !optimierungAktiv);
              const aktiv = effektiveFolgeAktion === opt.id;
              return (
                <label
                  key={opt.id}
                  className="apv-modus-option"
                  data-aktiv={aktiv ? "true" : "false"}
                  data-gesperrt={gesperrt ? "true" : "false"}
                >
                  <input
                    type="radio"
                    name={aktionsGruppeId}
                    value={opt.id}
                    checked={aktiv}
                    disabled={gesperrt}
                    onChange={() => { setFolgeAktion(opt.id); setAktionHinweis(""); }}
                  />
                  <span className="apv-quelle-zeile">
                    <strong>{opt.label}</strong>
                    <span className="apv-original-zelle">
                      {gesperrt ? `${opt.beschreibung} (derzeit nicht freigeschaltet)` : opt.beschreibung}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="apv-aktion-zeile">
            <Btn
              kind={effektiveFolgeAktion === "analysieren" ? "plain" : "primary"}
              onClick={aktionAusfuehren}
            >
              <span>
                {effektiveFolgeAktion === "entwurf"
                  ? "Auswahl in Entwurf übernehmen"
                  : effektiveFolgeAktion === "optimierung"
                    ? "Optimierung separat berechnen"
                    : "Bei Analyse-Vorschau bleiben"}
              </span>
            </Btn>
          </div>
          {aktionHinweis && (
            <p role="status" aria-live="polite" className="apv-hinweis ok" data-altplan-aktionsstatus>
              <Icon n="info" size={16} />
              <span>{aktionHinweis}</span>
            </p>
          )}
        </Card>
      )}
    </div>
  );
}

export default AltplanVergleich;
