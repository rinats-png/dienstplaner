/* ==========================================================================
   KANONISCHE RECHNUNGSPROJEKTION & VEREINHEITLICHUNG (W42 / S2-06)

   Reine, isomorphe (Server + Browser, 0 Node-Spezialimporte) Projektions- und
   Zusammenführungslogik zwischen:
     1. `db.rechnungen` (`bestand.rechnungen`, unveränderlicher Rechnungsausgang ID 65)
     2. Track B (`abrechnung:buchhaltung:zustand` / `abrechnung:rechnung:*`)
     3. Zahlungsstatus (`zahlung:zustand` / `/api/zahlungsstatus` für Betreiber & Kundenrollen)

   Sicherheits- und Fachgarantien:
     - Strikte Mandanten- und Raumtrennung: Einträge verschiedener `mandantId`
       oder widersprüchlicher `raum`-Kennungen werden NIEMALS zusammengeführt.
     - Verlustfreie Betrags- und Steuersatz-Umrechnung inkl. 0-%-USt.-Schutz
       (0 % fällt niemals still auf 19 % zurück).
     - Unveränderlichkeit: Quellobjekte werden niemals mutiert; Storno-Gegenbelege
       aus `db.rechnungen` (`art === "storno"`, `bezug`) werden mandantenbezogen
       als Vollstorno (`status: "storniert"`, `korrekturBeleg`) projiziert.
     - Keine Öffnung kommerzieller 01.02.2027-Schutzschalter.
   ========================================================================== */

const ISO_TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/g;

export const KANONISCHE_RECHNUNGS_QUELLEN = Object.freeze(["abrechnung", "bestand", "zahlungsstatus"]);

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

function textBereinigen(wert, max = 240) {
  if (typeof wert !== "string") return "";
  return wert.replace(STEUERZEICHEN_RE, " ").trim().slice(0, max);
}

function normSchluessel(wert) {
  return typeof wert === "string" ? wert.trim().toLowerCase() : "";
}

function datumGueltig(wert) {
  return typeof wert === "string" && ISO_TAG_RE.test(wert.trim()) ? wert.trim() : "";
}

function monatGueltig(wert) {
  return typeof wert === "string" && ISO_MONAT_RE.test(wert.trim()) ? wert.trim() : "";
}

function euroZuCentSicher(wert) {
  if (typeof wert === "number" && Number.isFinite(wert)) {
    return Math.round(wert * 100);
  }
  if (typeof wert === "string") {
    const sauber = wert
      .replace(/\u2212/g, "-")
      .replace(/[\s\u00a0€]/g, "")
      .trim();
    if (!sauber) return null;
    const normiert = sauber.includes(",")
      ? sauber.replace(/\./g, "").replace(",", ".")
      : sauber;
    if (!/^-?\d+(?:\.\d+)?$/.test(normiert)) return null;
    const n = Number(normiert);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  }
  return null;
}

function centZuEuro(cent) {
  return Number.isFinite(cent) ? Math.round(cent) / 100 : 0;
}

function euroFormatKurz(cent) {
  const euro = centZuEuro(cent);
  const vorzeichen = euro < 0 ? "−" : "";
  const abs = Math.abs(euro).toFixed(2).replace(".", ",");
  return `${vorzeichen}${abs} €`;
}

function tageZwischenIso(vonIso, bisIso) {
  if (!datumGueltig(vonIso) || !datumGueltig(bisIso)) return null;
  const von = Date.UTC(Number(vonIso.slice(0, 4)), Number(vonIso.slice(5, 7)) - 1, Number(vonIso.slice(8, 10)));
  const bis = Date.UTC(Number(bisIso.slice(0, 4)), Number(bisIso.slice(5, 7)) - 1, Number(bisIso.slice(8, 10)));
  return Math.round((bis - von) / 86400000);
}

/**
 * Liefert die kanonische Rechnungsnummer eines Eintrags aus beliebiger Quelle.
 * @param {any} eintrag
 * @returns {string}
 */
export function kanonischeRechnungsNummer(eintrag) {
  if (!istObjekt(eintrag)) return "";
  for (const kandidat of [eintrag.rechnungsNummer, eintrag.nummer, eintrag.id]) {
    const sauber = textBereinigen(typeof kandidat === "string" ? kandidat : "", 80);
    if (sauber) return sauber;
  }
  return "";
}

/**
 * Prüft, ob zwei Raumangaben miteinander vereinbar sind (kein Raum-Konflikt).
 * Wenn beide Einträge einen expliziten, unterschiedlichen Raum tragen, gehören
 * sie zu getrennten Datenräumen und dürfen niemals zusammengeführt werden.
 */
export function raeumeKompatibel(raumA, raumB) {
  const a = textBereinigen(raumA, 120);
  const b = textBereinigen(raumB, 120);
  if (!a || !b) return true;
  return a === b;
}

/**
 * Ermittelt den Umsatzsteuersatz verlustfrei (inkl. 0 % ohne stillen 19-%-Rückfall).
 */
