/* ==========================================================================
   CRYSTAL 1.5 — §-28 Angebotskonfigurator, Crystal-PDF & Vertragsübernahme
   (P27-2, 0 Farb-Literale, 0 interne Individual-Staffeln im Frontend!)
   ========================================================================== */
import { useState, useEffect, useCallback } from "react";
import * as SP from "../speicher.js";
import { Card, CardHead, Btn, Field, Inp, Sel, Pill, Leer, Lab } from "../ui/bausteine.jsx";
import { eur, eur0, zahl } from "../lib/format.js";
import { fDatum, heute } from "../lib/datum.js";
import { NUM } from "../ui/thema.js";
import { AKTUELLE_PREISVERSION, PREISVERSIONEN, aktivePreisversionId, preisversion } from "../../server/lib/preise.mjs";
import { kanonischesPaket, paketBuchbar, paketZustand } from "../../server/lib/paketstand.mjs";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";
import "../crystal15/kaufmaennisch.css";

const ANGEBOT_STATUS_META = Object.freeze({
  entwurf: { label: "Entwurf", tone: "neutral" },
  gesendet: { label: "Gesendet", tone: "accent" },
  angenommen: { label: "Angenommen", tone: "ok" },
  abgelehnt: { label: "Abgelehnt", tone: "danger" },
  abgelaufen: { label: "Abgelaufen", tone: "warn" },
  archiviert: { label: "Archiviert", tone: "neutral" },
});

const plusTage = (isoTag, tage) => {
  const [j, m, t] = String(isoTag || heute()).split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t));
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
};

export const leereKonfiguration2027 = (versionId = aktivePreisversionId()) => {
  const v = preisversion(versionId);
  const hatCorporate = Array.isArray(v.tarife) && v.tarife.some((t) => t.id === "corporate");
  return {
    preisversion: versionId,
    tarif: hatCorporate ? "corporate" : "enterprise",
    ansprechpartner: "",
    aktiveMitarbeiter: hatCorporate ? 280 : 120,
    planer: hatCorporate ? 6 : 4,
    betriebsleiter: 1,
    standortPersonen: hatCorporate ? [140, 140] : [60, 60],
    pakete: [],
    inklusivPakete: [],
    addons: [],
    support: "standard",
    einrichtung: "selbst",
    services: [],
    intelligence: "",
    individuelleEinheiten: "",
    creditPakete: 0,
    creditNachbuchungen: [],
    zahlweise: "monat",
    rabattArt: "keiner",
    individuellerRabattProzent: 0,
    freimonate: 0,
    manuellerFestpreis: "",
    vertragsdauerMonate: 12,
    vertragsbeginn: "",
    kuendigungsfrist: "monatlich",
    wachstumsschutzTage: v.wachstumsschutz ? v.wachstumsschutz.tage : null,
    umsatzsteuerProzent: 19,
    positionen: [],
    kostendaten: { betriebskosten: "", kiKosten: "", betreuungsaufwand: "" },
  };
};

