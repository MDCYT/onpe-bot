# Bot Presidencial ONPE -> X

Bot en Node.js/TypeScript para monitorear [ONPE Presidencial](https://resultadoelectoral.onpe.gob.pe/main/presidenciales), detectar cambios en los resultados y publicar:

1. Un tweet con imagen resumen.
2. Un reply al mismo tweet con el detalle de actas y mesas.
3. Un reply automatico a menciones con imagen por ubicacion.

Usa [`Rettiwt-API`](https://github.com/Rishikant181/Rettiwt-API) para publicar en X.

## Qué hace

- Consulta el proceso electoral activo y resuelve el `idEleccion` presidencial real.
- Soporta filtros por:
  - `TODOS`
  - `PERU`
  - `PERU + departamento`
  - `PERU + departamento + provincia`
  - `PERU + departamento + provincia + distrito`
  - `EXTRANJERO`
  - `EXTRANJERO + continente`
  - `EXTRANJERO + continente + país`
  - `EXTRANJERO + continente + país + ciudad`
- Detecta cambios reales sobre:
  - actas contabilizadas / pendientes
  - votos válidos / emitidos
  - mesas
  - ranking y porcentajes de candidaturas
- Genera `out/latest.png`, `out/latest-tweet.txt`, `out/latest-reply.txt` y `out/latest-snapshot.json`.
- Responde menciones como `@tu_bot Peru`, `@tu_bot Lima`, `@tu_bot Lima, Lima`, `@tu_bot Lima, Lima, Miraflores`, `@tu_bot Polonia` y `@tu_bot ayuda`.
- Tolera errores pequenos como `Polinia` cuando la coincidencia es clara.
- Si el pedido no se entiende, responde con una imagen de ayuda y ejemplos validos.

## Instalación

```bash
npm install
```

## Configuración

Duplica `.env.example` como `.env` y edita lo necesario.

Variables principales:

- `TWITTER_API_KEY`: API key de Rettiwt.
- `DRY_RUN=true`: genera imagen y textos, pero no publica.
- `POLL_CRON=* * * * *`: cada minuto.
- `MENTION_MAX_AGE_MINUTES=180`: ignora menciones mas antiguas que ese tiempo.
- `ONPE_SCOPE=TODOS|PERU|EXTRANJERO`
- `ONPE_DEPARTMENT`, `ONPE_PROVINCE`, `ONPE_DISTRICT`
- `ONPE_CONTINENT`, `ONPE_COUNTRY`, `ONPE_CITY`

En la primera corrida sin `mentionSinceId` guardado (por ejemplo, instalacion nueva o estado borrado), el bot no responde backlog antiguo: fija cursor en la mencion mas reciente y desde ahi solo responde nuevas.

Ejemplos:

```env
ONPE_SCOPE=TODOS
```

```env
ONPE_SCOPE=PERU
ONPE_DEPARTMENT=LIMA
ONPE_PROVINCE=LIMA
ONPE_DISTRICT=MIRAFLORES
```

```env
ONPE_SCOPE=EXTRANJERO
ONPE_CONTINENT=AMÉRICA
ONPE_COUNTRY=ARGENTINA
ONPE_CITY=BUENOS AIRES
```

La resolución es por nombre y es tolerante a mayúsculas/minúsculas y tildes.

## Uso

Una sola ejecución:

```bash
npm run once
```

Monitoreo continuo:

```bash
npm run watch
```

Inspección rápida de endpoints y catálogos:

```bash
npm run discover
```

Chequeo de tipos:

```bash
npm run check
```

## Publicación en X con Rettiwt

El bot usa este flujo:

1. `tweet.upload(imagePath)`
2. `tweet.post({ text, media: [{ id }] })`
3. `tweet.post({ text: replyText, replyTo: tweetId })`
4. `tweet.search({ mentions: ['tu_usuario'] })`
5. `tweet.post({ text, media: [{ id }], replyTo: mentionId })`

Para obtener `TWITTER_API_KEY`, sigue el flujo recomendado por Rettiwt con su extensión helper.

## Endpoints ONPE

El resumen corto está en [docs/onpe-endpoints.md](C:\Users\Personal\Downloads\bot-presidencial\docs\onpe-endpoints.md).

## Notas

- ONPE agrega parámetros ruidosos como `listDepartamento=[object Object]` en el frontend. El bot usa solo los parámetros limpios que sí son necesarios.
- El estado del último snapshot se guarda en `data/state.json`.
- Si no hay cambios, no publica nada.
- El estado de menciones atendidas tambien se guarda en `data/state.json`.
- Para algunos filtros de nivel 1, ONPE no devuelve `mesa/totales`; en esos casos el bot muestra `N/D` en la tarjeta de mesas.
