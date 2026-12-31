/* ==========================================================================
   E7.1 R-6 (05.01): Dokumentierte Tarifbindung (`einstellungen.tarifbindung`)
   Nur betriebliche Dokumentation — KEINE Wirkung auf gesetzliche Arbeitszeit-
   und Ruhezeitgrenzen (ArbZG). Ändern darf nur die reguläre Leitung außerhalb
   von Demo-, Support- und Sonderzugängen (Server erzwingt dieselbe Regel).
   ========================================================================== */
import { useId, useState } from "react";
import * as SP from "../speicher.js";
import { CrystalKarte, CrystalEinlass } from "../crystal15/CrystalFormen.jsx";
import { CardHead, Field, Inp, Sel, Btn, Pill, Feldfehler } from "../ui/bausteine.jsx";
import { darf } from "../lib/berechtigung.js";
import { TARIFBINDUNG_ARTEN, TARIFBINDUNG_TEXT_MAX, tarifbindungFehler } from "../../server/lib/tarifbindung.mjs";

const PFLICHT_HINWEIS = "Nur betriebliche Dokumentation — weicht gesetzliche Arbeitszeit- und Ruhezeitgrenzen (ArbZG) nicht automatisch auf.";
const objekt = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : null);

function statusInfo(wert) {
  if (wert === undefined) return { label: "Nicht dokumentiert", tone: undefined, altstand: false };
  const fehler = tarifbindungFehler(wert);
  if (fehler) return { label: "Unvollständig / Altstand", tone: "warn", altstand: true, fehler };
  if (wert.gebunden === false) return { label: "Nicht tarifgebunden", tone: undefined, altstand: false };
  return { label: TARIFBINDUNG_ARTEN[wert.art] || "Tarifgebunden", tone: "ok", altstand: false };
}

function anfangsZustand(wert) {
  const o = objekt(wert);
  if (!o || tarifbindungFehler(o)) {
    return { status: "", art: "", bezeichnung: "", fundstelle: "", gueltigVon: "", gueltigBis: "" };
  }
  if (o.gebunden === false) {
    return { status: "nein", art: "", bezeichnung: "", fundstelle: "", gueltigVon: "", gueltigBis: "" };
  }
  return {
    status: "ja",
    art: typeof o.art === "string" ? o.art : "",
    bezeichnung: typeof o.bezeichnung === "string" ? o.bezeichnung : "",
    fundstelle: typeof o.fundstelle === "string" ? o.fundstelle : "",
    gueltigVon: typeof o.gueltigVon === "string" ? o.gueltigVon : "",
    gueltigBis: typeof o.gueltigBis === "string" && o.gueltigBis ? o.gueltigBis : "",
  };
}

export function TarifbindungKarte({ sitz, akt }) {
  const [meldung, setMeldung] = useState(null);
  const m = sitz && sitz.mandant;
  if (!m) return null;
  const hatEintrag = !!(m.einstellungen && Object.prototype.hasOwnProperty.call(m.einstellungen, "tarifbindung"));
  const gespeichert = hatEintrag ? m.einstellungen.tarifbindung : undefined;
  const z = typeof SP.zugangsdaten === "function" ? SP.zugangsdaten() : null;
  const angemeldet = typeof SP.angemeldet === "function" && SP.angemeldet();
  const istDemo = !!(sitz && sitz.demo === true) || !!(z && z.demo === true);
  const istSupport = !!(sitz && sitz.support === true) || !!(z && z.support === true);
  const istSonder = !!(sitz && (sitz.nurSicherung === true || sitz.intelligence === true || sitz.platzhalter === true))
    || !!(z && (z.nurSicherung === true || z.intelligence === true || z.platzhalter === true));
  const effektiveRolle = angemeldet
    ? (z && z.rolle ? z.rolle : null)
    : ((sitz && sitz.rolle) || (sitz && sitz.person && sitz.person.rolle) || null);
  const kannBearbeiten = darf(sitz, "org.edit") && effektiveRolle === "leitung" && !istDemo && !istSupport && !istSonder;
  const stand = hatEintrag ? JSON.stringify(gespeichert) : "__fehlt__";
  return (
    <TarifbindungFormular
      key={stand}
      gespeichert={gespeichert}
      hatEintrag={hatEintrag}
      kannBearbeiten={kannBearbeiten}
      istDemo={istDemo}
      istSupport={istSupport}
      istSonder={istSonder}
      meldung={meldung}
      setMeldung={setMeldung}
      akt={akt}
    />
  );
}

