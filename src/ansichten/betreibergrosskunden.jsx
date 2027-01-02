import { useState, useEffect, useCallback, useRef, useId } from "react";
import * as SP from "../speicher.js";
import {
  H1,
  Btn,
  KpiRow,
  Kpi,
  Card,
  CardHead,
  Pill,
  Sel,
  Field,
  Inp,
  Seg,
  Leer,
  Laden,
  Lab,
} from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { eur, eur0, zahl } from "../lib/format.js";
import { fDatum, heute } from "../lib/datum.js";
import { NUM } from "../ui/thema.js";
import { useDialogFokus } from "../ui/dialogfokus.js";
import { AKTUELLE_PREISVERSION, preisversion, inklusivPaketeVon } from "../../server/lib/preise.mjs";
import { kanonischesPaket, paketZustand } from "../../server/lib/paketstand.mjs";
import { PAKET_ANZEIGENAMEN } from "../../server/lib/tarifempfehlung.mjs";
import { KaufmaennischKonsole } from "../komponenten/kaufmaennisch-konsole.jsx";
import { KaufmaennischAngebote } from "../komponenten/kaufmaennisch-angebote.jsx";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";
import "../crystal15/betreiber-mobil.css";

/* ==========================================================================
   BETREIBER-ANSICHT: GROSSKUNDEN, PREISLISTE, ANGEBOTSRECHNER & WIEDERVORLAGEN
   Crystal 1.5 — 0 Farb-Literale (ausschließlich C.* und var(--v4-...)).
   ========================================================================== */

const STATUS_META = {
  neu: { label: "Neu", tone: "warn" },
  in_bearbeitung: { label: "In Bearbeitung", tone: "accent" },
  angebot_erstellt: { label: "Angebot erstellt", tone: "info" },
  abgeschlossen: { label: "Abgeschlossen", tone: "ok" },
};

const ANGEBOT_STATUS_META = {
  entwurf: { label: "Entwurf", tone: "dim" },
  gesendet: { label: "Gesendet", tone: "accent" },
  angenommen: { label: "Angenommen", tone: "ok" },
  abgelehnt: { label: "Abgelehnt", tone: "danger" },
  abgelaufen: { label: "Abgelaufen", tone: "warn" },
};

const KATEGORIE_LABELS = {
  staffel: "Staffelpreis",
  standort: "Standortpreis",
  planer: "Planerpreis",
  paket: "Inklusivpaket",
  pauschale: "Pauschale",
  sonstiges: "Sonstiges",
};

const PRIO_META = {
  niedrig: { label: "Niedrig", tone: "dim" },
  normal: { label: "Normal", tone: "accent" },
  hoch: { label: "Hoch", tone: "danger" },
};

const paketTitel = (id) => (typeof id === "string" && Object.hasOwn(PAKET_ANZEIGENAMEN, id)
  ? PAKET_ANZEIGENAMEN[id]
  : (id ? id.charAt(0).toUpperCase() + id.slice(1) : ""));

const plusTage = (isoTag, tage) => {
  const [j, m, t] = String(isoTag || heute()).split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t));
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
};

const leerePreisPosition = () => ({
  id: null,
  name: "",
  kategorie: "staffel",
  einheit: "Monat",
  preis: "",
  minMenge: "1",
  maxMenge: "",
  gueltigAb: "",
  gueltigBis: "",
  inklusivBeschreibung: "",
  notiz: "",
  aktiv: true,
});

const leereKonfiguration = () => ({
  preisversion: AKTUELLE_PREISVERSION,
  tarif: "enterprise",
  planer: 8,
  betriebsleiter: 0,
  standortPersonen: [100, 100, 100, 100, 80],
  pakete: [],
  inklusivPaket: "",
  inklusivPakete: [],
  intelligence: "",
  creditPakete: 0,
  zahlweise: "monat",
  individuellerRabattProzent: 0,
  umsatzsteuerProzent: 19,
  positionen: [],
});

const leereWiedervorlage = (heuteTag) => ({
  id: null,
  titel: "",
  beschreibung: "",
  faelligAm: plusTage(heuteTag, 7),
  prioritaet: "normal",
  mandantId: "",
  mandantName: "",
  angebotId: "",
  angebotNummer: "",
});

const anzahlText = (n, einzahl, mehrzahl) => `${zahl(n)} ${n === 1 ? einzahl : mehrzahl}`;

const gridForm = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
  gap: 14,
};

const gridZwei = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))",
  gap: 14,
};

const gridDrei = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 210px), 1fr))",
  gap: 14,
};

const zeileStyle = {
  padding: "16px var(--pad-x)",
  borderTop: `1px solid ${C.lineSoft}`,
};

export function DruckModal({ titel, html, onSchliessen }) {
  const frameRef = useRef(null);
  const dialogRef = useRef(null);
  const titelId = useId();

  useDialogFokus(dialogRef, true, onSchliessen, true);
  useEffect(() => {
    const schliessenBtn = dialogRef.current?.querySelector('button[data-modal-schliessen="1"]');
    if (schliessenBtn && typeof schliessenBtn.focus === "function") schliessenBtn.focus();
  }, []);

  const herunterladen = () => {
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${String(titel || "angebot").replace(/[^A-Za-z0-9_-]+/g, "-")}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const drucken = () => {
    try {
      frameRef.current?.contentWindow?.print();
    } catch {
      herunterladen();
    }
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titelId}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 120,
        background: "var(--v4-ueberlagerung)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSchliessen();
      }}
    >
      <Card
        style={{
          width: "min(960px, 100%)",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        <CardHead
          right={
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn size="sm" onClick={herunterladen}>HTML laden</Btn>
              <Btn size="sm" kind="primary" onClick={drucken}>Drucken</Btn>
              <Btn size="sm" kind="quiet" data-modal-schliessen="1" onClick={onSchliessen}>Schließen</Btn>
            </div>
          }
        >
          <span id={titelId}>Druckvorschau: {titel}</span>
        </CardHead>
        <div className="c15-gk-modal-body">
          <iframe
            ref={frameRef}
            title={`Angebotsvorschau ${titel}`}
            sandbox="allow-modals"
            srcDoc={html}
            style={{
              width: "100%",
              height: "65vh",
              border: `1px solid ${C.lineSoft}`,
              borderRadius: "var(--v4-r-klein)",
              background: C.flaeche,
            }}
          />
        </div>
      </Card>
    </div>
  );
}

