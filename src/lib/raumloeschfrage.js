/* W14: Der Text der Löschbestätigung aus der Vorschau des Servers (GET /api/raum-loeschen-vorschau). Die Art des Raums
   steht in der ersten Zeile; lange Listen werden gekürzt, weil Browser das Eingabefenster abschneiden. */
import { eingabeDialog } from "../ui/rueckfrage.jsx";

const ART = {
  demo: "DEMORAUM",
  test: "TESTRAUM (Selbststart)",
  kunde: "ACHTUNG: ECHTER KUNDENRAUM",
};
const ZEILEN = [["personen", "Personen"], ["monatsstaende", "Monatsstände"], ["sicherungen", "Sicherungen"],
  ["zugaenge", "Zugangscodes"], ["mitgliedschaften", "persönliche Zugänge"], ["plaene", "abgelegte Pläne"],
  ["einsatznachweise", "Einsatznachweise"], ["rueckmeldungen", "Rückmeldungen"], ["weitere", "weitere Einträge"]];
const ZEIGEN = 5;
const istEchterTag = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

export function loeschFrage(v, bezeichnung, zusatz = "") {
  const betriebe = (v.betriebe || []).slice(0, ZEIGEN)
    .map((b) => `· ${String(b.name || "ohne Namen").slice(0, 60)} (${b.status || "ohne Status"}, ${b.personen} Personen)`);
  const mehr = (v.betriebe || []).length - betriebe.length;
  if (mehr > 0) betriebe.push(`· und ${mehr} weitere Betriebe`);
  const umfang = ZEILEN.filter(([k]) => v.umfang[k] > 0).map(([k, t]) => `${v.umfang[k]} ${t}`);
  const s9 = v.s9Hinweis && typeof v.s9Hinweis === "object" ? v.s9Hinweis : null;
  const vertraegeRoh = s9 && Array.isArray(s9.vertraege)
    ? s9.vertraege.filter((x) => x && typeof x === "object" && !Array.isArray(x))
    : [];
  const vertragZeilen = vertraegeRoh.slice(0, ZEIGEN)
    .map((x) => `· Vertrag ${String(x.mandantId || "—").slice(0, 40)}: ${String(x.status || "unbekannt").slice(0, 24)}${istEchterTag(x.vertragsendeAm) ? ` (Ende: ${x.vertragsendeAm})` : ""}`);
  const mehrVertraege = vertraegeRoh.length - vertragZeilen.length;
  if (mehrVertraege > 0) vertragZeilen.push(`· und ${mehrVertraege} weitere Vertragsstände`);
  const pr = v.pilotRichtlinie && typeof v.pilotRichtlinie === "object" ? v.pilotRichtlinie : null;
  const pilotZeile = pr && pr.erforderlich === true && Array.isArray(pr.mandanten) && pr.mandanten.length > 0
    ? `Pilot-Richtlinie (#30): Löschfreigabe über 2. Kontaktweg erforderlich (${pr.mandanten.map((m) => String(m?.mandantId || "—").slice(0, 40)).join(", ")}).`
    : "";
  return [
    `${ART[v.art] || ART.kunde} — „${bezeichnung}“`,
    v.grund,
    "",
    `Unwiderruflich gelöscht wird der Datenraum ${v.raum}:`,
    ...betriebe,
    umfang.length ? umfang.join(" · ") : "Keine Daten gefunden.",
    "Dazu Sitzungen, Sicherungsschlüssel und technische Vermerke.",
    ...(v.nichtLesbar ? [`${v.nichtLesbar} Einträge waren nicht lesbar; die Zahlen sind unvollständig.`] : []),
    ...vertragZeilen,
    ...(s9 && s9.nichtLesbar > 0 ? [`${s9.nichtLesbar} Vertragsstände waren nicht lesbar.`] : []),
    ...(s9 && s9.hinweis ? [s9.hinweis] : []),
    ...(pilotZeile ? [pilotZeile] : []),
    ...(zusatz ? [zusatz] : []),
    "",
    `Zur Bestätigung eingeben: ${v.bestaetigung}`,
  ].join("\n");
}

const PILOT_ZWEITKANAELE = ["email", "telefon", "sms", "signal", "push", "schriftlich", "persoenlich"];
const FREIGABE_ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const GEHEIM_FELDER = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);

function hatGeheimFeld(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatGeheimFeld(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (GEHEIM_FELDER.has(k.toLowerCase()) || hatGeheimFeld(wert[k], gesehen, tiefe + 1)) return true;
  }
  return false;
}

/**
 * L-01 (#30): Ermittelt oder erfragt die Pilot-Löschfreigabe für `POST /api/raum-loeschen`.
 * Wurde `opt` (`{ pilotFreigabe }` / `{ pilotFreigabeJeMandant }`) direkt übergeben, wird sie übernommen;
 * andernfalls werden bei `v.pilotRichtlinie.erforderlich === true` berechtigte Person, zweiter Kontaktweg und
 * Nachweiskennung je Betrieb über `eingabeDialog` erfragt. `bestaetigtAm` vergibt der Server beim Ausführen.
 *
 * @param {any} v Vorschau aus `SP.raumLoeschVorschau(raum)`
 * @param {any} [opt] optionale Vorab-Freigabe
 * @param {{ eingabeFn?: typeof eingabeDialog }} [helfer]
 * @returns {Promise<{ ok: true, zusatz: Record<string, any> | undefined } | { ok: false, grund: string }>}
 */
