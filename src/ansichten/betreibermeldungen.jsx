/* Nr. 32/33/50: Meldungen der Überwachung in der Betreiberkonsole — Ereignisse mit Quittung, Kapazität,
   Datenschutzvorfälle und Push für dieses Gerät. Der Server liefert nur Prüfungsnamen, Stufen, Zeiten und Zahlen. */
import { useState, useEffect, useRef } from "react";
import * as SP from "../speicher.js";
import { SlaWartung } from "../komponenten/SlaWartung.jsx";
import { PilotStoerungHilfe } from "../komponenten/pilot-stoerung-hilfe.jsx";
import { H1, Btn, Card, CardHead, Leer, Pill, Inp } from "../ui/bausteine.jsx";
import { C } from "../farben.js";
import { BetriebszustandKarte, BetreiberProtokoll } from "../komponenten/betreiber-lage.jsx";
import { DatenschutzErstinformation } from "../komponenten/datenschutz-erstinformation.jsx";
import { mitFrischemBetreiberFaktor } from "../lib/betreiber-faktor-prompt.js";

const PRUEFUNG = { sperre: "Raumsperre", ablage: "Ablage", platz: "Plattenplatz", sicherung: "Sicherung", loeschlauf: "Löschlauf",
  loeschbuch: "Löschbuch",
  fehler: "Fehlerhäufung", anmeldebremse: "Anmeldeflut", planer: "Planungsrechnung", zustellung: "Zustellung",
  bestandgroesse: "Bestandsgröße", kapazitaet: "Kapazität", schluessel: "Schlüsselepoche", zustand: "Zustandsverzeichnis",
  widerrufbuch: "Widerrufbuch", kontowiderrufbuch: "Konto-Widerrufbuch", widerrufbuchsicherung: "Sicherung der Widerrufbücher",
  op09zustellung: "OP-09 · Zustellreferenz und Versandstatus prüfen",
  "ki-pilotbudget": "KI-Pilotbudget",
  umgebung: "Umgebung", verwalter: "Verwalterzugang", zugangseintraege: "Zugangseinträge" };
const STAND = { erfasst: "erfasst", bewertet: "bewertet", gemeldet: "gemeldet", "nicht-meldepflichtig": "nicht meldepflichtig",
  abgeschlossen: "abgeschlossen" };
const SCHRITTE = { erfasst: ["bewertet"], bewertet: ["gemeldet", "nicht-meldepflichtig"], gemeldet: ["abgeschlossen"],
  "nicht-meldepflichtig": ["abgeschlossen"], abgeschlossen: [] };

export const meldungName = (kennung) => {
  const [p, ...rest] = String(kennung).split(":");
  const basis = PRUEFUNG[p] || p;
  if (!rest.length) return basis;
  if (p === "ki-pilotbudget" && rest.length === 2) {
    return `${basis} (${rest[0]} · ${rest[1]} %)`;
  }
  return `${basis} (${rest.join(":")})`;
};
const KANAL_LABEL = {
  angenommen: "angenommen",
  trocken: "Trockenlauf (nicht gesendet)",
  offen: "offen",
  unklar: "ungeklärt (kein automatischer Zweitversand)",
  abgelehnt: "abgewiesen",
  konfiguration: "nicht konfiguriert",
  gesperrt: "gesperrt",
  erloschen: "erloschen",
  nicht_eingerichtet: "nicht eingerichtet",
  alt: "Altmarker ohne Zustellbeleg",
};
const zeit = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });
};
const ton = (stufe) => (stufe === "kritisch" ? "danger" : "warn");
const zeile = () => ({ display: "flex", gap: 9, flexWrap: "wrap", alignItems: "center", padding: "10px var(--pad-x)",
  borderTop: `1px solid ${C.line}`, fontSize: 13.5 });

