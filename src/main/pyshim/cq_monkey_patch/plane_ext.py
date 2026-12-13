# Adapted for OLLM from FutureCAD (https://github.com/JohanStackk/FutureCAD/tree/7773352aaa9e3ff787f86216ba087ab5e8532387/src/cq_monkey_patch),
# MIT License, Copyright (c) 2026 Jiahao Li and the FutureCAD contributors. B-Rep grounding (Query, filletQ/chamferQ/shellQ) needs
# FutureCAD's grounding server and is not included; everything else is unchanged.
from typing import Type

from cadquery import Plane


class PlaneEx(Plane):
    @classmethod
    def named(cls: Type["Plane"], stdName: str, origin=(0, 0, 0)) -> "Plane":
        namedPlanes = {
            "XY": Plane(origin, (1, 0, 0), (0, 0, 1)),
            "-XY": Plane(origin, (1, 0, 0), (0, 0, -1)),
            "YZ": Plane(origin, (0, 1, 0), (1, 0, 0)),
            "-YZ": Plane(origin, (0, 1, 0), (-1, 0, 0)),
            "ZX": Plane(origin, (0, 0, 1), (0, 1, 0)),
            "-ZX": Plane(origin, (0, 0, 1), (0, -1, 0)),
            "XZ": Plane(origin, (1, 0, 0), (0, -1, 0)),
            "-XZ": Plane(origin, (1, 0, 0), (0, 1, 0)),
            "YX": Plane(origin, (0, 1, 0), (0, 0, -1)),
            "-YX": Plane(origin, (0, 1, 0), (0, 0, 1)),
            "ZY": Plane(origin, (0, 0, 1), (-1, 0, 0)),
            "-ZY": Plane(origin, (0, 0, 1), (1, 0, 0)),
            "front": Plane(origin, (1, 0, 0), (0, 0, 1)),
            "back": Plane(origin, (-1, 0, 0), (0, 0, -1)),
            "left": Plane(origin, (0, 0, 1), (-1, 0, 0)),
            "right": Plane(origin, (0, 0, -1), (1, 0, 0)),
            "top": Plane(origin, (1, 0, 0), (0, 1, 0)),
            "bottom": Plane(origin, (1, 0, 0), (0, -1, 0)),
        }

        try:
            return namedPlanes[stdName]
        except KeyError:
            raise ValueError("Supported names are {}".format(list(namedPlanes.keys())))
