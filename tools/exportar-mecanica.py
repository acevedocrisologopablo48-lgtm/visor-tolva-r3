"""Exporta la tolva R22 desde el expediente local y separa los órganos móviles."""

import argparse
import csv
from importlib import import_module
import json
from pathlib import Path
import sys

from OCP.BRepMesh import BRepMesh_IncrementalMesh

base_exporter = import_module("exportar-visor")


def base_modules(model, cad, r21, r20):
    data = json.loads((r21 / "Ingenieria/piezas.json").read_text(encoding="utf-8-sig"))
    tank_bounds = [piece["bounds"] for piece in data.values() if piece.get("group") == "Cuba"]
    with (cad / "R22_Native.tsv").open(encoding="utf-8-sig", newline="") as source:
        modules = list(csv.reader(source, delimiter="\t"))
    for name, _, _, role, *_ in modules:
        number = int(name.split("_")[1])
        if number >= 37:
            continue
        candidates = [
            cad / "STEP_modulos" / f"{name}.step",
            r21 / "STEP_modulos" / f"R21{name[3:]}.step",
            r20 / "STEP_modulos" / f"R20{name[3:]}.step",
        ]
        path = next(path for path in candidates if path.is_file())
        for section, side, vertices, triangles in base_exporter.meshes(path, 1.25, number, tank_bounds):
            suffix = section or {-1: "izquierdo", 0: "", 1: "derecho"}[side]
            label = f"Módulo {number:02d} {suffix}".rstrip()
            finish = section or base_exporter.COLOR_BY_MODULE.get(number, "herraje")
            model.add(label, role, vertices, triangles, finish, number not in base_exporter.SKIP_OUTLINES,
                      module=number, section=section, side=side)
        print(name, flush=True)


def mechanical_modules(model, mechanical):
    upper = (0, mechanical.y_upper / 1000, mechanical.centerline / 1000)
    lower = (0, mechanical.y_lower / 1000, mechanical.centerline / 1000)
    motor = (0, mechanical.y_motor / 1000, mechanical.centerline / 1000)
    catalog = [
        ("Eje de compuerta y acople", 37, "rotating", "eje", upper, "transmision",
         {"R22-01", "R22-02", "R22-04", "R22-05", "R22-06"}),
        ("Eje conducido y rueda Z45", 38, "rotating", "rueda-conducida", upper, "rueda",
         {"R22-07S", "R22-09S"}),
        ("Eje motriz, limitador y piñón Z19", 38, "driven", "pinon-motriz", lower, "rueda",
         {"R22-07I", "R22-09I", "R22-12"}),
        ("Polea del reductor", 39, "driven", "polea-reductor", lower, "rueda",
         {"R22-14", "R22-17"}),
        ("Polea del motor", 39, "driven", "polea-motor", motor, "rueda",
         {"R22-16", "R22-18"}),
        ("Correas XPA", 39, "fixed", "correas", None, "correa",
         {"R22-19-3159", "R22-19-3179"}),
        ("Reductor helicoidal", 40, "fixed", "reductor", None, "reductor", {"R22-13"}),
        ("Motor eléctrico", 40, "fixed", "motor", None, "motor", {"R22-15"}),
        ("Chumaceras", 40, "fixed", None, None, "transmision",
         {"R22-08S1", "R22-08S2", "R22-08I1", "R22-08I2"}),
        ("Guarda de cadena", 42, "fixed", None, None, "resguardo", {"R22-31"}),
        ("Guarda de poleas", 42, "fixed", None, None, "resguardo", {"R22-32"}),
        ("Guardas de acoples", 42, "fixed", None, None, "resguardo", {"R22-33", "R22-34"}),
        ("Guarda derecha", 43, "fixed", None, None, "resguardo", {"R22-03"}),
    ]
    tower = {part.code for part in mechanical.items if part.function == "soporte"}
    catalog.append(("Torre del accionamiento", 41, "fixed", None, None, "bastidor", tower))
    by_code = {part.code: part.shape for part in mechanical.items}
    used = set().union(*(codes for *_, codes in catalog))
    assert by_code.keys() - used == {"R22-11-1", "R22-11+1"}, by_code.keys() - used
    for label, module, role, drive, pivot, finish, codes in catalog:
        shapes = [by_code[code] for code in sorted(codes)]
        for shape in shapes:
            BRepMesh_IncrementalMesh(shape, .5, False, .42, True)
        vertices, triangles = base_exporter.geometry(shapes)
        model.add(label, role, vertices, triangles, finish, pivot=pivot,
                  module=module, side=1, drive=drive)
        print(label, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expediente", type=Path)
    args = parser.parse_args()
    source = args.expediente.resolve()
    origin = source.parent / "tolva-r22-mecanica"
    sys.path.insert(0, str(origin / "Fuentes" if source.name=="tolva-r22-cierre" else source / "Fuentes"))
    import maqueta_accionamiento as mechanical

    base_exporter.COLORS.update(rueda="#687b8a", correa="#303840", motor="#275875", reductor="#657a89")
    model = base_exporter.File()
    base_modules(model, source / "CAD", source.parent / "tolva-r21-uniones", source.parent / "tolva-r20-apto/CAD")
    mechanical_modules(model, mechanical)
    if source.name=="tolva-r22-cierre":
        from integrar_cierre import collect, MODULES

        additions,_ = collect()
        base_exporter.COLORS.update(freno="#c68029", concreto="#93a1aa")
        for spec in MODULES:
            for side in (-1,0,1):
                side_pieces = []
                for p in additions:
                    if p.function != spec.function:
                        continue
                    bounds = mechanical.measure(p.shape)[0]
                    part_side = -1 if bounds[3] < 0 else 1 if bounds[0] > 0 else 0
                    if part_side == side:
                        side_pieces.append(p.shape)
                if not side_pieces:
                    continue
                for shape in side_pieces:
                    BRepMesh_IncrementalMesh(shape,.6,False,.45,True)
                vertices,triangles = base_exporter.geometry(side_pieces)
                finish = {45:"freno",46:"freno",49:"concreto",51:"concreto"}.get(spec.number,"transmision")
                model.add(spec.label.replace("_"," "),spec.role,vertices,triangles,finish,
                          module=spec.number,side=side)
    output = Path(__file__).resolve().parents[1] / "public/assets/model/tolva-r22.glb"
    model.write(output)


if __name__ == "__main__":
    main()
