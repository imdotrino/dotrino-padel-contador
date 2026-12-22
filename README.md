# Pádel — marcador y torneos

> **Parte del ecosistema [Dotrino](https://dotrino.com).** Dotrino es un ecosistema de aplicaciones centradas en la privacidad de los datos: tu información es tuya, y las decisiones sobre ella también — qué compartes, con quién, cuándo y por qué. Sin anuncios, sin cookies, sin rastreo de datos, sin vender tu identidad a nadie.

`padel.dotrino.com`. Cuatro pestañas bajo el topbar:

- **Marcador** — dos paneles táctiles con puntuación de tenis (0/15/30/40, juegos y sets), saque, tie-break, ventaja / doble ventaja / punto de oro, deshacer y resultados guardados.
- **Partidos**, **Tabla** y **Torneo** — la pestaña Torneo empieza por **Mis torneos**, del más nuevo al más viejo (por cuándo se creó), con un filtro **Hoy** (por defecto) / **Esta semana** (desde el lunes) / **Este mes** / **Todos**; elegir uno lo abre ahí mismo, para editarlo. Torneo todos contra todos con parejas que **rotan** (mínimo 4 jugadores) o **fijas** (mínimo 3 parejas); se arman **al azar** sin repetir pareja o **por puntaje** (1.º+4.º contra 2.º+3.º); canchas en **Auto** (una por cada 4 jugadores, o 2 parejas; por defecto) o **fijas**, con descansos por turnos; duración por partidos por jugador, rondas, partidos totales o **todos contra todos** (parejas fijas: cada pareja contra cada otra) / **juegan con todos** (parejas que rotan: cada jugador hace pareja una vez con cada uno), que sale del número de jugadores y se arma en el mínimo de rondas (es la duración por defecto). Cada partido termina **por tiempo** (cronómetro de la ronda, 12 min por defecto; al acabarse vale el marcador que haya) o **por juegos**. La tabla suma lo que se encienda de **juego**, **set** y **partido ganado**, cada uno con sus puntos. Las reglas van en **sets reutilizables** (una de fábrica, «Default», con la que arranca todo torneo nuevo, y las tuyas, guardadas en tu almacén): se elige uno para el torneo, y el formulario de abajo tiene siempre **Guardar** (edita el elegido) y **Guardar como nueva** (si el nombre no cambió, sale «(copia)»), con cada regla escrita como texto y editable aparte; cada set guardado se borra con su ✕ de la lista. Lo que no aplica se ve deshabilitado, nunca escondido («Default» no se edita ni se borra; las reglas propias del torneo se guardan pero no se borran), y las reglas que no se combinan (**por puntaje** con **todos contra todos / juegan con todos**) se marcan en rojo y no dejan guardar. Cada partido se puede jugar en el marcador y el resultado vuelve al torneo. **Compartir en vivo**: el organizador comparte un enlace (`#watch=…`) y quien lo abre ve Partidos y Tabla en solo lectura, actualizados; va por la red de Dotrino con la emisión de `@dotrino/lobby` (sellado a cada uno, firmado por el organizador, solo con el secreto del enlace), y nada se guarda fuera del aparato del organizador.

## Desarrollo

Vite sin framework (CONVENCIONES §1).

```bash
npm install
npm run dev      # http://localhost:3210
npm test         # motor del torneo (node --test, sin navegador)
npm run test:e2e # Playwright: maquetación en 9 tamaños (nada encimado, torneo a lo ancho),
                 # sets de reglas, cronómetro (con reloj controlado) y puntos combinables;
                 # sirve dist/ bajo padel.dotrino.com (necesita red). Corre EN SERIE: con dos
                 # navegadores a la vez, el store a veces no contesta en 8 s (2 de 8 pasadas).
npm run build    # dist/
```

| Archivo | Qué hace |
|---|---|
| `src/tournament/engine.js` | lógica pura: generar rondas, descansos, clasificación, límites |
| `src/tournament/repo.js` | torneos y sets de reglas en `@dotrino/store` (hilos `padel.tournaments`, `padel.meta` y `padel.rulesets`) |
| `src/tournament/live.js` | compartir en vivo y mirar un enlace ajeno (emisión de `@dotrino/lobby`); la clave del enlace se guarda en el torneo (`share`) |
| `src/tournament/view.js` | pestañas Partidos, Tabla y Torneo |
| `src/scoreboard.js` | el marcador; el partido en curso en `localStorage` (volátil), los resultados en el store (`padel.results`) |
| `src/main.js` | pestañas, topbar, «volver», identidad |

Regla del torneo: **una ronda ya generada no cambia** al editar la configuración o un resultado. Esos cambios cuentan para las rondas que se generen después. Una ronda sin resultados se puede rehacer o quitar a mano.

Despliegue: push a `main` → GitHub Actions (`npm test` + build) → Pages.

## Versiones nativas (Android e iOS)

Padel tiene tres versiones en este repo (CONVENCIONES §16): la PWA en la raíz, `android/` e
`ios/`. La PWA va delante; cada nativa lleva la versión de la PWA con la que está a la par.

| | Versión | Qué tiene |
|---|---|---|
| PWA | 0.4.0 | marcador, torneos, reglas, compartir en vivo |
| Android | 0.1.0 | marcador, torneos, reglas y compartir en vivo |
| iOS | 0.1.0 | marcador, torneos, reglas y compartir en vivo |

Lo que todavía no tienen de la PWA: en iOS, el **botón de perfil** en la barra (§6.1) y el tema
claro/oscuro del ecosistema; en las dos, **mirar** un
torneo dentro de la app (un enlace `#watch=` se abre en el navegador, en la PWA). Por eso el
número sigue en 0.1.0: la regla (§16.3) es que diga con qué PWA están a la par.

Compartir en vivo firma con **el perfil del teléfono** (la identidad de Dotrino: en Android,
la app de identidad `com.dotrino.identity`; en iOS, el almacén compartido del equipo) y obedece
su acta. Sin perfil, la app lo dice y no emite.

El motor del torneo es el mismo en las tres: `test/vectors/gen.mjs` saca casos de oro del JS
y Android e iOS los repiten (`EngineVectorsTest`); los textos salen de `src/i18n.js`
(`scripts/native-i18n.mjs`). `npm test` avisa si alguno de los dos se queda viejo.

La librería del ecosistema (`dotrino-native`: almacén, idioma, barra) es el submódulo
`native/`. Después de clonar: `git submodule update --init`.

```sh
cd android && ./gradlew :app:testDebugUnitTest :app:assembleDebug   # APK de prueba
cd ios && xcodegen generate && xcodebuild -project Padel.xcodeproj -scheme Padel \
  -destination 'platform=iOS Simulator,name=iPhone 16' test          # en una Mac
```
