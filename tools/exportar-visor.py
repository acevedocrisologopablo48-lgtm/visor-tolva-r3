"""Malla GLB de los STEP. Uso: python tools/exportar-visor.py ../outputs/tolva-r21-uniones"""

import argparse
from collections import defaultdict
import json
import struct
from pathlib import Path

import numpy as np
from OCP.BRep import BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.Bnd import Bnd_Box
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS


COLORS = {
    "bastidor": "#466679",
    "cuba": "#5c8096",
    "revestimiento": "#a4b6bd",
    "hoja": "#326079",
    "herraje": "#4a5963",
    "transmision": "#8d9599",
    "vástago": "#aeb8bf",
    "resguardo": "#d4a649",
    "cucharón": "#b88543",
}
COLOR_BY_MODULE = {
    1: "bastidor", 2: "cuba", 3: "revestimiento", 4: "transmision", 5: "transmision",
    6: "hoja", 9: "transmision", 16: "transmision", 17: "transmision",
    18: "transmision", 21: "transmision", 22: "transmision", 23: "bastidor",
    24: "bastidor", 25: "vástago", 26: "vástago", 27: "resguardo",
}
SKIP_OUTLINES = {7, 8, 12, 13, 28, 29, 30, 31, 32, 33, 34, 35}
SHAFT_PIVOT = np.array([0, 2.6352, .770], dtype=np.float32)
SPLIT_MODULES = {2, 4, 5, 7, 8, 9, 12, 13, 16, 17, 18, 27, 28, 36}


def read_step(path):
    reader = STEPControl_Reader()
    if reader.ReadFile(str(path)) != IFSelect_RetDone:
        raise ValueError(f"No se pudo leer {path.name}")
    reader.TransferRoots()
    return reader.OneShape()


def geometry(shapes):
    points, indices = [], []
    count = 0
    for face in faces(shapes):
        origin = TopLoc_Location()
        mesh = BRep_Tool.Triangulation_s(face, origin)
        if mesh is None:
            continue
        t = origin.Transformation()
        nodes = [mesh.Node(i).Transformed(t).Coord() for i in range(1, mesh.NbNodes() + 1)]
        winding = (0, 2, 1) if face.Orientation() == TopAbs_REVERSED else (0, 1, 2)
        triangles = np.array([mesh.Triangle(i).Get() for i in range(1, mesh.NbTriangles() + 1)], dtype=np.uint32)
        if not triangles.size:
            continue
        indices.append(triangles[:, winding] + count - 1)
        points.append(np.asarray(nodes, dtype=np.float32) / 1000)
        count += len(nodes)
    return np.concatenate(points), np.concatenate(indices)


def faces(shapes):
    for shape in shapes:
        explorer = TopExp_Explorer(shape, TopAbs_FACE)
        while explorer.More():
            yield TopoDS.Face(explorer.Current())
            explorer.Next()


def meshes(path, tolerance, module=None, tank_bounds=()):
    shape = read_step(path)
    BRepMesh_IncrementalMesh(shape, tolerance, False, .42, True)
    if module not in SPLIT_MODULES:
        yield None, 0, *geometry([shape])
        return

    groups = defaultdict(list)
    explorer = TopExp_Explorer(shape, TopAbs_SOLID)
    while explorer.More():
        solid = explorer.Current()
        explorer.Next()
        box = Bnd_Box()
        BRepBndLib.AddOptimal_s(solid, box, False, False)
        low, high = box.CornerMin().Coord(), box.CornerMax().Coord()
        if module == 2:
            tank = any(max(abs(a - b) for a, b in zip((*low, *high), bounds)) < .05 for bounds in tank_bounds)
            groups["cuba" if tank else "bastidor", 0].append(solid)
        else:
            side = 1 if low[0] > 0 else -1 if high[0] < 0 else 0
            groups[None, side].append(solid)
    for (section, side), bodies in sorted(groups.items()):
        yield section, side, *geometry(bodies)


def vertex_normals(vertices, triangles):
    normals = np.zeros_like(vertices)
    a, b, c = vertices[triangles].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    for column in triangles.T:
        np.add.at(normals, column, face_normals)
    length = np.linalg.norm(normals, axis=1, keepdims=True)
    return normals / np.maximum(length, 1e-25)


def rgb_linear(color):
    components = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [((c + .055) / 1.055) ** 2.4 if c > .04045 else c / 12.92 for c in components] + [1]