/* =========================== TAB 1: ÜBERSICHT =========================== */
export function UebersichtTab({ uebersicht, onStatusGespeichert, onAngebotStarten, setFehler, setMeldung }) {
  const [notizen, setNotizen] = useState({});
  const [statusWahl, setStatusWahl] = useState({});
  const [speichertKey, setSpeichertKey] = useState(null);

  const speichern = async (m) => {
    setFehler(null);
    setMeldung(null);
    setSpeichertKey(m.key);
    try {
      const status = statusWahl[m.key] ?? m.grosskundeStatus;
      const notiz = notizen[m.key] ?? m.notiz ?? "";
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenStatusSetzen({ mandantId: m.id, raum: m.raum, status, notiz, ...(zweifaktor ? { zweifaktor } : {}) }),
        { aktion: "Die Statusänderung" },
      );
      setMeldung(`Status für „${m.name}“ gespeichert.`);
      await onStatusGespeichert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setSpeichertKey(null);
    }
  };

  const hinweise = Array.isArray(uebersicht?.hinweise) ? uebersicht.hinweise.filter((m) => m && typeof m === "object") : [];
  const uebrige = (Array.isArray(uebersicht?.alleMandanten) ? uebersicht.alleMandanten : []).filter((m) => m && typeof m === "object" && !m.schwellenUeberschritten);
  const schwellen = (uebersicht && uebersicht.schwellen && typeof uebersicht.schwellen === "object") ? uebersicht.schwellen : {};
  const pvGrenze = preisversion(AKTUELLE_PREISVERSION).individuellAb;
  const maSchwelle = typeof schwellen.ma === "number"
    ? schwellen.ma
    : (typeof pvGrenze.aktiveMitarbeiter === "number" ? pvGrenze.aktiveMitarbeiter - 1 : 0);
  const planerSchwelle = typeof schwellen.planer === "number"
    ? schwellen.planer
    : (typeof pvGrenze.planer === "number" ? pvGrenze.planer - 1 : null);
  const standortSchwelle = typeof schwellen.standorte === "number"
    ? schwellen.standorte
    : (typeof pvGrenze.standorte === "number" ? pvGrenze.standorte - 1 : null);
  const planerAb = planerSchwelle !== null ? planerSchwelle + 1 : null;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <Card style={{ padding: "16px var(--pad-x)", background: C.bg }}>
        <div style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.55 }}>
          Automatische Grenzüberschreitungshinweise greifen ab{" "}
          <strong style={{ color: C.text }}>&gt; {zahl(maSchwelle)} aktiven Mitarbeitenden</strong>
          {standortSchwelle !== null && (
            <>
              {planerAb !== null ? ", " : " oder "}
              <strong style={{ color: C.text }}>&gt; {zahl(standortSchwelle)} Standorten</strong>
            </>
          )}
          {planerAb !== null && (
            <>
              {" "}oder{" "}
              <strong className="c15-gk-schwelle">{zahl(planerAb)}+ gezählten Planern (&gt; {zahl(planerSchwelle)})</strong>
            </>
          )}{" "}
          {uebersicht?.altSchwellen && typeof uebersicht.altSchwellen === "object"
            ? (standortSchwelle === null && planerAb === null
              ? `(Altverträge ≤ 2026-12-19: > ${zahl(uebersicht.altSchwellen.standorte)} Standorte oder ${zahl(uebersicht.altSchwellen.planer + 1)}+ gezählte Planer inkl. 1. BL kostenlos). `
              : `(in aktuellen Tarifen: 1. Betriebsleiter kostenlos und nicht mitgezählt; weitere Betriebsleiter sowie Sub-Planer mit Planungsrecht zählen mit; Altverträge ≤ 2026-12-19: > ${zahl(uebersicht.altSchwellen.standorte)} Standorte oder ${zahl(uebersicht.altSchwellen.planer + 1)}+ gezählte Planer). `)
            : "(in aktuellen Tarifen: 1. Betriebsleiter kostenlos und nicht mitgezählt; weitere Betriebsleiter sowie Sub-Planer mit Planungsrecht zählen mit). "}
          Es werden ausschließlich aggregierte Kennzahlen gezeigt — keine Personennamen oder E-Mail-Adressen.
        </div>
      </Card>

      {Array.isArray(uebersicht?.nichtPruefbar) && uebersicht.nichtPruefbar.length > 0 && (
        <Card style={{ padding: "14px var(--pad-x)", background: C.warnLight }}>
          <div style={{ fontSize: 13, color: C.warn, lineHeight: 1.5 }}>
            Hinweis: {uebersicht.nichtPruefbar.length} Raum/Räume konnten gerade nicht vollständig geprüft werden.
          </div>
        </Card>
      )}

      <Card>
        <CardHead right={<Pill size="sm" tone={hinweise.length ? "warn" : "ok"}>{hinweise.length} Treffer</Pill>}>
          Grenzüberschreitungshinweise
        </CardHead>
        {hinweise.length === 0 ? (
          <Leer
            titel="Aktuell keine Grenzüberschreitung"
            text={`Kein Mandant überschreitet derzeit ${[
              `${zahl(maSchwelle)} aktive Mitarbeitende`,
              standortSchwelle !== null ? `${zahl(standortSchwelle)} Standorte` : null,
              planerSchwelle !== null ? `${zahl(planerSchwelle)} gezählte Planer (${zahl(planerAb)}+)` : null,
            ].filter(Boolean).join(", ").replace(/, ([^,]+)$/, " oder $1")}.`}
          />
        ) : (
          hinweise.map((m) => {
            const aktStatus = statusWahl[m.key] ?? m.grosskundeStatus;
            const meta = STATUS_META[aktStatus] || STATUS_META.neu;
            return (
              <div key={m.key} style={{ ...zeileStyle, display: "grid", gap: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 16, fontWeight: 620, overflowWrap: "anywhere" }}>{m.name}</span>
                      <Pill size="sm" tone={meta.tone}>{meta.label}</Pill>
                      {m.fremd && <Pill size="sm" tone="dim">Eigener Raum</Pill>}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 5, ...NUM }}>
                      {zahl(m.aktiveMa)} aktive MA · {zahl(m.standorte)} Standorte · {zahl(m.planer)} gezählte Planer · Tarif: {m.tarif}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                      {(Array.isArray(m.gruende) ? m.gruende : []).map((g) => (
                        <Pill key={g} size="sm" tone="warn">{g}</Pill>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <Btn size="sm" kind="primary" onClick={() => onAngebotStarten(m)}>
                      Angebot kalkulieren
                    </Btn>
                  </div>
                </div>
                <div style={{ ...gridForm, alignItems: "end" }}>
                  <Field label="Bearbeitungsstatus">
                    <Sel
                      value={aktStatus}
                      aria-label={`Status für ${m.name}`}
                      onChange={(e) => setStatusWahl((s) => ({ ...s, [m.key]: e.target.value }))}
                    >
                      {Object.entries(STATUS_META).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </Sel>
                  </Field>
                  <Field label="Interne Notiz" style={{ gridColumn: "span 1" }}>
                    <Inp
                      value={notizen[m.key] ?? m.notiz ?? ""}
                      maxLength={1000}
                      placeholder="Gesprächsstand, nächste Schritte …"
                      onChange={(e) => setNotizen((n) => ({ ...n, [m.key]: e.target.value }))}
                    />
                  </Field>
                  <div>
                    <Btn
                      size="sm"
                      disabled={speichertKey === m.key}
                      onClick={() => speichern(m)}
                    >
                      {speichertKey === m.key ? "Speichert …" : "Status speichern"}
                    </Btn>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </Card>

      {uebrige.length > 0 && (
        <Card>
          <CardHead right={<Pill size="sm" tone="dim">{uebrige.length} weitere</Pill>}>
            Weitere Mandanten (unterhalb der Schwelle)
          </CardHead>
          {uebrige.map((m) => (
            <div
              key={m.key}
              style={{
                ...zeileStyle,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ minWidth: 0, flex: "1 1 220px" }}>
                <div style={{ fontWeight: 600, fontSize: 14.5, overflowWrap: "anywhere" }}>{m.name}</div>
                <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3, ...NUM }}>
                  {zahl(m.aktiveMa)} aktive MA · {zahl(m.standorte)} Standorte · {zahl(m.planer)} gezählte Planer
                </div>
              </div>
              <Btn size="sm" onClick={() => onAngebotStarten(m)}>
                Angebot starten
              </Btn>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

/* =========================== TAB 2: PREISLISTE ========================== */
function PreislisteTab({ preisliste, onAktualisiert, onInRechner, setFehler, setMeldung }) {
  const [form, setForm] = useState(leerePreisPosition());
  const [laeuft, setLaeuft] = useState(false);
  const [loeschBestaetigung, setLoeschBestaetigung] = useState(null);

  const speichern = async () => {
    setFehler(null);
    setMeldung(null);
    if (!form.name.trim()) {
      setFehler("Bitte eine Bezeichnung für die Preislistenposition angeben.");
      return;
    }
    const preisNum = Number(String(form.preis).replace(",", "."));
    if (form.preis === "" || !Number.isFinite(preisNum) || preisNum < 0) {
      setFehler("Bitte einen gültigen Preis ≥ 0 angeben.");
      return;
    }
    setLaeuft(true);
    try {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        name: form.name.trim(),
        kategorie: form.kategorie,
        einheit: form.einheit.trim() || "Monat",
        preis: preisNum,
        minMenge: form.minMenge === "" ? 1 : Number(String(form.minMenge).replace(",", ".")),
        maxMenge: form.maxMenge === "" ? null : Number(String(form.maxMenge).replace(",", ".")),
        gueltigAb: form.gueltigAb || null,
        gueltigBis: form.gueltigBis || null,
        inklusivBeschreibung: form.inklusivBeschreibung.trim(),
        notiz: form.notiz.trim(),
        aktiv: Boolean(form.aktiv),
      };
      if (form.id) {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenPreislisteAktualisieren({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Aktualisieren der Preislistenposition" },
        );
        setMeldung(`Position „${payload.name}“ aktualisiert.`);
      } else {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenPreislisteAnlegen({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Anlegen der Preislistenposition" },
        );
        setMeldung(`Position „${payload.name}“ angelegt.`);
      }
      setForm(leerePreisPosition());
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setLaeuft(false);
    }
  };

  const loeschen = async (id) => {
    setFehler(null);
    setMeldung(null);
    setLaeuft(true);
    try {
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenPreislisteLoeschen(id, zweifaktor),
        { aktion: "Das Löschen der Preislistenposition" },
      );
      setLoeschBestaetigung(null);
      if (form.id === id) setForm(leerePreisPosition());
      setMeldung("Preislistenposition entfernt.");
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setLaeuft(false);
    }
  };

  const items = Array.isArray(preisliste?.items) ? preisliste.items.filter((it) => it && typeof it === "object") : [];
  const versionen = Array.isArray(preisliste?.versionen) ? preisliste.versionen.filter((v) => v && typeof v === "object") : [];

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <Card>
        <CardHead
          right={
            form.id && (
              <Btn size="sm" kind="quiet" onClick={() => setForm(leerePreisPosition())}>
                Neue Position stattdessen
              </Btn>
            )
          }
        >
          {form.id ? "Preislistenposition bearbeiten" : "Neue Großkundenkondition anlegen"}
        </CardHead>
        <div style={{ padding: "18px var(--pad-x)", display: "grid", gap: 14 }}>
          <div style={{ fontSize: 13, color: C.dim, lineHeight: 1.5 }}>
            Basispreise stammen weiterhin aus der aktuellen Preisliste (Version {preisliste?.preisversion || AKTUELLE_PREISVERSION}).
            Hier pflegen Sie ausschließlich eigene, vereinbarte Großkundenpositionen und Staffeln.
          </div>
          <div style={gridForm}>
            <Field label="Bezeichnung *">
              <Inp
                value={form.name}
                maxLength={160}
                placeholder="z. B. Rahmenvertrag"
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </Field>
            <Field label="Kategorie">
              <Sel value={form.kategorie} onChange={(e) => setForm((f) => ({ ...f, kategorie: e.target.value }))}>
                {Object.entries(KATEGORIE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </Sel>
            </Field>
            <Field label="Preis netto (€) *">
              <Inp
                type="number"
                min={0}
                step="0.01"
                value={form.preis}
                placeholder="0.00"
                onChange={(e) => setForm((f) => ({ ...f, preis: e.target.value }))}
              />
            </Field>
            <Field label="Einheit">
              <Inp
                value={form.einheit}
                maxLength={40}
                placeholder="Monat / Standort / Planer"
                onChange={(e) => setForm((f) => ({ ...f, einheit: e.target.value }))}
              />
            </Field>
            <Field label="Staffel ab (Menge)">
              <Inp
                type="number"
                min={0}
                step="1"
                value={form.minMenge}
                onChange={(e) => setForm((f) => ({ ...f, minMenge: e.target.value }))}
              />
            </Field>
            <Field label="Staffel bis (optional)">
              <Inp
                type="number"
                min={0}
                step="1"
                value={form.maxMenge}
                placeholder="offen"
                onChange={(e) => setForm((f) => ({ ...f, maxMenge: e.target.value }))}
              />
            </Field>
            <Field label="Gültig ab">
              <Inp
                type="date"
                value={form.gueltigAb}
                onChange={(e) => setForm((f) => ({ ...f, gueltigAb: e.target.value }))}
              />
            </Field>
            <Field label="Gültig bis">
              <Inp
                type="date"
                value={form.gueltigBis}
                onChange={(e) => setForm((f) => ({ ...f, gueltigBis: e.target.value }))}
              />
            </Field>
          </div>
          <div style={gridForm}>
            <Field label="Inklusivleistungen / Beschreibung">
              <Inp
                value={form.inklusivBeschreibung}
                maxLength={400}
                placeholder="Was ist in dieser Kondition enthalten?"
                onChange={(e) => setForm((f) => ({ ...f, inklusivBeschreibung: e.target.value }))}
              />
            </Field>
            <Field label="Interne Notiz">
              <Inp
                value={form.notiz}
                maxLength={1000}
                placeholder="Verweis auf Beschluss oder Aktenzeichen"
                onChange={(e) => setForm((f) => ({ ...f, notiz: e.target.value }))}
              />
            </Field>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={Boolean(form.aktiv)}
                onChange={(e) => setForm((f) => ({ ...f, aktiv: e.target.checked }))}
              />
              Aktiv (im Angebotsrechner auswählbar)
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              {form.id && (
                <Btn kind="quiet" disabled={laeuft} onClick={() => setForm(leerePreisPosition())}>
                  Abbrechen
                </Btn>
              )}
              <Btn kind="primary" disabled={laeuft} onClick={speichern}>
                {laeuft ? "Speichert …" : form.id ? "Änderung speichern" : "Position anlegen"}
              </Btn>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead right={<Pill size="sm" tone="dim">{anzahlText(items.length, "Eintrag", "Einträge")}</Pill>}>
          Gespeicherte Großkundenpreisliste
        </CardHead>
        {items.length === 0 ? (
          <Leer
            titel="Noch keine eigenen Positionen hinterlegt"
            text="Legen Sie oben individuelle Staffeln, Standort- oder Planerkonditionen an. Der Angebotsrechner nutzt diese sofort."
          />
        ) : (
          items.map((it) => (
            <div key={it.id} style={{ ...zeileStyle, display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15.5, fontWeight: 620, overflowWrap: "anywhere" }}>{it.name}</span>
                    <Pill size="sm" tone="accent">{KATEGORIE_LABELS[it.kategorie] || it.kategorie}</Pill>
                    <Pill size="sm" tone={it.aktiv !== false ? "ok" : "dim"}>{it.aktiv !== false ? "aktiv" : "inaktiv"}</Pill>
                    <Pill size="sm" tone="dim">v{it.version || 1}</Pill>
                  </div>
                  <div style={{ fontSize: 13, color: C.dim, marginTop: 4, ...NUM }}>
                    Staffel: {it.minMenge ?? 1}{it.maxMenge !== null && it.maxMenge !== undefined ? ` – ${it.maxMenge}` : "+"} ·{" "}
                    {it.gueltigAb ? `ab ${fDatum(it.gueltigAb)}` : "ab sofort"}
                    {it.gueltigBis ? ` bis ${fDatum(it.gueltigBis)}` : " (unbefristet)"}
                  </div>
                  {it.inklusivBeschreibung && (
                    <div style={{ fontSize: 13, color: C.text, marginTop: 4 }}>{it.inklusivBeschreibung}</div>
                  )}
                  {it.notiz && (
                    <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 3 }}>Notiz: {it.notiz}</div>
                  )}
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 20, fontWeight: 650, color: C.accent, ...NUM }}>{eur(it.preis)}</div>
                  <div style={{ fontSize: 12, color: C.dimmer }}>je {it.einheit} netto</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Btn size="sm" onClick={() => onInRechner(it)}>In Rechner übernehmen</Btn>
                <Btn
                  size="sm"
                  onClick={() =>
                    setForm({
                      id: it.id,
                      name: it.name,
                      kategorie: it.kategorie,
                      einheit: it.einheit,
                      preis: String(it.preis),
                      minMenge: String(it.minMenge ?? 1),
                      maxMenge: it.maxMenge === null || it.maxMenge === undefined ? "" : String(it.maxMenge),
                      gueltigAb: it.gueltigAb || "",
                      gueltigBis: it.gueltigBis || "",
                      inklusivBeschreibung: it.inklusivBeschreibung || "",
                      notiz: it.notiz || "",
                      aktiv: it.aktiv !== false,
                    })
                  }
                >
                  Bearbeiten
                </Btn>
                {loeschBestaetigung === it.id ? (
                  <>
                    <Btn size="sm" kind="danger" disabled={laeuft} onClick={() => loeschen(it.id)}>
                      Endgültig löschen
                    </Btn>
                    <Btn size="sm" kind="quiet" onClick={() => setLoeschBestaetigung(null)}>
                      Abbrechen
                    </Btn>
                  </>
                ) : (
                  <Btn size="sm" kind="quiet" onClick={() => setLoeschBestaetigung(it.id)}>
                    Löschen
                  </Btn>
                )}
              </div>
            </div>
          ))
        )}
      </Card>

      {versionen.length > 0 && (
        <Card>
          <CardHead right={<Pill size="sm" tone="dim">{anzahlText(versionen.length, "Änderung", "Änderungen")}</Pill>}>
            Versionsverlauf Preisliste
          </CardHead>
          {versionen.slice(0, 15).map((v) => (
            <div key={v.id} style={{ ...zeileStyle, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: 13 }}>
              <span style={{ overflowWrap: "anywhere" }}>
                <strong>v{v.version}</strong> · {v.name} · <Pill size="sm" tone={v.aktion === "geloescht" ? "danger" : "dim"}>{v.aktion}</Pill>
              </span>
              <span style={{ color: C.dim, ...NUM }}>
                {eur(v.preis)} · {fDatum(String(v.zeit || "").slice(0, 10))}
              </span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

/* ==================== TAB 3: ANGEBOTSRECHNER & ANGEBOTE ================= */
function AngeboteTab({
  heuteTag,
  uebersicht,
  preisliste,
  angebote,
  vorlage,
  onVorlageVerbraucht,
  onAktualisiert,
  onWiedervorlageStarten,
  setFehler,
  setMeldung,
}) {
  const pv = preisversion(AKTUELLE_PREISVERSION);
  const [editId, setEditId] = useState(null);
  const [mandantId, setMandantId] = useState("");
  const [mandantName, setMandantName] = useState("");
  const [mandantRaum, setMandantRaum] = useState("");
  const [titel, setTitel] = useState("Individuelles Großkundenangebot");
  const [gueltigBis, setGueltigBis] = useState(plusTage(heuteTag, 30));
  const [notiz, setNotiz] = useState("");
  const [konfig, setKonfig] = useState(leereKonfiguration());
  const [berechnung, setBerechnung] = useState(null);
  const [rechnet, setRechnet] = useState(false);
  const [speichert, setSpeichert] = useState(false);
  const [druck, setDruck] = useState(null);
  const [neuPosId, setNeuPosId] = useState("");

  useEffect(() => {
    if (!vorlage) return;
    if (vorlage.art === "mandant" && vorlage.mandant) {
      const m = vorlage.mandant;
      setEditId(null);
      setMandantId(m.id);
      setMandantName(m.name);
      setMandantRaum(m.raum || "");
      setTitel(`Großkundenangebot ${m.name}`);
      const gewaehltePakete = [];
      const geseheneGruppen = new Set();
      for (const p of (Array.isArray(m.pakete) ? m.pakete : [])) {
        if (!Object.hasOwn(pv.pakete, p)) continue;
        const g = kanonischesPaket(p);
        if (geseheneGruppen.has(g)) continue;
        geseheneGruppen.add(g);
        gewaehltePakete.push(p);
      }
      const ausMandant = inklusivPaketeVon(m);
      const hatKlinikVorlage = gewaehltePakete.some((p) => kanonischesPaket(p) === "klinik");
      const inklNorm = [];
      for (const p of (Array.isArray(ausMandant) ? ausMandant : [])) {
        const kp = kanonischesPaket(p);
        if (hatKlinikVorlage && kp === "pflege") continue;
        const treffer = gewaehltePakete.find((g) => kanonischesPaket(g) === kp);
        if (treffer && !inklNorm.includes(treffer)) inklNorm.push(treffer);
      }
      setKonfig({
        ...leereKonfiguration(),
        tarif: pv.tarife.some((t) => t.id === m.tarif) ? m.tarif : "enterprise",
        planer: Math.max(1, m.planer || 1),
        betriebsleiter: Math.max(0, m.betriebsleiter || 0),
        standortPersonen: Array.isArray(m.standortPersonen) && m.standortPersonen.length ? m.standortPersonen : [25],
        pakete: gewaehltePakete,
        inklusivPakete: inklNorm,
      });
    } else if (vorlage.art === "preisliste" && vorlage.item) {
      const it = vorlage.item;
      setKonfig((k) => ({
        ...k,
        positionen: [
          ...k.positionen,
          {
            preislisteId: it.id,
            bezeichnung: it.name,
            einheit: it.einheit,
            menge: 1,
            einzelpreis: it.preis,
            rabattfaehig: true,
          },
        ],
      }));
    }
    onVorlageVerbraucht();
  }, [vorlage, onVorlageVerbraucht, pv.pakete, pv.tarife]);

  const neuBerechnen = useCallback(async (aktuelleKonfig) => {
    setRechnet(true);
    try {
      const erg = await SP.grosskundenRechner(aktuelleKonfig);
      setBerechnung(erg.berechnung);
    } catch (e) {
      setFehler(e.message);
    } finally {
      setRechnet(false);
    }
  }, [setFehler]);

  useEffect(() => {
    const t = setTimeout(() => {
      neuBerechnen(konfig);
    }, 220);
    return () => clearTimeout(t);
  }, [konfig, neuBerechnen]);

  const mandantWaehlen = (key) => {
    const m = (uebersicht.alleMandanten || []).find((x) => x.key === key);
    if (!m) {
      setMandantId("");
      setMandantName("");
      setMandantRaum("");
      return;
    }
    setMandantId(m.id);
    setMandantName(m.name);
    setMandantRaum(m.raum || "");
    setTitel(`Großkundenangebot ${m.name}`);
  };

  const paketUmschalten = (paketId) => {
    setKonfig((k) => {
      const gruppe = kanonischesPaket(paketId);
      const vorhanden = k.pakete.some((x) => kanonischesPaket(x) === gruppe);
      const neuPakete = vorhanden ? k.pakete.filter((x) => kanonischesPaket(x) !== gruppe) : [...k.pakete, paketId];
      const neuInkl = Array.isArray(k.inklusivPakete)
        ? k.inklusivPakete.filter((x) => neuPakete.some((n) => kanonischesPaket(n) === kanonischesPaket(x)))
        : [];
      return { ...k, pakete: neuPakete, inklusivPakete: neuInkl };
    });
  };

  const positionAusPreislisteHinzufuegen = () => {
    const it = (preisliste.items || []).find((x) => x.id === neuPosId);
    if (!it) return;
    setKonfig((k) => ({
      ...k,
      positionen: [
        ...k.positionen,
        {
          preislisteId: it.id,
          bezeichnung: it.name,
          einheit: it.einheit,
          menge: 1,
          einzelpreis: it.preis,
          rabattfaehig: true,
        },
      ],
    }));
    setNeuPosId("");
  };

  const freiePositionHinzufuegen = () => {
    setKonfig((k) => ({
      ...k,
      positionen: [
        ...k.positionen,
        { preislisteId: null, bezeichnung: "Individuelle Kondition", einheit: "Monat", menge: 1, einzelpreis: 0, rabattfaehig: true },
      ],
    }));
  };

  const angebotSpeichern = async () => {
    setFehler(null);
    setMeldung(null);
    if (!mandantId.trim() || !mandantName.trim()) {
      setFehler("Bitte einen Mandanten auswählen oder ID & Name eingeben.");
      return;
    }
    if (!titel.trim()) {
      setFehler("Bitte einen Angebotstitel angeben.");
      return;
    }
    setSpeichert(true);
    try {
      const payload = {
        ...(editId ? { id: editId } : {}),
        mandantId: mandantId.trim(),
        mandantName: mandantName.trim(),
        mandantRaum: mandantRaum || undefined,
        titel: titel.trim(),
        gueltigBis,
        notiz: notiz.trim(),
        konfiguration: konfig,
      };
      if (editId) {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenAngebotAktualisieren({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Aktualisieren des Angebots" },
        );
        setMeldung("Angebotsentwurf aktualisiert.");
      } else {
        const erg = await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenAngebotAnlegen({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Anlegen des Angebots" },
        );
        setMeldung(`Angebot ${erg.angebot.nummer} als Entwurf gespeichert.`);
      }
      setEditId(null);
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setSpeichert(false);
    }
  };

  const statusWechseln = async (a, ziel) => {
    setFehler(null);
    setMeldung(null);
    try {
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenAngebotStatus(a.id, ziel, "", zweifaktor),
        { aktion: "Die Angebotsstatus-Änderung" },
      );
      setMeldung(`Angebot ${a.nummer} auf „${(ANGEBOT_STATUS_META[ziel] || {}).label || ziel}“ gesetzt.`);
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    }
  };

  const entwurfLaden = (a) => {
    setEditId(a.id);
    setMandantId(a.mandantId);
    setMandantName(a.mandantName);
    setMandantRaum(a.mandantRaum || "");
    setTitel(a.titel);
    setGueltigBis(a.gueltigBis);
    setNotiz(a.notiz || "");
    setKonfig({ ...leereKonfiguration(), ...a.konfiguration });
    window.scrollTo?.({ top: 0, behavior: "smooth" });
  };

  const vorschauOeffnen = async (a) => {
    setFehler(null);
    try {
      const html = await SP.grosskundenAngebotDruckHtml(a.id);
      setDruck({ titel: a.nummer, html });
    } catch (e) {
      setFehler(e.message);
    }
  };

  const alleMandanten = Array.isArray(uebersicht?.alleMandanten) ? uebersicht.alleMandanten.filter((x) => x && typeof x === "object") : [];
  const angebotItems = Array.isArray(angebote?.items) ? angebote.items.filter((a) => a && typeof a === "object") : [];
  const uebergaenge = (angebote?.uebergaenge && typeof angebote.uebergaenge === "object") ? angebote.uebergaenge : {};
  const aktivePreisliste = (Array.isArray(preisliste?.items) ? preisliste.items : []).filter((x) => x && typeof x === "object" && x.aktiv !== false);

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <Card>
        <CardHead
          right={
            editId && (
              <Btn size="sm" kind="quiet" onClick={() => { setEditId(null); setKonfig(leereKonfiguration()); }}>
                Neues Angebot stattdessen
              </Btn>
            )
          }
        >
          {editId ? "Angebotsentwurf bearbeiten" : "Individueller Angebotsrechner"}
        </CardHead>
        <div style={{ padding: "18px var(--pad-x)", display: "grid", gap: 16 }}>
          <div style={{ display: "grid", gap: 14 }}>
            <div style={gridDrei}>
              {alleMandanten.length > 0 && (
                <Field label="Mandant wählen">
                  <Sel
                    value={alleMandanten.find((m) => m.id === mandantId && (!mandantRaum || m.raum === mandantRaum))?.key || ""}
                    onChange={(e) => mandantWaehlen(e.target.value)}
                  >
                    <option value="">— manuell / auswählen —</option>
                    {alleMandanten.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.name} ({zahl(m.aktiveMa)} MA · {zahl(m.standorte)} St.)
                      </option>
                    ))}
                  </Sel>
                </Field>
              )}
              <Field label="Mandant-ID *">
                <Inp
                  value={mandantId}
                  maxLength={120}
                  placeholder="z. B. m-klinik-nord"
                  onChange={(e) => setMandantId(e.target.value)}
                />
              </Field>
              <Field label="Mandantenname *">
                <Inp
                  value={mandantName}
                  maxLength={160}
                  placeholder="Kundenbezeichnung"
                  onChange={(e) => setMandantName(e.target.value)}
                />
              </Field>
            </div>
            <div style={gridZwei}>
              <Field label="Angebotstitel *">
                <Inp
                  value={titel}
                  maxLength={180}
                  onChange={(e) => setTitel(e.target.value)}
                />
              </Field>
              <Field label="Gültig bis *">
                <Inp
                  type="date"
                  value={gueltigBis}
                  onChange={(e) => setGueltigBis(e.target.value)}
                />
              </Field>
            </div>
          </div>

          <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 14, display: "grid", gap: 14 }}>
            <Lab>Basis (Standardpreisliste · Version {AKTUELLE_PREISVERSION})</Lab>
            <div style={gridForm}>
              <Field label="Grundtarif">
                <Sel value={konfig.tarif} onChange={(e) => setKonfig((k) => ({ ...k, tarif: e.target.value }))}>
                  {pv.tarife.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({eur(t.grund)} / Monat)</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Planer-Zugänge">
                <Inp
                  type="number"
                  min={0}
                  max={10000}
                  value={konfig.planer}
                  onChange={(e) => setKonfig((k) => ({ ...k, planer: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                />
              </Field>
              <Field label="Betriebsleiter (1. kostenlos)">
                <Inp
                  type="number"
                  min={0}
                  max={10000}
                  value={konfig.betriebsleiter ?? 0}
                  onChange={(e) => setKonfig((k) => ({ ...k, betriebsleiter: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                />
              </Field>
              <Field label="Zahlweise">
                <Sel value={konfig.zahlweise} onChange={(e) => setKonfig((k) => ({ ...k, zahlweise: e.target.value }))}>
                  <option value="monat">Monatlich (0 % Standardrabatt)</option>
                  <option value="jahr">Jahresvorauszahlung ({pv.rabatte.jahresvorauszahlungProzent} %)</option>
                </Sel>
              </Field>
              <Field label="Individueller Nachlass (%)">
                <Inp
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={konfig.individuellerRabattProzent}
                  onChange={(e) =>
                    setKonfig((k) => ({
                      ...k,
                      individuellerRabattProzent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                />
              </Field>
              <Field label="Intelligence-Tarif">
                <Sel
                  value={konfig.intelligence}
                  onChange={(e) =>
                    setKonfig((k) => ({
                      ...k,
                      intelligence: e.target.value,
                      creditPakete: e.target.value ? k.creditPakete : 0,
                    }))
                  }
                >
                  <option value="">Kein Intelligence-Tarif</option>
                  {(Array.isArray(pv.intelligence) ? pv.intelligence : []).map((i) => {
                    const menge = typeof i.credits === "number"
                      ? i.credits
                      : (typeof i.einheiten === "number" ? i.einheiten : null);
                    const zusatz = menge !== null ? `${zahl(menge)} Credits` : "auf Anfrage";
                    return (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.abPreis ? "ab " : ""}{eur(i.preis)} · {zusatz})
                      </option>
                    );
                  })}
                </Sel>
              </Field>
              {konfig.intelligence && pv.creditZusatzpaket && (
                <Field label={`Credit-Zusatzpakete (${zahl(pv.creditZusatzpaket.credits ?? pv.creditZusatzpaket.einheiten)} Cr. · ${eur(pv.creditZusatzpaket.preis)})`}>
                  <Inp
                    type="number"
                    min={0}
                    max={100}
                    value={konfig.creditPakete}
                    onChange={(e) => setKonfig((k) => ({ ...k, creditPakete: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                  />
                </Field>
              )}
              <Field label="Umsatzsteuer (%)">
                <Inp
                  type="number"
                  min={0}
                  max={30}
                  step="0.1"
                  value={konfig.umsatzsteuerProzent}
                  onChange={(e) => setKonfig((k) => ({ ...k, umsatzsteuerProzent: Math.max(0, Math.min(30, Number(e.target.value) || 0)) }))}
                />
              </Field>
            </div>

            <div>
              <Lab style={{ marginBottom: 8 }}>Branchenpakete (Klinik enthält Pflege ohne Doppelberechnung)</Lab>
              <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
                {Object.keys(pv.pakete).filter((pid) => !(pv.paketAliase && Object.hasOwn(pv.paketAliase, pid))).map((pid) => {
                  const zustand = paketZustand(pid);
                  return (
                    <label key={pid} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13.5, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={konfig.pakete.some((x) => kanonischesPaket(x) === kanonischesPaket(pid))}
                        onChange={() => paketUmschalten(pid)}
                      />
                      {paketTitel(pid)} ({eur(pv.pakete[pid])})
                      {zustand < 5 && <Pill size="sm" tone="warn">{`Z${zustand} · in Vorbereitung`}</Pill>}
                    </label>
                  );
                })}
              </div>
              {(() => {
                const tarifCfg = pv.tarife.find((t) => t.id === konfig.tarif);
                const inklMax = tarifCfg ? tarifCfg.paketeInklusive || 0 : 0;
                const hatKlinik = konfig.pakete.some((pid) => kanonischesPaket(pid) === "klinik");
                const eigenstaendig = konfig.pakete.filter((pid) => !(hatKlinik && kanonischesPaket(pid) === "pflege"));
                if (inklMax <= 0 || eigenstaendig.length === 0) return null;
                const gewaehlt = (Array.isArray(konfig.inklusivPakete) ? konfig.inklusivPakete : [])
                  .map((x) => eigenstaendig.find((pid) => kanonischesPaket(pid) === kanonischesPaket(x)) || "")
                  .filter(Boolean);
                return (
                  <div className="c15-gk-inkl-grid">
                    {Array.from({ length: inklMax }, (_, idx) => (
                      <Field key={`gk-inkl-${idx}`} label={inklMax === 1 ? "Inklusivpaket" : `${idx + 1}. Inklusivpaket`}>
                        <Sel
                          value={gewaehlt[idx] || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setKonfig((k) => {
                              const slots = Array.from({ length: inklMax }, (_, j) => gewaehlt[j] || "");
                              slots[idx] = val;
                              const neu = [...new Set(slots.filter((x) => x && k.pakete.some((p) => kanonischesPaket(p) === kanonischesPaket(x))))];
                              return { ...k, inklusivPaket: "", inklusivPakete: neu };
                            });
                          }}
                        >
                          <option value="">Automatisch (teuerstes berechenbares Paket)</option>
                          {eigenstaendig.map((pid) => (
                            <option key={pid} value={pid} disabled={gewaehlt.some((g, j) => j !== idx && kanonischesPaket(g) === kanonischesPaket(pid))}>
                              {paketTitel(pid)} ({eur(pv.pakete[pid])})
                            </option>
                          ))}
                        </Sel>
                      </Field>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                <Lab>Standorte ({konfig.standortPersonen.length}) — Personen je Standort</Lab>
                <Btn size="sm" onClick={() => setKonfig((k) => ({ ...k, standortPersonen: [...k.standortPersonen, 50] }))}>
                  Standort hinzufügen
                </Btn>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {konfig.standortPersonen.map((n, idx) => (
                  <div key={idx} className="karte" style={{ padding: "6px 8px", display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%" }}>
                    <span style={{ fontSize: 12, color: C.dim, paddingLeft: 2 }}>#{idx + 1}</span>
                    <Inp
                      type="number"
                      min={0}
                      value={n}
                      aria-label={`Personen Standort ${idx + 1}`}
                      style={{ width: 74 }}
                      onChange={(e) =>
                        setKonfig((k) => ({
                          ...k,
                          standortPersonen: k.standortPersonen.map((x, i) =>
                            i === idx ? Math.max(0, Math.round(Number(e.target.value) || 0)) : x
                          ),
                        }))
                      }
                    />
                    <Btn
                      size="sm"
                      kind="quiet"
                      className="c15-gk-btn-icon"
                      aria-label={`Standort ${idx + 1} entfernen`}
                      onClick={() =>
                        setKonfig((k) => ({
                          ...k,
                          standortPersonen: k.standortPersonen.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      ×
                    </Btn>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 14, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <Lab>Individuelle Großkunden-Positionen</Lab>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {aktivePreisliste.length > 0 && (
                  <>
                    <Sel value={neuPosId} aria-label="Position aus Preisliste wählen" onChange={(e) => setNeuPosId(e.target.value)} className="c15-gk-sel-pos">
                      <option value="">Aus Preisliste wählen …</option>
                      {aktivePreisliste.map((it) => (
                        <option key={it.id} value={it.id}>{it.name} ({eur(it.preis)})</option>
                      ))}
                    </Sel>
                    <Btn size="sm" disabled={!neuPosId} onClick={positionAusPreislisteHinzufuegen}>
                      Übernehmen
                    </Btn>
                  </>
                )}
                <Btn size="sm" onClick={freiePositionHinzufuegen}>Freie Position</Btn>
              </div>
            </div>
            {konfig.positionen.map((pos, idx) => (
              <div key={idx} className="karte" style={{ padding: 12, ...gridForm, alignItems: "end" }}>
                <Field label="Bezeichnung">
                  <Inp
                    value={pos.bezeichnung}
                    onChange={(e) =>
                      setKonfig((k) => ({
                        ...k,
                        positionen: k.positionen.map((x, i) => (i === idx ? { ...x, bezeichnung: e.target.value } : x)),
                      }))
                    }
                  />
                </Field>
                <Field label="Menge">
                  <Inp
                    type="number"
                    min={0.01}
                    step="0.5"
                    value={pos.menge}
                    onChange={(e) =>
                      setKonfig((k) => ({
                        ...k,
                        positionen: k.positionen.map((x, i) => (i === idx ? { ...x, menge: Math.max(0.01, Number(e.target.value) || 1) } : x)),
                      }))
                    }
                  />
                </Field>
                <Field label="Einzelpreis (€)">
                  <Inp
                    type="number"
                    min={0}
                    step="0.01"
                    value={pos.einzelpreis}
                    onChange={(e) =>
                      setKonfig((k) => ({
                        ...k,
                        positionen: k.positionen.map((x, i) => (i === idx ? { ...x, einzelpreis: Math.max(0, Number(e.target.value) || 0) } : x)),
                      }))
                    }
                  />
                </Field>
                <div className="c15-gk-pos-aktionen">
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={pos.rabattfaehig !== false}
                      onChange={(e) =>
                        setKonfig((k) => ({
                          ...k,
                          positionen: k.positionen.map((x, i) => (i === idx ? { ...x, rabattfaehig: e.target.checked } : x)),
                        }))
                      }
                    />
                    rabattfähig
                  </label>
                  <Btn
                    size="sm"
                    kind="quiet"
                    onClick={() =>
                      setKonfig((k) => ({
                        ...k,
                        positionen: k.positionen.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    Entfernen
                  </Btn>
                </div>
              </div>
            ))}
          </div>

          <Field label="Hinweise & Konditionen (erscheint in Druckvorschau)">
            <Inp
              value={notiz}
              maxLength={2000}
              placeholder="z. B. Vertragslaufzeit, Einführung, SLA-Hinweise …"
              onChange={(e) => setNotiz(e.target.value)}
            />
          </Field>

          {berechnung && (
            <Card still style={{ padding: 18, display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <Lab>Ergebnis der Kalkulation {rechnet ? "(aktualisiert …)" : ""}</Lab>
                {berechnung.individuellesAngebotEmpfohlen && (
                  <Pill size="sm" tone="warn">Individuelles Angebot empfohlen</Pill>
                )}
              </div>
              <div style={{ display: "grid", gap: 6, fontSize: 13.5 }}>
                {(berechnung.standardPosten || []).map((p, i) => (
                  <div key={`st-${i}`} className="c15-gk-calc-zeile">
                    <span style={{ color: C.dim }}>
                      {p.text || `Paket ${paketTitel(p.id)}`}
                      {p.status && p.status !== "berechnet" ? ` (${p.status})` : ""}
                      {p.menge ? ` × ${p.menge}` : ""}
                    </span>
                    <span style={NUM}>{eur(p.betrag)}</span>
                  </div>
                ))}
                {(berechnung.sonderPosten || []).map((p, i) => (
                  <div key={`so-${i}`} className="c15-gk-calc-zeile">
                    <span style={{ color: C.dim }}>{p.text} ({p.menge} {p.einheit})</span>
                    <span style={NUM}>{eur(p.betrag)}</span>
                  </div>
                ))}
                {berechnung.doppelberechnungSchutz?.length > 0 && (
                  <div style={{ fontSize: 12.5, color: C.ok, paddingTop: 4 }}>
                    Doppelberechnungsschutz aktiv:{" "}
                    {berechnung.doppelberechnungSchutz
                      .map((d) => `${paketTitel(d.paket)} in ${paketTitel(d.enthaltenIn)} enthalten (${eur(d.ersparnis)} Ersparnis)`)
                      .join(" · ")}
                  </div>
                )}
                {berechnung.rabatt && (
                  <div className="c15-gk-calc-zeile" style={{ color: C.ok }}>
                    <span>Rabatt ({berechnung.rabatt.art}, {berechnung.rabatt.prozent} %)</span>
                    <span style={NUM}>−{eur(berechnung.rabatt.betrag)}</span>
                  </div>
                )}
                <div className="c15-gk-calc-zeile" style={{ borderTop: `1px solid ${C.lineSoft}`, paddingTop: 8, fontWeight: 700, fontSize: 16 }}>
                  <span>Monatspreis netto</span>
                  <span style={{ color: C.accent, ...NUM }}>{eur(berechnung.gesamtNetto)}</span>
                </div>
                <div className="c15-gk-calc-zeile" style={{ fontSize: 13, color: C.dim }}>
                  <span>zzgl. {berechnung.umsatzsteuerProzent} % USt ({eur(berechnung.steuerBetrag)})</span>
                  <span style={NUM}>Brutto: {eur(berechnung.gesamtBrutto)}</span>
                </div>
                <div className="c15-gk-calc-zeile" style={{ fontSize: 12.5, color: C.dimmer }}>
                  <span>Jahreswert (12 Monate)</span>
                  <span style={NUM}>{eur0(berechnung.jahreswertNetto)} netto / {eur0(berechnung.jahreswertBrutto)} brutto</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", flexWrap: "wrap", paddingTop: 6 }}>
                <Btn disabled={rechnet} onClick={() => neuBerechnen(konfig)}>Neu berechnen</Btn>
                <Btn kind="primary" disabled={speichert} onClick={angebotSpeichern}>
                  {speichert ? "Speichert …" : editId ? "Entwurf speichern" : "Als Angebot speichern"}
                </Btn>
              </div>
            </Card>
          )}
        </div>
      </Card>

      <Card>
        <CardHead right={<Pill size="sm" tone="dim">{anzahlText(angebotItems.length, "Angebot", "Angebote")}</Pill>}>
          Gespeicherte Angebote
        </CardHead>
        {angebotItems.length === 0 ? (
          <Leer
            titel="Noch keine Angebote erstellt"
            text="Kalkulieren Sie oben ein Angebot und speichern Sie es als Entwurf mit laufender Angebotsnummer."
          />
        ) : (
          angebotItems.map((a) => {
            const meta = ANGEBOT_STATUS_META[a.status] || ANGEBOT_STATUS_META.entwurf;
            const ziele = Array.isArray(uebergaenge[a.status]) ? uebergaenge[a.status] : [];
            return (
              <div key={a.id} style={{ ...zeileStyle, display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ ...NUM }}>{a.nummer}</strong>
                      <Pill size="sm" tone={meta.tone}>{meta.label}</Pill>
                      <Pill size="sm" tone="dim">v{a.version || 1}</Pill>
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4, overflowWrap: "anywhere" }}>{a.titel}</div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 3 }}>
                      Mandant: {a.mandantName} · Gültig bis {fDatum(a.gueltigBis)} · Preisversion {a.konfiguration?.preisversion || a.berechnung?.preisversion}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    <div style={{ fontSize: 19, fontWeight: 650, color: C.accent, ...NUM }}>{eur(a.berechnung?.gesamtNetto || 0)}</div>
                    <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>netto / Monat · {eur0(a.berechnung?.jahreswertNetto || 0)} / Jahr</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Btn size="sm" onClick={() => vorschauOeffnen(a)}>Druckvorschau</Btn>
                  {a.status === "entwurf" && (
                    <Btn size="sm" onClick={() => entwurfLaden(a)}>Bearbeiten</Btn>
                  )}
                  {ziele.map((ziel) => (
                    <Btn
                      key={ziel}
                      size="sm"
                      kind={ziel === "angenommen" || ziel === "gesendet" ? "primary" : "plain"}
                      onClick={() => statusWechseln(a, ziel)}
                    >
                      → {(ANGEBOT_STATUS_META[ziel] || {}).label || ziel}
                    </Btn>
                  ))}
                  <Btn size="sm" kind="quiet" onClick={() => onWiedervorlageStarten(a)}>
                    + Wiedervorlage
                  </Btn>
                </div>
                {Array.isArray(a.verlauf) && a.verlauf.length > 0 && (
                  <details style={{ fontSize: 12.5, color: C.dim }}>
                    <summary style={{ cursor: "pointer" }}>Versionsverlauf ({a.verlauf.length})</summary>
                    <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                      {a.verlauf.map((v, idx) => (
                        <li key={idx}>
                          v{v.version} · {fDatum(String(v.zeit || "").slice(0, 10))} · {v.aktion} ({v.status}) — {eur(v.gesamtNetto)} netto
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            );
          })
        )}
      </Card>

      {druck && <DruckModal titel={druck.titel} html={druck.html} onSchliessen={() => setDruck(null)} />}
    </div>
  );
}

/* =========================== TAB 4: WIEDERVORLAGEN ====================== */
function WiedervorlagenTab({
  heuteTag,
  uebersicht,
  angebote,
  wiedervorlagen,
  vorlage,
  onVorlageVerbraucht,
  onAktualisiert,
  setFehler,
  setMeldung,
}) {
  const [form, setForm] = useState(leereWiedervorlage(heuteTag));
  const [filter, setFilter] = useState("alle");
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    if (!vorlage || !vorlage.angebot) return;
    const a = vorlage.angebot;
    setForm({
      ...leereWiedervorlage(heuteTag),
      titel: `Nachfassen zu ${a.nummer}`,
      mandantId: a.mandantId,
      mandantName: a.mandantName,
      angebotId: a.id,
      angebotNummer: a.nummer,
    });
    onVorlageVerbraucht();
  }, [vorlage, heuteTag, onVorlageVerbraucht]);

  const speichern = async () => {
    setFehler(null);
    setMeldung(null);
    if (!form.titel.trim()) {
      setFehler("Bitte einen Titel für die Wiedervorlage eingeben.");
      return;
    }
    setLaeuft(true);
    try {
      const payload = {
        ...(form.id ? { id: form.id } : {}),
        titel: form.titel.trim(),
        beschreibung: form.beschreibung.trim(),
        faelligAm: form.faelligAm,
        prioritaet: form.prioritaet,
        mandantId: form.mandantId || null,
        mandantName: form.mandantName || null,
        angebotId: form.angebotId || null,
        angebotNummer: form.angebotNummer || null,
      };
      if (form.id) {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenWiedervorlageAktualisieren({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Aktualisieren der Wiedervorlage" },
        );
        setMeldung("Wiedervorlage aktualisiert.");
      } else {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenWiedervorlageAnlegen({ ...payload, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Anlegen der Wiedervorlage" },
        );
        setMeldung("Wiedervorlage angelegt.");
      }
      setForm(leereWiedervorlage(heuteTag));
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setLaeuft(false);
    }
  };

  const umschaltenErledigt = async (w) => {
    setFehler(null);
    setMeldung(null);
    try {
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenWiedervorlageAktualisieren({ id: w.id, erledigt: !w.erledigt, ...(zweifaktor ? { zweifaktor } : {}) }),
        { aktion: "Das Aktualisieren der Wiedervorlage" },
      );
      setMeldung(w.erledigt ? "Wiedervorlage wieder geöffnet." : "Wiedervorlage als erledigt markiert.");
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    }
  };

  const loeschen = async (id) => {
    setFehler(null);
    setMeldung(null);
    try {
      await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenWiedervorlageLoeschen(id, zweifaktor),
        { aktion: "Das Löschen der Wiedervorlage" },
      );
      setMeldung("Wiedervorlage gelöscht.");
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    }
  };

  const alle = Array.isArray(wiedervorlagen?.items) ? wiedervorlagen.items.filter((w) => w && typeof w === "object") : [];
  const gefiltert = alle.filter((w) => {
    if (filter === "offen") return !w.erledigt;
    if (filter === "ueberfaellig") return w.ueberfaellig;
    if (filter === "erledigt") return w.erledigt;
    return true;
  });

  const mandanten = Array.isArray(uebersicht?.alleMandanten) ? uebersicht.alleMandanten.filter((x) => x && typeof x === "object") : [];
  const angebotItems = Array.isArray(angebote?.items) ? angebote.items.filter((a) => a && typeof a === "object") : [];

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <Card>
        <CardHead>{form.id ? "Wiedervorlage bearbeiten" : "Neue Wiedervorlage anlegen"}</CardHead>
        <div style={{ padding: "18px var(--pad-x)", display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gap: 14 }}>
            <div style={gridDrei}>
              <Field label="Titel *">
                <Inp
                  value={form.titel}
                  maxLength={160}
                  placeholder="z. B. Nachfassen Angebot"
                  onChange={(e) => setForm((f) => ({ ...f, titel: e.target.value }))}
                />
              </Field>
              <Field label="Fällig am *">
                <Inp
                  type="date"
                  value={form.faelligAm}
                  onChange={(e) => setForm((f) => ({ ...f, faelligAm: e.target.value }))}
                />
              </Field>
              <Field label="Priorität">
                <Sel value={form.prioritaet} onChange={(e) => setForm((f) => ({ ...f, prioritaet: e.target.value }))}>
                  {Object.entries(PRIO_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </Sel>
              </Field>
            </div>
            <div style={gridZwei}>
              <Field label="Mandant (optional)">
                <Sel
                  value={form.mandantId}
                  onChange={(e) => {
                    const m = mandanten.find((x) => x.id === e.target.value);
                    setForm((f) => ({ ...f, mandantId: m ? m.id : "", mandantName: m ? m.name : "" }));
                  }}
                >
                  <option value="">— keiner —</option>
                  {mandanten.map((m) => (
                    <option key={m.key} value={m.id}>{m.name}</option>
                  ))}
                </Sel>
              </Field>
              <Field label="Angebot (optional)">
                <Sel
                  value={form.angebotId}
                  onChange={(e) => {
                    const a = angebotItems.find((x) => x.id === e.target.value);
                    setForm((f) => ({
                      ...f,
                      angebotId: a ? a.id : "",
                      angebotNummer: a ? a.nummer : "",
                      ...(a && !f.mandantId ? { mandantId: a.mandantId, mandantName: a.mandantName } : {}),
                    }));
                  }}
                >
                  <option value="">— keines —</option>
                  {angebotItems.map((a) => (
                    <option key={a.id} value={a.id}>{a.nummer} — {a.mandantName}</option>
                  ))}
                </Sel>
              </Field>
            </div>
          </div>
          <Field label="Notiz">
            <Inp
              value={form.beschreibung}
              maxLength={1000}
              placeholder="Was soll geklärt werden?"
              onChange={(e) => setForm((f) => ({ ...f, beschreibung: e.target.value }))}
            />
          </Field>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            {form.id && (
              <Btn kind="quiet" onClick={() => setForm(leereWiedervorlage(heuteTag))}>Abbrechen</Btn>
            )}
            <Btn kind="primary" disabled={laeuft} onClick={speichern}>
              {laeuft ? "Speichert …" : form.id ? "Änderung speichern" : "Wiedervorlage speichern"}
            </Btn>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead
          right={
            <Seg
              value={filter}
              onChange={setFilter}
              options={[
                { id: "alle", label: `Alle (${alle.length})` },
                { id: "offen", label: `Offen (${alle.filter((w) => !w.erledigt).length})` },
                { id: "ueberfaellig", label: `Überfällig (${alle.filter((w) => w.ueberfaellig).length})` },
                { id: "erledigt", label: `Erledigt (${alle.filter((w) => w.erledigt).length})` },
              ]}
            />
          }
        >
          Wiedervorlagen
        </CardHead>
        {gefiltert.length === 0 ? (
          <Leer titel="Keine Wiedervorlagen in dieser Auswahl" text="Legen Sie oben eine neue Aufgabe mit Fälligkeitsdatum an." />
        ) : (
          gefiltert.map((w) => {
            const pMeta = PRIO_META[w.prioritaet] || PRIO_META.normal;
            return (
              <div key={w.id} style={{ ...zeileStyle, display: "grid", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 15, fontWeight: 620, textDecoration: w.erledigt ? "line-through" : "none", overflowWrap: "anywhere" }}>
                        {w.titel}
                      </span>
                      <Pill size="sm" tone={pMeta.tone}>{pMeta.label}</Pill>
                      {w.ueberfaellig && <Pill size="sm" tone="danger">Überfällig</Pill>}
                      {w.erledigt && <Pill size="sm" tone="ok">Erledigt</Pill>}
                    </div>
                    <div style={{ fontSize: 12.5, color: C.dim, marginTop: 4, ...NUM }}>
                      Fällig: {fDatum(w.faelligAm)}
                      {w.mandantName ? ` · Mandant: ${w.mandantName}` : ""}
                      {w.angebotNummer ? ` · Angebot: ${w.angebotNummer}` : ""}
                    </div>
                    {w.beschreibung && (
                      <div style={{ fontSize: 13, color: C.text, marginTop: 4 }}>{w.beschreibung}</div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <Btn size="sm" kind={w.erledigt ? "plain" : "primary"} onClick={() => umschaltenErledigt(w)}>
                      {w.erledigt ? "Wieder öffnen" : "Erledigen"}
                    </Btn>
                    <Btn
                      size="sm"
                      onClick={() =>
                        setForm({
                          id: w.id,
                          titel: w.titel,
                          beschreibung: w.beschreibung || "",
                          faelligAm: w.faelligAm,
                          prioritaet: w.prioritaet,
                          mandantId: w.mandantId || "",
                          mandantName: w.mandantName || "",
                          angebotId: w.angebotId || "",
                          angebotNummer: w.angebotNummer || "",
                        })
                      }
                    >
                      Bearbeiten
                    </Btn>
                    <Btn size="sm" kind="quiet" onClick={() => loeschen(w.id)}>Löschen</Btn>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </Card>
    </div>
  );
}

/* =========================== HAUPTANSICHT =============================== */
export function BetreiberGrosskunden() {
  const [tab, setTab] = useState("uebersicht");
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [uebersicht, setUebersicht] = useState(null);
  const [preisliste, setPreisliste] = useState({ items: [], versionen: [], preisversion: AKTUELLE_PREISVERSION });
  const [angebote, setAngebote] = useState({ items: [], uebergaenge: {} });
  const [wiedervorlagen, setWiedervorlagen] = useState({ items: [], ueberfaelligAnzahl: 0, offenAnzahl: 0 });
  const [angebotVorlage, setAngebotVorlage] = useState(null);
  const [wvVorlage, setWvVorlage] = useState(null);
  const [kmDruck, setKmDruck] = useState(null);

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const [u, pl, an, wv] = await Promise.all([
        SP.grosskundenUebersicht(),
        SP.grosskundenPreislisteLesen(),
        SP.grosskundenAngeboteLesen(),
        SP.grosskundenWiedervorlagenLesen(),
      ]);
      setUebersicht(u && typeof u === "object" ? u : null);
      setPreisliste(pl && typeof pl === "object" ? pl : { items: [], versionen: [], preisversion: AKTUELLE_PREISVERSION });
      setAngebote(an && typeof an === "object" ? an : { items: [], uebergaenge: {} });
      setWiedervorlagen(wv && typeof wv === "object" ? wv : { items: [], ueberfaelligAnzahl: 0, offenAnzahl: 0 });
    } catch (e) {
      setFehler(e?.message || "Großkundendaten konnten nicht geladen werden.");
    } finally {
      setLaedt(false);
    }
  }, []);

  useEffect(() => {
    laden();
  }, [laden]);

  const kpi = uebersicht?.kpi || {
    grosskundenHinweise: 0,
    neueHinweise: 0,
    preislistePositionen: 0,
    offeneAngebote: 0,
    angenommeneAngebote: 0,
    offeneWiedervorlagen: 0,
    ueberfaelligeWiedervorlagen: 0,
  };
  const heuteTag = uebersicht?.heute || heute();
  const pvAktuell = preisversion(AKTUELLE_PREISVERSION);
  const schwMa = typeof uebersicht?.schwellen?.ma === "number"
    ? uebersicht.schwellen.ma
    : (typeof pvAktuell.individuellAb.aktiveMitarbeiter === "number" ? pvAktuell.individuellAb.aktiveMitarbeiter - 1 : null);
  const schwSt = typeof uebersicht?.schwellen?.standorte === "number"
    ? uebersicht.schwellen.standorte
    : (typeof pvAktuell.individuellAb.standorte === "number" ? pvAktuell.individuellAb.standorte - 1 : null);
  const schwPl = typeof uebersicht?.schwellen?.planer === "number"
    ? uebersicht.schwellen.planer
    : (typeof pvAktuell.individuellAb.planer === "number" ? pvAktuell.individuellAb.planer - 1 : null);
  const schwellenTeile = [];
  if (schwMa !== null) schwellenTeile.push(`> ${zahl(schwMa)} aktive MA`);
  if (schwSt !== null) schwellenTeile.push(`> ${zahl(schwSt)} Standorte`);
  if (schwPl !== null) schwellenTeile.push(`${zahl(schwPl + 1)}+ gezählte Planer inkl. 1. BL kostenlos`);
  const schwellenText = schwellenTeile.length > 1
    ? `${schwellenTeile.slice(0, -1).join(", ")} oder ${schwellenTeile[schwellenTeile.length - 1]}`
    : (schwellenTeile[0] || "Individuelle Schwellen");
  const altSchwHinweis = schwSt === null && schwPl === null && uebersicht?.altSchwellen
    ? `; Altverträge ≤ 2026-12-19: > ${zahl(uebersicht.altSchwellen.standorte)} Standorte, ${zahl(uebersicht.altSchwellen.planer + 1)}+ Planer`
    : "";

  return (
    <div className="c15-gk-seite">
      <H1
        rubrik="Betreiber"
        sub={`Grenzüberschreitungshinweise (${schwellenText}${altSchwHinweis}), individuelle Großkundenpreisliste, Angebotsrechner mit Druckvorschau und Wiedervorlagen.`}
        right={<Btn size="sm" onClick={laden} disabled={laedt}>Aktualisieren</Btn>}
      >
        Großkunden &amp; Angebote
      </H1>

      <KpiRow min={180}>
        <Kpi
          label="Grenzhinweise"
          value={zahl(kpi.grosskundenHinweise)}
          tone={kpi.neueHinweise > 0 ? "warn" : "text"}
          sub={`${zahl(kpi.neueHinweise)} neu`}
        />
        <Kpi
          label="Preispositionen"
          value={zahl(kpi.preislistePositionen)}
          sub="aktive Konditionen"
        />
        <Kpi
          label="Offene Angebote"
          value={zahl(kpi.offeneAngebote)}
          tone="accent"
          sub={`${zahl(kpi.angenommeneAngebote)} angenommen`}
        />
        <Kpi
          label="Wiedervorlagen"
          value={zahl(kpi.offeneWiedervorlagen)}
          tone={kpi.ueberfaelligeWiedervorlagen > 0 ? "danger" : "ok"}
          sub={`${zahl(kpi.ueberfaelligeWiedervorlagen)} überfällig`}
        />
      </KpiRow>

      {fehler && (
        <div
          role="alert"
          style={{
            padding: "12px 16px",
            borderRadius: "var(--v4-r-klein)",
            background: C.dangerLight || C.flaeche,
            border: `1px solid ${C.danger}`,
            color: C.danger,
            fontSize: 13.5,
          }}
        >
          {fehler}
        </div>
      )}
      {meldung && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: "12px 16px",
            borderRadius: "var(--v4-r-klein)",
            background: C.okLight || C.flaeche,
            border: `1px solid ${C.ok}`,
            color: C.ok,
            fontSize: 13.5,
          }}
        >
          {meldung}
        </div>
      )}

      <div className="c15-gk-seg-wrap">
        <Seg
          value={tab}
          onChange={(t) => {
            setTab(t);
            setFehler(null);
            setMeldung(null);
          }}
          options={[
            { id: "uebersicht", label: "Übersicht & Grenzhinweise" },
            { id: "preisliste", label: "Preisliste" },
            { id: "angebote", label: "Angebotsrechner & Angebote" },
            { id: "wiedervorlagen", label: "Wiedervorlagen" },
            { id: "kaufmaennisch", label: "Kaufmännisch (13 Bereiche)" },
          ]}
        />
      </div>

      {laedt ? (
        <Card>
          <Laden text="Großkundendaten werden geladen …" />
        </Card>
      ) : !uebersicht ? (
        <Card>
          <Leer
            titel="Daten nicht verfügbar"
            text="Bitte versuchen Sie es erneut."
            aktion={<Btn kind="primary" onClick={laden}>Erneut laden</Btn>}
          />
        </Card>
      ) : (
        <>
          {tab === "uebersicht" && (
            <UebersichtTab
              uebersicht={uebersicht}
              onStatusGespeichert={laden}
              onAngebotStarten={(m) => {
                setAngebotVorlage({ art: "mandant", mandant: m });
                setTab("angebote");
              }}
              setFehler={setFehler}
              setMeldung={setMeldung}
            />
          )}
          {tab === "preisliste" && (
            <PreislisteTab
              preisliste={preisliste}
              onAktualisiert={laden}
              onInRechner={(it) => {
                setAngebotVorlage({ art: "preisliste", item: it });
                setTab("angebote");
              }}
              setFehler={setFehler}
              setMeldung={setMeldung}
            />
          )}
          {tab === "angebote" && (
            <AngeboteTab
              heuteTag={heuteTag}
              uebersicht={uebersicht}
              preisliste={preisliste}
              angebote={angebote}
              vorlage={angebotVorlage}
              onVorlageVerbraucht={() => setAngebotVorlage(null)}
              onAktualisiert={laden}
              onWiedervorlageStarten={(a) => {
                setWvVorlage({ angebot: a });
                setTab("wiedervorlagen");
              }}
              setFehler={setFehler}
              setMeldung={setMeldung}
            />
          )}
          {tab === "wiedervorlagen" && (
            <WiedervorlagenTab
              heuteTag={heuteTag}
              uebersicht={uebersicht}
              angebote={angebote}
              wiedervorlagen={wiedervorlagen}
              vorlage={wvVorlage}
              onVorlageVerbraucht={() => setWvVorlage(null)}
              onAktualisiert={laden}
              setFehler={setFehler}
              setMeldung={setMeldung}
            />
          )}
          {tab === "kaufmaennisch" && (
            <KaufmaennischKonsole
              heuteTag={heuteTag}
              uebersicht={uebersicht}
              preisliste={preisliste}
              angebote={angebote}
              angeboteSlot={(
                <KaufmaennischAngebote
                  heuteTag={heuteTag}
                  uebersicht={uebersicht}
                  preisliste={preisliste}
                  angebote={angebote}
                  vorlage={angebotVorlage}
                  onVorlageVerbraucht={() => setAngebotVorlage(null)}
                  onAktualisiert={laden}
                  onWiedervorlageStarten={(a) => {
                    setWvVorlage({ angebot: a });
                    setTab("wiedervorlagen");
                  }}
                  onHtmlVorschau={(d) => setKmDruck(d)}
                  setFehler={setFehler}
                  setMeldung={setMeldung}
                />
              )}
            />
          )}
          {kmDruck && <DruckModal titel={kmDruck.titel} html={kmDruck.html} onSchliessen={() => setKmDruck(null)} />}
        </>
      )}
    </div>
  );
}