export function steuersatzKanonisch(eintrag, nettoCent = 0, mwstCent = 0) {
  if (istObjekt(eintrag)) {
    for (const k of ["ustSatzProzent", "ustSatz", "steuersatz", "mwstSatz"]) {
      const roh = eintrag[k];
      if (typeof roh === "number" && Number.isFinite(roh) && roh >= 0 && roh <= 100) {
        return roh === 0 ? 0 : Math.round(roh * 100) / 100;
      }
      if (typeof roh === "string" && roh.trim() !== "") {
        const parsed = Number(roh.trim().replace(",", "."));
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
          return parsed === 0 ? 0 : Math.round(parsed * 100) / 100;
        }
      }
    }
  }
  if (mwstCent === 0) return 0;
  if (nettoCent > 0 && mwstCent > 0) {
    const berechnet = Math.round((mwstCent / nettoCent) * 10000) / 100;
    if (Math.abs(berechnet - 19) <= 0.05) return 19;
    if (Math.abs(berechnet - 7) <= 0.05) return 7;
    if (berechnet >= 0 && berechnet <= 100) return berechnet;
  }
  return 0;
}

function stornoKarteAusBestand(bestandRechnungen, raum = "") {
  const karte = new Map();
  if (!Array.isArray(bestandRechnungen)) return karte;
  const raumNorm = textBereinigen(raum, 120);
  for (const r of bestandRechnungen) {
    if (!istObjekt(r) || r.art !== "storno") continue;
    const bezug = normSchluessel(r.bezug);
    const mandantId = textBereinigen(String(r.mandantId ?? ""), 120);
    if (!bezug || !mandantId) continue;
    const rRaum = textBereinigen(r.raum, 120) || raumNorm;
    const schluessel = `${rRaum}\0${mandantId}\0${bezug}`;
    const fallbackSchluessel = `\0${mandantId}\0${bezug}`;
    if (!karte.has(schluessel)) karte.set(schluessel, r);
    if (!karte.has(fallbackSchluessel)) karte.set(fallbackSchluessel, r);
  }
  return karte;
}

function positionenAusBestandFuerZahlung(quellPositionen, nettoCent, rabattCent, nummer, zeitraum) {
  const liste = Array.isArray(quellPositionen) ? quellPositionen : [];
  const zielZwischenCent = nettoCent + rabattCent;
  const aus = [];
  let summeCent = 0;
  let unparsebar = false;

  for (const p of liste) {
    if (!istObjekt(p)) continue;
    const text = textBereinigen(p.text, 300);
    if (!text) continue;
    const betragText = typeof p.betrag === "string" ? p.betrag.trim() : "";
    if (!betragText && p.betrag === "") continue;
    if (betragText.includes("%")) continue;
    const cent = p.frei === true && !betragText ? 0 : euroZuCentSicher(p.betrag);
    if (cent === null) {
      unparsebar = true;
      break;
    }
    if (cent < 0) continue;
    summeCent += cent;
    aus.push({
      text,
      art: typeof p.paketId === "string" && p.paketId.trim() ? "paket" : "sonstige",
      menge: textBereinigen(String(p.menge ?? "1"), 60) || "1",
      ...(typeof p.paketId === "string" && p.paketId.trim() ? { paketId: p.paketId.trim() } : {}),
      ...(p.frei === true ? { inklusiv: true } : {}),
      betragEuro: centZuEuro(cent),
    });
  }

  if (!unparsebar && aus.length > 0 && summeCent === zielZwischenCent) {
    return aus;
  }
  return [{
    text: zeitraum ? `Rechnung ${nummer} (${zeitraum})` : `Rechnung ${nummer}`,
    art: "grundtarif",
    menge: "1",
    betragEuro: centZuEuro(Math.max(0, zielZwischenCent)),
  }];
}

function positionenAusTrackBFuerZahlung(quellPositionen, nettoCent, nummer, monat) {
  const liste = Array.isArray(quellPositionen) ? quellPositionen : [];
  const aus = [];
  for (const p of liste) {
    if (!istObjekt(p)) continue;
    const text = textBereinigen(p.text || p.bezeichnung || p.titel || "", 300);
    if (!text) continue;
    let cent = null;
    if (Number.isSafeInteger(p.gesamtNettoCent)) cent = p.gesamtNettoCent;
    else if (Number.isSafeInteger(p.nettoCent)) cent = p.nettoCent;
    else if (Number.isSafeInteger(p.betragCent)) cent = p.betragCent;
    else if (Number.isSafeInteger(p.einzelCent)) {
      const mengeZ = typeof p.mengeZahl === "number" && Number.isFinite(p.mengeZahl) ? p.mengeZahl : 1;
      cent = Math.round(p.einzelCent * mengeZ);
    } else if (typeof p.betragEuro === "number" && Number.isFinite(p.betragEuro)) {
      cent = Math.round(p.betragEuro * 100);
    }
    if (cent === null || cent < 0) continue;
    const mengeWert = p.menge !== undefined && p.menge !== null
      ? String(p.menge)
      : (p.mengeZahl !== undefined && p.mengeZahl !== null ? String(p.mengeZahl) : "1");
    aus.push({
      text,
      art: typeof p.paketId === "string" && p.paketId.trim() ? "paket" : (typeof p.art === "string" && p.art ? p.art : "sonstige"),
      menge: textBereinigen(mengeWert, 60) || "1",
      ...(typeof p.paketId === "string" && p.paketId.trim() ? { paketId: p.paketId.trim() } : {}),
      ...(p.inklusiv === true || p.frei === true ? { inklusiv: true } : {}),
      betragEuro: centZuEuro(cent),
    });
  }
  if (aus.length > 0) return aus;
  return [{
    text: monat ? `Rechnung ${nummer} (${monat})` : `Rechnung ${nummer}`,
    art: "grundtarif",
    menge: "1",
    betragEuro: centZuEuro(Math.max(0, nettoCent)),
  }];
}

