/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import { useState, useMemo, useRef } from "react";
import { vorlagenFuer as tarifVorlagen, tarifwerk, FELDNAME as TARIF_FELD, wertText as tarifWert } from "../tarifwerke.js";
import {
  TARIFVORLAGEN_GERUESTE,
  TARIFVORLAGEN_REGIONAL_ENTWUERFE,
  GRUNDGERUEST_LABEL,
  UNBESTIMMT_WERT_LABEL,
  tarifvorlagenFiltern,
  pruefeTarifvorlage,
  tarifvorlageAnwendenVorschau,
  tarifvorlageHistorieAnhaengen,
  tarifvorlageNeueVersion,
  pruefeTarifvorlagenHistorie,
} from "../../server/lib/tarifvorlagen.mjs";

import { Card, CardHead, Lab, Pill, Btn, Inp, Sel, Field, Feldfehler } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { Erklaerkasten } from "../gestalt/bausteine.jsx";
import { fDatum } from "../lib/datum.js";
import { NUM } from "../ui/thema.js";
import { Icon } from "../gestalt/icons.jsx";
import { anwenden as tarifAnwenden } from "../tarifwerke.js";
import { heute } from "../lib/datum.js";

/* ================================ BETRIEB ================================ */
/* ==========================================================================
   TARIFWERK

   Ein neuer Betrieb startete mit vierzig Wochenstunden und der gesetzlichen
   Nachtzeit ab 23 Uhr. In der Pflege stimmt beides fast nie: Der TVöD-P
   kennt 38,5 Stunden und zieht die Nachtgrenze bei 21 Uhr. Wer das nicht
   nachträgt, sammelt ein Jahr lang Minusstunden, die es nicht gibt, und
   zahlt Spätdiensten bis 22 Uhr keinen Nachtzuschlag.

   Die Vorlage ändert das Regelwerk, nicht den Betrieb: Personal,
   Dienstarten und Einheiten bleiben unberührt. Was sie ändert, steht
   vorher da — mit dem alten und dem neuen Wert nebeneinander.
   ========================================================================== */
const STATUS_PILLE = {
  geprueft: { label: "geprüft", tone: "ok" },
  vorlaeufig: { label: "vorläufig", tone: "warn" },
  abgelaufen: { label: "abgelaufen", tone: "danger" },
  zurueckgezogen: { label: "zurückgezogen", tone: undefined },
};

export const ABLAUF_WARN_TAGE = 90;
const ISO_TAG_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const istIsoTag = (t) => typeof t === "string" && ISO_TAG_MUSTER.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Bewertet `gueltigBis` relativ zu `heuteTag` (rein, ohne eigene Uhr). */
export function tarifvorlageAblaufStatus(vorlage, heuteTag) {
  if (!vorlage || typeof vorlage !== "object" || Array.isArray(vorlage)) {
    return { status: "unbekannt", label: null, tone: undefined, tageBisAblauf: null, gueltigBis: null };
  }
  const rohBis = vorlage.gueltigBis;
  if (rohBis === null || rohBis === undefined) {
    return { status: "offen", label: null, tone: undefined, tageBisAblauf: null, gueltigBis: null };
  }
  if (!istIsoTag(rohBis)) {
    return { status: "unbekannt", label: null, tone: undefined, tageBisAblauf: null, gueltigBis: null };
  }
  if (!istIsoTag(heuteTag)) {
    return { status: "unbekannt", label: null, tone: undefined, tageBisAblauf: null, gueltigBis: rohBis };
  }
  const tage = Math.round((Date.parse(`${rohBis}T00:00:00Z`) - Date.parse(`${heuteTag}T00:00:00Z`)) / 86_400_000);
  if (tage < 0) {
    return { status: "abgelaufen", label: "abgelaufen", tone: "danger", tageBisAblauf: tage, gueltigBis: rohBis };
  }
  if (tage <= ABLAUF_WARN_TAGE) {
    return { status: "laeuft_aus", label: "läuft aus", tone: "warn", tageBisAblauf: tage, gueltigBis: rohBis };
  }
  return { status: "gueltig", label: null, tone: undefined, tageBisAblauf: tage, gueltigBis: rohBis };
}