class File:
    def __init__(self):
        self.binary = bytearray()
        self.doc = dict(asset={"version": "2.0"}, scene=0, scenes=[{"nodes": []}], nodes=[],
                        meshes=[], materials=[], bufferViews=[], accessors=[], buffers=[])
        self.materials = {}

    def accessor(self, values, target, include_bounds=False):
        self.binary.extend(b"\0" * (-len(self.binary) % 4))
        offset = len(self.binary)
        raw = np.asarray(values, dtype="<f4" if target == 34962 else "<u4").tobytes()
        self.binary.extend(raw)
        views = self.doc["bufferViews"]
        accesses = self.doc["accessors"]
        view = len(views)
        views.append(dict(buffer=0, byteOffset=offset, byteLength=len(raw), target=target))
        accessor = dict(bufferView=view, componentType=5126 if target == 34962 else 5125,
                        count=len(values), type="VEC3" if target == 34962 else "SCALAR")
        if include_bounds:
            accessor["min"] = values.min(axis=0).tolist()
            accessor["max"] = values.max(axis=0).tolist()
        accesses.append(accessor)
        return len(accesses) - 1

    def add(self, name, role, vertices, triangles, finish, outlines=True, pivot=None, **extras):
        if pivot is None and role == "rotating":
            pivot = SHAFT_PIVOT
        if pivot is not None:
            pivot = np.asarray(pivot, dtype=np.float32)
            vertices -= pivot
        if finish not in self.materials:
            self.materials[finish] = len(self.doc["materials"])
            self.doc["materials"].append(dict(
                name=finish,
                pbrMetallicRoughness=dict(baseColorFactor=rgb_linear(COLORS[finish]),
                                          metallicFactor=.15, roughnessFactor=.56),
            ))
        attributes = dict(POSITION=self.accessor(vertices, 34962, True),
                          NORMAL=self.accessor(vertex_normals(vertices, triangles), 34962))
        primitive = dict(attributes=attributes, indices=self.accessor(triangles.ravel(), 34963),
                         material=self.materials[finish], mode=4)
        self.doc["meshes"].append(dict(primitives=[primitive]))
        node = dict(name=name, mesh=len(self.doc["meshes"]) - 1, extras=dict(role=role, outlines=outlines, **extras))
        if pivot is not None:
            node["translation"] = pivot.tolist()
        self.doc["nodes"].append(node)
        self.doc["scenes"][0]["nodes"].append(len(self.doc["nodes"]) - 1)

    def write(self, path):
        self.binary.extend(b"\0" * (-len(self.binary) % 4))
        self.doc["buffers"].append({"byteLength": len(self.binary)})
        raw = json.dumps(self.doc, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        raw += b" " * (-len(raw) % 4)
        file_bytes = 12 + 8 + len(raw) + 8 + len(self.binary)
        with path.open("wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, file_bytes))
            f.write(struct.pack("<I4s", len(raw), b"JSON"))
            f.write(raw)
            f.write(struct.pack("<I4s", len(self.binary), b"BIN\0"))
            f.write(self.binary)
        print(f"{path.name}: {file_bytes / 1048576:.2f} MiB", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expediente", type=Path)
    args = parser.parse_args()
    current = (args.expediente / "R21_Native.tsv").is_file()
    cad = args.expediente if current else args.expediente / "CAD"
    reference = args.expediente.parent / "tolva-r20-apto" / "CAD" if current else cad
    target = Path(__file__).resolve().parents[1] / "public" / "assets" / "model"
    model = File()
    revision = "R21" if current else "R20"
    tank_bounds = []
    if current:
        parts = json.loads((cad / "Ingenieria" / "piezas.json").read_text(encoding="utf-8-sig"))
        tank_bounds = [part["bounds"] for part in parts.values() if part.get("group") == "Cuba"]
    modules = (cad / (revision + "_Native.tsv")).read_text(encoding="utf-8-sig").splitlines()
    for row in modules:
        module, _, _, role, *_ = row.split("\t")
        position = int(module.split("_")[1])
        path = cad / "STEP_modulos" / f"{module}.step"
        if current and not path.exists():
            path = reference / "STEP_modulos" / ("R20" + module[3:] + ".step")
        for section, side, vertices, triangles in meshes(path, 1.25, position if current else None, tank_bounds):
            suffix = section or {-1: "izquierdo", 0: "", 1: "derecho"}[side]
            name = f"Módulo {position:02d} {suffix}".rstrip()
            finish = section or COLOR_BY_MODULE.get(position, "herraje")
            model.add(name, role, vertices, triangles, finish, position not in SKIP_OUTLINES,
                      module=position, section=section, side=side)
            print(f"{name}: {len(triangles)} triángulos", flush=True)
    model.write(target / f"tolva-{revision.lower()}.glb")
    if current:
        return
    for deg in (0, 18):
        bucket = File()
        _, _, vertices, triangles = next(meshes(cad / "Auditoria_cucharon" / f"Cucharon_R20_{deg:02d}grados.step", .8))
        bucket.add("Cucharón", "fixed", vertices, triangles, "cucharón")
        bucket.write(target / f"cucharon-r20-{deg:02d}.glb")


if __name__ == "__main__":
    main()