/**
 * Projiziert einen Track-B-Rechnungseintrag verlustfrei in die Zeilenform des
 * oberen Rechnungsausgangs (`BetreiberRechnungen`, `BetreiberDetail`, `ZahlungsstatusKarte`).
 * @param {any} r
 * @param {any[]} [mandanten]
 * @returns {Record<string, any> | null}
 */
export function trackBEintragZuAusgangsZeile(r, mandanten = []) {
  if (!istObjekt(r)) return null;
  const nummer = kanonischeRechnungsNummer(r);
  const mandantId = textBereinigen(String(r.mandantId ?? ""), 120);
  if (!nummer || !mandantId) return null;

  const mandantenListe = Array.isArray(mandanten) ? mandanten.filter(istObjekt) : [];
  const mandantObj = mandantenListe.find((m) => String(m.id ?? "").trim() === mandantId
    && raeumeKompatibel(r.raum, m.raum)) || null;

  const bruttoCent = Number.isSafeInteger(r.bruttoCent)
    ? r.bruttoCent
    : (euroZuCentSicher(r.brutto) ?? 0);
  const nettoCent = Number.isSafeInteger(r.nettoCent)
    ? r.nettoCent
    : (euroZuCentSicher(r.netto) ?? bruttoCent);
  const mwstCent = Number.isSafeInteger(r.mwstCent)
    ? r.mwstCent
    : (Number.isSafeInteger(r.steuerCent) ? r.steuerCent : Math.max(0, bruttoCent - nettoCent));
  const steuersatz = steuersatzKanonisch(r, nettoCent, mwstCent);

  const datum = datumGueltig(r.ausgestelltAm) || datumGueltig(r.datum);
  const faellig = datumGueltig(r.faelligAm) || datumGueltig(r.faellig) || datum;
  const monat = monatGueltig(r.abrechnungsMonat) || monatGueltig(r.monat) || (datum ? datum.slice(0, 7) : "");
  const zeitraum = textBereinigen(r.zeitraum, 60) || monat || datum || "—";
  const mandantName = textBereinigen(r.mandantName || r.mandant || (mandantObj && mandantObj.name) || "", 200) || mandantId;
  const raum = textBereinigen(r.raum || (mandantObj && mandantObj.raum) || "", 120);
  const personenZahl = Number.isSafeInteger(r.personen) && r.personen >= 0
    ? r.personen
    : (mandantObj && Array.isArray(mandantObj.personen) ? mandantObj.personen.length : 0);

  const ausPos = positionenAusTrackBFuerZahlung(r.positionen, nettoCent, nummer, monat).map((p) => ({
    text: p.text,
    menge: p.menge,
    einzel: euroFormatKurz(Math.round(p.betragEuro * 100)),
    betrag: euroFormatKurz(Math.round(p.betragEuro * 100)),
    ...(p.paketId ? { paketId: p.paketId } : {}),
    ...(p.inklusiv ? { frei: true } : {}),
  }));

  const quelle = r.quelle === "bestand" ? "bestand" : "abrechnung";
  return {
    id: textBereinigen(String(r.id || nummer), 120),
    nummer,
    rechnungsNummer: nummer,
    mandantId,
    mandant: mandantName,
    ...(raum ? { raum } : {}),
    datum,
    faellig,
    faelligAm: faellig,
    monat,
    zeitraum,
    personen: personenZahl,
    netto: centZuEuro(nettoCent),
    steuersatz,
    steuer: centZuEuro(mwstCent),
    brutto: centZuEuro(bruttoCent),
    nettoCent,
    mwstCent,
    bruttoCent,
    waehrung: textBereinigen(r.waehrung || "EUR", 3).toUpperCase() || "EUR",
    positionen: ausPos,
    quelle,
    istEntwurf: r.istEntwurf === true,
    istTestrechnung: r.istTestrechnung === true,
    ...(typeof r.vertragId === "string" && r.vertragId.trim() ? { vertragId: r.vertragId.trim() } : {}),
    ...(typeof r.mandatsRef === "string" && r.mandatsRef.trim() ? { mandatsRef: r.mandatsRef.trim() } : {}),
    ...(typeof r.endToEndId === "string" && r.endToEndId.trim() ? { endToEndId: r.endToEndId.trim() } : {}),
    ...(typeof r.siegel === "string" && r.siegel.trim() ? { siegel: r.siegel.trim() } : {}),
    ...(typeof r.siegelStatus === "string" && r.siegelStatus.trim() ? { siegelStatus: r.siegelStatus.trim() } : {}),
  };
}

