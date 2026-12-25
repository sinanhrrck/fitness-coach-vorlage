# Coach für Telegram (Vorlage)

Ein persönlicher Coach für einen gesünderen Lebensstil als Telegram-Bot: Ernährung, Training, Schlaf, Alltagsbewegung, Stress, Routinen und Vorsorge. Du schreibst mit ihm wie mit einem Personal Trainer. Er kennt dein Ziel, deinen Plan und deinen Verlauf, und alles landet in deiner eigenen App.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/sinanhrrck/fitness-coach-vorlage)

## Was der Coach kann

- **Dein Ziel:** zunehmen, abnehmen oder Gewicht halten. Er fragt es am Anfang ab.
- **Pläne:** Trainingsplan und Ernährungsplan, auf dich zugeschnitten, mit gerechneten Kalorien- und Makrozielen.
- **Essen tracken:** Foto schicken, er schätzt Kalorien und Protein und führt den Tagesstand.
- **Training, Gewicht, Schlaf, Körpermaße:** alles per Chat eintragen.
- **Gewohnheiten:** Der Coach legt mit dir kleine Gewohnheiten an, auch selbst definierte. Du hakst sie in der App ab, manche haken sich aus deinen Daten von selbst ab (Schlaf, Schritte, Protein, Training).
- **Erinnerungen:** zum Beispiel an Vorsorge-Termine.
- **Oura Ring (optional):** Schlaf, Erholung, Schritte und Stress kommen automatisch.
- **Meldet sich von selbst:** morgens, abends, vor dem Training, sonntags mit Wochenauswertung.
- **Eigene App:** Tagesstand, Gewohnheiten, Verlauf und Pläne. Sie lässt sich auf den Home-Bildschirm legen.

## Einrichtung in 15 Minuten (geht am Handy)

Am einfachsten mit Claude: Kopiere den Text aus [PROMPT.md](PROMPT.md) in einen Chat mit Claude. Claude führt dich Schritt für Schritt durch.

Oder selbst:

1. **Telegram-Bot anlegen:** In Telegram „BotFather" öffnen, `/newbot` schreiben, Namen vergeben. Den Token notieren.
2. **Claude-API-Key erstellen:** auf platform.claude.com. Er beginnt mit `sk-ant-`. Dort am besten ein Monatslimit setzen.
3. **Eigenen Code ausdenken:** mindestens 12 Zeichen, nur Buchstaben und Zahlen. Er schützt deinen Bot vor Fremden.
4. **Auf den Button „Deploy to Cloudflare" tippen.** Bei Cloudflare anmelden, GitHub verbinden, die drei Felder ausfüllen (`TELEGRAM_BOT_TOKEN`, `ANTHROPIC_API_KEY`, `SETUP_CODE`) und auf Deploy tippen.
5. **Adresse des Bots öffnen** (endet auf `.workers.dev`) und hinten `/setup?code=DEINCODE` anhängen. Dort muss „Fertig" stehen.
6. **In Telegram** deinen Bot öffnen und schreiben: `/start DEINCODE`

## Die App auf den Home-Bildschirm legen

1. Im Chat `/app` schreiben, der Coach schickt dir deinen Link.
2. Den Link im Browser öffnen (iPhone: Safari, Android: Chrome).
3. iPhone: auf Teilen tippen und „Zum Home-Bildschirm" wählen. Android: im Menü „Zum Startbildschirm hinzufügen".

Der Link enthält einen Schlüssel. Wer ihn kennt, sieht deine Daten, also nicht weitergeben.

## Oura Ring verbinden (optional)

Einmalig braucht dein Bot eine kostenlose Freigabe bei Oura:

1. Auf https://cloud.ouraring.com/oauth/applications mit deinem Oura-Konto anmelden und eine neue Anwendung anlegen (Name frei wählbar).
2. Als Redirect-URI eintragen: `https://DEINE-ADRESSE.workers.dev/connect/oura/callback` (die genaue Adresse nennt dir der Coach mit `/verbinden`).
3. Client-ID und Client-Secret bei Cloudflare im Worker unter Settings, Variables and Secrets als Secrets eintragen: `OURA_CLIENT_ID` und `OURA_CLIENT_SECRET`.
4. Im Chat `/verbinden` schreiben, auf „Oura verbinden" tippen und bei Oura zustimmen.

Danach gleicht der Coach alle 30 Minuten ab. Schlafwerte erscheinen, sobald der Ring mit der Oura-App synchronisiert hat. Für neuere Ringe verlangt Oura eine aktive Mitgliedschaft. Mit `/trennen` löst du die Verbindung. Whoop wird noch nicht unterstützt.

## Kosten

- Cloudflare, GitHub und Telegram: kostenlos
- Claude-API: je nach Nutzung grob 10 bis 20 € im Monat (Schätzung). Günstiger wird es, wenn du in `wrangler.toml` bei `MODEL` auf `claude-haiku-5-5` umstellst.

## Wichtig

- Der Coach ersetzt keinen Arzt und ist für Erwachsene gedacht. Er berechnet keine Kalorienziele für unter 18-Jährige und lehnt Abnehm-Ziele ab, die ins Untergewicht führen würden.
- Kalorien aus Fotos sind Schätzungen.
- Deine Daten liegen in deinem eigenen Cloudflare-Konto. Nachrichten und Fotos gehen zur Auswertung an die Claude-API.
- Der Coach ist kein Therapeut. Bei seelischen Krisen verweist er auf professionelle Hilfe.
- Sprachnachrichten versteht der Coach noch nicht.

## Wann er sich meldet

| Uhrzeit | Was | Bedingung |
|---|---|---|
| 08:00 | Tagesziel, Plan für heute, fällige Erinnerungen, Schlaf (Frage oder Werte vom Ring) | täglich |
| 13:30 | Nachhaken | nur wenn noch nichts eingetragen ist |
| 1 Std. vor dem Training | Erinnerung | nur an Trainingstagen |
| 20:00 | Tagesstand und offene Gewohnheiten | täglich |
| 21:30 | „Warst du trainieren?" | Trainingstag ohne eingetragenes Training |
| 22:00 | Letzter Anstoß zum Essen | nur beim Ziel Zunehmen und unter 85 % vom Kalorienziel |
| So 08:30 | Wiegen | sonntags |
| So 09:15 | Körper-Check (Maße, Foto freiwillig) | alle zwei Wochen |
| So 19:00 | Wochen-Check: Befinden, dann Auswertung | sonntags |
| 45 Min. vor der Schlafenszeit | Abend-Erinnerung | nur bei einem Schlaf-Schnitt unter 7 Stunden |

Die Uhrzeiten stehen oben in `src/checkins.js`.

## Für Bastler

- Läuft als Cloudflare Worker mit D1-Datenbank, ohne weitere Abhängigkeiten.
- Tests: `npm install`, dann `npm test` (simuliert Telegram und Claude, braucht Node 22 oder neuer).
- Fehler ansehen: `npx wrangler tail`.
