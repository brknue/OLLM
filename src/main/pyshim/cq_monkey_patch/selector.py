# Adapted for OLLM from FutureCAD (https://github.com/JohanStackk/FutureCAD/tree/7773352aaa9e3ff787f86216ba087ab5e8532387/src/cq_monkey_patch),
# MIT License, Copyright (c) 2026 Jiahao Li and the FutureCAD contributors. B-Rep grounding (Query, filletQ/chamferQ/shellQ) needs
# FutureCAD's grounding server and is not included; everything else is unchanged.
from typing import Sequence

from cadquery import Selector


class NearestToPointsSelector(Selector):
    def __init__(self, pnts: list):
        self.pnts = pnts

    def filter(self, objectList: Sequence):
        selected = set()
        for p in self.pnts:
            px, py, pz = p

            def dist(shp):
                center = shp.Center()
                return (
                    (center.x - px) ** 2 + (center.y - py) ** 2 + (center.z - pz) ** 2
                )

            nearest = min(objectList, key=dist)
            selected.add(nearest)
        return [s for s in selected]