/**
 * Führt `db.rechnungen` (`bestandRechnungen`) und Track-B-Rechnungen (`trackBRechnungen`)
 * verlust- und dublettenfrei für den Betreiber-Rechnungsausgang zusammen.
 * @param {{ bestandRechnungen?: any[], trackBRechnungen?: any[], mandanten?: any[] }} [opt]
 * @returns {any[]}
 */
export function kanonischerRechnungsausgangZusammenfuehren({
  bestandRechnungen = [],
  trackBRechnungen = [],
  mandanten = [],
} = {}) {
  const bestandListe = Array.isArray(bestandRechnungen) ? bestandRechnungen.filter(istObjekt) : [];
  const trackBListe = Array.isArray(trackBRechnungen) ? trackBRechnungen.filter(istObjekt) : [];
  if (trackBListe.length === 0) return [...bestandListe];

  const ergebnis = bestandListe.map((r) => ({ ...r }));
  const indexNachMandantNummer = new Map();

  for (let idx = 0; idx < ergebnis.length; idx += 1) {
    const r = ergebnis[idx];
    if (r.art === "storno") continue;
    const mid = textBereinigen(String(r.mandantId ?? ""), 120);
    const nr = normSchluessel(kanonischeRechnungsNummer(r));
    if (!mid || !nr) continue;
    const key = `${mid}\0${nr}`;
    if (!indexNachMandantNummer.has(key)) indexNachMandantNummer.set(key, []);
    indexNachMandantNummer.get(key).push(idx);
  }

  const hinzugefuegtTrackB = new Set();
  const neueTrackBZeilen = [];

  for (const tb of trackBListe) {
    const mid = textBereinigen(String(tb.mandantId ?? ""), 120);
    const nr = normSchluessel(kanonischeRechnungsNummer(tb));
    const tbRaum = textBereinigen(tb.raum, 120);
    if (!mid || !nr) continue;

    const dedupKey = `${tbRaum}\0${mid}\0${nr}`;
    if (hinzugefuegtTrackB.has(dedupKey)) continue;

    const kandidatenIdx = indexNachMandantNummer.get(`${mid}\0${nr}`) || [];
    const trefferIdx = kandidatenIdx.find((i) => raeumeKompatibel(ergebnis[i].raum, tbRaum));

    if (trefferIdx !== undefined) {
      hinzugefuegtTrackB.add(dedupKey);
      if (tb.quelle !== "bestand") {
        const alt = ergebnis[trefferIdx];
        ergebnis[trefferIdx] = {
          ...alt,
          id: textBereinigen(String(tb.id || alt.id || alt.nummer || ""), 120),
          rechnungsNummer: kanonischeRechnungsNummer(tb) || alt.nummer,
          quelle: "abrechnung",
          ...(typeof tb.siegel === "string" && tb.siegel.trim() ? { siegel: tb.siegel.trim() } : {}),
          ...(typeof tb.siegelStatus === "string" && tb.siegelStatus.trim() ? { siegelStatus: tb.siegelStatus.trim() } : {}),
          ...(typeof tb.vertragId === "string" && tb.vertragId.trim() ? { vertragId: tb.vertragId.trim() } : {}),
          ...(typeof tb.mandatsRef === "string" && tb.mandatsRef.trim() ? { mandatsRef: tb.mandatsRef.trim() } : {}),
          ...(typeof tb.endToEndId === "string" && tb.endToEndId.trim() ? { endToEndId: tb.endToEndId.trim() } : {}),
          ...(Number.isSafeInteger(tb.bruttoCent) ? { bruttoCent: tb.bruttoCent } : {}),
          ...(Number.isSafeInteger(tb.nettoCent) ? { nettoCent: tb.nettoCent } : {}),
          ...(Number.isSafeInteger(tb.mwstCent) ? { mwstCent: tb.mwstCent } : {}),
        };
      }
      continue;
    }

    if (tb.quelle === "bestand") continue;
    const zeile = trackBEintragZuAusgangsZeile(tb, mandanten);
    if (!zeile) continue;
    hinzugefuegtTrackB.add(dedupKey);
    neueTrackBZeilen.push(zeile);
  }

  neueTrackBZeilen.sort((a, b) => (
    String(b.datum || "").localeCompare(String(a.datum || ""))
    || String(b.nummer || "").localeCompare(String(a.nummer || ""))
  ));

  return [...neueTrackBZeilen, ...ergebnis];
}

