# Visor de la tolva de carbón

[Abrir visor](https://acevedocrisologopablo48-lgtm.github.io/visor-tolva-r3/)

## R26 S · Anclajes M20

- Conjunto y vista explosionada con guardas desmontables en pantalla.
- Transmisión con motorreductor, cadena 80-2 de 104 pasos, dos cremalleras y detalle de chavetas.
- Reproducción de la descarga simulada y del recorrido en vacío.
- [Auditoría por plano](https://acevedocrisologopablo48-lgtm.github.io/visor-tolva-r3/Auditoria.html) · [67 hojas de taller](public/Tolva%20de%20carbon%20-%20Taller%20A3.pdf), [listas de materiales](public/Materiales), [cortes y mecanizados](public/Cortes.zip) y [control de montaje](public/Control%20de%20montaje.csv).

Consultar [las condiciones de montaje](https://acevedocrisologopablo48-lgtm.github.io/visor-tolva-r3/Montaje.html) antes de intervenir el equipo. Los tres ensambles integran los acoples, los chaveteros y los asientos KSE. La vista Guarda G-22 permite ver la cubierta cerrada o transparente. El registro de interferencias está en Verificaciones dentro del ZIP de cortes.

El archivo `index.html` contiene los datos 3D comprimidos. La interacción está en `src/r26s.js`.

```sh
npm ci
npm run dev
npm run build
```

GitHub Pages sirve la rama `gh-pages`.
