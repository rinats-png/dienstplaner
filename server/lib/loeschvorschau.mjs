/* ==========================================================================
   LÖSCHVORSCHAU (W14) — was nimmt /api/raum-loeschen mit, und was für ein Raum ist das?

   Rein lesend. Die Löschung selbst bleibt in raumloeschung.mjs; hier entsteht kein Löschweg.

   Art des Raums, nur aus dem, was der Server selbst weiß:
     demo   Kennung „demo-…“, mindestens ein Demozugang, kein Zugang und keine Mitgliedschaft außerhalb der Demo
     test   Kennung „t-…“ (nur /starten bildet sie), ein selbst angelegter Betrieb, ALLE Betriebe in der Testphase
     kunde  alles andere — auch alles, was sich nicht vollständig lesen lässt
   Der Status „test“ allein zählt nicht: Jeder neu eingerichtete Betrieb startet so (testraum.mjs).

   `stand` bindet die Bestätigung an genau diese Vorschau: Art, Daten (ETag von Kern, Monaten, Standvermerken,
   Journal), Zugänge, Mitgliedschaften, Sicherungen und die übrigen Einträge. Nicht gebunden und nicht gezählt ist,
   was sich ohne Zutun eines Menschen im Raum laufend ändert (Sitzungen, Sicherungsschlüssel, Versandvermerke,
   Zwischenstände) — es geht bei der Löschung mit.
   ========================================================================== */

import { createHash } from "node:crypto";
import { bestandKernLesenStreng, journalSchluessel } from "./bestand.mjs";
import { raeumeMitMandant, istEinzelRaum, eintragPasstZuRaum } from "./qa-raum.mjs";
import { FRIST_S9_HINWEIS, LOESCHUNG_DURCH_VERTRAGSENDE, VERTRAG_STATUS_ALLE, vertragPruefen } from "./vertragsstatus.mjs";
import { pilotRichtlinieLesen } from "./pilot-richtlinie-ablage.mjs";
import { f7bQuarantaenePraefix, altplanMappingsSchluesselRein } from "./mandant-schluessel.mjs";
import { preisverwaltungVertragKey } from "./preisverwaltung.mjs";
import { wachstumsschutzSchluessel } from "./wachstumsschutz.mjs";

const MANDANT_ID_MUSTER = /^[A-Za-z0-9._-]{1,120}$/;
const istEchterUtcTag = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Raum-Präfixe (<art>:<raum>:) je Zeile der Vorschau. Vollständigkeit gegen raumloeschung.mjs prüft w14-loeschvorschau.test.js. */
export const GEZAEHLT = Object.freeze({
  monatsstaende: ["scherbe"],
  sicherungen: ["sicherung"],
  plaene: ["planhistorie", "veroeffentlicht"],
  einsatznachweise: ["einsatznachweis"],
  rueckmeldungen: ["rueckmeldung"],
  weitere: ["stand", "journal-beiseite", "beiseite", "push", "zustellung", "unzustellbar", "mailbest", "importerledigt",
    "feedperson", "erstleitung-marke", "erstleitung-regime",
    "fruehere-kennungen", "einladungsstapel", "ausfallkette", "mitbestimmung", "branchenregelwerke"],
});
export const FLUECHTIG = Object.freeze(["zustellclaim", "zustellwarte", "zustellquote", "mailbestcode", "teilanfrage", "brist", "bragg", "aenderungsstand", "datenrettung",
  "ausfallwarte", "ausfallclaim", "ausfallmeta"]);
/* Schlüssel ohne Raum im Namen: am Feld des Eintrags erkannt, wie in raumloeschung.mjs. */
const NACH_FELD = [["feed:", "bestand"], ["identitaetsklaerung:", "raum"], ["personenverknuepfung:", "raum"], ["personentrennung:", "raum"],
  ["einladung:", "raum"], ["rueckrufweg:", "raum"], ["vertretung:", "raum"]];
