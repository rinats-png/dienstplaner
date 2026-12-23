/* Crystal 1.5 Betreiberansicht: Individuelle Rabattverwaltung & Aktionen (W62-RABATTE-AKTIONEN).
   Keine Inline-Stile, keine Farb-Literale (alle Farben über src/crystal15/rabatte.css & --v4-* / --c15-*). */
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import * as SP from "../speicher.js";
import { H1, Btn, Card, CardHead, Leer, Pill, Inp, Sel, Field } from "../ui/bausteine.jsx";
import { eur } from "../lib/format.js";
import { preisAnteilig } from "../lib/fachlogik.js";
import { gestaltung } from "../preisgestaltung.js";
import { AKTUELLE_PREISVERSION } from "../../server/lib/preise.mjs";
import { betriebstag } from "../../server/lib/betriebszeit.mjs";
import { PAKET_ANZEIGENAMEN } from "../../server/lib/tarifempfehlung.mjs";
import {
  vorschauPostenFuerMandant,
  basisKonditionenAusPreis,
  abgeschlosseneMonateFuerMandant,
} from "../../server/lib/rabatt-abrechnung.mjs";
import { betreiberMandantenAuswahl } from "../lib/eigene-datenraeume.js";
import "../crystal15/rabatte.css";

const ART_LABEL = {
  prozentnachlass: "Prozentnachlass",
  freimonate: "Freimonate",
  aktionspaket: "Aktionspaket",
  kiGuthaben: "KI-Guthaben",
  erweiterung: "Zeitliche Erweiterung",
};

const BEREICH_LABEL = {
  grundtarif: "Grundtarif",
  gesamt: "Gesamt (rabattfähig)",
  paket: "Branchenpakete",
};

const PAKET_LABEL = {
  sicherheit: "Sicherheit",
  pflege: "Pflege",
  klinik: "Klinik",
  industrie: "Industrie",
};

const STUFE_TON = (stufe) => (stufe <= 0 ? "danger" : stufe <= 1 ? "danger" : stufe <= 7 ? "warn" : "accent");
const STUFE_TEXT = (stufe) => (stufe <= 0 ? "abgelaufen" : `noch ${stufe} Tag${stufe === 1 ? "" : "e"}`);

export function aktuellerMonat(jetzt) {
  return betriebstag(jetzt).slice(0, 7);
}

function konditionKurzbeschreibung(k) {
  if (k.art === "prozentnachlass") {
    return `${k.prozent} % auf ${BEREICH_LABEL[k.anwendungsbereich] || k.anwendungsbereich}`;
  }
  if (k.art === "freimonate") {
    return `${k.anzahlMonate} Monat${k.anzahlMonate === 1 ? "" : "e"} ab ${k.startMonat} (verbleibend: ${k.verbleibend ?? k.anzahlMonate})`;
  }
  if (k.art === "aktionspaket") {
    const label = Object.hasOwn(PAKET_ANZEIGENAMEN, k.paketId) ? PAKET_ANZEIGENAMEN[k.paketId] : k.paketId;
    return `Paket ${label} kostenlos (verdrängt keinen Inklusivplatz)`;
  }
  if (k.art === "kiGuthaben") {
    const rest = k.verbleibend ?? Math.max(0, (k.kontingent || 0) - (k.verbraucht || 0));
    return `${rest} von ${k.kontingent} Einheiten frei (verbraucht: ${k.verbraucht || 0})`;
  }
  if (k.art === "erweiterung") {
    const teile = [];
    if (k.zusatzPlaner > 0) teile.push(`+${k.zusatzPlaner} Planer`);
    if (k.zusatzStandorte > 0) teile.push(`+${k.zusatzStandorte} Standort${k.zusatzStandorte === 1 ? "" : "e"}`);
    return teile.join(", ") || "Zusatzkontingent";
  }
  return k.art;
}

function beispielPostenFuerMandant(db, mandant, monat) {
  const vollstaendig = !!(mandant && Array.isArray(mandant.personen) && db);
  const preisErgebnis = vollstaendig ? preisAnteilig(db, mandant, monat) : null;
  const sonderpreis = vollstaendig && preisErgebnis && preisErgebnis.gestaltung && preisErgebnis.gestaltung.herkunft === "sonderpreis"
    ? gestaltung(mandant).sonderpreis
    : null;
  return {
    posten: vorschauPostenFuerMandant(mandant, monat, preisErgebnis, { sonderpreis }),
    basisKonditionen: preisErgebnis ? basisKonditionenAusPreis(preisErgebnis, monat) : [],
    abgeschlosseneMonate: abgeschlosseneMonateFuerMandant(db && db.rechnungen, mandant && mandant.id),
  };
}