function paketLabel(id) {
  return String(id || "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Vollständiger §-28 Angebotskonfigurator mit Crystal-PDF & 2FA-Vertragsübernahme.
 * Wird im Bereich „11. Angebotskonfigurator“ von KaufmaennischKonsole eingebunden.
 */
export function KaufmaennischAngebote({
  heuteTag,
  uebersicht,
  preisliste,
  angebote,
  vorlage,
  onVorlageVerbraucht,
  onAktualisiert,
  onWiedervorlageStarten,
  onHtmlVorschau,
  setFehler,
  setMeldung,
}) {
  const [editId, setEditId] = useState(null);
  const [mandantId, setMandantId] = useState("");
  const [mandantName, setMandantName] = useState("");
  const [mandantRaum, setMandantRaum] = useState("");
  const [titel, setTitel] = useState("Individuelles Angebot CENTRIC");
  const [gueltigBis, setGueltigBis] = useState(plusTage(heuteTag, 30));
  const [notiz, setNotiz] = useState("");
  const [interneNotiz, setInterneNotiz] = useState("");
  const aktivVersionId = aktivePreisversionId();
  const [konfig, setKonfig] = useState(() => leereKonfiguration2027(aktivVersionId));
  const [berechnung, setBerechnung] = useState(null);
  const [rechnet, setRechnet] = useState(false);
  const [speichert, setSpeichert] = useState(false);
  const [uebernahmeId, setUebernahmeId] = useState(null);
  const [uebernahmeCode, setUebernahmeCode] = useState("");
  const [neuPosId, setNeuPosId] = useState("");

  const pv = preisversion(konfig.preisversion || aktivVersionId);
  const alleMandanten = (uebersicht && uebersicht.alleMandanten) || [];
  const angebotItems = (angebote && angebote.items) || [];
  const uebergaenge = (angebote && angebote.uebergaenge) || {};
  const aktivePreisliste = ((preisliste && preisliste.items) || []).filter((x) => x.aktiv !== false);

  useEffect(() => {
    if (!vorlage) return;
    if (vorlage.art === "mandant" && vorlage.mandant) {
      const m = vorlage.mandant;
      setEditId(null);
      setMandantId(m.id);
      setMandantName(m.name);
      setMandantRaum(m.raum || "");
      setTitel(`Angebot ${m.name}`);
      setKonfig((k) => ({
        ...k,
        tarif: pv.tarife.some((t) => t.id === m.tarif) ? m.tarif : k.tarif,
        aktiveMitarbeiter: m.aktiveMa ?? k.aktiveMitarbeiter,
        planer: Math.max(1, m.planer || 1),
        standortPersonen: Array.isArray(m.standortPersonen) && m.standortPersonen.length ? m.standortPersonen : [Math.max(1, m.aktiveMa || 25)],
      }));
    } else if (vorlage.art === "preisliste" && vorlage.item) {
      const it = vorlage.item;
      setKonfig((k) => ({
        ...k,
        positionen: [
          ...k.positionen,
          { preislisteId: it.id, bezeichnung: it.name, einheit: it.einheit, menge: 1, einzelpreis: it.preis, rabattfaehig: true, einmalig: false },
        ],
      }));
    }
    if (onVorlageVerbraucht) onVorlageVerbraucht();
  }, [vorlage, onVorlageVerbraucht, pv.tarife]);

  const payloadBauen = useCallback((k) => {
    const kostenHatWert = k.kostendaten && (Number(k.kostendaten.betriebskosten) > 0 || Number(k.kostendaten.kiKosten) > 0 || Number(k.kostendaten.betreuungsaufwand) > 0);
    return {
      ...k,
      ...(k.individuelleEinheiten !== "" ? { individuelleEinheiten: Number(k.individuelleEinheiten) } : { individuelleEinheiten: undefined }),
      ...(k.manuellerFestpreis !== "" ? { manuellerFestpreis: Number(k.manuellerFestpreis) } : { manuellerFestpreis: undefined }),
      ...(kostenHatWert ? {
        kostendaten: {
          betriebskosten: Number(k.kostendaten.betriebskosten) || 0,
          kiKosten: Number(k.kostendaten.kiKosten) || 0,
          betreuungsaufwand: Number(k.kostendaten.betreuungsaufwand) || 0,
        },
      } : { kostendaten: undefined }),
    };
  }, []);

  const neuBerechnen = useCallback(async (aktuelleKonfig) => {
    setRechnet(true);
    try {
      const erg = await SP.grosskundenRechner(payloadBauen(aktuelleKonfig));
      setBerechnung(erg.berechnung);
    } catch (e) {
      if (setFehler) setFehler(e.message);
    } finally {
      setRechnet(false);
    }
  }, [payloadBauen, setFehler]);

  useEffect(() => {
    const t = setTimeout(() => { neuBerechnen(konfig); }, 250);
    return () => clearTimeout(t);
  }, [konfig, neuBerechnen]);

  const paketZuAnzeigeId = (pid, v = pv) => {
    const gruppe = kanonischesPaket(pid);
    if (v.paketAliase && Object.hasOwn(v.paketAliase, gruppe) && v.pakete && Object.hasOwn(v.pakete, v.paketAliase[gruppe])) {
      return v.paketAliase[gruppe];
    }
    return pid;
  };

  const paketToggle = (pid) => {
    setKonfig((k) => {
      const gruppe = kanonischesPaket(pid);
      const da = k.pakete.some((x) => kanonischesPaket(x) === gruppe);
      const neu = da
        ? k.pakete.filter((x) => kanonischesPaket(x) !== gruppe)
        : [...k.pakete, pid];
      return {
        ...k,
        pakete: neu,
        inklusivPakete: (k.inklusivPakete || []).filter((x) => neu.some((n) => kanonischesPaket(n) === kanonischesPaket(x))),
      };
    });
  };

  const addonToggle = (aid) => {
    setKonfig((k) => ({
      ...k,
      addons: (k.addons || []).includes(aid) ? k.addons.filter((x) => x !== aid) : [...(k.addons || []), aid],
    }));
  };

  const serviceMengeSetzen = (sid, menge) => {
    setKonfig((k) => {
      const rest = (k.services || []).filter((x) => x.id !== sid);
      const m = Math.max(0, Math.round(Number(menge) || 0));
      return { ...k, services: m > 0 ? [...rest, { id: sid, menge: m }] : rest };
    });
  };

  const speichereAngebot = async () => {
    setFehler(null);
    setMeldung(null);
    if (!mandantId.trim() || !mandantName.trim() || !titel.trim()) {
      setFehler("Bitte Mandant-ID, Mandantenname und Angebotstitel ausfüllen.");
      return;
    }
    setSpeichert(true);
    try {
      const body = {
        ...(editId ? { id: editId } : {}),
        mandantId: mandantId.trim(),
        mandantName: mandantName.trim(),
        mandantRaum: mandantRaum || undefined,
        titel: titel.trim(),
        gueltigBis,
        notiz: notiz.trim(),
        interneNotiz: interneNotiz.trim(),
        konfiguration: payloadBauen(konfig),
      };
      if (editId) {
        await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenAngebotAktualisieren({ ...body, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Aktualisieren des Angebots" },
        );
        setMeldung("Angebotsentwurf aktualisiert.");
      } else {
        const res = await mitFrischemBetreiberFaktor(
          (zweifaktor) => SP.grosskundenAngebotAnlegen({ ...body, ...(zweifaktor ? { zweifaktor } : {}) }),
          { aktion: "Das Anlegen des Angebots" },
        );
        setMeldung(`Angebot ${res.angebot.nummer} als Entwurf gespeichert (kein Versand ausgelöst).`);
      }
      setEditId(null);
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    } finally {
      setSpeichert(false);
    }
  };

  const statusSetzen = async (a, ziel) => {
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

  const duplizieren = async (a) => {
    setFehler(null);
    setMeldung(null);
    try {
      const res = await mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.grosskundenAngebotDuplizieren(a.id, zweifaktor),
        { aktion: "Das Duplizieren des Angebots" },
      );
      setMeldung(`Angebot dupliziert als ${res.angebot.nummer}.`);
      await onAktualisiert();
    } catch (e) {
      setFehler(e.message);
    }
  };

  const pdfLaden = async (a) => {
    setFehler(null);
    try {
      const blob = await SP.grosskundenAngebotPdfBlob(a.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `Angebot-${String(a.nummer || "entwurf").replace(/[^A-Za-z0-9_-]+/g, "-")}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMeldung(`Crystal-PDF für ${a.nummer} erstellt (ohne interne Notizen).`);
    } catch (e) {
      setFehler(e.message);
    }
  };

  const htmlOeffnen = async (a) => {
    setFehler(null);
    try {
      const html = await SP.grosskundenAngebotDruckHtml(a.id);
      if (onHtmlVorschau) onHtmlVorschau({ titel: a.nummer, html });
    } catch (e) {
      setFehler(e.message);
    }
  };

  const uebernehmen = async (a) => {
    setFehler(null);
    setMeldung(null);
    try {
      const res = await SP.grosskundenAngebotUebernehmen(a.id, uebernahmeCode.trim());
      setUebernahmeId(null);
      setUebernahmeCode("");
      setMeldung(
        res.idempotent
          ? `Angebot ${a.nummer} war bereits übernommen (gültig ab ${fDatum(res.ab)}).`
          : `Angebot ${a.nummer} ab ${fDatum(res.ab)} in Vertragskonditionen übernommen (keine Rückwirkung, keine Zahlungsauslösung).`,
      );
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
    setInterneNotiz(a.interneNotiz || "");
    setKonfig({
      ...leereKonfiguration2027(a.konfiguration?.preisversion || aktivVersionId),
      ...a.konfiguration,
      kostendaten: a.konfiguration?.kostendaten || { betriebskosten: "", kiKosten: "", betreuungsaufwand: "" },
    });
  };

  const addonListe = pv.addons ? Object.values(pv.addons) : [];
  const supportListe = Array.isArray(pv.support) ? pv.support : [];
  const serviceListe = Array.isArray(pv.services) ? pv.services : [];
  const nachbuchListe = Array.isArray(pv.creditNachbuchungen) ? pv.creditNachbuchungen : [];
  const tarifObj = pv.tarife.find((t) => t.id === konfig.tarif);
  const inklMax = tarifObj && typeof tarifObj.paketeInklusive === "number" ? tarifObj.paketeInklusive : 0;
  const angezeigtePakete = Object.keys(pv.pakete).filter((pid) => !(pv.paketAliase && Object.hasOwn(pv.paketAliase, pid)));
  const hatGeplantePakete = angezeigtePakete.some((pid) => paketZustand(pid) < 5);

  return (
    <div className="c15-km-stack" data-testid="kaufmaennisch-angebote">
      <Card>
        <CardHead
          right={
            editId && (
              <Btn size="sm" kind="quiet" onClick={() => { setEditId(null); setKonfig(leereKonfiguration2027(aktivVersionId)); }}>
                Neues Angebot
              </Btn>
            )
          }
        >
          {editId ? "Angebotsentwurf bearbeiten (§ 28)" : "Angebotskonfigurator (§ 28)"}
        </CardHead>
        <div className="c15-km-pad">
          <div className="c15-km-grid">
            <Field label="Preisversion">
              <Sel
                value={konfig.preisversion}
                onChange={(e) => {
                  const vid = e.target.value;
                  const nv = preisversion(vid);
                  setKonfig((k) => ({
                    ...k,
                    preisversion: vid,
                    tarif: nv.tarife.some((t) => t.id === k.tarif) ? k.tarif : nv.tarife[0].id,
                    pakete: [],
                    inklusivPakete: [],
                    addons: [],
                    support: nv.support ? "standard" : null,
                    einrichtung: nv.einrichtung ? "selbst" : null,
                    services: [],
                    intelligence: "",
                    creditPakete: 0,
                    creditNachbuchungen: [],
                    wachstumsschutzTage: nv.wachstumsschutz ? nv.wachstumsschutz.tage : null,
                  }));
                }}
              >
                {[...new Set([aktivVersionId, AKTUELLE_PREISVERSION, ...Object.keys(PREISVERSIONEN).sort().reverse()])].map((vid) => (
                  <option key={vid} value={vid}>
                    {vid}{vid === aktivVersionId ? " (aktuell aktiv)" : " (historisch)"}
                  </option>
                ))}
              </Sel>
            </Field>
            {alleMandanten.length > 0 && (
              <Field label="Bestehenden Mandant wählen">
                <Sel
                  value={alleMandanten.find((m) => m.id === mandantId && (!mandantRaum || m.raum === mandantRaum))?.key || ""}
                  onChange={(e) => {
                    const m = alleMandanten.find((x) => x.key === e.target.value);
                    if (!m) return;
                    setMandantId(m.id);
                    setMandantName(m.name);
                    setMandantRaum(m.raum || "");
                    setTitel(`Angebot ${m.name}`);
                    const stListe = Array.isArray(m.standortPersonen) && m.standortPersonen.length
                      ? m.standortPersonen
                      : Array.from(
                          { length: Math.max(1, Number(m.standorte) || 1) },
                          (_, i) => (i === 0 ? Math.max(1, Number(m.aktiveMa) || 25) : 0),
                        );
                    setKonfig((k) => ({
                      ...k,
                      tarif: pv.tarife.some((t) => t.id === m.tarif) ? m.tarif : k.tarif,
                      aktiveMitarbeiter: typeof m.aktiveMa === "number" ? m.aktiveMa : k.aktiveMitarbeiter,
                      planer: Math.max(1, Number(m.planer) || 1),
                      standortPersonen: stListe,
                      pakete: Array.isArray(m.pakete)
                        ? [...new Set(m.pakete.map((pid) => paketZuAnzeigeId(pid, pv)).filter((pid) => Object.hasOwn(pv.pakete, pid)))]
                        : k.pakete,
                    }));
                  }}
                >
                  <option value="">— manuell —</option>
                  {alleMandanten.map((m) => (
                    <option key={m.key} value={m.key}>{m.name} ({zahl(m.aktiveMa)} MA · {zahl(m.standorte)} St.)</option>
                  ))}
                </Sel>
              </Field>
            )}
            <Field label="Mandant-ID *">
              <Inp value={mandantId} maxLength={120} placeholder="z. B. m-beispiel" onChange={(e) => setMandantId(e.target.value)} />
            </Field>
            <Field label="Unternehmen / Mandant *">
              <Inp value={mandantName} maxLength={160} placeholder="Kundenname" onChange={(e) => setMandantName(e.target.value)} />
            </Field>
            <Field label="Ansprechpartner">
              <Inp value={konfig.ansprechpartner} maxLength={160} placeholder="Optional" onChange={(e) => setKonfig((k) => ({ ...k, ansprechpartner: e.target.value }))} />
            </Field>
            <Field label="Angebotstitel *">
              <Inp value={titel} maxLength={180} onChange={(e) => setTitel(e.target.value)} />
            </Field>
          </div>

          <div className="c15-km-grid">
            <Field label="Grundtarif">
              <Sel value={konfig.tarif} onChange={(e) => setKonfig((k) => ({ ...k, tarif: e.target.value }))}>
                {pv.tarife.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.abPreis ? `ab ${eur(t.grund)}` : eur(t.grund)} / Mon.)
                  </option>
                ))}
              </Sel>
            </Field>
            <Field label="Aktive Mitarbeitende">
              <Inp type="number" min={0} value={konfig.aktiveMitarbeiter} onChange={(e) => setKonfig((k) => ({ ...k, aktiveMitarbeiter: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
            </Field>
            <Field label="Planer-Zugänge">
              <Inp type="number" min={0} value={konfig.planer} onChange={(e) => setKonfig((k) => ({ ...k, planer: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
            </Field>
            <Field label="Betriebsleiter (1. inkl.)">
              <Inp type="number" min={0} value={konfig.betriebsleiter} onChange={(e) => setKonfig((k) => ({ ...k, betriebsleiter: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
            </Field>
            <Field label="Gültig bis *">
              <Inp type="date" value={gueltigBis} onChange={(e) => setGueltigBis(e.target.value)} />
            </Field>
            <Field label="Vertragsbeginn">
              <Inp type="date" value={konfig.vertragsbeginn} onChange={(e) => setKonfig((k) => ({ ...k, vertragsbeginn: e.target.value }))} />
            </Field>
          </div>

          <div className="c15-km-grid">
            <Field label="Vertragslaufzeit (Monate)">
              <Inp type="number" min={1} max={60} value={konfig.vertragsdauerMonate} onChange={(e) => setKonfig((k) => ({ ...k, vertragsdauerMonate: Math.min(60, Math.max(1, Math.round(Number(e.target.value) || 12))) }))} />
            </Field>
            <Field label="Kündigungsfrist">
              <Inp value={konfig.kuendigungsfrist} maxLength={120} onChange={(e) => setKonfig((k) => ({ ...k, kuendigungsfrist: e.target.value }))} />
            </Field>
            <Field label="Zahlungsintervall">
              <Sel value={konfig.zahlweise} onChange={(e) => setKonfig((k) => ({ ...k, zahlweise: e.target.value }))}>
                <option value="monat">Monatlich</option>
                <option value="jahr">Jährlich ({pv.rabatte.jahresvorauszahlungProzent} %)</option>
              </Sel>
            </Field>
            <Field label="Rabattart (nicht kumulierbar)">
              <Sel value={konfig.rabattArt} onChange={(e) => setKonfig((k) => ({ ...k, rabattArt: e.target.value }))}>
                <option value="keiner">Kein Rabatt</option>
                <option value="jahr">Jahresrabatt ({pv.rabatte.jahresvorauszahlungProzent} %)</option>
                <option value="pilot">Pilotrabatt ({pv.rabatte.pilot?.prozent || 20} % / 12 Mon.)</option>
                <option value="individuell">Individueller Rabatt</option>
              </Sel>
            </Field>
            <Field label="Individueller Rabatt (%)">
              <Inp type="number" min={0} max={100} step="0.5" value={konfig.individuellerRabattProzent} onChange={(e) => setKonfig((k) => ({ ...k, individuellerRabattProzent: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))} />
            </Field>
            <Field label="Freimonate">
              <Inp type="number" min={0} max={24} value={konfig.freimonate} onChange={(e) => setKonfig((k) => ({ ...k, freimonate: Math.min(24, Math.max(0, Math.round(Number(e.target.value) || 0))) }))} />
            </Field>
            <Field label="Manueller Festpreis (€ netto/Mon.)">
              <Inp type="number" min={0} step="0.01" placeholder="optional" value={konfig.manuellerFestpreis} onChange={(e) => setKonfig((k) => ({ ...k, manuellerFestpreis: e.target.value }))} />
            </Field>
            <Field label="Wachstumsschutz (Tage)">
              <Inp type="number" min={0} max={365} value={konfig.wachstumsschutzTage} onChange={(e) => setKonfig((k) => ({ ...k, wachstumsschutzTage: Math.min(365, Math.max(0, Math.round(Number(e.target.value) || 0))) }))} />
            </Field>
            <Field label="Umsatzsteuer (%)">
              <Inp type="number" min={0} max={30} step="0.1" value={konfig.umsatzsteuerProzent} onChange={(e) => setKonfig((k) => ({ ...k, umsatzsteuerProzent: Math.min(30, Math.max(0, Number(e.target.value) || 0)) }))} />
            </Field>
          </div>

          <div className="c15-km-box">
            <Lab>Standorte ({konfig.standortPersonen.length}) — Personen je Standort</Lab>
            <div className="c15-km-zeile-rechts">
              {konfig.standortPersonen.map((n, idx) => (
                <div key={idx} className="c15-km-standort-row">
                  <span className="c15-km-meta">#{idx + 1}</span>
                  <Inp
                    type="number"
                    min={0}
                    aria-label={`Standort ${idx + 1} Personen`}
                    value={n}
                    className="c15-km-standort-inp"
                    onChange={(e) => setKonfig((k) => ({
                      ...k,
                      standortPersonen: k.standortPersonen.map((x, i) => (i === idx ? Math.max(0, Math.round(Number(e.target.value) || 0)) : x)),
                    }))}
                  />
                  <Btn size="sm" kind="quiet" aria-label={`Standort ${idx + 1} entfernen`} onClick={() => setKonfig((k) => ({ ...k, standortPersonen: k.standortPersonen.filter((_, i) => i !== idx) }))}>×</Btn>
                </div>
              ))}
              <Btn size="sm" onClick={() => setKonfig((k) => ({ ...k, standortPersonen: [...k.standortPersonen, 25] }))}>+ Standort</Btn>
            </div>
          </div>

          <div className="c15-km-box">
            <Lab>Branchenpakete (Specialized-Anrechnung: {typeof pv.inklusivAnrechnung === "number" ? eur(pv.inklusivAnrechnung) : "voll"} · {inklMax} inkl.)</Lab>
            <div className="c15-km-checks">
              {angezeigtePakete.map((pid) => {
                const zustand = paketZustand(pid);
                const istGeplant = zustand < 5;
                return (
                  <label key={pid} className="c15-km-check">
                    <input type="checkbox" checked={konfig.pakete.some((x) => kanonischesPaket(x) === kanonischesPaket(pid))} onChange={() => paketToggle(pid)} />
                    <span>{paketLabel(pid)} ({eur(pv.pakete[pid])})</span>
                    {istGeplant && <Pill size="sm" tone="warn">{zustand === 3 ? "Z3 · technisch verfügbar" : `Z${zustand} · in Vorbereitung`}</Pill>}
                  </label>
                );
              })}
            </div>
            {hatGeplantePakete && (
              <div className="c15-km-meta">
                Mit Z1 · in Vorbereitung oder Z3 · technisch verfügbar gekennzeichnete Pakete sind im Angebot ein unverbindlicher Ausblick und werden bei der Vertragsübernahme nicht als aktive Pakete übernommen.
              </div>
            )}
          </div>

          <div className="c15-km-grid-wide">
            <div className="c15-km-box">
              <Lab>Intelligence-Tarif &amp; Nachbuchungen (freiwillig, nicht rabattfähig)</Lab>
              <Sel value={konfig.intelligence} onChange={(e) => setKonfig((k) => ({ ...k, intelligence: e.target.value, creditPakete: e.target.value ? k.creditPakete : 0, creditNachbuchungen: e.target.value ? k.creditNachbuchungen : [] }))}>
                <option value="">Ohne Intelligence</option>
                {(Array.isArray(pv.intelligence) ? pv.intelligence : []).map((i) => {
                  const menge = typeof i.einheiten === "number"
                    ? ` · ${zahl(i.einheiten)} Einh.`
                    : (typeof i.credits === "number" ? ` · ${zahl(i.credits)} Credits` : "");
                  return (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.abPreis ? `ab ${eur(i.preis)}` : eur(i.preis)}{menge})
                    </option>
                  );
                })}
              </Sel>
              {konfig.intelligence && nachbuchListe.length === 0 && pv.creditZusatzpaket && (
                <Field label={`Credit-Zusatzpaket: ${zahl(pv.creditZusatzpaket.credits ?? pv.creditZusatzpaket.einheiten)} Credits (${eur(pv.creditZusatzpaket.preis)})`}>
                  <Inp
                    type="number"
                    min={0}
                    max={100}
                    value={konfig.creditPakete || 0}
                    onChange={(e) => setKonfig((k) => ({ ...k, creditPakete: Math.max(0, Math.round(Number(e.target.value) || 0)) }))}
                  />
                </Field>
              )}
              {konfig.intelligence && nachbuchListe.length > 0 && (
                <div className="c15-km-grid">
                  {nachbuchListe.map((nb) => {
                    const aktuellMenge = (konfig.creditNachbuchungen || []).find((x) => x.id === nb.id)?.menge || 0;
                    return (
                      <Field key={nb.id} label={`${zahl(nb.einheiten ?? nb.credits)} Einh. (${eur(nb.preis)})`}>
                        <Inp
                          type="number"
                          min={0}
                          max={100}
                          value={aktuellMenge}
                          onChange={(e) => {
                            const m = Math.max(0, Math.round(Number(e.target.value) || 0));
                            setKonfig((k) => ({
                              ...k,
                              creditNachbuchungen: [
                                ...(k.creditNachbuchungen || []).filter((x) => x.id !== nb.id),
                                ...(m > 0 ? [{ id: nb.id, menge: m }] : []),
                              ],
                            }));
                          }}
                        />
                      </Field>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="c15-km-box">
              <Lab>Zusatzleistungen (§ 17) &amp; Support (§ 19)</Lab>
              <div className="c15-km-checks">
                {addonListe.map((a) => (
                  <label key={a.id} className="c15-km-check">
                    <input type="checkbox" disabled={a.nachAngebot === true} checked={(konfig.addons || []).includes(a.id)} onChange={() => addonToggle(a.id)} />
                    <span>{a.name} ({a.nachAngebot ? "nach Angebot" : `${a.abPreis ? "ab " : ""}${eur(a.preis)}`})</span>
                  </label>
                ))}
              </div>
              {supportListe.length > 0 && (
                <Field label="Supportpaket">
                  <Sel value={konfig.support || "standard"} onChange={(e) => setKonfig((k) => ({ ...k, support: e.target.value }))}>
                    {supportListe.map((sv) => (
                      <option key={sv.id} value={sv.id}>
                        {sv.name} ({eur(sv.preis)} · {sv.reaktionsziel}){sv.aktiv === false ? " — Gate geschlossen" : ""}
                      </option>
                    ))}
                  </Sel>
                </Field>
              )}
            </div>
          </div>

          {pv.einrichtung && (
            <div className="c15-km-box">
              <Lab>Einrichtung &amp; Onboarding (§ 20, einmalig)</Lab>
              <Sel value={konfig.einrichtung || "selbst"} onChange={(e) => setKonfig((k) => ({ ...k, einrichtung: e.target.value }))}>
                {Object.entries(pv.einrichtung).filter(([, val]) => typeof val === "number").map(([ek, val]) => (
                  <option key={ek} value={ek}>{paketLabel(ek)} ({eur(val)})</option>
                ))}
              </Sel>
            </div>
          )}
          {serviceListe.length > 0 && (
            <div className="c15-km-box">
              <Lab>Migration &amp; Dienstleistungen (§ 21, einmalig)</Lab>
              <div className="c15-km-grid">
                {serviceListe.filter((sv) => typeof sv.preis === "number").map((sv) => (
                  <Field key={sv.id} label={`${sv.name} (${eur(sv.preis)}/${sv.einheit || "pauschal"})`}>
                    <Inp
                      type="number"
                      min={0}
                      max={100}
                      value={(konfig.services || []).find((x) => x.id === sv.id)?.menge || 0}
                      onChange={(e) => serviceMengeSetzen(sv.id, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
            </div>
          )}

          <div className="c15-km-box">
            <div className="c15-km-zeile">
              <Lab>Individuelle Angebotspositionen</Lab>
              <div className="c15-km-zeile-rechts">
                {aktivePreisliste.length > 0 && (
                  <>
                    <Sel value={neuPosId} aria-label="Position aus Preisliste" onChange={(e) => setNeuPosId(e.target.value)}>
                      <option value="">Aus Preisliste …</option>
                      {aktivePreisliste.map((it) => (
                        <option key={it.id} value={it.id}>{it.name} ({eur(it.preis)})</option>
                      ))}
                    </Sel>
                    <Btn
                      size="sm"
                      disabled={!neuPosId}
                      onClick={() => {
                        const it = aktivePreisliste.find((x) => x.id === neuPosId);
                        if (!it) return;
                        setKonfig((k) => ({
                          ...k,
                          positionen: [...k.positionen, { preislisteId: it.id, bezeichnung: it.name, einheit: it.einheit, menge: 1, einzelpreis: it.preis, rabattfaehig: true, einmalig: false }],
                        }));
                        setNeuPosId("");
                      }}
                    >Übernehmen</Btn>
                  </>
                )}
                <Btn size="sm" onClick={() => setKonfig((k) => ({ ...k, positionen: [...k.positionen, { preislisteId: null, bezeichnung: "Projektleistung", einheit: "pauschal", menge: 1, einzelpreis: 0, rabattfaehig: false, einmalig: true }] }))}>+ Freie Position</Btn>
              </div>
            </div>
            {konfig.positionen.map((pos, idx) => (
              <div key={idx} className="c15-km-grid">
                <Field label="Bezeichnung">
                  <Inp value={pos.bezeichnung} onChange={(e) => setKonfig((k) => ({ ...k, positionen: k.positionen.map((x, i) => (i === idx ? { ...x, bezeichnung: e.target.value } : x)) }))} />
                </Field>
                <Field label="Menge">
                  <Inp type="number" min={0.01} step="0.5" value={pos.menge} onChange={(e) => setKonfig((k) => ({ ...k, positionen: k.positionen.map((x, i) => (i === idx ? { ...x, menge: Math.max(0.01, Number(e.target.value) || 1) } : x)) }))} />
                </Field>
                <Field label="Einzelpreis (€)">
                  <Inp type="number" min={0} step="0.01" value={pos.einzelpreis} onChange={(e) => setKonfig((k) => ({ ...k, positionen: k.positionen.map((x, i) => (i === idx ? { ...x, einzelpreis: Math.max(0, Number(e.target.value) || 0) } : x)) }))} />
                </Field>
                <div className="c15-km-zeile-rechts">
                  <label className="c15-km-check">
                    <input type="checkbox" checked={pos.einmalig === true} onChange={(e) => setKonfig((k) => ({ ...k, positionen: k.positionen.map((x, i) => (i === idx ? { ...x, einmalig: e.target.checked } : x)) }))} />
                    <span>einmalig</span>
                  </label>
                  <Btn size="sm" kind="quiet" onClick={() => setKonfig((k) => ({ ...k, positionen: k.positionen.filter((_, i) => i !== idx) }))}>Entfernen</Btn>
                </div>
              </div>
            ))}
          </div>

          <div className="c15-km-grid-wide">
            <Field label="Kundenhinweise (erscheinen in Vorschau & PDF)">
              <Inp value={notiz} maxLength={2000} placeholder="Vertragslaufzeit, Einführung, Bedingungen …" onChange={(e) => setNotiz(e.target.value)} />
            </Field>
            <Field label="Interne vertrauliche Notiz (NICHT im PDF/HTML)">
              <Inp value={interneNotiz} maxLength={2000} placeholder="Nur intern sichtbar" onChange={(e) => setInterneNotiz(e.target.value)} />
            </Field>
          </div>

          <div className="c15-km-box">
            <Lab>Optionale echte Kostendaten für Deckungsbeitrag (leer = kein Schätzwert)</Lab>
            <div className="c15-km-grid">
              <Field label="Betriebskosten (€/Mon.)">
                <Inp type="number" min={0} step="0.01" placeholder="optional" value={konfig.kostendaten.betriebskosten} onChange={(e) => setKonfig((k) => ({ ...k, kostendaten: { ...k.kostendaten, betriebskosten: e.target.value } }))} />
              </Field>
              <Field label="KI-Kosten (€/Mon.)">
                <Inp type="number" min={0} step="0.01" placeholder="optional" value={konfig.kostendaten.kiKosten} onChange={(e) => setKonfig((k) => ({ ...k, kostendaten: { ...k.kostendaten, kiKosten: e.target.value } }))} />
              </Field>
              <Field label="Betreuungsaufwand (€/Mon.)">
                <Inp type="number" min={0} step="0.01" placeholder="optional" value={konfig.kostendaten.betreuungsaufwand} onChange={(e) => setKonfig((k) => ({ ...k, kostendaten: { ...k.kostendaten, betreuungsaufwand: e.target.value } }))} />
              </Field>
            </div>
          </div>

          {berechnung && (
            <div className="c15-km-box c15-km-box--accent">
              <div className="c15-km-zeile">
                <Lab>Kalkulation {rechnet ? "(rechnet …)" : `· Empfehlung: ${berechnung.empfohlenerTarif || berechnung.tarif}`}</Lab>
                <div className="c15-km-zeile-rechts">
                  {berechnung.individuellesAngebotEmpfohlen && <Pill size="sm" tone="warn">Individual empfohlen</Pill>}
                  <Pill size="sm" tone="neutral">Buchung geschlossen</Pill>
                </div>
              </div>
              {berechnung.prioritySupportVorbehalt && (
                <div className="c15-km-box c15-km-box--warn">{berechnung.prioritySupportVorbehalt}</div>
              )}
              {berechnung.geplantePaketeHinweis && (
                <div className="c15-km-box c15-km-box--warn">{berechnung.geplantePaketeHinweis}</div>
              )}
              <div className="c15-km-grid">
                <div><div className="c15-km-meta">Listenpreis netto</div><div className="c15-km-preis">{eur(berechnung.listenpreisNetto ?? berechnung.zwischensumme)}</div></div>
                <div><div className="c15-km-meta">Angebotspreis netto</div><div className="c15-km-preis">{eur(berechnung.gesamtNetto)}</div></div>
                <div><div className="c15-km-meta">MRR / ARR netto</div><div style={NUM}><strong>{eur(berechnung.mrr ?? berechnung.gesamtNetto)}</strong> / {eur0(berechnung.arr ?? berechnung.jahreswertNetto)}</div></div>
                <div><div className="c15-km-meta">Einmalig netto</div><div style={NUM}><strong>{eur(berechnung.einmaligNetto ?? 0)}</strong></div></div>
                <div><div className="c15-km-meta">1. Vertragsjahr / TCV netto</div><div style={NUM}><strong>{eur0(berechnung.erstesJahrUmsatzNetto ?? berechnung.jahreswertNetto)}</strong> / {eur0(berechnung.gesamtvertragswertNetto ?? berechnung.jahreswertNetto)}</div></div>
                <div><div className="c15-km-meta">Gesamtrabatt / Brutto</div><div style={NUM}>−{eur(berechnung.gesamtrabattEuro ?? 0)} ({berechnung.gesamtrabattProzent ?? 0} %) · {eur(berechnung.gesamtBrutto)} brutto</div></div>
                {berechnung.deckungsbeitrag && (
                  <div><div className="c15-km-meta">Deckungsbeitrag (echte Kosten)</div><div style={NUM}><strong>{eur(berechnung.deckungsbeitrag.deckungsbeitrag)}</strong></div></div>
                )}
              </div>
              <div className="c15-km-zeile-rechts">
                <Btn disabled={rechnet} onClick={() => neuBerechnen(konfig)}>Neu berechnen</Btn>
                <Btn kind="primary" disabled={speichert} onClick={speichereAngebot}>
                  {speichert ? "Speichert …" : editId ? "Entwurf aktualisieren" : "Als Entwurf speichern"}
                </Btn>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <CardHead right={<Pill size="sm" tone="neutral">{zahl(angebotItems.length)} Angebote</Pill>}>
          Gespeicherte Angebote (kein automatischer Versand)
        </CardHead>
        {angebotItems.length === 0 ? (
          <Leer titel="Noch keine Angebote" text="Konfigurieren Sie oben ein Angebot und speichern Sie es mit Angebotsnummer." />
        ) : (
          angebotItems.map((a) => {
            const meta = ANGEBOT_STATUS_META[a.status] || ANGEBOT_STATUS_META.entwurf;
            const ziele = uebergaenge[a.status] || [];
            const kannUebernehmen = a.status === "angenommen" && !a.uebernommenAm;
            const geplanteImAngebot = [
              ...new Set([
                ...(Array.isArray(a.berechnung?.geplantePakete) ? a.berechnung.geplantePakete : []),
                ...(Array.isArray(a.konfiguration?.pakete) ? a.konfiguration.pakete : []),
                ...(Array.isArray(a.konfiguration?.inklusivPakete) ? a.konfiguration.inklusivPakete : []),
                ...(typeof a.konfiguration?.inklusivPaket === "string" && a.konfiguration.inklusivPaket.trim() ? [a.konfiguration.inklusivPaket.trim()] : []),
              ].filter((pid) => typeof pid === "string" && !paketBuchbar(pid))),
            ];
            const angebotHatGeplantePakete = geplanteImAngebot.length > 0;
            const geplanteZustaende = [...new Set(geplanteImAngebot.map((pid) => paketZustand(pid)))];
            const geplanteBadgeText = geplanteZustaende.length === 1 && geplanteZustaende[0] === 3
              ? "Z3 · technisch verfügbar"
              : geplanteZustaende.length === 1 && geplanteZustaende[0] === 1
                ? "Z1 · in Vorbereitung"
                : "Z1/Z3 · nicht buchbar";
            const geplanteSperrLabel = geplanteZustaende.length === 1 && geplanteZustaende[0] === 3
              ? "Übernahme gesperrt (Z3)"
              : geplanteZustaende.length === 1 && geplanteZustaende[0] === 1
                ? "Übernahme gesperrt (Z1)"
                : "Übernahme gesperrt (Z1/Z3)";
            return (
              <div key={a.id} className="c15-km-list-item">
                <div className="c15-km-zeile">
                  <div className="c15-km-zeile-links">
                    <div className="c15-km-zeile-rechts">
                      <strong style={NUM}>{a.nummer}</strong>
                      <Pill size="sm" tone={meta.tone}>{meta.label}</Pill>
                      <Pill size="sm" tone="neutral">v{a.version || 1}</Pill>
                      {angebotHatGeplantePakete && <Pill size="sm" tone="warn">{geplanteBadgeText}</Pill>}
                      {a.uebernommenAm && <Pill size="sm" tone="ok">Übernommen ab {fDatum(a.uebernommenAb)}</Pill>}
                    </div>
                    <div style={{ fontWeight: 600 }}>{a.titel}</div>
                    <div className="c15-km-meta">
                      {a.mandantName} · Gültig bis {fDatum(a.gueltigBis)} · Version {a.konfiguration?.preisversion || a.berechnung?.preisversion}
                    </div>
                  </div>
                  <div className="c15-km-num">
                    <div className="c15-km-preis">{eur(a.berechnung?.gesamtNetto || 0)}</div>
                    <div className="c15-km-meta">MRR {eur(a.berechnung?.mrr ?? a.berechnung?.gesamtNetto ?? 0)}</div>
                  </div>
                </div>
                <div className="c15-km-zeile-rechts">
                  <Btn size="sm" onClick={() => htmlOeffnen(a)}>HTML-Vorschau</Btn>
                  <Btn size="sm" onClick={() => pdfLaden(a)}>Crystal-PDF</Btn>
                  <Btn size="sm" kind="quiet" onClick={() => duplizieren(a)}>Duplizieren</Btn>
                  {a.status === "entwurf" && <Btn size="sm" onClick={() => entwurfLaden(a)}>Bearbeiten</Btn>}
                  {ziele.map((ziel) => (
                    <Btn key={ziel} size="sm" kind={ziel === "angenommen" ? "primary" : "plain"} onClick={() => statusSetzen(a, ziel)}>
                      → {(ANGEBOT_STATUS_META[ziel] || {}).label || ziel}
                    </Btn>
                  ))}
                  {kannUebernehmen && (
                    <Btn size="sm" kind="primary" disabled={angebotHatGeplantePakete} onClick={() => { setUebernahmeId(a.id); setUebernahmeCode(""); }}>
                      {angebotHatGeplantePakete ? geplanteSperrLabel : "In Vertrag übernehmen"}
                    </Btn>
                  )}
                  <Btn size="sm" kind="quiet" onClick={() => onWiedervorlageStarten(a)}>+ Wiedervorlage</Btn>
                </div>
                {uebernahmeId === a.id && kannUebernehmen && !angebotHatGeplantePakete && (
                  <div className="c15-km-box c15-km-box--warn">
                    <div className="c15-km-meta">
                      Vertragsübernahme ab dem 1. des Folgemonats (keine Rückwirkung, keine Mail, keine Zahlungsauslösung). Frischer 2FA-Code erforderlich:
                    </div>
                    <div className="c15-km-zeile-rechts">
                      <Inp
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={8}
                        placeholder="2FA-Code"
                        aria-label="2FA-Code für Vertragsübernahme"
                        className="c15-km-2fa"
                        value={uebernahmeCode}
                        onChange={(e) => setUebernahmeCode(e.target.value)}
                      />
                      <Btn size="sm" kind="primary" disabled={!uebernahmeCode.trim()} onClick={() => uebernehmen(a)}>Bestätigen &amp; übernehmen</Btn>
                      <Btn size="sm" kind="quiet" onClick={() => { setUebernahmeId(null); setUebernahmeCode(""); }}>Abbrechen</Btn>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </Card>
    </div>
  );
}
