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
  "revision": "R3",
  "pruefsummeAngezeigt": "59a408a3",
  "angezeigtSha256": "59a408a3d1aeeb8eb693b4833108ea2fdde4d23d6503d1fa4cf9287fcf17e1f3",
  "rechtstextStand": "R3-59a408a3",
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
      "bytes": 4584,
      "sha256": "e019099b9ad0c3420d72ca68097cb4c3f64b93ed2419e438f62ea5312e8168ed",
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
          "zeile": 56,
          "spalte": 142,
          "art": "OFFEN",
          "marke": "[OFFEN: persönliche Abzeichnung bei Gewerbeanmeldung nach § 14 GewO]"
        },
        {
          "zeile": 57,
          "spalte": 103,
          "art": "OFFEN",
          "marke": "[OFFEN: Testanruf durch Betreiber nicht protokolliert]"
        },
        {
          "zeile": 58,
          "spalte": 51,
          "art": "OFFEN",
          "marke": "[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen]"
        },
        {
          "zeile": 58,
          "spalte": 542,
          "art": "OFFEN",
          "marke": "[OFFEN: steuerliche/registerrechtliche Rückmeldung nach ELSTER-Erfassung ausstehend]"
        },
        {
          "zeile": 59,
          "spalte": 220,
          "art": "OFFEN",
          "marke": "[OFFEN: interne Betreiber-Abschlussprüfung ohne externe Rechtsberatung]"
        }
      ]
    },
    "datenschutz": {
      "id": "datenschutz",
      "datei": "rechtliches/datenschutz.md",
      "bytes": 33766,
      "sha256": "1323fff430c489fa0571c5d5824e38f0db392e7d6fc929733fd06cfb1fb99700",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 4,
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
          "spalte": 3410,
          "art": "OFFEN",
          "marke": "[OFFEN: kontobezogener Einbeziehungsbeleg und Annahmedatum]"
        },
        {
          "zeile": 96,
          "spalte": 3878,
          "art": "OFFEN",
          "marke": "[OFFEN: tatsächliche Empfänger, Länder, Fernzugriffe und EWR-only-Frage]"
        }
      ]
    },
    "agb": {
      "id": "agb",
      "datei": "rechtliches/agb.md",
      "bytes": 31233,
      "sha256": "bdf31c4ab6a19658beb6c7f296f4378f2fdd605ff824935f6de6a9a83688572e",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 18,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 30,
          "spalte": 2716,
          "art": "OFFEN",
          "marke": "[OFFEN: Google-AVV-Annahmedatum, dienstspezifische §-11.2-Unterauftragnehmerliste und EWR-only-Nachweis]"
        },
        {
          "zeile": 44,
          "spalte": 562,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-15 Preisblatt, Tarife und Abrechnungseinheit.]"
        },
        {
          "zeile": 44,
          "spalte": 624,
          "art": "OFFEN",
          "marke": "[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; steuerliche Rechnungsangaben nach ELSTER-Erfassung]"
        },
        {
          "zeile": 46,
          "spalte": 3227,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-15 finale kommerzielle Freigabe des Preisblatts.]"
        },
        {
          "zeile": 52,
          "spalte": 2094,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-17 Laufzeit, Kündigung und anteilige Abrechnung bei Jahresvorauszahlung.]"
        },
        {
          "zeile": 64,
          "spalte": 5,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-17 Kündigungsfrist und Mindestlaufzeit; Altbestand: ein Monat zum Monatsende.]"
        },
        {
          "zeile": 74,
          "spalte": 393,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-22 Soll später eine Verfügbarkeitszusage (Messpunkt, Messperiode, Wartungsfenster, Ausnahmen, Rechtsfolgen) vereinbart werden? Ohne Entscheidung bleibt es bei keiner Zusage.]"
        },
        {
          "zeile": 96,
          "spalte": 52,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-11 erreichbarer Meldeweg]"
        },
        {
          "zeile": 104,
          "spalte": 28,
          "art": "ENTWURF",
          "marke": "nicht vertragsreif"
        },
        {
          "zeile": 104,
          "spalte": 76,
          "art": "PLATZHALTER",
          "marke": "Platzhalter"
        },
        {
          "zeile": 108,
          "spalte": 5,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-18 Haftung bei einfacher Fahrlässigkeit, insbesondere Haftungsdeckel. Der Altbestand nannte das Zwölffache des Monatsentgelts, den Ausschluss der verschuldensunabhängigen Haftung für anfängliche Mängel nach § 536a Abs. 1 BGB und eine Beschränkung der Haftung für Datenverlust. Alle drei Klauseln sind im Unternehmerverkehr kontrollfähig, insbesondere bei Kardinalpflichten, und werden hier nicht ungeprüft übernommen.]"
        },
        {
          "zeile": 126,
          "spalte": 22,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-19 Mechanismus, Ankündigungsfrist (Altbestand: drei Monate zum Monatsende), Sonderkündigungsrecht]"
        },
        {
          "zeile": 134,
          "spalte": 1253,
          "art": "OFFEN",
          "marke": "[OFFEN: IONOS-Antwort zu Replikatstandorten und endgültiger Löschung, OP-10]"
        },
        {
          "zeile": 134,
          "spalte": 1333,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-20 Fristen für Herausgabe und Löschung nach Vertragsende; sie sind mit Datenschutzrecht, Weisung und gegebenenfalls Data Act (VO (EU) 2023/2854, insb. Art. 25/29; ab 12.01.2027 0,00 € Wechselentgelt, Anwendbarkeit offen) zu vereinbaren und nur zuzusagen, wenn der Löschweg belegt ist.]"
        },
        {
          "zeile": 144,
          "spalte": 291,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-24 Findet eine solche Auswertung statt (ja oder nein)? Bei „nein“ entfällt dieser Absatz.]"
        },
        {
          "zeile": 150,
          "spalte": 66,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-21 Ort]"
        },
        {
          "zeile": 150,
          "spalte": 174,
          "art": "OFFEN",
          "marke": "[OFFEN: Kaufmannseigenschaft des Einzelunternehmens]"
        }
      ]
    },
    "avv": {
      "id": "avv",
      "datei": "rechtliches/auftragsverarbeitung.md",
      "bytes": 39501,
      "sha256": "c0519a51317e56fea4caf6d9647002d386f19f87494a5ca38263c65f801bbbf2",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 24,
      "fundstellen": [
        {
          "zeile": 3,
          "spalte": 3,
          "art": "ENTWURF",
          "marke": "Status: ENTWURF"
        },
        {
          "zeile": 3,
          "spalte": 987,
          "art": "OFFEN",
          "marke": "[OFFEN: …]"
        },
        {
          "zeile": 33,
          "spalte": 139,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-24 Bestätigung, dass auch keine aggregierten Kennzahlen aus Kundendaten erzeugt werden.]"
        },
        {
          "zeile": 69,
          "spalte": 230,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-10 Zugriffsberechtigte Personen auf den Produktionsserver und ihre Verpflichtung auf Vertraulichkeit.]"
        },
        {
          "zeile": 83,
          "spalte": 116,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-23 Ankündigungsfrist; Vorschlag vier Wochen]"
        },
        {
          "zeile": 89,
          "spalte": 421,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12/B-13 Vertragliche Einbindung als weiterer Auftragsverarbeiter, Verarbeitungsorte einschließlich Support und Replikate sowie geltende Vertragsanlagen für die gebuchten Dienste bestätigen.]"
        },
        {
          "zeile": 91,
          "spalte": 317,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Support- und Konzernzugriffe aus Drittländern laut IONOS-Unterlagen.]"
        },
        {
          "zeile": 93,
          "spalte": 1403,
          "art": "OFFEN",
          "marke": "[OFFEN: Google-AVV-Annahmedatum und Einbeziehungsbeleg]"
        },
        {
          "zeile": 93,
          "spalte": 1814,
          "art": "OFFEN",
          "marke": "[OFFEN: Google-Antwort zu Unterauftragnehmern und Transferpfaden]"
        },
        {
          "zeile": 103,
          "spalte": 192,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-11 erreichbarer Meldeweg]"
        },
        {
          "zeile": 105,
          "spalte": 245,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-11 Soll die 24-Stunden-Erstinformation zugesagt werden? Sie ist nur zusagefähig, wenn Rufbereitschaft, Meldeweg und Übung belegt sind (siehe `tom-register.md` T-17).]"
        },
        {
          "zeile": 113,
          "spalte": 50,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-23 Prüfungsfrist; Vorschlag vier Wochen]"
        },
        {
          "zeile": 121,
          "spalte": 836,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-20 Fristen entscheiden. Der Altbestand sah 30 Tage Herausgabe und 60 Tage bis zur Löschung vor (nur als Ziel für aktive Daten abbildbar); zusagen nur, wenn die Löschung technisch belegt ist (`loeschkonzept.md`). Wechselrechte nach Data Act (VO (EU) 2023/2854, insb. Art. 25/29; ab 12.01.2027 0,00 € Wechselentgelt, Anwendbarkeit offen) sind zu beachten. Eine Zusage „Sicherungskopien binnen 60 Tagen“ ist mit der Aufbewahrung der restic-Sicherung (bis zu 12 monatliche Stände) nicht vereinbar und wird deshalb nicht gegeben, solange Technik und Zusage nicht übereinstimmen.]"
        },
        {
          "zeile": 141,
          "spalte": 737,
          "art": "OFFEN",
          "marke": "[OFFEN: Live-Logfeld-Inventar und Rotation nach BE-04/BE-13 Nr. 12]"
        },
        {
          "zeile": 141,
          "spalte": 808,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: Roh-IP-Inventar je Ebene mit Feldern und Aufbewahrung (B-13: Caddy auf dem Server, Hoster).]"
        },
        {
          "zeile": 147,
          "spalte": 463,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Verbindliche TOM-Nachweise für die gebuchten Dienste und den Geltungsbereich der Maßnahmen.]"
        },
        {
          "zeile": 165,
          "spalte": 553,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Genaue Speicher- und Replikatstandorte, Löschablauf, Vollständigkeit des Sicherungsumfangs und externe Wiederherstellungsprobe.]"
        },
        {
          "zeile": 193,
          "spalte": 368,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Dienstbezogene Vertragskette und tatsächliche Zugriffsorte bestätigen; 8 Rückfragen am 29.12.2026 00:02 CET an IONOS versandt, bislang keine Eingangsbestätigung, kein Ticket und keine Antwort.]"
        },
        {
          "zeile": 193,
          "spalte": 581,
          "art": "OFFEN",
          "marke": "[OFFEN: IONOS-Antwort zu den 8 Rückfragen (OP-10): Rollenkette, Mail-/Backup-/Log-/Replikatländer, Supportzugriffe, endgültige Löschung, Ziff. 12.6, Art.-9-Eignung]"
        },
        {
          "zeile": 199,
          "spalte": 147,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Speicherstandorte einschließlich Replikaten]"
        },
        {
          "zeile": 201,
          "spalte": 197,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Wird Webmail genutzt?]"
        },
        {
          "zeile": 211,
          "spalte": 2324,
          "art": "OFFEN",
          "marke": "[OFFEN: Rechnungsbeleg, Annahmedatum und DPA-§-11.2-Liste]"
        },
        {
          "zeile": 213,
          "spalte": 340,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-09 weitergehende allgemeine Störungsalarmierung (Webhook, Totmannschalter)]"
        },
        {
          "zeile": 215,
          "spalte": 422,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-10 Wer hat Zugriff auf den Produktionsserver? Wartungs- und Entwicklungszugriffe werden vor der Verarbeitung echter Beschäftigtendaten geregelt (Maßnahme T-24).]"
        }
      ]
    },
    "vvz": {
      "id": "vvz",
      "datei": "rechtliches/verarbeitungsverzeichnis.md",
      "bytes": 21573,
      "sha256": "58336afa64a917ac8038669aaa735411f9d7914603da999a87b833d907cb272e",
      "platzhalterFrei": false,
      "offeneMarkenAnzahl": 19,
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
          "zeile": 20,
          "spalte": 509,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Abgleich mit den IONOS-Vertragsunterlagen; 8 Rückfragen am 29.12.2026 00:02 CET an IONOS versandt, bislang keine Eingangsbestätigung, kein Ticket und keine Antwort.]"
        },
        {
          "zeile": 37,
          "spalte": 33,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Support- und Konzernzugriffe von IONOS; B-13 Speicherstandorte einschließlich Replikaten der Acronis-Sicherung nicht bestätigt]"
        },
        {
          "zeile": 37,
          "spalte": 180,
          "art": "OFFEN",
          "marke": "[OFFEN: IONOS-Antwort zu den 8 Rückfragen (OP-10)]"
        },
        {
          "zeile": 38,
          "spalte": 728,
          "art": "OFFEN",
          "marke": "[OFFEN: Live-Logfeld-Inventar und Rotation des Reverse-Proxys nach BE-04/BE-13 Nr. 12]"
        },
        {
          "zeile": 38,
          "spalte": 834,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-13 Felder und Fristen]"
        },
        {
          "zeile": 60,
          "spalte": 229,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-12 Wird Webmail genutzt?]"
        },
        {
          "zeile": 72,
          "spalte": 770,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-08 Speicherdauer der Eingaben im Demobetrieb]"
        },
        {
          "zeile": 82,
          "spalte": 159,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-05 Steuerberatung]"
        },
        {
          "zeile": 82,
          "spalte": 326,
          "art": "OFFEN",
          "marke": "[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; Steuernummer/W-IdNr. und Steuerberatung nach ELSTER]"
        },
        {
          "zeile": 93,
          "spalte": 78,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-05 Steuerberatung]"
        },
        {
          "zeile": 93,
          "spalte": 290,
          "art": "OFFEN",
          "marke": "[OFFEN: USt-IdNr. nach amtlicher Zuteilung eintragen; Bank-/SEPA-Anbindung (OP-16) und Steuerberatung]"
        },
        {
          "zeile": 104,
          "spalte": 350,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-09 weitergehende allgemeine Störungsalarmierung]"
        },
        {
          "zeile": 105,
          "spalte": 52,
          "art": "OFFEN",
          "marke": "[OFFEN: Log-Aufbewahrung und Rotation inkl. cron.log nach OP-14 sowie Caddy-JSON-Protokolle siehe A1 / BE-04/BE-13 Nr. 12]"
        },
        {
          "zeile": 114,
          "spalte": 226,
          "art": "ZU_KLAEREN",
          "marke": "[ZU_KLAEREN: B-10 Wer hat Zugriff auf den Produktionsserver? Wartungs- und Entwicklungszugriffe werden vor der Verarbeitung echter Beschäftigtendaten geregelt; der Drittlandbezug des Entwicklungswerkzeugs ist nicht bewertet (siehe `tom-register.md` T-24)]"
        },
        {
          "zeile": 157,
          "spalte": 3018,
          "art": "OFFEN",
          "marke": "[OFFEN: Einbeziehungsbeleg und Annahmedatum]"
        },
        {
          "zeile": 157,
          "spalte": 3317,
          "art": "OFFEN",
          "marke": "[OFFEN: konkrete Empfänger, Länder, Fernzugriffe und EWR-only-Frage]"
        }
      ]
    }
  }
});