export function BetreiberRabatte({ db }) {
  const mandantenListe = useMemo(() => betreiberMandantenAuswahl(db), [db]);

  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const [filterMandant, setFilterMandant] = useState("");
  const [vorschau, setVorschau] = useState(null);
  const [vorschauMonat, setVorschauMonat] = useState(aktuellerMonat);

  const [form, setForm] = useState({
    mandantId: mandantenListe[0] ? mandantenListe[0].id : "",
    art: "prozentnachlass",
    prozent: "15",
    anwendungsbereich: "grundtarif",
    anzahlMonate: "3",
    startMonat: aktuellerMonat(),
    paketId: "sicherheit",
    kontingent: "1000",
    zusatzPlaner: "2",
    zusatzStandorte: "0",
    gueltigAb: "",
    gueltigBis: "",
    begruendung: "",
  });

  useEffect(() => {
    if (!form.mandantId && mandantenListe[0]) {
      setForm((f) => ({ ...f, mandantId: mandantenListe[0].id }));
    }
  }, [mandantenListe, form.mandantId]);

  const laden = useCallback(async () => {
    setFehler(null);
    try {
      const res = await SP.rabatteLesen(filterMandant || undefined);
      setDaten(res);
    } catch (e) {
      setFehler(e.message || "Rabatte konnten nicht geladen werden.");
    }
  }, [filterMandant]);

  useEffect(() => { laden(); }, [laden]);

  const alleMandanten = useMemo(() => {
    const map = new Map();
    for (const m of mandantenListe) map.set(m.id, m);
    for (const k of (daten && daten.konditionen) || []) {
      if (!map.has(k.mandantId)) map.set(k.mandantId, { id: k.mandantId, name: k.mandantName || k.mandantId, tarif: "pro", preisversion: AKTUELLE_PREISVERSION });
    }
    return [...map.values()];
  }, [mandantenListe, daten]);

  const aktMandant = alleMandanten.find((m) => m.id === (filterMandant || form.mandantId)) || null;

  const meldungTimerRef = useRef(null);
  useEffect(() => () => { if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current); }, []);
  const zeigeMeldung = (text) => {
    setMeldung(text);
    if (meldungTimerRef.current) clearTimeout(meldungTimerRef.current);
    meldungTimerRef.current = setTimeout(() => { meldungTimerRef.current = null; setMeldung(null); }, 4000);
  };

  const anlegen = async (ev) => {
    ev.preventDefault();
    setFehler(null);
    setLaeuft(true);
    try {
      const gewaehlt = alleMandanten.find((m) => m.id === form.mandantId);
      const rumpf = {
        mandantId: form.mandantId.trim(),
        mandantName: gewaehlt ? gewaehlt.name : form.mandantId.trim(),
        art: form.art,
        gueltigAb: form.gueltigAb || undefined,
        gueltigBis: form.gueltigBis || undefined,
        begruendung: form.begruendung.trim(),
      };
      if (form.art === "prozentnachlass") {
        rumpf.prozent = Number(form.prozent);
        rumpf.anwendungsbereich = form.anwendungsbereich;
      } else if (form.art === "freimonate") {
        rumpf.anzahlMonate = Number.parseInt(form.anzahlMonate, 10);
        rumpf.startMonat = form.startMonat;
      } else if (form.art === "aktionspaket") {
        rumpf.paketId = form.paketId;
      } else if (form.art === "kiGuthaben") {
        rumpf.kontingent = Number.parseInt(form.kontingent, 10);
      } else if (form.art === "erweiterung") {
        rumpf.zusatzPlaner = Number.parseInt(form.zusatzPlaner || "0", 10);
        rumpf.zusatzStandorte = Number.parseInt(form.zusatzStandorte || "0", 10);
      }
      await SP.rabattAnlegen(rumpf);
      setForm((f) => ({ ...f, begruendung: "" }));
      zeigeMeldung("Kondition gespeichert.");
      await laden();
    } catch (e) {
      setFehler(e.message || "Kondition konnte nicht angelegt werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const beenden = async (id) => {
    setFehler(null);
    setLaeuft(true);
    try {
      await SP.rabattBeenden({ id, begruendung: "In der Betreiberkonsole beendet" });
      zeigeMeldung("Kondition beendet. Historische Rechnungen bleiben unverändert.");
      await laden();
    } catch (e) {
      setFehler(e.message || "Beenden fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const ablaufPruefen = async () => {
    setFehler(null);
    setLaeuft(true);
    try {
      const res = await SP.rabatteAblaufPruefen();
      zeigeMeldung(res.neuErzeugt > 0
        ? `${res.neuErzeugt} neue Ablaufbenachrichtigung${res.neuErzeugt === 1 ? "" : "en"} erzeugt.`
        : "Keine neuen Ablaufbenachrichtigungen fällig.");
      await laden();
    } catch (e) {
      setFehler(e.message || "Ablaufprüfung fehlgeschlagen.");
    } finally {
      setLaeuft(false);
    }
  };

  const vorschauLaden = async () => {
    const zielId = filterMandant || form.mandantId;
    if (!zielId) return;
    setFehler(null);
    setLaeuft(true);
    try {
      const m = alleMandanten.find((x) => x.id === zielId);
      const { posten, basisKonditionen, abgeschlosseneMonate } = beispielPostenFuerMandant(db, m, vorschauMonat);
      const res = await SP.rabatteVorschau({
        mandantId: zielId,
        abrechnungsMonat: vorschauMonat,
        posten,
        ...(basisKonditionen.length ? { basisKonditionen } : {}),
        ...(abgeschlosseneMonate.length ? { abgeschlosseneMonate } : {}),
      });
      setVorschau(res);
    } catch (e) {
      setFehler(e.message || "Vorschau konnte nicht berechnet werden.");
    } finally {
      setLaeuft(false);
    }
  };

  const aktive = ((daten && daten.konditionen) || []).filter((k) => k.status === "aktiv");
  const beendete = ((daten && daten.konditionen) || []).filter((k) => k.status !== "aktiv");
  const meldungen = (daten && daten.benachrichtigungen) || [];

  return (
    <div className="c15-rab-seite">
      <div className="c15-rab-kopf">
        <H1
          rubrik="Betreiber"
          sub="Prozentnachlässe, Freimonate, kostenlose zeitlich begrenzte Pakete, KI-Guthaben und automatische Ablaufbenachrichtigungen. Historische Rechnungen werden niemals rückwirkend geändert."
        >
          Rabatte &amp; Aktionen
        </H1>
        <div className="c15-rab-filter">
          <Field label="Mandant filtern">
            <Sel aria-label="Mandant filtern" value={filterMandant} onChange={(e) => setFilterMandant(e.target.value)}>
              <option value="">Alle Mandanten</option>
              {alleMandanten.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.eigenerDatenraum ? `${m.name} (eigener Datenraum)` : m.name}
                </option>
              ))}
            </Sel>
          </Field>
          <Btn size="sm" disabled={laeuft} onClick={ablaufPruefen}>Jetzt prüfen</Btn>
        </div>
      </div>

      {fehler && <div role="alert" className="c15-rab-fehler">{fehler}</div>}
      {meldung && <div role="status" aria-live="polite" className="c15-rab-erfolg">{meldung}</div>}

      <div className="c15-rab-grid">
        {/* Anlageformular */}
        <Card className="c15-glas" data-c15-reflex="1">
          <CardHead>Neue Kondition anlegen</CardHead>
          <form className="c15-rab-form" onSubmit={anlegen}>
            <div className="c15-rab-form-reihe">
              <Field label="Mandant">
                {alleMandanten.length > 0 ? (
                  <Sel aria-label="Mandant" value={form.mandantId} onChange={(e) => setForm({ ...form, mandantId: e.target.value })}>
                    {alleMandanten.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.eigenerDatenraum ? `${m.name} (eigener Datenraum)` : m.name}
                </option>
              ))}
                  </Sel>
                ) : (
                  <Inp aria-label="Mandant-ID" placeholder="z. B. m-beispiel" value={form.mandantId}
                    onChange={(e) => setForm({ ...form, mandantId: e.target.value })} required />
                )}
              </Field>
              <Field label="Art der Kondition">
                <Sel aria-label="Art der Kondition" value={form.art} onChange={(e) => setForm({ ...form, art: e.target.value })}>
                  {Object.entries(ART_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Sel>
              </Field>
            </div>

            {form.art === "prozentnachlass" && (
              <div className="c15-rab-form-reihe">
                <Field label="Nachlass (%)">
                  <Inp type="number" min="0" max="100" step="0.01" aria-label="Prozentnachlass"
                    value={form.prozent} onChange={(e) => setForm({ ...form, prozent: e.target.value })} required />
                </Field>
                <Field label="Anwendungsbereich">
                  <Sel aria-label="Anwendungsbereich" value={form.anwendungsbereich}
                    onChange={(e) => setForm({ ...form, anwendungsbereich: e.target.value })}>
                    {Object.entries(BEREICH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Sel>
                </Field>
              </div>
            )}

            {form.art === "freimonate" && (
              <div className="c15-rab-form-reihe">
                <Field label="Anzahl Monate">
                  <Inp type="number" min="1" max="60" step="1" aria-label="Anzahl Freimonate"
                    value={form.anzahlMonate} onChange={(e) => setForm({ ...form, anzahlMonate: e.target.value })} required />
                </Field>
                <Field label="Startmonat">
                  <Inp type="month" aria-label="Startmonat"
                    value={form.startMonat} onChange={(e) => setForm({ ...form, startMonat: e.target.value })} required />
                </Field>
              </div>
            )}

            {form.art === "aktionspaket" && (
              <div className="c15-rab-form-reihe">
                <Field label="Branchenpaket" hint="Verdrängt niemals einen Enterprise-Inklusivplatz.">
                  <Sel aria-label="Branchenpaket" value={form.paketId}
                    onChange={(e) => setForm({ ...form, paketId: e.target.value })}>
                    {Object.entries(PAKET_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Sel>
                </Field>
              </div>
            )}

            {form.art === "kiGuthaben" && (
              <div className="c15-rab-form-reihe">
                <Field label="Kontingent (Einheiten)">
                  <Inp type="number" min="1" max="1000000" step="1" aria-label="KI-Guthaben Einheiten"
                    value={form.kontingent} onChange={(e) => setForm({ ...form, kontingent: e.target.value })} required />
                </Field>
              </div>
            )}

            {form.art === "erweiterung" && (
              <div className="c15-rab-form-reihe">
                <Field label="Zusatz-Planer">
                  <Inp type="number" min="0" max="1000" step="1" aria-label="Zusatz-Planer"
                    value={form.zusatzPlaner} onChange={(e) => setForm({ ...form, zusatzPlaner: e.target.value })} />
                </Field>
                <Field label="Zusatz-Standorte">
                  <Inp type="number" min="0" max="1000" step="1" aria-label="Zusatz-Standorte"
                    value={form.zusatzStandorte} onChange={(e) => setForm({ ...form, zusatzStandorte: e.target.value })} />
                </Field>
              </div>
            )}

            <div className="c15-rab-form-reihe">
              <Field label="Gültig ab">
                <Inp type="date" aria-label="Gültig ab" value={form.gueltigAb}
                  onChange={(e) => setForm({ ...form, gueltigAb: e.target.value })} />
              </Field>
              <Field label="Gültig bis">
                <Inp type="date" aria-label="Gültig bis" value={form.gueltigBis}
                  required={["aktionspaket", "kiGuthaben", "erweiterung"].includes(form.art)}
                  onChange={(e) => setForm({ ...form, gueltigBis: e.target.value })} />
              </Field>
            </div>

            <Field label="Begründung (Pflicht)">
              <Inp aria-label="Begründung" maxLength={500} placeholder="z. B. Pilotvereinbarung Q1"
                value={form.begruendung} onChange={(e) => setForm({ ...form, begruendung: e.target.value })} required />
            </Field>

            <div className="c15-rab-aktionen">
              <Btn kind="primary" type="submit" disabled={laeuft || !form.mandantId || !form.begruendung.trim()}>
                Kondition anlegen
              </Btn>
            </div>
          </form>
        </Card>

        {/* Monatsvorschau */}
        <Card className="c15-glas" data-c15-reflex="2">
          <CardHead>Vorschau Monatsbetrag</CardHead>
          <div className="c15-rab-form">
            <div className="c15-rab-form-reihe">
              <Field label="Abrechnungsmonat">
                <Inp type="month" aria-label="Vorschau Abrechnungsmonat" value={vorschauMonat}
                  onChange={(e) => setVorschauMonat(e.target.value)} />
              </Field>
              <Field label="Mandant">
                <div className="c15-rab-meta">{aktMandant ? aktMandant.name : "Bitte Mandant wählen"}</div>
              </Field>
            </div>
            <div className="c15-rab-aktionen">
              <Btn size="sm" disabled={laeuft || !(filterMandant || form.mandantId)} onClick={vorschauLaden}>
                Auswirkung berechnen
              </Btn>
            </div>
          </div>
          {vorschau && (
            <div className="c15-rab-vorschau-box">
              <div className="c15-rab-summen">
                <div>
                  <div className="c15-rab-label">Zwischensumme</div>
                  <div className="c15-rab-summe-wert">{eur(vorschau.zwischensummeEuro)}</div>
                </div>
                <div>
                  <div className="c15-rab-label">Rabattabzug</div>
                  <div className="c15-rab-summe-rabatt">−{eur(vorschau.rabattBetragEuro)}</div>
                </div>
                <div>
                  <div className="c15-rab-label">Endbetrag</div>
                  <div className="c15-rab-summe-wert">{eur(vorschau.endsummeEuro)}</div>
                </div>
              </div>
              <div className="c15-rab-liste">
                {(vorschau.posten || []).map((p, idx) => (
                  <div key={`${p.text}-${idx}`} className="c15-rab-zeile">
                    <div className="c15-rab-zeile-info">
                      <span className="c15-rab-titel">{p.text}</span>
                      {p.hinweise && p.hinweise.length > 0 && (
                        <span className="c15-rab-meta">{p.hinweise.join(" · ")}</span>
                      )}
                    </div>
                    <span className="c15-zahl">{eur(p.endbetragEuro)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Ablaufbenachrichtigungen */}
      <Card className="c15-glas" data-c15-reflex="3">
        <CardHead right={<Btn size="sm" disabled={laeuft} onClick={ablaufPruefen}>Jetzt prüfen</Btn>}>
          Ablaufbenachrichtigungen (14 / 7 / 1 Tag &amp; Ablauf)
        </CardHead>
        {meldungen.length === 0 ? (
          <div className="c15-rab-leer">Keine Ablaufbenachrichtigungen vorhanden.</div>
        ) : (
          <div className="c15-rab-liste">
            {meldungen.map((b) => (
              <div key={b.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone={STUFE_TON(b.stufe)}>{STUFE_TEXT(b.stufe)}</Pill>
                    <span className="c15-rab-titel">{b.titel}</span>
                  </div>
                  <span className="c15-rab-meta">{b.text}</span>
                </div>
                <span className="c15-rab-meta c15-zahl">bis {b.gueltigBis}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Aktive Konditionen */}
      <Card className="c15-glas" data-c15-reflex="4">
        <CardHead>Aktive Konditionen ({aktive.length})</CardHead>
        {!daten && !fehler ? (
          <Leer titel="Wird geladen." />
        ) : aktive.length === 0 ? (
          <div className="c15-rab-leer">Keine aktiven Rabatte oder Aktionen hinterlegt.</div>
        ) : (
          <div className="c15-rab-liste">
            {aktive.map((k) => (
              <div key={k.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm" tone="ok">{ART_LABEL[k.art] || k.art}</Pill>
                    <span className="c15-rab-titel">{k.mandantName || k.mandantId}</span>
                  </div>
                  <span className="c15-rab-meta">{konditionKurzbeschreibung(k)}</span>
                  <span className="c15-rab-meta">
                    Gültig {k.gueltigAb}{k.gueltigBis ? ` bis ${k.gueltigBis}` : " (unbefristet)"} · {k.begruendung}
                  </span>
                </div>
                <Btn size="sm" disabled={laeuft} onClick={() => beenden(k.id)}>Beenden</Btn>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Beendete Konditionen */}
      {beendete.length > 0 && (
        <Card className="c15-glas" data-c15-reflex="5">
          <CardHead>Beendete Konditionen ({beendete.length})</CardHead>
          <div className="c15-rab-liste">
            {beendete.map((k) => (
              <div key={k.id} className="c15-rab-zeile">
                <div className="c15-rab-zeile-info">
                  <div className="c15-rab-zeile-kopf">
                    <Pill size="sm">{ART_LABEL[k.art] || k.art}</Pill>
                    <span className="c15-rab-titel">{k.mandantName || k.mandantId}</span>
                  </div>
                  <span className="c15-rab-meta">{konditionKurzbeschreibung(k)}</span>
                  <span className="c15-rab-meta">
                    Beendet{k.beendetAm ? ` am ${k.beendetAm.slice(0, 10)}` : ""}{k.beendetGrund ? ` · ${k.beendetGrund}` : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
