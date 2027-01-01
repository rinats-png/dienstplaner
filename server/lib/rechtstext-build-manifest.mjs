/* ==========================================================================
   GEBAUTES RECHTSTEXT-INTEGRITÄTSMANIFEST (P0 Bereich D — Sperren 12 & 13)

   Kanonischer Build-Abdruck der ausgelieferten Rechtstexte unter rechtliches/*.md
   sowie von RECHTSTEXT_STAND (src/lib/rechtstext-stand.js) und RECHTSTEXTE_ANGEZEIGT
   (src/rechtstexte-anzeige.js).

   Zweck:
   1. Im Quellbaum/CI gleicht server/lib/rechtstext-integritaet.mjs dieses Manifest
      live gegen die tatsächlichen Dateien auf der Platte ab (jeder Drift sperrt
      fail-closed und bricht die Pflichtprüfungen).
   2. Im schlanken Laufzeitcontainer (/app), der rechtliches/ nicht als Rohordner
      mitführt, stellt dieses verifizierte Manifest die echten SHA-256-Prüfsummen
      und sämtliche offenen Platzhalter-Fundstellen bereit.

   WICHTIG (§ 4): Keine erfundenen Freigaben, keine Platzhalter-Hashes!
   ========================================================================== */

const tiefEinfrieren = (wert) => {
  if (wert && typeof wert === "object") {
    for (const v of Object.values(wert)) tiefEinfrieren(v);
    Object.freeze(wert);
  }
  return wert;
};

