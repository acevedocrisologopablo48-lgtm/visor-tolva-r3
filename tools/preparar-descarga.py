"""Prepara los fotogramas de las dos tandas R17 con µ pared = 0,30."""

import argparse
import json
from pathlib import Path


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ensayos", type=Path)
    args = parser.parse_args()
    dest = Path(__file__).resolve().parents[1] / "public" / "assets" / "documentos"
    for lot in (1, 2):
        tag = f"R17-30-L{lot}"
        report = load(args.ensayos / f"resultado-granular-{tag}.json")
        trace = load(args.ensayos / f"trayectorias-{tag}.json")
        confirmation = report["verification"]["confirmedAt"]
        records = []
        for rows, trace_frame in zip(report["times"], trace["frames"], strict=True):
            assert rows["t"] == trace_frame["t"] and rows["opening"] == trace_frame["opening"]
            records.append(dict(
                time=rows["t"], openFraction=rows["opening"], xyz=trace_frame["xyz"],
                phase="cierre confirmado" if rows["t"] >= confirmation else rows["controlState"],
                hopperKg=round(rows["hopper"]["kg"] + rows["channel"]["kg"], 3),
                bucketKg=round(rows["bucketBelowStrike"]["kg"] + rows["bucketHeap"]["kg"], 3),
            ))
        output = dict(
            initialKg=report["sumMassKg"], liftM=report["config"]["raisedBy"],
            bucketAngle=report["config"]["tiltDeg"],
            strokeMm=round(report["layoutR13"]["stroke"] * 1000),
            particleCount=report["particles"], frames=records,
        )
        (dest / f"descarga-tanda-{lot}.json").write_text(
            json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
