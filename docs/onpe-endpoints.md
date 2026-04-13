# Endpoints ONPE verificados

Verificado contra `https://resultadoelectoral.onpe.gob.pe/main/presidenciales` el 12/04/2026.

## Base

- Frontend: `https://resultadoelectoral.onpe.gob.pe/main/presidenciales`
- Backend: `https://resultadoelectoral.onpe.gob.pe/presentacion-backend`

## Descubrimiento inicial

- `GET /proceso/proceso-electoral-activo`
  - Devuelve el proceso activo.
  - En la verificación devolvió `id=2`, `idEleccionPrincipal=10`.

- `GET /proceso/2/elecciones`
  - Devuelve el menú de elecciones.
  - Presidencial aparece como:
    - `idEleccion=10`
    - `url=/main/presidenciales`

## Endpoints de resultados

- `GET /resumen-general/totales`
  - Totales de actas, votos y timestamp de actualización.

- `GET /mesa/totales`
  - `mesasInstaladas`, `mesasNoInstaladas`, `mesasPendientes`.

- `GET /eleccion-presidencial/participantes-ubicacion-geografica-nombre`
  - Resultados por candidato para la vista geográfica.

- `GET /eleccion-presidencial/participantes-organizacion-politica`
  - Listado por organización política.

- `GET /resumen-general/mapa-calor`
  - Resumen cartográfico.
  - Cuando se hace click en una organización política, el frontend agrega `codigoAgrupacionPolitica`.

## Endpoints de filtros geográficos

- `GET /ubigeos/departamentos`
  - `idAmbitoGeografico=1`: regiones de Perú.
  - `idAmbitoGeografico=2`: continentes de extranjero.

- `GET /ubigeos/provincias`
  - Perú: provincias.
  - Extranjero: países.

- `GET /ubigeos/distritos`
  - Perú: distritos.
  - Extranjero: ciudades.

## tipoFiltro observados

- `eleccion`
  - Vista nacional equivalente a `TODOS`.

- `ambito_geografico`
  - `ambitoGeografico=1` -> `PERÚ`
  - `ambitoGeografico=2` -> `EXTRANJERO`

- `ubigeo_nivel_01`
  - Perú: región.
  - Extranjero: continente.

- `ubigeo_nivel_02`
  - Perú: provincia.
  - Extranjero: país.

- `ubigeo_nivel_03`
  - Perú: distrito.
  - Extranjero: ciudad.

## Parámetros limpios que sí funcionan

El frontend manda parámetros adicionales como `listDepartamento`, `listProvincia`, `listDistrito`, `listContinentals`, `listCountries`; varios llegan incluso como `[object Object]`.

No hacen falta para consultar el backend.

Ejemplos verificados:

### Nacional

```text
/resumen-general/totales?idEleccion=10&tipoFiltro=eleccion
/mesa/totales?tipoFiltro=eleccion
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?idEleccion=10&tipoFiltro=eleccion
```

### Perú

```text
/resumen-general/totales?idAmbitoGeografico=1&idEleccion=10&tipoFiltro=ambito_geografico
/mesa/totales?tipoFiltro=ambito_geografico&ambitoGeografico=1
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?tipoFiltro=ambito_geografico&idAmbitoGeografico=1&idEleccion=10
```

### Perú -> región

```text
/resumen-general/totales?idAmbitoGeografico=1&idEleccion=10&tipoFiltro=ubigeo_nivel_01&idUbigeoDepartamento=010000
/mesa/totales?tipoFiltro=ubigeo_nivel_01&ambitoGeografico=1&ubigeoNivel1=010000
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?tipoFiltro=ubigeo_nivel_01&idAmbitoGeografico=1&ubigeoNivel1=010000&idEleccion=10
```

### Perú -> provincia

```text
/resumen-general/totales?idAmbitoGeografico=1&idEleccion=10&tipoFiltro=ubigeo_nivel_02&idUbigeoDepartamento=010000&idUbigeoProvincia=010200
/mesa/totales?tipoFiltro=ubigeo_nivel_02&ambitoGeografico=1&ubigeoNivel1=010000&ubigeoNivel2=010200
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?tipoFiltro=ubigeo_nivel_02&idAmbitoGeografico=1&ubigeoNivel1=010000&ubigeoNivel2=010200&idEleccion=10
```

### Perú -> distrito

```text
/resumen-general/totales?idAmbitoGeografico=1&idEleccion=10&tipoFiltro=ubigeo_nivel_03&idUbigeoDepartamento=010000&idUbigeoProvincia=010200&idUbigeoDistrito=010202
/mesa/totales?tipoFiltro=ubigeo_nivel_03&ambitoGeografico=1&ubigeoNivel1=010000&ubigeoNivel2=010200&ubigeoNivel3=010202
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?tipoFiltro=ubigeo_nivel_03&idAmbitoGeografico=1&ubigeoNivel1=010000&ubigeoNivel2=010200&ubigeoNivel3=010202&idEleccion=10
```

### Extranjero -> continente -> país

```text
/resumen-general/totales?idAmbitoGeografico=2&idEleccion=10&tipoFiltro=ubigeo_nivel_02&idUbigeoDepartamento=920000&idUbigeoProvincia=920200
/mesa/totales?tipoFiltro=ubigeo_nivel_02&ambitoGeografico=2&ubigeoNivel1=920000&ubigeoNivel2=920200
/eleccion-presidencial/participantes-ubicacion-geografica-nombre?tipoFiltro=ubigeo_nivel_02&idAmbitoGeografico=2&ubigeoNivel1=920000&ubigeoNivel2=920200&idEleccion=10
```

## Códigos ubigeo observados

- Perú
  - Amazonas: `010000`
  - Bagua: `010200`
  - Aramango: `010202`

- Extranjero
  - América: `920000`
  - Argentina: `920200`
  - Buenos Aires: `920202`