/**
 * Projiziert schemafähige Rechnungen (und Storno-Gegenbelege) aus `bestand.rechnungen`
 * verlustfrei in Track-B-Zustandseinträge (`rechnungen` + `korrekturBelege`).
 * @param {any[]} [bestandRechnungen]
 * @param {{ raum?: string, mandanten?: any[], vergebeneIds?: Set<string> | null }} [opt]
 * @returns {{ rechnungen: any[], korrekturBelege: any[] }}
 */
export function bestandRechnungenZuTrackBEintraegen(
  bestandRechnungen = [],
  { raum = "", mandanten = [], vergebeneIds = null } = {},
) {
  const liste = Array.isArray(bestandRechnungen) ? bestandRechnungen.filter(istObjekt) : [];
  const raumSauber = textBereinigen(raum, 120);
  const mandantenMap = new Map();
  if (Array.isArray(mandanten)) {
    for (const m of mandanten) {
      if (istObjekt(m) && typeof m.id === "string" && m.id.trim()) {
        mandantenMap.set(m.id.trim(), m);
      }
    }
  }

  const stornoMap = stornoKarteAusBestand(liste, raumSauber);
  const bekannteIds = vergebeneIds instanceof Set ? new Set(vergebeneIds) : new Set();
  const geseheneMandantNummern = new Set();
  const rechnungen = [];
  const korrekturBelege = [];

  for (const r of liste) {
    if (r.art === "storno") continue;
    const nummer = textBereinigen(typeof r.nummer === "string" ? r.nummer : "", 80);
    const mandantId = textBereinigen(String(r.mandantId ?? ""), 120);
    if (!nummer || !mandantId) continue;

    const rRaum = textBereinigen(r.raum, 120) || raumSauber;
    const nrNorm = normSchluessel(nummer);
    const dedupKey = `${rRaum}\0${mandantId}\0${nrNorm}`;
    if (geseheneMandantNummern.has(dedupKey)) continue;

    const bruttoCent = euroZuCentSicher(r.brutto);
    const nettoCent = r.netto !== undefined ? euroZuCentSicher(r.netto) : bruttoCent;
    if (bruttoCent === null || nettoCent === null || bruttoCent < 0 || nettoCent < 0) continue;
    const steuerRoh = r.steuer !== undefined ? euroZuCentSicher(r.steuer) : (bruttoCent - nettoCent);
    const mwstCent = steuerRoh !== null && steuerRoh >= 0 ? steuerRoh : Math.max(0, bruttoCent - nettoCent);
    const ustSatzProzent = steuersatzKanonisch(r, nettoCent, mwstCent);

    const monat = monatGueltig(r.monat);
    const ausgestelltAm = datumGueltig(r.datum) || (monat ? `${monat}-01` : "");
    if (!ausgestelltAm) continue;
    const faelligRoh = datumGueltig(r.faellig);
    const faelligAm = faelligRoh && faelligRoh >= ausgestelltAm ? faelligRoh : ausgestelltAm;
    const diffTage = tageZwischenIso(ausgestelltAm, faelligAm);
    const zahlungszielTage = diffTage !== null && diffTage >= 0 && diffTage <= 365 ? diffTage : 14;

    let id = nummer;
    if (bekannteIds.has(id)) {
      id = `bestand:${rRaum || "std"}:${mandantId}:${nummer}`;
    }
    if (bekannteIds.has(id)) continue;
    bekannteIds.add(id);
    geseheneMandantNummern.add(dedupKey);

    const mandantObj = mandantenMap.get(mandantId) || null;
    const mandantName = textBereinigen(r.mandant || (mandantObj && mandantObj.name) || "", 200);
    const rabattCent = Math.max(0, euroZuCentSicher(r.rabattBetrag) ?? 0);
    const positionen = positionenAusBestandFuerZahlung(
      r.positionen,
      nettoCent,
      rabattCent,
      nummer,
      textBereinigen(r.zeitraum, 60) || monat,
    );

    rechnungen.push({
      id,
      rechnungsNummer: nummer,
      mandantId,
      ...(mandantName ? { mandantName } : {}),
      ...(rRaum ? { raum: rRaum } : {}),
      ...(monat ? { abrechnungsMonat: monat } : {}),
      ausgestelltAm,
      faelligAm,
      zahlungszielTage,
      nettoCent,
      mwstCent,
      ustSatzProzent,
      bruttoCent,
      waehrung: "EUR",
      positionen,
      istEntwurf: false,
      istTestrechnung: false,
      quelle: "bestand",
    });

    const storno = stornoMap.get(`${rRaum}\0${mandantId}\0${nrNorm}`)
      || (!rRaum ? stornoMap.get(`\0${mandantId}\0${nrNorm}`) : null)
      || null;
    if (storno) {
      const stornoNr = textBereinigen(typeof storno.nummer === "string" ? storno.nummer : "", 80) || `STORNO-${nummer}`;
      const stornoDatum = datumGueltig(storno.datum) || ausgestelltAm;
      korrekturBelege.push({
        id: `bestand-storno:${rRaum || "std"}:${mandantId}:${stornoNr}`,
        korrekturNummer: stornoNr,
        ursprungsRechnungId: id,
        ursprungsNummer: nummer,
        mandantId,
        ...(rRaum ? { raum: rRaum } : {}),
        art: "storno",
        datum: stornoDatum,
        betragNettoCent: nettoCent,
        betragSteuerCent: mwstCent,
        betragBruttoCent: bruttoCent,
        waehrung: "EUR",
        grund: `Storno-Gegenbuchung ${stornoNr} aus Bestandsrechnungsausgang`,
        quelle: "bestand",
      });
    }
  }

  return { rechnungen, korrekturBelege };
}