/** Die Darstellung ohne Zustand (prüfbar ohne Server). */
export function MeldungenInhalt({ m, handeln, pushAn, laeuft }) {
  const kanaele = (m && m.kanaele && typeof m.kanaele === "object") ? m.kanaele : {};
  const ereignisse = Array.isArray(m?.ereignisse) ? m.ereignisse.filter((e) => e && typeof e === "object") : [];
  const vorfaelle = Array.isArray(m?.vorfaelle) ? m.vorfaelle.filter((v) => v && typeof v === "object") : [];
  const [adresse, setAdresse] = useState(kanaele.mail || "");
  const k = m?.kapazitaet && typeof m.kapazitaet === "object" ? m.kapazitaet : null;
  const offen = ereignisse.filter((e) => !e.ende || !e.quittiert);
  const erledigt = ereignisse.filter((e) => e.ende && e.quittiert);
  const liste = (eintraege) => eintraege.map((e) => (
    <div key={e.id} style={zeile()}>
      <Pill size="sm" tone={e.ende ? undefined : ton(e.stufe)}>{e.stufe}</Pill>
      <span style={{ fontWeight: 600 }}>{meldungName(e.kennung)}</span>
      <span style={{ color: C.dim }}>
        {`seit ${zeit(e.beginn)}${e.ende ? `, beendet ${zeit(e.ende)}` : ""}${e.anzahl > 1 ? `, ${e.anzahl}-mal` : ""}`}
      </span>
      {e.kanalAnnahme && typeof e.kanalAnnahme === "object" && (
        <span style={{ color: C.dim }}>
          {`Kanalannahme: E-Mail ${KANAL_LABEL[e.kanalAnnahme.mail] || e.kanalAnnahme.mail || "offen"}, Android-Push ${KANAL_LABEL[e.kanalAnnahme.push] || e.kanalAnnahme.push || "offen"} · Persönlicher Empfang: ${e.quittiert ? "bestätigt" : "offen"}`}
        </span>
      )}
      {e.quittiert
        ? <span style={{ color: C.dim }}>{`bestätigt ${zeit(e.quittiert)}`}</span>
        : <Btn size="sm" disabled={laeuft} onClick={() => handeln({ aktion: "quittieren", id: e.id })}>Bestätigen</Btn>}
    </div>));
  return (<>
    <Card style={{ marginBottom: 20 }}>
      <CardHead>Offene Meldungen</CardHead>
      {offen.length ? liste(offen) : <div style={{ ...zeile(), color: C.dim }}>Keine offenen Meldungen.</div>}
    </Card>
    {m?.pilotEntwurfAktiv && <PilotStoerungHilfe ereignisse={ereignisse} name={meldungName} zeit={zeit} gesperrt={laeuft} />}
    <BetriebszustandKarte b={m?.betrieb} />
    {k && <Card style={{ marginBottom: 20 }}>
      <CardHead>Kapazität</CardHead>
      <div style={zeile()}>
        <Pill size="sm" tone={k.stufe === "ok" ? "ok" : ton(k.stufe)}>{k.stufe}</Pill>
        <span>{`Größter gemessener Bestand ${String(k.groessterBestandMB).replace(".", ",")} MB`}</span>
        {k.heapProzent !== null && <span>{`Heap ${k.heapProzent} %`}</span>}
        {k.speicherProzent !== null && <span>{`Containerspeicher ${k.speicherProzent} %`}</span>}
      </div>
      <div style={{ ...zeile(), color: C.dim }}>
        Warnschwellen aus Lasttests (ab 16 MB Bestand Warnung, ab 40 MB kritisch, je 80 % Speicher). Keine zugesicherte Kapazität.
      </div>
    </Card>}
    <Card style={{ marginBottom: 20 }}>
      <CardHead>Datenschutzvorfälle</CardHead>
      <p>Betroffene Verantwortliche unverzüglich informieren. Ein internes 24-Stunden-Ziel ist keine Wartefrist. Die Meldung an die Aufsichtsbehörde getrennt beurteilen.</p>
      <div style={zeile()}>
        <Btn size="sm" disabled={laeuft} onClick={() => handeln({ aktion: "vorfall-anlegen" })}>Vorfall jetzt erfassen</Btn>
        <span style={{ color: C.dim }}>Nur Zeitpunkt und Stand, keine Inhalte. Behördenmeldung bei Meldepflicht möglichst binnen 72 Stunden ab Kenntnis (Art. 33 DSGVO).</span>
      </div>
      {vorfaelle.map((v) => {
        const kenntnisMs = Date.parse(v.kenntnis);
        const fristIso = Number.isFinite(kenntnisMs) ? new Date(kenntnisMs + 72 * 3600000).toISOString() : null;
        return (
        <div key={v.id} style={zeile()}>
          <Pill size="sm" tone={["erfasst", "bewertet"].includes(v.status) ? "danger" : undefined}>{STAND[v.status] || v.status}</Pill>
          <span>{`Kenntnis ${zeit(v.kenntnis)}, Behördenmeldung bis ${fristIso ? zeit(fristIso) : "—"}`}</span>
          {m?.pilotEntwurfAktiv && <DatenschutzErstinformation
            key={JSON.stringify([v.id, v.kenntnis, v.status])} vorfall={v} gesperrt={laeuft} />}
          {(SCHRITTE[v.status] || []).map((s) => (
            <Btn key={s} size="sm" disabled={laeuft} onClick={() => handeln({ aktion: "vorfall-stand", id: v.id, status: s })}>
              {`Als ${STAND[s]} vermerken`}</Btn>))}
        </div>); })}
    </Card>
    <Card style={{ marginBottom: 20 }}>
      <CardHead>Kanäle</CardHead>
      <div style={zeile()}>
        <span>{`E-Mail: ${kanaele.mail ? "eingerichtet" : "nicht eingerichtet"}`}</span>
        <Inp type="email" aria-label="Adresse für Alarmmails" value={adresse} maxLength={200} onChange={(e) => setAdresse(e.target.value)} />
        <Btn size="sm" disabled={laeuft} onClick={() => handeln({ aktion: "mail", adresse: adresse.trim() })}>Adresse speichern</Btn>
        <span>{`Webhook: ${kanaele.webhook ? "eingerichtet" : "nicht eingerichtet"}`}</span>
        <span>{`Push-Geräte: ${kanaele.pushGeraete ?? 0}`}</span>
        {typeof kanaele.allowlistAktiv === "boolean" && <span>{`Betreiber-Allowlist: ${kanaele.allowlistAktiv ? "aktiv" : "nicht aktiv"}`}</span>}
        {typeof kanaele.nurAndroidPush === "boolean" && <span>{`Push-Ziel: ${kanaele.nurAndroidPush ? "nur Android-Push" : "nicht auf Android beschränkt"}`}</span>}
        {kanaele.vapid && <Btn size="sm" disabled={laeuft} onClick={pushAn}>Push auf diesem Gerät</Btn>}
        {kanaele.pushGeraete > 0 && <Btn size="sm" disabled={laeuft} onClick={() => handeln({ aktion: "push-entfernen" })}>Alle Push-Geräte entfernen</Btn>}
      </div>
      <div style={{ ...zeile(), color: C.dim }}>Bei einem Ausfall des Servers melden diese Kanäle nichts; dafür braucht es die Überwachung von außen.</div>
    </Card>
    {!!erledigt.length && <Card style={{ marginBottom: 20 }}><CardHead>Verlauf</CardHead>{liste(erledigt)}</Card>}
  </>);
}