export async function pilotRaumFreigabeErfragen(v, opt = undefined, { eingabeFn = eingabeDialog } = {}) {
  if (opt !== undefined && opt !== null) {
    if (typeof opt !== "object" || Array.isArray(opt)) {
      return { ok: false, grund: "Ungültige Angaben zur Pilot-Löschfreigabe." };
    }
    if (hatGeheimFeld(opt)) {
      return { ok: false, grund: "Passwörter oder Geheimnisse dürfen nicht in der Löschfreigabe stehen." };
    }
    const hatWrapper = Object.prototype.hasOwnProperty.call(opt, "pilotFreigabe")
      || Object.prototype.hasOwnProperty.call(opt, "pilotFreigabeJeMandant");
    if (hatWrapper) {
      const zusatz = {
        ...(opt.pilotFreigabe !== undefined && opt.pilotFreigabe !== null ? { pilotFreigabe: opt.pilotFreigabe } : {}),
        ...(opt.pilotFreigabeJeMandant !== undefined && opt.pilotFreigabeJeMandant !== null ? { pilotFreigabeJeMandant: opt.pilotFreigabeJeMandant } : {}),
      };
      return { ok: true, zusatz: Object.keys(zusatz).length ? zusatz : undefined };
    }
    if (Object.keys(opt).length > 0) {
      return { ok: true, zusatz: { pilotFreigabe: opt } };
    }
  }
  const pr = v && v.pilotRichtlinie && typeof v.pilotRichtlinie === "object" ? v.pilotRichtlinie : null;
  if (!pr || pr.erforderlich !== true) return { ok: true, zusatz: undefined };
  const mandanten = Array.isArray(pr.mandanten)
    ? pr.mandanten.filter((m) => m && typeof m === "object" && typeof m.mandantId === "string" && m.mandantId)
    : [];
  if (mandanten.length === 0) {
    return { ok: false, grund: "Löschung abgebrochen — Pilot-Richtlinie erfordert eine Löschfreigabe, es wurden aber keine Berechtigten geladen." };
  }
  /** @type {Record<string, any>} */
  const jeMandant = {};
  for (const m of mandanten) {
    const berechtigte = Array.isArray(m.loeschberechtigte)
      ? m.loeschberechtigte.filter((b) => b && typeof b.id === "string" && b.id)
      : [];
    if (berechtigte.length === 0) {
      return { ok: false, grund: `Löschung abgebrochen — für Betrieb „${m.mandantId}“ ist keine löschberechtigte Person hinterlegt.` };
    }
    const erlaubteIds = berechtigte.map((b) => b.id);
    const rohPerson = await eingabeFn(
      `Pilot-Löschfreigabe (#30) für Betrieb „${m.mandantId}“:\nAusdrücklich löschberechtigte Person (${erlaubteIds.join(", ")}):`,
      { titel: "Pilot-Löschfreigabe: Berechtigte Person", vorgabe: erlaubteIds[0], jaText: "Weiter", neinText: "Abbrechen", gefahr: true },
    );
    if (rohPerson === null) return { ok: false, grund: "Löschung abgebrochen." };
    const pid = rohPerson.trim();
    if (!erlaubteIds.includes(pid)) {
      return { ok: false, grund: `Löschung abgebrochen — „${pid || "—"}“ ist für Betrieb „${m.mandantId}“ nicht als löschberechtigt hinterlegt.` };
    }
    const vorgabeKanal = PILOT_ZWEITKANAELE.includes(m.zweiterKontaktwegKanal) ? m.zweiterKontaktwegKanal : "telefon";
    const rohKanal = await eingabeFn(
      `Pilot-Löschfreigabe (#30) für Betrieb „${m.mandantId}“:\nZweiter, getrennter Kontaktweg (${PILOT_ZWEITKANAELE.join(", ")}):`,
      { titel: "Pilot-Löschfreigabe: Zweiter Kontaktweg", vorgabe: vorgabeKanal, jaText: "Weiter", neinText: "Abbrechen", gefahr: true },
    );
    if (rohKanal === null) return { ok: false, grund: "Löschung abgebrochen." };
    const kanal = rohKanal.trim().toLowerCase();
    if (!PILOT_ZWEITKANAELE.includes(kanal)) {
      return { ok: false, grund: "Löschung abgebrochen — gültiger zweiter Kontaktweg erforderlich." };
    }
    const rohRef = await eingabeFn(
      `Pilot-Löschfreigabe (#30) für Betrieb „${m.mandantId}“:\nNachweiskennung der Bestätigung über „${kanal}“ (neutrale Referenz, kein Passwort):`,
      { titel: "Pilot-Löschfreigabe: Nachweiskennung", platzhalter: "z. B. rueckruf-2027-01", jaText: "Freigabe bestätigen", neinText: "Abbrechen", gefahr: true },
    );
    if (rohRef === null) return { ok: false, grund: "Löschung abgebrochen." };
    const ref = rohRef.trim();
    if (!FREIGABE_ID_MUSTER.test(ref)) {
      return { ok: false, grund: "Löschung abgebrochen — gültige Nachweiskennung des zweiten Kontaktwegs erforderlich." };
    }
    jeMandant[m.mandantId] = {
      mandantId: m.mandantId,
      berechtigtePersonId: pid,
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: kanal,
      bestaetigungsRef: ref,
      zweiterKontaktwegBestaetigt: true,
    };
  }
  return mandanten.length === 1
    ? { ok: true, zusatz: { pilotFreigabe: jeMandant[mandanten[0].mandantId] } }
    : { ok: true, zusatz: { pilotFreigabeJeMandant: jeMandant } };
}