function trackBSaldoStatusEinfach(r, abrZustand, heuteTag) {
  const belege = abrZustand && Array.isArray(abrZustand.korrekturBelege)
    ? abrZustand.korrekturBelege.filter((b) => istObjekt(b) && String(b.ursprungsRechnungId) === String(r.id))
    : [];
  if (belege.some((b) => b.art === "storno")) return "storniert";

  let korrekturBrutto = 0;
  for (const b of belege) {
    if (Number.isSafeInteger(b.betragBruttoCent)) korrekturBrutto += Math.abs(b.betragBruttoCent);
  }
  const buchungen = abrZustand && Array.isArray(abrZustand.buchungen)
    ? abrZustand.buchungen.filter((b) => istObjekt(b) && String(b.rechnungId) === String(r.id))
    : [];
  let eingegangen = 0;
  let erstattet = 0;
  let ruecklast = 0;
  let gebuehren = 0;
  let letztesNegativ = null;
  for (const b of buchungen) {
    const w = Number.isSafeInteger(b.betragCent) ? b.betragCent : 0;
    if (b.art === "zahlung") { eingegangen += w; letztesNegativ = null; }
    else if (b.art === "erstattung") { erstattet += w; letztesNegativ = "erstattung"; }
    else if (b.art === "ruecklastschrift") { ruecklast += w; letztesNegativ = "ruecklastschrift"; }
    else if (b.art === "gebuehren") { gebuehren += w; }
  }
  const effektivBrutto = Math.max(0, (Number.isSafeInteger(r.bruttoCent) ? r.bruttoCent : 0) - korrekturBrutto);
  const forderung = effektivBrutto + gebuehren;
  const nettoBezahlt = eingegangen - erstattet - ruecklast;
  const offen = Math.max(0, forderung - Math.max(0, nettoBezahlt));

  if (r.istEntwurf === true) return "entwurf";
  if ((letztesNegativ === "ruecklastschrift" || r.ruecklastschriftOffen === true) && offen > 0) return "ruecklastschrift";
  if (forderung === 0 || nettoBezahlt >= forderung) return "bezahlt";
  if (r.istTestrechnung !== true && datumGueltig(heuteTag) && datumGueltig(r.faelligAm) && r.faelligAm < heuteTag) {
    return "ueberfaellig";
  }
  return "offen";
}

/**
 * @param {any} r
 * @param {any} abrZustand
 * @param {string} heuteTag
 * @param {any} [legacyZahlung]
 * @returns {Record<string, any>}
 */