export function BetreiberMeldungen() {
  const [m, setM] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  const sperreRef = useRef(false);
  const laden = async () => {
    try {
      const d = await SP.lage(1);
      if (!d || !d.meldungen || d.meldungen.fehler) throw new Error("Die Meldungen sind gerade nicht lesbar.");
      setM(d.meldungen);
    } catch (e) { setFehler(e?.message || "Die Meldungen sind gerade nicht lesbar."); }
  };
  useEffect(() => { laden(); }, []);
  const tun = async (f) => {
    if (sperreRef.current) return;
    sperreRef.current = true;
    setLaeuft(true); setFehler(null);
    try { await f(); await laden(); }
    catch (e) { setFehler(e.message); }
    finally { sperreRef.current = false; setLaeuft(false); }
  };
  return (<div>
    <H1 rubrik="Betreiber" sub="Ereignisse der Überwachung. Unbestätigte kritische Meldungen werden erneut gesendet.">Meldungen</H1>
    <SlaWartung betreiber alarme={m?.ereignisse || []} />
    {fehler && <div role="alert" style={{ color: C.danger, marginBottom: 12, fontSize: 13.5 }}>{fehler}</div>}
    {m ? <MeldungenInhalt m={m} laeuft={laeuft}
      handeln={(r) => tun(() => mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.lageHandlung(zweifaktor ? { ...r, zweifaktor } : r),
        { aktion: "Diese Meldungsaktion" },
      ))}
      pushAn={() => tun(() => mitFrischemBetreiberFaktor(
        (zweifaktor) => SP.betreiberPushEinschalten(m?.kanaele?.vapid, zweifaktor),
        { aktion: "Das Aktivieren von Push-Meldungen" },
      ))} />
      : !fehler && <Leer titel="Wird geladen." />}
    {m && <BetreiberProtokoll />}
  </div>);
}
