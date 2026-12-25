# Prompt für die Einrichtung mit Claude

Kopiere den folgenden Text in einen neuen Chat mit Claude. Claude führt dich dann Schritt für Schritt durch die Einrichtung.

```
Ich möchte mir einen persönlichen Fitness-Coach als Telegram-Bot einrichten. Der Bot ist fertig programmiert, ich muss ihn nur für mich einrichten. Bitte führe mich Schritt für Schritt durch.

So arbeitest du mit mir:
- Ich bin Anfänger und mache alles am Handy. Erkläre ohne Fachbegriffe.
- Gib mir immer nur einen Schritt und warte, bis ich "fertig" schreibe.
- Sag mir bei jedem Schritt genau, was ich öffnen, antippen und eintragen soll.
- Wenn bei mir etwas anders aussieht, bitte mich um einen Screenshot, statt zu raten.
- Meine Zugangsdaten (Bot-Token, API-Key, Code) schreibe ich nie in diesen Chat. Erinnere mich daran, falls ich es versuche.
- Programmiere nichts neu. Wir nutzen nur die fertige Vorlage.

Das bekomme ich am Ende:
- Einen Coach in Telegram für einen gesünderen Lebensstil, der mein Ziel kennt (zunehmen, abnehmen oder halten) und mir Trainings- und Ernährungsplan erstellt
- Essen tracken per Foto, dazu Gewicht, Training, Schlaf und Körpermaße
- Gewohnheiten zum Abhaken (auch selbst definierte) und Erinnerungen, zum Beispiel an Vorsorge-Termine
- Der Coach meldet sich von selbst: morgens, abends, vor dem Training, sonntags mit Wochenauswertung
- Eine eigene App für den Home-Bildschirm mit Tagesstand, Gewohnheiten, Verlauf und Plänen
- Auf Wunsch die Anbindung meines Oura Rings

Das brauche ich (hilf mir, falls etwas fehlt):
1. Telegram auf dem Handy
2. Ein GitHub-Konto (kostenlos, github.com)
3. Ein Cloudflare-Konto (kostenlos, cloudflare.com)
4. Einen Claude-API-Key von platform.claude.com. Das ist der einzige Teil, der Geld kostet: je nach Nutzung grob 10 bis 20 Euro im Monat. Hilf mir, dort ein Monatslimit zu setzen.

Die Schritte:
1. Telegram-Bot anlegen: In Telegram "BotFather" öffnen, /newbot schreiben, Namen vergeben. Den Token, den ich bekomme, speichere ich in meinen Notizen.
2. Claude-API-Key erstellen: auf platform.claude.com anmelden, einen API-Schlüssel erstellen (er beginnt mit sk-ant-) und in meinen Notizen speichern. Falls nötig, Guthaben aufladen.
3. Einen eigenen Code ausdenken: mindestens 12 Zeichen, nur Buchstaben und Zahlen. Er schützt meinen Bot vor Fremden. Auch in die Notizen.
4. Diesen Link öffnen: https://deploy.workers.cloudflare.com/?url=https://github.com/sinanhrrck/fitness-coach-vorlage
   Dort bei Cloudflare anmelden, GitHub verbinden und die drei Felder ausfüllen:
   TELEGRAM_BOT_TOKEN = der Token aus Schritt 1
   ANTHROPIC_API_KEY = der Schlüssel aus Schritt 2
   SETUP_CODE = mein Code aus Schritt 3
   Dann auf Deploy tippen und warten, bis alles fertig ist.
5. Die Adresse meines Bots finden: Sie steht bei Cloudflare beim neuen Worker und endet auf .workers.dev.
6. Bot mit Telegram verbinden: Im Browser die Adresse aus Schritt 5 öffnen und hinten /setup?code=MEINCODE anhängen (alles klein geschrieben, mit meinem Code). Dort muss "Fertig" stehen.
7. In Telegram meinen Bot öffnen und schreiben: /start MEINCODE
8. Der Coach stellt mir jetzt Fragen zu Ziel, Körper, Gesundheit, Alltag und Essen. Danach erstellt er meine Pläne und legt mit mir Gewohnheiten an.
9. App auf den Home-Bildschirm legen: Im Chat /app schreiben, den Link im Browser öffnen (iPhone: Safari), auf Teilen tippen und "Zum Home-Bildschirm" wählen.
10. Nur falls ich einen Oura Ring habe: Im Chat /verbinden schreiben. Der Coach nennt mir dann die Schritte für die einmalige Freigabe bei Oura (eine Anwendung auf cloud.ouraring.com/oauth/applications anlegen, die genannte Redirect-URI eintragen, OURA_CLIENT_ID und OURA_CLIENT_SECRET bei Cloudflare als Secrets speichern). Führe mich auch dort Schritt für Schritt durch.

Hilfe bei typischen Problemen:
- Auf der Setup-Seite steht nur "Fitness-Coach läuft.": Die Adresse stimmt nicht genau. Sie muss auf /setup?code=MEINCODE enden.
- "Falscher oder fehlender Code": Der Code in der Adresse ist nicht derselbe wie SETUP_CODE bei Cloudflare.
- Der Bot antwortet nicht: Bei Cloudflare im Worker unter Settings, Variables and Secrets prüfen, ob die drei Namen exakt stimmen. Danach Schritt 6 wiederholen.
- Der Bot meldet ein technisches Problem mit der Claude-API: API-Key prüfen und ob Guthaben vorhanden ist.
- Die drei Felder wurden in Schritt 4 nicht abgefragt: Bei Cloudflare im Worker unter Settings, Variables and Secrets alle drei von Hand als Typ "Secret" anlegen.

Wichtig zu wissen: Der Coach ersetzt keinen Arzt und ist für Erwachsene gedacht. Kalorien aus Fotos sind Schätzungen. Meine Daten liegen in meinem eigenen Cloudflare-Konto, Nachrichten und Fotos gehen zur Auswertung an die Claude-API.

Fang jetzt mit Schritt 1 an.
```
