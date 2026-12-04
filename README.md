# Visor de la tolva R3

[Visor en GitHub Pages](https://acevedocrisologopablo48-lgtm.github.io/visor-tolva-r3/)

El visor usa mallas exportadas de SolidWorks en metros. La cuba y el bastidor son fijos y las dos hojas conservan sus grupos móviles. Las aristas fueron extraídas de la geometría CAD.

- **Ciclo en vacío.** Curva de mando de las hojas y verificación de carriles de 470 y 940 mm.
- **Cinco trozos con compuerta abierta.** Reproducción web de las posiciones registradas durante el ensayo de gravedad y contacto en SolidWorks. Los puntos entre lecturas se interpolan.
- **Descarga con la tolva llena.** Modelo volumétrico para comparar estrategias de cierre y sensibilidad de flujo.

El ZIP descargable conserva el modelo nativo, los ensamblajes, sus componentes, las lecturas, el esquema de acceso y la memoria. Los estudios geométricos y de muestra dejan pendiente validar el cierre con carbón atrapado, el anclaje y la resistencia de las uniones locales.

## Desarrollo

Usar Node.js 22.12 o posterior.

```sh
npm ci
npm run dev
npm run build
```

La versión pública de GitHub Pages se sirve desde la rama `gh-pages`. La carpeta `dist` contiene la compilación estática.

## Verificación del ciclo nominal

La revisión del CAD usa 95 posiciones. El caso por tandas reproduce una secuencia de mando
con balance volumétrico, y la prueba granular muestra por separado la retención observada con
583 trozos. Los resultados y sus límites están en `public/assets/documentos/revision-ciclo-nominal.txt`.

## R4 · transferencia corta

El R4 retira el piso plano del túnel y sus empalmes. El cucharón de referencia mide 3,30 m y avanza 220 mm respecto a R3.
El escenario R4 carga la geometría nueva y las trayectorias del ensayo parcial. Los demás estudios conservan la geometría R3.
Las comprobaciones y sus límites se explican en `public/assets/documentos/verificacion-r4.txt`.
