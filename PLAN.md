# Plan

## Etapa 1: hecha

- Cuenta atrás con reglas editables, tope opcional, pausa y ajuste manual.
- Varias ruletas de tiempo, cada una con sus cartas, y cola de giros.
- Historial con «Deshacer», comandos de moderadores y simulador.
- Overlays de reloj, ruleta y últimos eventos.

Falta comprobarla con eventos reales, sobre todo los de Streamloots.

## Etapa 2: encuestas y juegos del chat

- **Encuestas** (idea 8): votos por número en el chat, uno por persona, con overlay. Al terminar pueden sumar tiempo, girar una ruleta o aplicar un tiempo distinto según la opción ganadora.
- **Juegos** (idea 9): primero jefe del chat, palabra revuelta y adivina el número, que ya están en la maqueta. Después, trivia con preguntas propias y batalla por equipos. Todos con premio en tiempo y overlay.
- Lee el chat que ya recibe `onChat` y suma con `addTime`, así que también saldrá en el historial y se podrá deshacer.

## Etapa 3: motivar al chat

- **Hora feliz** (idea 3): multiplicador durante unos minutos, a mano, por comando o al cumplir una meta. Aviso en el reloj.
- **Metas** (idea 4): barras de progreso por subs, dinero u horas, con overlay.
- **Ranking** (idea 5): quién ha sumado más tiempo, con overlay. El historial ya guarda nombre, tipo y cantidad, pero conserva 1500 entradas: hará falta un total por persona.

## Más adelante

- Copia de seguridad de los ajustes en un archivo, sin claves.
- Chat y subs de Kick, y otros servicios de donaciones.
- Sonidos en los overlays.