const MIT_INHALT = new Set(["scherbe", "stand"]);

/** Die Eingabe, die die Löschung bestätigt. Ein Kundenraum verlangt mehr als den Raumnamen. */
export const bestaetigungFuer = (raum, art) => (art === "demo" || art === "test" ? raum : `KUNDENRAUM ${raum}`);

function artBestimmen(raum, { betriebe, unlesbar, demozugaenge, kundenzugaenge, mitgliedschaften }) {
  if (unlesbar.length) return ["kunde", "Nicht alles ist lesbar — nicht eindeutig als Demo- oder Testraum erkennbar."];
  if (raum.startsWith("demo-")) {
    if (kundenzugaenge || mitgliedschaften)
      return ["kunde", "Die Kennung beginnt mit „demo-“, der Raum hat aber Zugänge außerhalb der Demo."];
    /* Die Vorsilbe allein genügt nicht: Ein Kundenraum ohne jeden Zugang sähe sonst wie eine Demo aus. */
    if (!demozugaenge) return ["kunde", "Die Kennung beginnt mit „demo-“, der Raum hat aber keinen Demozugang."];
    return ["demo", "Kennung „demo-…“, nur Demozugänge."];
  }
  if (raum.startsWith("t-") && betriebe.some((m) => m.selbstAngelegt) && betriebe.every((m) => m.status === "test"))
    return ["test", "Selbst angelegter Testbetrieb (Kennung „t-…“), Testphase."];
  return ["kunde", "Nicht als Demo- oder Testraum gekennzeichnet."];
}

/**
 * @param {object} store  Store „centric"
 * @param {string} raum   geprüfter Raumname
 */
