# HtzExtensibleTools

Herramientas para directos extensibles: una cuenta atrás que crece con subs, bits, donaciones y Streamloots, ruletas de tiempo que se activan con una carta, y overlays para OBS. Funciona en el navegador, sin instalar nada ni tener servidor propio.

## Cómo usarlo

1. Abre el panel y ve a **Conexiones**. Twitch solo pide el nombre del canal. Streamloots pide la URL de tu widget de alertas y StreamElements tu Overlay Token.
2. En **Tiempos**, elige cuántos minutos suma cada cosa. No hay tope de horas salvo que lo pongas.
3. En **Ruletas**, escribe el nombre de la carta que hace girar cada una. Las cartas que ya hayan llegado aparecen como botones.
4. En **Overlays**, copia los enlaces y añádelos en OBS como fuentes de tipo Navegador.
5. En **Simular**, prueba todo y borra las pruebas al terminar. El chat de prueba comenta, vota y juega solo.

Con eso ya funciona. Además:

- **Encuestas:** cada opción puede sumar minutos, girar una ruleta o empezar una hora feliz.
- **Juegos:** jefe del chat, batalla por equipos, adivina el número, palabra revuelta y trivia, con premio en tiempo.
- **Metas y rankings:** hora feliz, metas de subs, bits, donaciones u horas, quién ha sumado más tiempo y quién comenta más.

**El panel tiene que quedarse abierto durante el directo.** Lo que ocurra con él cerrado no se cuenta, aunque el reloj sí sigue corriendo.

## Comandos del chat

Para el dueño del canal, los moderadores y quien se añada en **Moderadores**: `!ext +5`, `!ext -30s`, `!ext +1h30m`, `!ext pausa`, `!ext sigue`, `!ext girar [ruleta]`, `!ext deshacer`, `!ext feliz [minutos]`, `!ext feliz fin`, `!ext encuesta`, `!ext jefe`, `!ext equipos`, `!ext numero`, `!ext palabra`, `!ext trivia`, `!ext parar`. Usa `!ext` y no `!htz` para no chocar con HtzRoulette. Los bots conocidos no pueden dar órdenes.

## Privacidad

La URL de Streamloots y el token de StreamElements se guardan sin cifrar en el navegador donde los escribes y solo se envían a su propio servicio. No van a los overlays. Los overlays reciben el estado del panel con [PeerJS](https://peerjs.com/), cuyo servidor público solo pone en contacto las dos páginas.

## Publicarlo

GitHub Pages sirve la raíz del repositorio: `Settings` → `Pages` → `Deploy from a branch`, carpeta `/ (root)`. Cada cambio en la rama elegida se publica solo.

## Código

| Archivo | Qué hace |
| --- | --- |
| `js/core.js` | Reloj, reglas, ruletas, historial y comandos, sin pantalla ni red |
| `js/play.js` | Encuestas, juegos y lo que reciben los overlays |
| `js/sources.js` | Twitch, Streamloots y StreamElements |
| `js/link.js` | Envío del estado a los overlays |
| `js/app.js` | Panel |
| `js/overlay.js` | Overlays |

Pruebas: `node --test tests/core.test.mjs tests/play.test.mjs`. Para abrirlo en local hace falta un servidor, por ejemplo `npx serve`.

La conexión con Streamloots usa el mismo canal que su widget de alertas. No es una API documentada: si la cambian, se arregla en `connectStreamloots` y `readStreamloots`.

El plan de lo que falta está en [PLAN.md](PLAN.md).