function TarifbindungFormular({ gespeichert, hatEintrag, kannBearbeiten, istDemo, istSupport, istSonder, meldung, setMeldung, akt }) {
  const titelId = useId();
  const start = anfangsZustand(gespeichert);
  const [status, setStatus] = useState(start.status);
  const [art, setArt] = useState(start.art);
  const [bezeichnung, setBezeichnung] = useState(start.bezeichnung);
  const [fundstelle, setFundstelle] = useState(start.fundstelle);
  const [gueltigVon, setGueltigVon] = useState(start.gueltigVon);
  const [gueltigBis, setGueltigBis] = useState(start.gueltigBis);
  const [fehler, setFehler] = useState(null);

  const info = statusInfo(gespeichert);
  const sperrgrund = istDemo
    ? "Im Demo-Modus kann die Tarifbindung nicht geändert werden."
    : istSupport
      ? "Im Support-Zugang ist die Tarifbindung schreibgeschützt."
      : istSonder
        ? "In diesem Sonderzugang ist die Tarifbindung schreibgeschützt."
        : "Nur die Leitung kann die Tarifbindung ändern.";

  const speichern = () => {
    setMeldung(null);
    if (!kannBearbeiten) return;
    if (status === "") {
      setFehler(null);
      if (hatEintrag) {
        akt.setzeTarifbindung(null);
        setMeldung("Angabe zur Tarifbindung entfernt.");
      }
      return;
    }
    const entwurf = status === "nein"
      ? { gebunden: false }
      : {
        gebunden: true,
        art,
        bezeichnung: bezeichnung.trim(),
        fundstelle: fundstelle.trim(),
        gueltigVon,
        ...(gueltigBis ? { gueltigBis } : {}),
      };
    const grund = tarifbindungFehler(entwurf);
    if (grund) {
      setFehler(grund);
      return;
    }
    setFehler(null);
    akt.setzeTarifbindung(entwurf);
    setMeldung("Tarifbindung übernommen.");
  };

  const entfernen = () => {
    if (!kannBearbeiten) return;
    setFehler(null);
    akt.setzeTarifbindung(null);
    setMeldung("Angabe zur Tarifbindung entfernt.");
  };

  return (
    <CrystalKarte als="section" className="c15-tb-karte" aria-labelledby={titelId}>
      <CardHead right={<Pill tone={info.tone}>{info.label}</Pill>}>
        <span id={titelId}>Tarifbindung (Dokumentation)</span>
      </CardHead>
      <div className="c15-tb-inhalt">
        <CrystalEinlass className="c15-tb-hinweis" role="note">
          <strong>Hinweis:</strong> {PFLICHT_HINWEIS}
        </CrystalEinlass>

        {info.altstand && (
          <div role="status" aria-live="polite">
            <strong>Gespeicherter Altstand unvollständig.</strong> {info.fehler} Bestehende Daten bleiben bis zu einer
            neuen Speicherung unverändert.
          </div>
        )}

        {!kannBearbeiten && (
          <div role="status" aria-live="polite">{sperrgrund}</div>
        )}

        <Field label="Status der Tarifbindung">
          <Sel
            value={status}
            disabled={!kannBearbeiten}
            onChange={(e) => { setStatus(e.target.value); setFehler(null); setMeldung(null); }}
          >
            <option value="">Nicht dokumentiert (keine Angabe)</option>
            <option value="nein">Nicht tarifgebunden</option>
            <option value="ja">Tarifgebunden (mit Beleg)</option>
          </Sel>
        </Field>

        {status === "ja" && (
          <div className="c15-tb-raster">
            <Field label="Art des Tarifvertrags">
              <Sel
                value={art}
                disabled={!kannBearbeiten}
                onChange={(e) => { setArt(e.target.value); setFehler(null); }}
              >
                <option value="">Bitte wählen</option>
                {Object.entries(TARIFBINDUNG_ARTEN).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </Sel>
            </Field>
            <Field label="Bezeichnung" hint={`Mindestens 3, höchstens ${TARIFBINDUNG_TEXT_MAX} Zeichen.`}>
              <Inp
                value={bezeichnung}
                maxLength={TARIFBINDUNG_TEXT_MAX}
                disabled={!kannBearbeiten}
                placeholder="z. B. TVöD-P oder Haustarif 2026"
                onChange={(e) => { setBezeichnung(e.target.value); setFehler(null); }}
              />
            </Field>
            <Field label="Fundstelle (Beleg)" hint={`Mindestens 3, höchstens ${TARIFBINDUNG_TEXT_MAX} Zeichen.`}>
              <Inp
                value={fundstelle}
                maxLength={TARIFBINDUNG_TEXT_MAX}
                disabled={!kannBearbeiten}
                placeholder="z. B. § 3 Abs. 1, Fassung 2026"
                onChange={(e) => { setFundstelle(e.target.value); setFehler(null); }}
              />
            </Field>
            <Field label="Gültig ab">
              <Inp
                type="date"
                value={gueltigVon}
                disabled={!kannBearbeiten}
                onChange={(e) => { setGueltigVon(e.target.value); setFehler(null); }}
              />
            </Field>
            <Field label="Gültig bis (optional)">
              <Inp
                type="date"
                value={gueltigBis}
                disabled={!kannBearbeiten}
                onChange={(e) => { setGueltigBis(e.target.value); setFehler(null); }}
              />
            </Field>
          </div>
        )}

        {fehler && <Feldfehler text={fehler} />}
        {meldung && <div role="status" aria-live="polite">{meldung}</div>}

        <div className="c15-tb-aktionen">
          <Btn kind="primary" disabled={!kannBearbeiten} onClick={speichern}>Speichern</Btn>
          {hatEintrag && (
            <Btn disabled={!kannBearbeiten} onClick={entfernen}>Angabe entfernen</Btn>
          )}
        </div>
      </div>
    </CrystalKarte>
  );
}
