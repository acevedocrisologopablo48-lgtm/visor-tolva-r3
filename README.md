# Visor de la tolva de carbón

[Visor en GitHub Pages](https://acevedocrisologopablo48-lgtm.github.io/visor-tolva-r3/)

El visor usa mallas exportadas de SolidWorks en metros. La cuba y el bastidor son fijos y las dos hojas conservan sus grupos móviles. Las aristas fueron extraídas de la geometría CAD.

La revisión R10 incorpora columnas de 150 × 150 × 8 mm y un refuerzo de 20 mm sobre la descarga. El visor muestra el CAD R10 y reproduce el ensayo granular R9 como referencia. El ZIP R10 contiene el conjunto SolidWorks, la lista de compra y los informes de verificación.

- **Ciclo en vacío.** Curva de mando de las hojas y verificación de carriles de 470 y 940 mm.
- **Cinco trozos con compuerta abierta.** Reproducción web de las posiciones registradas durante el ensayo de gravedad y contacto en SolidWorks. Los puntos entre lecturas se interpolan.
- **Descarga con la tolva llena.** Modelo volumétrico para comparar estrategias de cierre y sensibilidad de flujo.

Los archivos R5 contienen las piezas nativas de la tolva y del cucharón, la verificación de acceso y el esquema. El conjunto con ensamblajes y la memoria de referencia están en el ZIP histórico R3.

## R7 · cassette interior y purga separada

El conjunto R7 incorpora el arrastre y su retorno interior, la transferencia y el mecanismo de purga. El visor reproduce la corrida de 454 piedras, con cierre cinemático confirmado a 64,30 s. Los demás ensayos y los límites de validación están en `public/assets/documentos/verificacion-r7.txt`.

## R6 · garganta y cierre ante obstrucción

R6 conserva la compuerta de dos hojas y añade guías interiores y guardamateriales laterales unidos a la rampa. El visor abre en los ensayos de descarga por gravedad y permite reproducir varias secuencias de cierre. Las guías mejoran la descarga parcial y la retención persiste. La prueba exploratoria de arrastre motorizado está documentada en `public/assets/documentos/verificacion-r6.txt`, junto a los límites del modelo.

## R5 · rampa a 30,1° y cucharón a ras

La transferencia baja 252 mm sobre una proyección de 435 mm. Se comprobó el acceso recto del cucharón de referencia de 3,30 m y 5 m³ geométricos en CAD. Las corridas de 454 y 583 trozos recibieron 231 kg y 501 kg respectivamente antes de detenerse el flujo. Ambas son de carga parcial, con fricción estimada y sin cierre sobre carbón atrapado.

El visor abre en la primera corrida R5. Los resultados, supuestos y límites están en `public/assets/documentos/verificacion-r5.txt`. El archivo `ensayo-r5.zip` incluye el script y los datos para reproducir las pruebas.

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
El escenario R4 conserva su geometría y las trayectorias de ese ensayo parcial.
Las comprobaciones y sus límites se explican en `public/assets/documentos/verificacion-r4.txt`.