function trackBZuZahlungsstatusEintrag(r, abrZustand, heuteTag, legacyZahlung = null) {
  const status = trackBSaldoStatusEinfach(r, abrZustand, heuteTag);
  const mandantId = textBereinigen(String(r.mandantId ?? ""), 120);
  const legacyOk = istObjekt(legacyZahlung)
    && textBereinigen(String(legacyZahlung.mandantId ?? ""), 120) === mandantId
    && raeumeKompatibel(r.raum, legacyZahlung.raum)
    ? legacyZahlung
    : null;

  const nummer = kanonischeRechnungsNummer(r);
  const datum = datumGueltig(r.ausgestelltAm) || (legacyOk && datumGueltig(legacyOk.datum)) || "";
  const faelligAm = datumGueltig(r.faelligAm) || (legacyOk && datumGueltig(legacyOk.faelligAm)) || datum;
  const abrechnungsMonat = monatGueltig(r.abrechnungsMonat)
    || (legacyOk && monatGueltig(legacyOk.abrechnungsMonat))
    || (datum ? datum.slice(0, 7) : "");
  const raum = textBereinigen(r.raum || (legacyOk && legacyOk.raum) || "", 120);

  const bruttoCent = Number.isSafeInteger(r.bruttoCent) ? r.bruttoCent : 0;
  const nettoCent = Number.isSafeInteger(r.nettoCent) ? r.nettoCent : bruttoCent;
  const mwstCent = Number.isSafeInteger(r.mwstCent)
    ? r.mwstCent
    : Math.max(0, bruttoCent - nettoCent);
  const steuersatz = steuersatzKanonisch(r, nettoCent, mwstCent);
  const positionen = legacyOk && Array.isArray(legacyOk.positionen) && legacyOk.positionen.length > 0
    ? legacyOk.positionen
    : positionenAusTrackBFuerZahlung(r.positionen, nettoCent, nummer, abrechnungsMonat);

  const sumPosCent = positionen.reduce((s, p) => s + Math.round((Number(p.betragEuro) || 0) * 100), 0);
  const rabattCent = sumPosCent > nettoCent ? sumPosCent - nettoCent : 0;

  let letzteRuecklastschrift = legacyOk && istObjekt(legacyOk.letzteRuecklastschrift)
    ? legacyOk.letzteRuecklastschrift
    : null;
  if (!letzteRuecklastschrift && status === "ruecklastschrift" && abrZustand && Array.isArray(abrZustand.buchungen)) {
    const rl = [...abrZustand.buchungen]
      .reverse()
      .find((b) => istObjekt(b) && String(b.rechnungId) === String(r.id) && b.art === "ruecklastschrift");
    if (rl) {
      letzteRuecklastschrift = {
        id: String(rl.id || rl.ereignisId || `rl-${r.id}`),
        datum: datumGueltig(rl.datum) || datum,
        grundcode: textBereinigen(rl.rohCode || rl.rCode || "sonstige", 20) || "sonstige",
        rTransaktionscode: textBereinigen(rl.rCode || rl.rohCode || "sonstige", 20) || "sonstige",
        gebuehrCent: Number.isSafeInteger(rl.gebuehrenCent) ? rl.gebuehrenCent : 0,
        hinweis: textBereinigen(rl.notiz || rl.addtlInf || "", 240),
        mahnstatus: "hinweis_entwurf",
        mandatWiderrufenZuPruefen: false,
        mandatSperrGrund: null,
        erfasstAm: datumGueltig(rl.datum) || datum,
      };
    }
  }

  return {
    ...(legacyOk || {}),
    id: legacyOk && typeof legacyOk.id === "string" && legacyOk.id ? legacyOk.id : String(r.id || nummer),
    rechnungsNummer: nummer,
    mandantId,
    mandantName: textBereinigen(
      r.mandantName || (legacyOk && legacyOk.mandantName) || mandantId,
      200,
    ) || mandantId,
    ...(raum ? { raum } : {}),
    abrechnungsMonat,
    datum,
    faelligAm,
    status,
    istTestrechnung: r.istTestrechnung === true,
    anbieter: legacyOk && typeof legacyOk.anbieter === "string" && legacyOk.anbieter
      ? legacyOk.anbieter
      : "rechnung",
    mahnstatus: legacyOk && typeof legacyOk.mahnstatus === "string" && legacyOk.mahnstatus
      ? legacyOk.mahnstatus
      : "keine",
    letzteRuecklastschrift,
    ruecklastschriften: legacyOk && Array.isArray(legacyOk.ruecklastschriften) ? legacyOk.ruecklastschriften : [],
    positionen,
    zwischensummeEuro: centZuEuro(nettoCent + rabattCent),
    rabattBetragEuro: centZuEuro(rabattCent),
    rabattText: (legacyOk && legacyOk.rabattText) || null,
    nettoEuro: centZuEuro(nettoCent),
    steuersatz,
    steuerEuro: centZuEuro(mwstCent),
    bruttoEuro: centZuEuro(bruttoCent),
    ...(typeof r.kulanzVerlaengertBis === "string" && r.kulanzVerlaengertBis
      ? { kulanzVerlaengertBis: r.kulanzVerlaengertBis }
      : (legacyOk && typeof legacyOk.kulanzVerlaengertBis === "string" ? { kulanzVerlaengertBis: legacyOk.kulanzVerlaengertBis } : {})),
    ...(legacyOk && typeof legacyOk.preisversion === "string" && legacyOk.preisversion
      ? { preisversion: legacyOk.preisversion }
      : {}),
    quelle: r.quelle === "bestand" ? "bestand" : "abrechnung",
  };
}

/**
 * Führt `zahlung:zustand`, Track B (`abrZustand`) und (für Kundenrollen oder bei
 * `einschliesslichBestand: true`) `bestand.rechnungen` dubletten- und verlustfrei
 * für `/api/zahlungsstatus`, `/api/zahlungsstatus/rechnung-html` und Verzugsprüfungen
 * unter strikter Mandanten- und Raumtrennung zusammen.
 * @param {{
 *   zahlungRechnungen?: any[],
 *   abrZustand?: any,
 *   bestandRechnungen?: any[],
 *   mandanten?: any[],
 *   raum?: string,
 *   heute?: string,
 *   einschliesslichBestand?: boolean,
 * }} [opt]
 * @returns {any[]}
 */