/** Berechnet die nächste freie Nachfolge-Versionskennung (z. B. `2027-entwurf-1`). */
export function vorschlagFolgeVersion(vorlage, historie = [], heuteTag) {
  const heuteJahr = istIsoTag(heuteTag) ? Number(heuteTag.slice(0, 4)) : 2027;
  const bisJahr = istIsoTag(vorlage?.gueltigBis) ? Number(vorlage.gueltigBis.slice(0, 4)) : null;
  const zielJahr = bisJahr !== null && bisJahr < 2027
    ? Math.max(bisJahr + 1, heuteJahr)
    : Math.max(2027, heuteJahr);
  const vergeben = new Set([
    vorlage?.version,
    ...(Array.isArray(historie) ? historie.map((e) => e?.version) : []),
  ].filter(Boolean));
  let nr = 1;
  while (vergeben.has(`${zielJahr}-entwurf-${nr}`)) nr += 1;
  return `${zielJahr}-entwurf-${nr}`;
}

/**
 * Erzeugt unveränderlich einen neuen Nachfolge-Entwurf über `tarifvorlageNeueVersion`.
 * Verändert weder die eingefrorene Ausgangsvorlage noch bestehende Historien-Einträge.
 */
export function nachfolgeEntwurfErstellen(vorlage, bisher, { version, begruendung, durch, heuteTag }) {
  if (!istIsoTag(heuteTag)) {
    return { ok: false, code: "DATUM_UNGUELTIG", grund: "heuteTag ist kein gültiges Kalenderdatum (JJJJ-MM-TT)." };
  }
  const am = `${heuteTag}T00:00:00.000Z`;
  let basisVorlage = vorlage;
  let basisHistorie = [];
  if (bisher === null || bisher === undefined) {
    const start = tarifvorlageHistorieAnhaengen([], {
      vorlage,
      am,
      durch,
      aktion: "entwurf-angelegt",
      heute: heuteTag,
    });
    if (!start.ok) return start;
    basisHistorie = start.historie;
  } else if (
    typeof bisher === "object"
    && !Array.isArray(bisher)
    && bisher.vorlage
    && typeof bisher.vorlage === "object"
    && !Array.isArray(bisher.vorlage)
    && Array.isArray(bisher.historie)
    && bisher.historie.length > 0
  ) {
    basisVorlage = bisher.vorlage;
    basisHistorie = bisher.historie;
  } else {
    return {
      ok: false,
      code: "HISTORIE_UNGUELTIG",
      grund: "Bestehende Nachfolge-Historie ist ungültig oder unvollständig.",
    };
  }
  return tarifvorlageNeueVersion(basisVorlage, basisHistorie, {
    version,
    begruendung,
    durch,
    am,
  }, { heute: heuteTag });
}

function offeneEntwurfFelder(v) {
  const teile = [];
  const offeneZuschlaege = Array.isArray(v?.zuschlagssaetze) ? v.zuschlagssaetze.filter((z) => z.wert === null).length : 0;
  if (offeneZuschlaege > 0) {
    teile.push(`${offeneZuschlaege} Zuschlagswert${offeneZuschlaege === 1 ? "" : "e"} ${UNBESTIMMT_WERT_LABEL} (wert: null)`);
  }
  const ev = v?.einstellungenVorlage && typeof v.einstellungenVorlage === "object" ? Object.values(v.einstellungenVorlage) : [];
  const pv = v?.pausenVorlage && typeof v.pausenVorlage === "object" ? Object.values(v.pausenVorlage) : [];
  const offeneRahmen = ev.filter((x) => x === null).length + pv.filter((x) => x === null).length;
  if (offeneRahmen > 0) {
    teile.push(`${offeneRahmen} Einstellungs-/Pausenfeld${offeneRahmen === 1 ? "" : "er"} offen (wert: null)`);
  }
  const offeneBereitschaft = Array.isArray(v?.bereitschaftsVorlage)
    ? v.bereitschaftsVorlage.filter((b) => b.faktor === null).length : 0;
  if (offeneBereitschaft > 0) {
    teile.push(`${offeneBereitschaft} Bereitschaftsstufe${offeneBereitschaft === 1 ? "" : "n"} offen (faktor: null)`);
  }
  return teile;
}

function gueltigkeitDatumText(wert) {
  if (wert === null || wert === undefined) return "offen";
  return istIsoTag(wert) ? fDatum(wert) : "ungültiges Datum";
}

function gueltigkeitText(v) {
  return `Gültig ${gueltigkeitDatumText(v?.gueltigVon)} bis ${gueltigkeitDatumText(v?.gueltigBis)}`;
}

function personKennung(sitz) {
  const p = sitz?.person;
  if (!p) return "leitung";
  const name = [p.vorname, p.nachname].filter(Boolean).join(" ").trim();
  return name || (typeof p.id === "string" && p.id.trim() ? p.id.trim() : "leitung");
}

