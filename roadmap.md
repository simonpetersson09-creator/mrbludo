# Aktuellt: loggning inför nästa version
- [x] Komplettera Yatzy/Sudoku-liknande besök, spelval och lokal speldiagnostik utan regeländringar: start/återuppta/slutfört/uppgivet och kast med människa/dator.
- [x] Säkra köade rapporter, serverbekräftelse och dubbelräkning; bevara testundantag och pushpaus. Unikt rapport-ID per användare, ursprungligt datum, maskerade hemligheter och native bakgrundstid undantagen.
- [x] 404 enhetstester och 38 isolerade databastester godkända; Classic/Fia med spelarens och datorns kast samt sparad match verifierade i webbförhandsvisningen. Senaste typkontroll felfri.
- [ ] Nytt installerat bygge och fysisk telefonverifiering krävs för de nya mobilrapporterna.

# Aktuellt: annons före matchresultatet
- [x] Automatisk eftermatchannons före resultatet i lokalt/online spel; högst två sekunders laddningsväntan, även efter uppgivet spel men aldrig vid resultatknapparna.
- [x] 422 tester, native:web och webbförhandsvisningens vinnande flytt/Spela igen kontrollerade.
- [ ] Faktisk annonsvisning och stängning på iOS/Android väntar på nytt installerat appbygge.

# Aktuellt: kontroll efter spelade matcher
- [x] Granska senaste tre dygnens mobilfel och match-/annonsloggar; återkommande notisfel kommer från äldre iOS 1.0 (5), hanteringen är redan ändrad.
- [x] Tillåt reklam efter lokalt och serverbekräftat online-uppgivande, även när dator ersätter spelaren; behåll resultat, statistik och åskådarundantag.
- [x] 428 tester och native:web godkända; lokalt uppgivande mot dator/med två människor, båda resultatknapparna och oförändrade uppgivande-/livstidsräknare verifierade i förhandsvisningen.