export function kanonischeZahlungsstatusRechnungenZusammenfuehren({
  zahlungRechnungen = [],
  abrZustand = null,
  bestandRechnungen = [],
  mandanten = [],
  raum = "",
  heute = "",
  einschliesslichBestand = false,
} = {}) {
  const zahlungListe = Array.isArray(zahlungRechnungen) ? zahlungRechnungen.filter(istObjekt) : [];
  const trackBListe = istObjekt(abrZustand) && Array.isArray(abrZustand.rechnungen)
    ? abrZustand.rechnungen.filter((r) => istObjekt(r) && (einschliesslichBestand || r.quelle !== "bestand"))
    : [];

  let bestandProj = { rechnungen: [], korrekturBelege: [] };
  if (einschliesslichBestand && Array.isArray(bestandRechnungen) && bestandRechnungen.length > 0) {
    const vorhandeneIds = new Set([
      ...zahlungListe.map((z) => String(z.id || "")),
      ...trackBListe.map((r) => String(r.id || "")),
    ].filter(Boolean));
    bestandProj = bestandRechnungenZuTrackBEintraegen(bestandRechnungen, {
      raum,
      mandanten,
      vergebeneIds: vorhandeneIds,
    });
  }

  if (trackBListe.length === 0 && bestandProj.rechnungen.length === 0) {
    return [...zahlungListe];
  }

  const zahlungNachId = new Map();
  const zahlungNachNummer = new Map();
  for (const z of zahlungListe) {
    const mid = textBereinigen(String(z.mandantId ?? ""), 120);
    if (!mid) continue;
    const idNorm = normSchluessel(String(z.id ?? ""));
    const nrNorm = normSchluessel(String(z.rechnungsNummer ?? ""));
    if (idNorm) {
      const k = `${mid}\0${idNorm}`;
      if (!zahlungNachId.has(k)) zahlungNachId.set(k, []);
      zahlungNachId.get(k).push(z);
    }
    if (nrNorm) {
      const k = `${mid}\0${nrNorm}`;
      if (!zahlungNachNummer.has(k)) zahlungNachNummer.set(k, []);
      zahlungNachNummer.get(k).push(z);
    }
  }

  const verbrauchteZahlungen = new Set();
  const geseheneMandantNummern = new Set();
  const aus = [];

  for (const r of trackBListe) {
    const mid = textBereinigen(String(r.mandantId ?? ""), 120);
    const nr = kanonischeRechnungsNummer(r);
    if (!mid || !nr) continue;
    const idNorm = normSchluessel(String(r.id ?? ""));
    const nrNorm = normSchluessel(nr);
    const rRaum = textBereinigen(r.raum, 120);
    const dedupKey = `${rRaum}\0${mid}\0${nrNorm}`;
    if (geseheneMandantNummern.has(dedupKey)) continue;

    const kandidaten = [
      ...(idNorm ? (zahlungNachId.get(`${mid}\0${idNorm}`) || []) : []),
      ...(nrNorm ? (zahlungNachNummer.get(`${mid}\0${nrNorm}`) || []) : []),
    ];
    const passendLegacy = kandidaten.find((z) => !verbrauchteZahlungen.has(z) && raeumeKompatibel(rRaum, z.raum)) || null;
    if (passendLegacy) verbrauchteZahlungen.add(passendLegacy);

    aus.push(trackBZuZahlungsstatusEintrag(r, abrZustand, heute, passendLegacy));
    geseheneMandantNummern.add(dedupKey);
    if (!rRaum) geseheneMandantNummern.add(`\0${mid}\0${nrNorm}`);
  }

  for (const z of zahlungListe) {
    if (verbrauchteZahlungen.has(z)) continue;
    const mid = textBereinigen(String(z.mandantId ?? ""), 120);
    const nrNorm = normSchluessel(kanonischeRechnungsNummer(z));
    const zRaum = textBereinigen(z.raum, 120);
    if (mid && nrNorm) {
      geseheneMandantNummern.add(`${zRaum}\0${mid}\0${nrNorm}`);
      if (!zRaum) geseheneMandantNummern.add(`\0${mid}\0${nrNorm}`);
    }
    aus.push(z);
  }

  if (bestandProj.rechnungen.length > 0) {
    const hilfsZustand = {
      rechnungen: bestandProj.rechnungen,
      korrekturBelege: bestandProj.korrekturBelege,
      buchungen: [],
    };
    for (const br of bestandProj.rechnungen) {
      const mid = textBereinigen(String(br.mandantId ?? ""), 120);
      const nrNorm = normSchluessel(kanonischeRechnungsNummer(br));
      const bRaum = textBereinigen(br.raum, 120);
      if (!mid || !nrNorm) continue;
      const bereichsBelegt = geseheneMandantNummern.has(`${bRaum}\0${mid}\0${nrNorm}`)
        || geseheneMandantNummern.has(`\0${mid}\0${nrNorm}`);
      if (bereichsBelegt) continue;
      geseheneMandantNummern.add(`${bRaum}\0${mid}\0${nrNorm}`);
      aus.push(trackBZuZahlungsstatusEintrag(br, hilfsZustand, heute, null));
    }
  }

  return aus;
}
