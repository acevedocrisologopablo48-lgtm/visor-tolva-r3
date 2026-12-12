"""Exporta la tolva R22 o R23 desde el expediente local y separa los órganos móviles."""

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
    table = "R23_Native.tsv" if (cad / "R23_Native.tsv").exists() else "R22_Native.tsv"
    with (cad / table).open(encoding="utf-8-sig", newline="") as source:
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


def mechanical_modules(model, mechanical, integrated=False, audited=False):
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
    if integrated:
        by_function = {name:{p.code for p in mechanical.items if p.function==name} for name in (
            "chaveta I","chaveta S","eje compuerta","acople salida","motorreductor","fijo","guarda","fijaciones")}
        catalog = [entry for entry in catalog if entry[1]==43]
        catalog += [
            ("Eje de compuerta y acople",37,"rotating","eje",upper,"transmision",by_function["eje compuerta"]),
            ("Eje conducido y rueda Z45",38,"rotating","rueda-conducida",upper,"rueda",
             {"R22-07S","R22-09S"}|by_function["chaveta S"]),
            ("Eje motriz y piñón Z19",38,"driven","pinon-motriz",lower,"rueda",
             {"R22-07I","R22-09I"}|by_function["chaveta I"]),
            ("Motorreductor SEW K87",39,"fixed",None,None,"motor",by_function["motorreductor"]),
            ("Limitador y eje de salida",52,"driven","salida-motorreductor",lower,"rueda",by_function["acople salida"]),
            ("Chumaceras",40,"fixed",None,None,"transmision",by_function["fijo"]),
            ("Guardas desmontables",42,"fixed",None,None,"resguardo",by_function["guarda"]),
            ("Fijaciones",53,"fixed",None,None,"herrajes",by_function["fijaciones"]),
        ]
    tower = {part.code for part in mechanical.items if part.function == "soporte"}
    catalog.append(("Torre del accionamiento", 41, "fixed", None, None, "bastidor", tower))
    if audited:
        for side, name in (("I", "izquierdo"), ("D", "derecho")):
            catalog.extend([
                (f"Tensor {name}", 56, "fixed", None, None, "transmision", {f"MG-TA-{side}"}),
                (f"Patín {name}", 56, "fixed", None, None, "patin", {f"MG-TZ-{side}"}),
            ])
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


def updated_modules(model, folder, numbers):
    for n in numbers:
        path = next(folder.glob(f"R23_{n:03d}_*.step"))
        for _,side,vertices,triangles in base_exporter.meshes(path,.50,18):
            label = ("Brazo y respaldo" if n == 18 else "Freno y fijaciones") + (" izquierdo" if side < 0 else " derecho")
            model.add(label,"moving",vertices,triangles,"transmision" if n==18 else "freno",module=n,side=side)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expediente", type=Path)
    args = parser.parse_args()
    source = args.expediente.resolve()
    origin = source.parent / "tolva-r22-mecanica"
    simplified = source.name=="tolva-r23-simplificada"
    audited = simplified or source.name=="tolva-r22-auditoria"
    integrated = simplified or source.name in ("tolva-r22-motorreductor","tolva-r22-auditoria")
    closure = source.name=="tolva-r22-cierre" or integrated
    sys.path.insert(0, str(origin / "Fuentes" if closure else source / "Fuentes"))
    import maqueta_accionamiento as mechanical
    if integrated:
        drive=source.parent/"tolva-r22-motorreductor" if audited else source
        sys.path.insert(0,str(drive/"Ingenieria"))
        from integrar_motorreductor import geometry as drive_geometry
        drive_geometry()
        if audited:
            sys.path.insert(0, str(source.parent / "tolva-r22-auditoria/Ingenieria"))
            from tensores_r22 import install
            install()

    base_exporter.COLORS.update(rueda="#687b8a", correa="#303840", motor="#275875",
                                reductor="#657a89", herrajes="#9aa5ad", patin="#43815b")
    model = base_exporter.File()
    base_modules(model, source / "CAD", source.parent / "tolva-r21-uniones", source.parent / "tolva-r20-apto/CAD")
    mechanical_modules(model, mechanical, integrated, audited)
    if closure:
        from integrar_cierre import collect, MODULES

        additions,_ = collect()
        if simplified:
            # El brazo de cada freno ya forma parte de la chapa continua del módulo 18.
            additions = [p for p in additions if not (p.code.startswith("R22-AC-") and p.code.split("-")[-1] in {"061","062","07","08","09"})]
        base_exporter.COLORS.update(freno="#c68029", concreto="#93a1aa")
        if simplified:
            updated_modules(model, source / "CAD/STEP_modulos", [45])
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
    output = Path(__file__).resolve().parents[1] / "public/assets/model" / ("tolva-r23.glb" if simplified else "tolva-r22.glb")
    model.write(output)


if __name__ == "__main__":
    main()