export function vorlageWertText(v) {
  if (v === null || v === undefined) return UNBESTIMMT_WERT_LABEL;
  if (typeof v === "object") {
    if ("berechnungsart" in v) {
      if (typeof v.wert !== "number" || !Number.isFinite(v.wert)) return UNBESTIMMT_WERT_LABEL;
      return `${v.wert} (${v.berechnungsart})`;
    }
    if ("prozent" in v) {
      const name = v.name || v.art || "Zuschlag";
      const zustand = v.aktiv === false ? " (inaktiv)" : "";
      if (typeof v.prozent !== "number" || !Number.isFinite(v.prozent)) {
        return `${name}: ${UNBESTIMMT_WERT_LABEL}${zustand}`;
      }
      return `${name}: ${v.prozent} %${zustand}`;
    }
    return tarifWert(v);
  }
  return String(v);
}

export function GeruestVorschau({ m, geruest, heuteTag }) {
  const pruefung = useMemo(() => pruefeTarifvorlage(geruest, { heute: heuteTag }), [geruest, heuteTag]);
  const vorschau = useMemo(
    () => tarifvorlageAnwendenVorschau(m, geruest, { heute: heuteTag }),
    [m, geruest, heuteTag],
  );
  const pille = STATUS_PILLE[pruefung.pruefstatus] || STATUS_PILLE.vorlaeufig;
  const ablauf = useMemo(() => tarifvorlageAblaufStatus(geruest, heuteTag), [geruest, heuteTag]);
  const istEntwurf = typeof geruest.version === "string" && geruest.version.includes("entwurf");

  return (
    <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 16, marginTop: 16 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Lab>Vorschau · {geruest.name}</Lab>
        <Pill size="sm" tone={pille.tone}>{pille.label}</Pill>
        {istEntwurf && <Pill size="sm" tone="neutral">Entwurf</Pill>}
        {pruefung.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
        {ablauf.label && <Pill size="sm" tone={ablauf.tone}>{ablauf.label}</Pill>}
        <span style={{ fontSize: 12, color: C.dimmer }}>
          Version {geruest.version} · {gueltigkeitText(geruest)}
        </span>
      </div>

      {ablauf.status === "abgelaufen" && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          Gültigkeit am {fDatum(ablauf.gueltigBis)} abgelaufen — keine produktive Übernahme.
          Bitte einen 2027-Nachfolge-Entwurf anlegen und alle Werte sowie Belege erneut prüfen.
        </Erklaerkasten>
      )}

      {ablauf.status === "laeuft_aus" && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          Gültigkeit läuft am {fDatum(ablauf.gueltigBis)} aus
          {ablauf.tageBisAblauf === 0 ? " (heute)" : ` (in ${ablauf.tageBisAblauf} Tag${ablauf.tageBisAblauf === 1 ? "" : "en"})`}
          {" — "}bitte Nachfolge-Entwurf vorbereiten und fachliche Freigabe planen.
        </Erklaerkasten>
      )}

      {pruefung.grundgeruest && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          {GRUNDGERUEST_LABEL}
        </Erklaerkasten>
      )}

      {!vorschau.ok && (
        <Erklaerkasten style={{ marginBottom: 12 }}>
          {vorschau.grund}
        </Erklaerkasten>
      )}

      {geruest.ruhezeitHinweis && (
        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, margin: "0 0 12px" }}>
          {geruest.ruhezeitHinweis}
        </p>
      )}

      {vorschau.diff.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <Lab style={{ marginBottom: 8 }}>Diff-Vorschau (Alt → Neu)</Lab>
          {vorschau.diff.map((d) => (
            <div key={d.feld} style={{ display: "flex", gap: 10, alignItems: "baseline",
              padding: "6px 0", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, flex: 1, minWidth: 180 }}>
                {TARIF_FELD[d.feld] || d.feld}</span>
              <span style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{vorlageWertText(d.von)}</span>
              <span aria-hidden="true" style={{ color: C.dimmer, display: "flex" }}>
                <Icon n="pfeil-rechts" size={14} /></span>
              <span style={{ fontSize: 12.5, fontWeight: 600, ...NUM }}>
                {d.aktion === "uebersprungen_null" ? `unverändert (${UNBESTIMMT_WERT_LABEL})` : vorlageWertText(d.nach)}
              </span>
            </div>
          ))}
        </div>
      )}

      {geruest.offeneFreigaben.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <Lab style={{ marginBottom: 6 }}>Offene Freigabepunkte ({geruest.offeneFreigaben.length})</Lab>
          <ul style={{ margin: 0, paddingLeft: 20, fontSize: 12.5, color: C.dim, lineHeight: 1.55 }}>
            {geruest.offeneFreigaben.map((punkt, i) => <li key={i} style={{ marginBottom: 4 }}>{punkt}</li>)}
          </ul>
        </div>
      )}

      <div style={{ fontSize: 11.5, color: C.dimmer, ...NUM }}>
        Prüfsumme (SHA-256): {vorschau.snapshotHash.slice(0, 16)}… · Aktive Bereitschaftsstufen werden nie überschrieben.
      </div>
    </div>
  );
}