export async function loeschVorschau(store, raum) {
  /** @type {string[]} */ const unlesbar = [];
  /** @type {string[]} */ const abdruck = [];
  const vermerkeUnlesbar = (was) => { unlesbar.push(was); abdruck.push(`${was} unlesbar`); };

  const schluessel = async (praefix) => {
    try { return (await store.list({ prefix: praefix })).blobs.map((b) => b.key); }
    catch { vermerkeUnlesbar(`${praefix}*`); return []; }
  };
  const lesen = async (key) => {
    try { return await store.get(key, { type: "json" }); }
    catch { vermerkeUnlesbar(key); return null; }
  };
  /* Inhalt am ETag: false, wenn der Schlüssel fehlt. */
  const inhaltBinden = async (key) => {
    try {
      const m = await store.getMetadata(key);
      if (m) abdruck.push(`${key} ${m.etag}`);
      return !!m;
    } catch { vermerkeUnlesbar(key); return true; }
  };

  const umfang = { betriebe: 0, personen: 0, monatsstaende: 0, sicherungen: 0, zugaenge: 0, mitgliedschaften: 0,
    plaene: 0, einsatznachweise: 0, rueckmeldungen: 0, weitere: 0 };

  let altBestandVorhanden = false;
  for (const key of [`kern:${raum}`, `bestand:${raum}`, journalSchluessel(raum), `ersteinrichtung:${raum}`, `loeschung:${raum}`]) {
    if (await inhaltBinden(key)) {
      umfang.weitere++;
      if (key === `bestand:${raum}`) altBestandVorhanden = true;
    }
  }

  /** @type {Array<{name: string, status: string, personen: number, selbstAngelegt: boolean}>} */ let betriebe = [];
  /** @type {Set<string>} */ const mandantIds = new Set();
  /** @type {Map<string, any>} */ const kernMandantMap = new Map();
  const mandantIdsSammeln = (liste) => {
    for (const m of (Array.isArray(liste) ? liste : [])) {
      if (!m || typeof m !== "object") continue;
      const mid = typeof m.id === "string" ? m.id : (typeof m.id === "number" && Number.isFinite(m.id) ? String(m.id) : "");
      if (mid) {
        mandantIds.add(mid);
        if (!kernMandantMap.has(mid)) kernMandantMap.set(mid, m);
      }
    }
  };
  try {
    const gelesen = await bestandKernLesenStreng(store, raum);
    const kern = gelesen && gelesen.bestand;
    const mandanten = kern && Array.isArray(kern.mandanten) ? kern.mandanten : [];
    mandantIdsSammeln(mandanten);
    betriebe = mandanten.filter((m) => m && typeof m === "object")
      .map((m) => ({ name: typeof m.name === "string" ? m.name : "", status: typeof m.status === "string" ? m.status : "",
        personen: Array.isArray(m.personen) ? m.personen.length : 0, selbstAngelegt: m.selbstAngelegt === true }));
  } catch { vermerkeUnlesbar(`kern:${raum}`); }
  if (altBestandVorhanden) {
    const altBestand = await lesen(`bestand:${raum}`);
    if (altBestand && typeof altBestand === "object") mandantIdsSammeln(altBestand.mandanten);
  }
  umfang.betriebe = betriebe.length;
  umfang.personen = betriebe.reduce((n, m) => n + m.personen, 0);

  for (const [zeile, arten] of Object.entries(GEZAEHLT)) {
    for (const art of arten) {
      for (const key of await schluessel(`${art}:${raum}:`)) {
        umfang[zeile]++;
        if (MIT_INHALT.has(art)) await inhaltBinden(key);
        else abdruck.push(key);
      }
    }
  }

  /* Zugangscodes: einzeln abgelegte und die im Sammelblob. Ein unlesbarer Eintrag kann zu diesem Raum gehören. */
  const konten = new Map(Object.entries((await lesen("konten")) || {}));
  for (const key of await schluessel("konto:")) {
    const k = await lesen(key);
    if (k) konten.set(key.slice("konto:".length), k);
  }
  let demozugaenge = 0;
  let kundenzugaenge = 0;
  for (const [s, k] of [...konten].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!k || k.bestand !== raum) continue;
    umfang.zugaenge++;
    if (k.rolle !== "betreiber") { if (k.demo === true) demozugaenge++; else kundenzugaenge++; }
    abdruck.push(`konto ${s} ${k.rolle} ${k.demo === true} ${!!k.gesperrt}`);
  }

  const mitglieder = [...(await schluessel("mitglied:")).filter((k) => k.split(":").length === 3 && k.split(":")[2] === raum),
    ...(await schluessel(`raummitglied:${raum}:`))];
  abdruck.push(...mitglieder);
  /* Mitgliedschaft und Raumindex sind zwei Einträge derselben Person. */
  umfang.mitgliedschaften = new Set(mitglieder.map((k) => k.split(":")[k.startsWith("mitglied:") ? 1 : 2])).size;

  for (const [praefix, feld] of NACH_FELD) {
    for (const key of await schluessel(praefix)) {
      const v = await lesen(key);
      if (v && v[feld] === raum) { umfang.weitere++; abdruck.push(key); }
    }
  }
  const liste = await lesen("selbststarts");
  if (Array.isArray(liste) && liste.some((x) => x && x.raum === raum)) { umfang.weitere++; abdruck.push("selbststarts"); }

  /* C-04 (DSGVO Art. 17, rein lesend): mandantengebundene operative Schlüssel symmetrisch zu raumloeschung.mjs
     über die bestehenden Helper erfassen (Quarantäne, Altplan-Zuordnungen, Preisverträge, Wachstumsschutz).
     GoBD-Rechnungsdaten bleiben ausdrücklich unberührt und werden hier weder gelesen noch gezählt. */
  if (mandantIds.size) {
    const gueltig64 = (v) => /^[A-Za-z0-9._-]{1,64}$/.test(v) && !v.includes("..");
    const gueltig120 = (v) => /^[A-Za-z0-9_.-]{1,120}$/.test(v) && !v.includes("..");
    const einzelSchluesselBinden = async (key) => {
      const treffer = (await schluessel(key)).filter((k) => k === key);
      if (treffer.length) {
        umfang.weitere++;
        abdruck.push(key);
      }
    };
    for (const mandantId of [...mandantIds].sort()) {
      const mandantHash = createHash("sha256")
        .update(JSON.stringify([raum, mandantId]))
        .digest("hex")
        .slice(0, 24);
      const qKeys = (await schluessel(f7bQuarantaenePraefix(mandantHash))).sort();
      for (const key of qKeys) {
        umfang.weitere++;
        abdruck.push(key);
      }
      if (gueltig64(raum) && gueltig64(mandantId) && raum.length + mandantId.length + 18 <= 160) {
        await einzelSchluesselBinden(altplanMappingsSchluesselRein(raum, mandantId));
      }
      if (gueltig120(raum) && raum !== "." && gueltig120(mandantId)) {
        if (mandantId !== ".") await einzelSchluesselBinden(preisverwaltungVertragKey(raum, mandantId));
        await einzelSchluesselBinden(wachstumsschutzSchluessel(raum, mandantId));
      }
    }
  }

  /* S2-24 (rein lesend): Symmetrische fail-closed Vorschau zu raumloeschung.mjs für die 4 nicht GoBD-aufbewahrungspflichtigen
     operativen Depots. Fehlendes Raumfeld zählt nur bei eindeutiger Einzelraum-Zuordnung (`raeumeMitMandant` +
     `istEinzelRaum` + `eintragPasstZuRaum`); explizite fremde oder mehrdeutige Einträge sind auch vor Kaskaden geschützt.
     GoBD-Rechnungen in `abrechnung:buchhaltung:zustand` bleiben ausdrücklich unberührt. */
  {
    const einzelRaumCache = new Map();
    const istEindeutigerRaum = async (mid) => {
      if (!einzelRaumCache.has(mid)) {
        const raeume = await raeumeMitMandant(store, mid);
        einzelRaumCache.set(mid, istEinzelRaum(store, raeume, raum));
      }
      return einzelRaumCache.get(mid) === true;
    };
    const trifftDepot = async (e, raumFeld) => {
      if (!e || typeof e !== "object") return false;
      const rWert = typeof e[raumFeld] === "string" && e[raumFeld].trim() ? e[raumFeld].trim() : null;
      if (rWert) return rWert === raum;
      if (e.mandantId === null || e.mandantId === undefined) return false;
      const mid = String(e.mandantId);
      if (!mid || !mandantIds.has(mid)) return false;
      const norm = raumFeld === "raum" ? e : { ...e, raum: null };
      return eintragPasstZuRaum(norm, raum, mid, await istEindeutigerRaum(mid));
    };
    const trifftKaskade = async (e, raumFeld, idFeld, entfernteIds) => {
      if (!e || typeof e !== "object") return false;
      const rWert = typeof e[raumFeld] === "string" && e[raumFeld].trim() ? e[raumFeld].trim() : null;
      if (rWert) return rWert === raum;
      if (e.mandantId !== null && e.mandantId !== undefined && String(e.mandantId) !== "") {
        const mid = String(e.mandantId);
        if (!mandantIds.has(mid)) return false;
        const norm = raumFeld === "raum" ? e : { ...e, raum: null };
        return eintragPasstZuRaum(norm, raum, mid, await istEindeutigerRaum(mid));
      }
      return Boolean(e[idFeld] && entfernteIds.has(e[idFeld]));
    };
    const entfernteAngebote = new Set();
    const tw = await lesen("tarifwechsel:zustand");
    if (tw && typeof tw === "object" && !Array.isArray(tw)) {
      const mTreffer = tw.mandanten && typeof tw.mandanten === "object" && !Array.isArray(tw.mandanten)
        ? Object.entries(tw.mandanten).some(([k, v]) => k.startsWith(`${raum}::`) || (v && typeof v === "object" && v.bestand === raum))
        : false;
      const aTreffer = Array.isArray(tw.audit) && tw.audit.some((e) => e && typeof e === "object" && e.bestand === raum);
      if (mTreffer || aTreffer) { umfang.weitere++; abdruck.push("tarifwechsel:zustand"); }
    }
    const rab = await lesen("rabatte:zustand");
    if (rab && typeof rab === "object" && !Array.isArray(rab)) {
      const entfernteKonditionen = new Set();
      let kTreffer = false;
      for (const k of (Array.isArray(rab.konditionen) ? rab.konditionen : [])) {
        if (await trifftDepot(k, "raum")) {
          kTreffer = true;
          if (k && typeof k.id === "string" && k.id) entfernteKonditionen.add(k.id);
        }
      }
      let bTreffer = false;
      for (const b of (Array.isArray(rab.benachrichtigungen) ? rab.benachrichtigungen : [])) {
        if (await trifftKaskade(b, "raum", "konditionId", entfernteKonditionen)) { bTreffer = true; break; }
      }
      let aTreffer = false;
      for (const a of (Array.isArray(rab.audit) ? rab.audit : [])) {
        if (await trifftKaskade(a, "raum", "konditionId", entfernteKonditionen)) { aTreffer = true; break; }
      }
      if (kTreffer || bTreffer || aTreffer) { umfang.weitere++; abdruck.push("rabatte:zustand"); }
    }
    const ang = await lesen("grosskunden:angebote");
    if (ang && typeof ang === "object" && !Array.isArray(ang) && Array.isArray(ang.items)) {
      let angTreffer = false;
      for (const a of ang.items) {
        if (await trifftDepot(a, "mandantRaum")) {
          angTreffer = true;
          if (a && typeof a.id === "string" && a.id) entfernteAngebote.add(a.id);
        }
      }
      if (angTreffer) { umfang.weitere++; abdruck.push("grosskunden:angebote"); }
    }
    const wv = await lesen("grosskunden:wiedervorlagen");
    if (wv && typeof wv === "object" && !Array.isArray(wv) && Array.isArray(wv.items)) {
      let wvTreffer = false;
      for (const w of wv.items) {
        if (await trifftKaskade(w, "raum", "angebotId", entfernteAngebote)) { wvTreffer = true; break; }
      }
      if (wvTreffer) { umfang.weitere++; abdruck.push("grosskunden:wiedervorlagen"); }
    }
  }

  /* S-9 (nur lesend, ohne Änderung am Löschverhalten; bei unversehrten Verträgen bleibt `stand` unverändert,
     unlesbare oder ungültige Einträge fließen über vermerkeUnlesbar fail-closed in `stand` und `art = "kunde"` ein):
     Vertragsstatus-Einträge unter `vertrag:<raum>:` bleiben von raumLoeschen ausdrücklich unberührt; hier erscheinen
     nur Kennung, Status und ggf. validiertes UTC-Enddatum (ohne PII). */
  const vertraege = [];
  let vertraegeUnlesbar = 0;
  const vertragBereitsUnlesbar = new Set();
  const vertragPraefix = `vertrag:${raum}:`;
  let vertragKeys = [];
  try {
    vertragKeys = (await store.list({ prefix: vertragPraefix })).blobs.map((b) => b.key).sort();
  } catch {
    vertraegeUnlesbar += 1;
    vermerkeUnlesbar(`${vertragPraefix}*`);
  }
  for (const key of vertragKeys) {
    if (!key.startsWith(vertragPraefix)) continue;
    const mandantId = key.slice(vertragPraefix.length);
    if (!MANDANT_ID_MUSTER.test(mandantId) || /^\.+$/.test(mandantId)) {
      vertraegeUnlesbar += 1;
      vertragBereitsUnlesbar.add(key);
      vermerkeUnlesbar(key);
      continue;
    }
    try {
      const v = await store.get(key, { type: "json" });
      if (!v || typeof v !== "object" || Array.isArray(v)
        || v.raum !== raum || v.mandantId !== mandantId
        || vertragPruefen(v).ok !== true) {
        vertraegeUnlesbar += 1;
        vertragBereitsUnlesbar.add(key);
        vermerkeUnlesbar(key);
        continue;
      }
      const status = typeof v.status === "string" && VERTRAG_STATUS_ALLE.includes(v.status) ? v.status : "unbekannt";
      const vertragsendeAm = istEchterUtcTag(v.vertragsendeAm) ? v.vertragsendeAm : null;
      vertraege.push({ mandantId, status, vertragsendeAm });
    } catch {
      vertraegeUnlesbar += 1;
      vertragBereitsUnlesbar.add(key);
      vermerkeUnlesbar(key);
    }
  }

  /* L-01 (#30, rein lesend, ohne PII): Meldet je Betrieb, ob eine Pilot-Richtlinie eine Löschfreigabe verlangt.
     `stand` bleibt bei unversehrten Verträgen unverändert; korrupte Vertragsanker fließen fail-closed in `nichtLesbar` ein. */
  /** @type {Array<{mandantId: string, loeschberechtigte: Array<{id: string, kanal?: string}>, zweiterKontaktwegKanal: string|null}>} */
  const pilotRichtlinien = [];
  const alleRichtlinienMandanten = new Set([
    ...mandantIds,
    ...vertraege.map((vt) => vt.mandantId).filter((mid) => typeof mid === "string" && mid.length > 0),
  ]);
  for (const mandantId of [...alleRichtlinienMandanten].sort()) {
    const vertragKey = `${vertragPraefix}${mandantId}`;
    if (vertragBereitsUnlesbar.has(vertragKey)) continue;
    const pr = await pilotRichtlinieLesen(store, raum, mandantId, kernMandantMap.get(mandantId) || null);
    if (pr && pr.fehler) {
      vertraegeUnlesbar += 1;
      vertragBereitsUnlesbar.add(vertragKey);
      vermerkeUnlesbar(vertragKey);
      continue;
    }
    if (pr && pr.profil) {
      const loeschberechtigte = Array.isArray(pr.profil.loeschberechtigte)
        ? pr.profil.loeschberechtigte
          .filter((b) => b && typeof b === "object" && typeof b.id === "string" && b.id)
          .map((b) => ({
            id: b.id,
            ...(typeof b.kanal === "string" && b.kanal ? { kanal: b.kanal } : {}),
          }))
        : [];
      const zweiterKontaktwegKanal = typeof pr.profil.zweiterKontaktwegKanal === "string" && pr.profil.zweiterKontaktwegKanal
        ? pr.profil.zweiterKontaktwegKanal
        : null;
      pilotRichtlinien.push({ mandantId, loeschberechtigte, zweiterKontaktwegKanal });
    }
  }

  const [art, grund] = artBestimmen(raum, { betriebe, unlesbar, demozugaenge, kundenzugaenge, mitgliedschaften: mitglieder.length });
  const stand = createHash("sha256").update(JSON.stringify([1, raum, art, abdruck])).digest("hex");
  return {
    raum, art, echterKundenraum: art === "kunde", grund,
    betriebe: betriebe.map(({ name, status, personen }) => ({ name, status, personen })),
    umfang, nichtLesbar: unlesbar.length, stand, bestaetigung: bestaetigungFuer(raum, art),
    s9Hinweis: {
      loeschungDurchVertragsende: LOESCHUNG_DURCH_VERTRAGSENDE,
      hinweis: FRIST_S9_HINWEIS,
      vertraege,
      nichtLesbar: vertraegeUnlesbar,
    },
    pilotRichtlinie: {
      erforderlich: pilotRichtlinien.length > 0,
      mandanten: pilotRichtlinien,
    },
  };
}
