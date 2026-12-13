# Adapted for OLLM from FutureCAD (https://github.com/JohanStackk/FutureCAD/tree/7773352aaa9e3ff787f86216ba087ab5e8532387/src/cq_monkey_patch),
# MIT License, Copyright (c) 2026 Jiahao Li and the FutureCAD contributors. B-Rep grounding (Query, filletQ/chamferQ/shellQ) needs
# FutureCAD's grounding server and is not included; everything else is unchanged.


class Query:
    """Placeholder: FutureCAD's B-Rep grounding queries need its grounding server, which OLLM does not run."""

    def __init__(self, *args, **kwargs):
        raise NotImplementedError("FutureCAD Query selectors (filletQ, chamferQ, shellQ) need the FutureCAD grounding server")


def bbox_hash(*args, **kwargs):
    raise NotImplementedError("FutureCAD B-Rep grounding is not available in OLLM")