function NachfolgeEntwurfFormular({ vorlage, bisher, heuteTag, standardDurch, onErstellt, onAbbrechen }) {
  const [version, setVersion] = useState(() => vorschlagFolgeVersion(bisher?.vorlage || vorlage, bisher?.historie || [], heuteTag));
  const [begruendung, setBegruendung] = useState("Jahreswechsel-Prüfung 2026→2027: Werte und Belege erneut prüfen.");
  const [durch, setDurch] = useState(standardDurch || "leitung");
  const [fehler, setFehler] = useState(null);

  const absenden = () => {
    const erg = nachfolgeEntwurfErstellen(vorlage, bisher, {
      version,
      begruendung,
      durch,
      heuteTag,
    });
    if (!erg.ok) {
      setFehler({
        code: typeof erg.code === "string" ? erg.code : "UNBEKANNT",
        text: erg.grund || "Nachfolge-Entwurf konnte nicht angelegt werden.",
      });
      return;
    }
    setFehler(null);
    onErstellt(vorlage.id, erg);
  };

  const fehlerFeld = !fehler ? null
    : fehler.code.startsWith("VERSION_") ? "version"
      : fehler.code.startsWith("BEGRUENDUNG_") ? "begruendung"
        : fehler.code.startsWith("HERKUNFT_") ? "durch"
          : "form";

  return (
    <div data-nachfolge-formular={vorlage.id}
      style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 12, marginTop: 10, width: "100%" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Lab>Nachfolge-Entwurf erstellen · Ausgangsfassung {(bisher?.vorlage || vorlage).version}</Lab>
        <Pill size="sm" tone="warn">vorläufig</Pill>
        <Pill size="sm" tone="neutral">Entwurf</Pill>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 190px), 1fr))",
        gap: 10, marginBottom: 12 }}>
        <Field label="Neue Fassung" hint="Eindeutige Versionskennung (max. 64 Zeichen)."
          fehler={fehlerFeld === "version" ? fehler.text : undefined}>
          <Inp value={version} onChange={(e) => { setVersion(e.target.value); if (fehler) setFehler(null); }}
            aria-label={`Neue Fassung für ${vorlage.name}`} />
        </Field>
        <Field label="Begründung" hint="10–500 Zeichen; setzt alle Teilbelege fail-closed zurück."
          fehler={fehlerFeld === "begruendung" ? fehler.text : undefined}>
          <Inp value={begruendung} onChange={(e) => { setBegruendung(e.target.value); if (fehler) setFehler(null); }}
            aria-label={`Begründung für ${vorlage.name}`} />
        </Field>
        <Field label="Erstellt durch" hint="Verantwortliche Person oder Stelle für die Historie."
          fehler={fehlerFeld === "durch" ? fehler.text : undefined}>
          <Inp value={durch} onChange={(e) => { setDurch(e.target.value); if (fehler) setFehler(null); }}
            aria-label={`Erstellt durch für ${vorlage.name}`} />
        </Field>
      </div>
      {fehlerFeld === "form" && (
        <div style={{ marginBottom: 12 }}>
          <Feldfehler text={fehler.text} />
        </div>
      )}
      <p style={{ fontSize: 12, color: C.dim, lineHeight: 1.5, margin: "0 0 12px", maxWidth: "74ch" }}>
        Legt eine neue lokale Entwurfsfassung über <code>tarifvorlageNeueVersion</code> an. Die eingefrorene
        Ausgangsvorlage bleibt unverändert; alle Werte bleiben unbestätigt (offene Felder bleiben <code>wert: null</code>)
        und erfordern eine erneute fachliche Prüfung und Freigabe.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Btn size="sm" kind="primary" onClick={absenden}>Nachfolge-Entwurf anlegen</Btn>
        <Btn size="sm" kind="quiet" onClick={onAbbrechen}>Abbrechen</Btn>
      </div>
    </div>
  );
}

