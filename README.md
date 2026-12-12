# Visitenkarten-Scanner

Web-App (PWA) zum Abfotografieren von Visitenkarten (1 oder 2 Seiten) oder zum Hochladen vorhandener Fotos aus der Mediathek. Die Daten werden ausgelesen und als Kontakt (vCard) ins Telefonbuch übernommen.

- Mit Anthropic API-Key (⚙︎ in der App): Auslesen über Claude, sehr genau. Key bleibt lokal im Browser.
- Ohne Key: Offline-Texterkennung per Tesseract.js plus Heuristik.
- iPhone: In Safari öffnen, Teilen > "Zum Home-Bildschirm". Nach "Als Kontakt speichern" erscheint die Kontaktvorschau, dort "Neuen Kontakt erstellen".
- Android: Teilen-Menü > Kontakte, oder die heruntergeladene .vcf öffnen.

Hosting: GitHub Pages (Branch main, Root).
