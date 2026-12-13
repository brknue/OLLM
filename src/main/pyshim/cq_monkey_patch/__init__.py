# Adapted for OLLM from FutureCAD (https://github.com/JohanStackk/FutureCAD/tree/7773352aaa9e3ff787f86216ba087ab5e8532387/src/cq_monkey_patch),
# MIT License, Copyright (c) 2026 Jiahao Li and the FutureCAD contributors. B-Rep grounding (Query, filletQ/chamferQ/shellQ) needs
# FutureCAD's grounding server and is not included; everything else is unchanged.
import cadquery as cq

from .workplane_ext import WorkplaneEx, set_filter_in_refine
from .plane_ext import PlaneEx
from .query import Query
from .selector import NearestToPointsSelector

__all__ = ["Query", "set_filter_in_refine"]

cq.selectors.NearestToPointsSelector = NearestToPointsSelector
cq.Workplane = WorkplaneEx
cq.Query = Query
cq.Plane.named = PlaneEx.named