function TarifvorlagenGerueste({ m, sitz }) {
  const heuteTag = heute();
  const standardDurch = personKennung(sitz);
  const [familie, setFamilie] = useState("");
  const [bundesland, setBundesland] = useState("");
  const [tarifgebiet, setTarifgebiet] = useState("");
  const [traeger, setTraeger] = useState("");
  const [anlage, setAnlage] = useState("");
  const [gewaehltId, setGewaehltId] = useState(null);
  const [formularId, setFormularId] = useState(null);
  const [folgeEntwuerfe, setFolgeEntwuerfe] = useState({});

  const filter = useMemo(() => ({
    familie,
    bundesland,
    tarifgebiet,
    traeger,
    anlage,
  }), [familie, bundesland, tarifgebiet, traeger, anlage]);

  const gefiltert = useMemo(
    () => tarifvorlagenFiltern(TARIFVORLAGEN_GERUESTE, filter),
    [filter],
  );
  const gefilterteEntwuerfe = useMemo(
    () => tarifvorlagenFiltern(TARIFVORLAGEN_REGIONAL_ENTWUERFE, filter),
    [filter],
  );
  const gewaehlt = gefiltert.find((v) => v.id === gewaehltId)
    || gefilterteEntwuerfe.find((v) => v.id === gewaehltId)
    || (typeof gewaehltId === "string" && gewaehltId.startsWith("folge:")
      ? folgeEntwuerfe[gewaehltId.slice(6)]?.vorlage || null
      : null);

  const folgeGespeichert = (basisId, erg) => {
    setFolgeEntwuerfe((alt) => ({ ...alt, [basisId]: erg }));
    setFormularId(null);
    setGewaehltId(`folge:${basisId}`);
  };

  return (
    <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 20, marginTop: 22 }}
      data-tarifvorlagen-gerueste="">
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <Lab>Vorlagen-Gerüste · BDSW &amp; AVR Diakonie</Lab>
        <Pill size="sm" tone="warn">vorläufig</Pill>
      </div>
      <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, margin: "0 0 14px", maxWidth: "74ch" }}>
        {GRUNDGERUEST_LABEL}. Konkrete Sätze, Zuschläge und Stufen bleiben leer, bis die
        jeweilige Fassung fachlich geprüft und freigegeben wurde.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))",
        gap: 10, marginBottom: 14 }}>
        <Sel aria-label="Tariffamilie filtern" value={familie} onChange={(e) => setFamilie(e.target.value)}>
          <option value="">Alle Familien</option>
          <option value="bdsw">BDSW (Sicherheit)</option>
          <option value="avr-diakonie">AVR Diakonie</option>
        </Sel>
        <Inp aria-label="Bundesland filtern" placeholder="Bundesland" value={bundesland}
          onChange={(e) => setBundesland(e.target.value)} />
        <Inp aria-label="Tarifgebiet filtern" placeholder="Tarifgebiet" value={tarifgebiet}
          onChange={(e) => setTarifgebiet(e.target.value)} />
        <Inp aria-label="Träger filtern" placeholder="Träger" value={traeger}
          onChange={(e) => setTraeger(e.target.value)} />
        <Inp aria-label="Anlage filtern" placeholder="Anlage" value={anlage}
          onChange={(e) => setAnlage(e.target.value)} />
      </div>

      {gefiltert.length === 0
        ? <div style={{ fontSize: 13, color: C.dim }}>
            Keine Vorlagen-Gerüste für diesen Filter hinterlegt.</div>
        : (
          <div style={{ display: "grid", gap: 10 }}>
            {gefiltert.map((v) => {
              const pr = pruefeTarifvorlage(v, { heute: heuteTag });
              const pille = STATUS_PILLE[pr.pruefstatus] || STATUS_PILLE.vorlaeufig;
              const offeneWerte = v.zuschlagssaetze.filter((z) => z.wert === null).length;
              return (
                <div key={v.id} className="tarif-zeile"
                  style={{ padding: "12px 14px", display: "flex", gap: 12, alignItems: "flex-start",
                    flexWrap: "wrap", borderColor: gewaehltId === v.id ? C.accent : undefined }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ fontSize: 14, fontWeight: 620, display: "flex", gap: 8,
                      alignItems: "center", flexWrap: "wrap" }}>
                      {v.name}
                      <Pill size="sm" tone={pille.tone}>{pille.label}</Pill>
                      {pr.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, lineHeight: 1.5 }}>
                      {v.quelle || "Quelle offen"} · {v.offeneFreigaben.length} offene Freigaben
                      {offeneWerte > 0 ? ` · ${offeneWerte} Zuschlagswert${offeneWerte === 1 ? "" : "e"} ${UNBESTIMMT_WERT_LABEL}` : ""}
                      {pr.grundgeruest ? ` · ${GRUNDGERUEST_LABEL}` : ""}
                    </div>
                  </div>
                  <Btn size="sm" kind={gewaehltId === v.id ? "primary" : "plain"}
                    onClick={() => setGewaehltId(gewaehltId === v.id ? null : v.id)}>
                    {gewaehltId === v.id ? "Vorschau schließen" : "Diff-Vorschau"}
                  </Btn>
                </div>
              );
            })}
          </div>
        )}

      <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 18, marginTop: 18 }}
        data-tarifvorlagen-regional-entwuerfe="">
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
          <Lab>Regionale Tarif-Entwürfe · BDSW &amp; AVR.DD</Lab>
          <Pill size="sm" tone="warn">vorläufig</Pill>
          <Pill size="sm" tone="neutral">Entwurf</Pill>
        </div>
        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.55, margin: "0 0 14px", maxWidth: "74ch" }}>
          Vorläufige Entwürfe auf Basis öffentlicher Registerabfragen (keine freigegebene Fassung).
          Nicht belegte Werte bleiben ausdrücklich leer (<code>wert: null</code>); ablaufende oder
          abgelaufene Fassungen erfordern einen neuen 2027-Nachfolge-Entwurf mit erneuter Prüfung.
        </p>

        {gefilterteEntwuerfe.length === 0
          ? <div style={{ fontSize: 13, color: C.dim }}>
              Keine regionalen Tarif-Entwürfe für diesen Filter hinterlegt.</div>
          : (
            <div style={{ display: "grid", gap: 10 }}>
              {gefilterteEntwuerfe.map((v) => {
                const pr = pruefeTarifvorlage(v, { heute: heuteTag });
                const pille = STATUS_PILLE[pr.pruefstatus] || STATUS_PILLE.vorlaeufig;
                const ablauf = tarifvorlageAblaufStatus(v, heuteTag);
                const offeneTeile = offeneEntwurfFelder(v);
                const folge = folgeEntwuerfe[v.id] || null;
                const vorschauSchluessel = `folge:${v.id}`;
                const formularOffen = formularId === v.id;
                const ketteOk = folge ? pruefeTarifvorlagenHistorie(folge.historie).ok : false;
                const zielText = ablauf.gueltigBis && Number(ablauf.gueltigBis.slice(0, 4)) < 2027
                  ? "2027-Nachfolge-Entwurf"
                  : "Nachfolge-Entwurf";
                return (
                  <div key={v.id} className="tarif-zeile" data-regional-entwurf={v.id}
                    style={{ padding: "12px 14px", display: "flex", gap: 12, alignItems: "flex-start",
                      flexWrap: "wrap", borderColor: gewaehltId === v.id || gewaehltId === vorschauSchluessel ? C.accent : undefined }}>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div style={{ fontSize: 14, fontWeight: 620, display: "flex", gap: 8,
                        alignItems: "center", flexWrap: "wrap" }}>
                        {v.name}
                        <Pill size="sm" tone={pille.tone}>{pille.label}</Pill>
                        <Pill size="sm" tone="neutral">Entwurf</Pill>
                        {pr.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
                        {ablauf.label && <Pill size="sm" tone={ablauf.tone}>{ablauf.label}</Pill>}
                      </div>
                      <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, lineHeight: 1.5 }}>
                        {v.quelle || "Quelle offen"} · Version {v.version} · {gueltigkeitText(v)}
                        {" · "}{v.offeneFreigaben.length} offene Freigaben
                        {offeneTeile.length > 0 ? ` · ${offeneTeile.join(" · ")}` : ""}
                        {ablauf.status === "abgelaufen" ? ` · Frist ${fDatum(ablauf.gueltigBis)} überschritten` : ""}
                        {ablauf.status === "laeuft_aus"
                          ? ` · Läuft ${ablauf.tageBisAblauf === 0 ? "heute" : `in ${ablauf.tageBisAblauf} Tag${ablauf.tageBisAblauf === 1 ? "" : "en"}`} aus`
                          : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <Btn size="sm" kind={gewaehltId === v.id ? "primary" : "plain"}
                        aria-expanded={gewaehltId === v.id}
                        aria-label={gewaehltId === v.id ? `Vorschau schließen für ${v.name}` : `Diff-Vorschau für ${v.name}`}
                        onClick={() => setGewaehltId(gewaehltId === v.id ? null : v.id)}>
                        {gewaehltId === v.id ? "Vorschau schließen" : "Diff-Vorschau"}
                      </Btn>
                      <Btn size="sm" kind={formularOffen ? "primary" : "plain"}
                        aria-expanded={formularOffen}
                        aria-label={formularOffen ? `Formular schließen für ${v.name}` : `${zielText} für ${v.name} erstellen`}
                        onClick={() => setFormularId(formularOffen ? null : v.id)}>
                        {formularOffen ? "Formular schließen" : zielText}
                      </Btn>
                    </div>

                    {formularOffen && (
                      <NachfolgeEntwurfFormular
                        key={`${v.id}-${folge?.vorlage?.version || v.version}`}
                        vorlage={v}
                        bisher={folge}
                        heuteTag={heuteTag}
                        standardDurch={standardDurch}
                        onErstellt={folgeGespeichert}
                        onAbbrechen={() => setFormularId(null)}
                      />
                    )}

                    {folge && (
                      <div data-nachfolge-entwurf={v.id} aria-live="polite"
                        style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 10, marginTop: 8, width: "100%",
                          display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
                        <div style={{ flex: 1, minWidth: 220 }}>
                          <div style={{ fontSize: 13, fontWeight: 620, display: "flex", gap: 8,
                            alignItems: "center", flexWrap: "wrap" }}>
                            Nachfolge-Entwurf · {folge.vorlage.version}
                            <Pill size="sm" tone="warn">vorläufig</Pill>
                            <Pill size="sm" tone="neutral">Entwurf</Pill>
                            {folge.vorlage.grundgeruest && <Pill size="sm" tone="warn">Grundgerüst</Pill>}
                          </div>
                          <div style={{ fontSize: 12, color: C.dim, marginTop: 4, lineHeight: 1.5, ...NUM }}>
                            Ausgangsfassung {v.version} bleibt unverändert · Historie: {folge.historie.length} Einträge
                            {" · "}Aktion: {folge.eintrag.aktion} · Prüfsumme: {folge.eintrag.hash.slice(0, 16)}…
                            {" · "}{ketteOk ? "Kette gültig" : "Kette ungültig"}
                            {" · "}Lokal angelegt (keine automatische Aktivierung oder Serverspeicherung).
                          </div>
                        </div>
                        <Btn size="sm" kind={gewaehltId === vorschauSchluessel ? "primary" : "plain"}
                          aria-expanded={gewaehltId === vorschauSchluessel}
                          aria-label={gewaehltId === vorschauSchluessel
                            ? `Vorschau schließen für Nachfolge-Entwurf ${folge.vorlage.version} von ${v.name}`
                            : `Entwurf-Vorschau für Nachfolge-Entwurf ${folge.vorlage.version} von ${v.name}`}
                          onClick={() => setGewaehltId(gewaehltId === vorschauSchluessel ? null : vorschauSchluessel)}>
                          {gewaehltId === vorschauSchluessel ? "Vorschau schließen" : "Entwurf-Vorschau"}
                        </Btn>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
      </div>

      {gewaehlt && <GeruestVorschau m={m} geruest={gewaehlt} heuteTag={heuteTag} />}
    </div>
  );
}

export function Tarifwerk({ sitz, akt }) {
  const m = sitz.mandant;
  const [gewaehlt, setGewaehlt] = useState(null);
  const sperreRef = useRef(false);
  const vorlagen = useMemo(() => tarifVorlagen(m.branche), [m.branche]);
  const t = gewaehlt ? tarifwerk(gewaehlt) : null;
  const vorschau = useMemo(
    () => (t ? tarifAnwenden(m, t.id, heute()) : null), [m, t]);
  const aktuell = m.tarifwerk || null;
  const anwenden = () => {
    if (sperreRef.current || !t) return;
    sperreRef.current = true;
    try {
      const r = akt.tarifwerkAnwenden(t.id);
      setGewaehlt(null);
      if (r && typeof r.finally === "function") r.finally(() => { sperreRef.current = false; });
      else sperreRef.current = false;
    } catch (e) {
      sperreRef.current = false;
      throw e;
    }
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <CardHead right={aktuell
        ? <Lab>{aktuell.name} · Stand {aktuell.stand}</Lab>
        : <Lab>keines hinterlegt</Lab>}>
        {/* Designreferenz 37 (W4-Abgleich, mit W3 abgestimmt): Kopf mit Symbolfeld und Unterzeile, Vorlagen als getönte
            Zeilen (aktive mit Akzentrand), der Erklärtext als Fußzeile unter der Liste. Inhalt und Aufrufe unverändert. */}
        <span className="kartenkopf"><span className="symbolfeld klein a3"><Icon n="tarif" size={17} /></span>
          <span>Tarifwerk<small>bestimmt Zuschläge, Nachtfenster und Urlaub</small></span></span></CardHead>
      <div style={{ padding: 22 }}>

        {aktuell && (
          <Erklaerkasten style={{ marginBottom: 16 }}>
            Angewendet am {fDatum(aktuell.angewendet)} · Stand der Werte {aktuell.stand} ·{" "}
            <a href={aktuell.quelle} target="_blank" rel="noreferrer"
              style={{ color: C.accent }}>Fundstelle</a>
          </Erklaerkasten>)}

        <div style={{ display: "grid", gap: 10, marginBottom: 18 }}>
          {vorlagen.map((v) => (
            <div key={v.id} className={`tarif-zeile${aktuell && aktuell.id === v.id ? " an" : ""}`}
              style={{ padding: "14px 16px", display: "flex", gap: 14, alignItems: "flex-start",
                flexWrap: "wrap", boxShadow: "none", borderRadius: "var(--r)",
                borderColor: gewaehlt === v.id ? C.accent : undefined }}>
              <div style={{ flex: 1, minWidth: 240 }}>
                <div style={{ fontSize: 14.5, fontWeight: 620, display: "flex", gap: 8,
                  alignItems: "center", flexWrap: "wrap" }}>
                  {v.name}
                  {aktuell && aktuell.id === v.id && <Pill size="sm" tone="ok">aktiv</Pill>}
                  {v.branchen.includes(m.branche) && <Pill size="sm" tone="accent">passt zur Branche</Pill>}
                </div>
                <div style={{ fontSize: 13, color: C.dim, marginTop: 4, lineHeight: 1.55 }}>
                  {v.beschreibung}</div>
                <div style={{ fontSize: 11.5, color: C.dimmer, marginTop: 5 }}>
                  {v.grundlage} · Stand {v.stand}</div>
              </div>
              <Btn size="sm" kind={gewaehlt === v.id ? "primary" : "plain"}
                onClick={() => setGewaehlt(gewaehlt === v.id ? null : v.id)}>
                {gewaehlt === v.id ? "Vorschau schließen" : "Vorschau"}</Btn>
            </div>))}
        </div>

        <p style={{ fontSize: 12.5, color: C.dim, lineHeight: 1.6, margin: "0 0 4px", maxWidth: "72ch" }}>
          Eine Vorlage setzt Wochenarbeitszeit, Urlaub, Zusatzurlaub, das
          Nachtfenster und die Zuschlagssätze. Entgelttabellen enthält sie
          bewusst nicht — CENTRIC gibt Stunden je Zuschlagsart aus, den Betrag
          rechnet die Lohnstelle. Personal, Dienstarten und Einheiten bleiben
          unberührt.
        </p>

        {t && vorschau && (
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 18, marginTop: 18 }}>
            <Lab style={{ marginBottom: 10 }}>
              Was sich ändert · {vorschau.geaendert.length}</Lab>
            {vorschau.geaendert.length === 0
              ? <div style={{ fontSize: 13.5, color: C.dim, marginBottom: 14 }}>
                  Nichts. Der Betrieb steht bereits auf diesen Werten.</div>
              : (<div style={{ marginBottom: 16 }}>
                {vorschau.geaendert.map((g) => (
                  <div key={g.feld} style={{ display: "flex", gap: 12, alignItems: "baseline",
                    padding: "7px 0", borderBottom: `1px solid ${C.lineSoft}`, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13.5, flex: 1, minWidth: 200 }}>
                      {TARIF_FELD[g.feld] || g.feld}</span>
                    <span style={{ fontSize: 13, color: C.dimmer, ...NUM }}>{tarifWert(g.von)}</span>
                    <span aria-hidden="true" style={{ color: C.dimmer, display: "flex" }}><Icon n="pfeil-rechts" size={14} /></span>
                    <span style={{ fontSize: 13, fontWeight: 620, ...NUM }}>{tarifWert(g.nach)}</span>
                  </div>))}
              </div>)}

            <Lab style={{ marginBottom: 8 }}>Was die Vorlage nicht kann</Lab>
            <ul style={{ margin: "0 0 18px", paddingLeft: 20, fontSize: 13,
              color: C.dim, lineHeight: 1.6 }}>
              {t.hinweise.map((h, i) => <li key={i} style={{ marginBottom: 5 }}>{h}</li>)}
            </ul>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <Btn kind="primary" disabled={vorschau.geaendert.length === 0}
                onClick={anwenden}>
                {t.name} anwenden</Btn>
              <Btn kind="quiet" onClick={() => setGewaehlt(null)}>Abbrechen</Btn>
              <a href={t.quelle} target="_blank" rel="noreferrer"
                style={{ fontSize: 13, color: C.accent }}>Fundstelle ansehen</a>
            </div>
          </div>)}

        <TarifvorlagenGerueste m={m} sitz={sitz} />
      </div>
    </Card>);
}