export const RECHTSTEXT_BUILD_MANIFEST = tiefEinfrieren({
  "revision": "R3.9",
  "pruefsummeAngezeigt": "945d8e78",
  "angezeigtSha256": "945d8e78632a005eaddfcaea4ed635a88bb0712756a4358137e520105ace904c",
  "rechtstextStand": "R3.9-945d8e78",
  "angezeigt": [
    "impressum",
    "datenschutz"
  ],
  "pflichtEinwilligung": [
    "agb",
    "datenschutz"
  ],
  "pflichtUnterlagen": [
    "agb",
    "avv"
  ],
  "dokumente": {
    "impressum": {
      "id": "impressum",
      "datei": "rechtliches/impressum.md",
      "bytes": 4035,
      "sha256": "1002be679a48ca8292d95cef3343693dbb3e06803f91707194e0e0f2d5980dcb",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 6,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 32,
          "spalte": 61,
          "art": "OFFEN",
          "marke": "[OFFEN: Registerstand vor Veröffentlichung bestätigen und bei Eintragung hier Registergericht und Registernummer ergänzen.]"
        },
        {
          "zeile": 34,
          "spalte": 98,
          "art": "OFFEN",
          "marke": "[OFFEN: Nach Zuteilung hier die nach § 5 Abs. 1 Nr. 6 DDG anzugebende Umsatzsteuer-Identifikationsnummer oder Wirtschafts-Identifikationsnummer anhand des Bescheids ergänzen.]"
        },
        {
          "zeile": 56,
          "spalte": 3,
          "art": "OFFEN",
          "marke": "[OFFEN: Inhaber, Anschrift, Geschäftsbeginn und gegebenenfalls Zulassungs- oder Berufsangaben vor Veröffentlichung persönlich bestätigen.]"
        },
        {
          "zeile": 57,
          "spalte": 39,
          "art": "OFFEN",
          "marke": "[OFFEN: Erreichbarkeit der angegebenen Telefonnummer mit Datum und Ergebnis bestätigen (B-02).]"
        },
        {
          "zeile": 59,
          "spalte": 3,
          "art": "OFFEN",
          "marke": "[OFFEN: Anwendbarkeit von § 18 Abs. 2 MStV und § 36 VSBG sowie Pflichtangaben nach § 5 DDG für die freizugebende Fassung abschließend prüfen.]"
        }
      ]
    },
    "datenschutz": {
      "id": "datenschutz",
      "datei": "rechtliches/datenschutz.md",
      "bytes": 32760,
      "sha256": "3b6653f7b8d5ec273228d56898dff9780f06225e29212bb6bff0a8b02d21f930",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 3,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 36,
          "spalte": 513,
          "art": "OFFEN",
          "marke": "[OFFEN: vollständiges Logfeld-Inventar und Rotation des Reverse-Proxys]"
        },
        {
          "zeile": 96,
          "spalte": 885,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        }
      ]
    },
    "agb": {
      "id": "agb",
      "datei": "rechtliches/agb.md",
      "bytes": 24245,
      "sha256": "0b401179a5627d428d0e7be4caabb6bd168058db2b54cf092f54dafb1e9f30ba",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 1,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        }
      ]
    },
    "avv": {
      "id": "avv",
      "datei": "rechtliches/auftragsverarbeitung.md",
      "bytes": 37474,
      "sha256": "a6c94f14ca57671dbbb2307cb2786d761cfa215c889182e06dbb244207231ece",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 7,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 93,
          "spalte": 977,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        },
        {
          "zeile": 141,
          "spalte": 736,
          "art": "OFFEN",
          "marke": "[OFFEN: Für Proxy, Container und Hoster je Ebene Felder einschließlich Roh-IP, Zugriffsrollen, Rotation und tatsächliche Löschfrist dokumentieren.]"
        },
        {
          "zeile": 147,
          "spalte": 796,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Verbindliche TOM-Nachweise und ISO-27001-Bestätigung für die gebuchten Dienste sowie offene Antworten zu Q1, Q6 und Q8.]"
        },
        {
          "zeile": 165,
          "spalte": 1017,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Verbindliche geografische Speicher- und Replikatstandorte (Q4), maximale endgültige Löschdauer inkl. Replikaten (Q5), Auswirkungen der Supportzugriffseinschränkung (Q7) sowie OP-02/OP-03-Schlüssel- und Wiederherstellungsnachweis.]"
        },
        {
          "zeile": 193,
          "spalte": 777,
          "art": "OFFEN",
          "marke": "[OFFEN: IONOS-Antwort zu den verbleibenden 8 Fragen (Q1–Q8, versandt 29.12.2026 00:02 MEZ): Q1 Vertragskette (Art. 28 Abs. 2/4, Ziff. 1.1/4.1) & Ziff.-10.4-Abgleich, Q2 übrige Verarbeitungs-/Log-/Replikatländer, Q3 Drittland-/Supportzugriffe (Ziff. 4.3), Q4 geografische Acronis-Standorte inkl. Replikate, Q5 maximale Löschdauer inkl. Replikate (Ziff. 5.7/Governance), Q6 praktische Anwendung von Ziff. 12.6, Q7 Auswirkungen der Supportzugriffseinschränkung, Q8 besondere Datenkategorien nach Art. 9 DSGVO.]"
        },
        {
          "zeile": 199,
          "spalte": 204,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Verbindliche geografische Speicher- und Replikatstandorte (Q4) sowie maximale Löschdauer (Q5).]"
        }
      ]
    },
    "vvz": {
      "id": "vvz",
      "datei": "rechtliches/verarbeitungsverzeichnis.md",
      "bytes": 19636,
      "sha256": "5d75b3a63b5c2b626e549d4750f5b91b71dfc186ab157a9233907da0862ea6b0",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 9,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 3,
          "spalte": 1121,
          "art": "OFFEN",
          "marke": "[OFFEN: …]"
        },
        {
          "zeile": 17,
          "spalte": 259,
          "art": "OFFEN",
          "marke": "[OFFEN: abschließende DSB-Pflichtprüfung]"
        },
        {
          "zeile": 37,
          "spalte": 240,
          "art": "OFFEN",
          "marke": "[OFFEN: IONOS-Antwort zu Q1–Q8 (versandt 29.12.2026, 00:02 MEZ): Q1 Vertragskette & Ziff. 10.4, Q2 übrige Länder, Q3 Drittland-/Supportzugriffe, Q4 geografische Acronis-Standorte inkl. Replikate, Q5 maximale Löschdauer inkl. Replikate, Q6 Ziff. 12.6, Q7 Auswirkungen Supportzugriffseinschränkung, Q8 Art. 9 DSGVO.]"
        },
        {
          "zeile": 38,
          "spalte": 169,
          "art": "OFFEN",
          "marke": "[OFFEN: Für Caddy, Container und Hoster Feldliste einschließlich Roh-IP, Rotation und tatsächliche Vorhaltezeit dokumentieren.]"
        },
        {
          "zeile": 93,
          "spalte": 327,
          "art": "OFFEN",
          "marke": "[OFFEN: Vor erster Übermittlung beauftragte Stellen, Verträge und tatsächliche Zahlungswege je Dienst ergänzen.]"
        },
        {
          "zeile": 103,
          "spalte": 303,
          "art": "OFFEN",
          "marke": "[OFFEN: Speicherdauer je Nachweiszweck festlegen.]"
        },
        {
          "zeile": 106,
          "spalte": 52,
          "art": "OFFEN",
          "marke": "[OFFEN: Log-Aufbewahrung und Rotation inkl. cron.log nach OP-14 sowie Caddy-JSON-Protokolle siehe A1 / BE-04/BE-13 Nr. 12]"
        },
        {
          "zeile": 158,
          "spalte": 853,
          "art": "OFFEN",
          "marke": "[OFFEN: Kontobezogene Vertragskontinuität nach dem Abrechnungswechsel, tatsächliche weitere Empfänger, Aufgaben, Speicher- und Zugriffsländer, Löschgrenzen und Benachrichtigungskanal je Dienst belegen.]"
        }
      ]
    }
  }
});
