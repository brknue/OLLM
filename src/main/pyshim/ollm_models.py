# Runs one OLLM Python model task with ComfyUI's bundled Python (PyTorch with CUDA) plus OLLM's
# extra packages. Usage: python ollm_models.py <extra-packages-dir> <task> <input.json> <output.json>
# Tasks: entities (GLiNER2), forecast (Chronos-3), visual_search (Granite Embedding Vision R2),
# svg (StarVector 1B). Model revisions are pinned below.
import json
import os
import sys

sys.path.insert(0, sys.argv[1])
TASK, INP, OUT = sys.argv[2], sys.argv[3], sys.argv[4]
ARGS = json.load(open(INP, encoding="utf-8"))
REV = {
    "fastino/gliner2-base-v1": "f9634218e53580c56edf0de97ca1a7d3f1c2354e",
    "amazon/chronos-3-small": "807c03969daac1d7048aa2af2b7dadcee11d4747",
    "ibm-granite/granite-embedding-748m-vision-r2": "7998c8b63ecc66aa266005eff1bba8b920c1b2d5",
    "starvector/starvector-1b-im2svg": "380ab95d25a8e9ab1dc825debe238b4953ae13b9",
}


def entities():
    from gliner2 import GLiNER2
    m = GLiNER2.from_pretrained("fastino/gliner2-base-v1", revision=REV["fastino/gliner2-base-v1"])
    labels = [str(x).strip() for x in ARGS.get("labels", []) if str(x).strip()][:30] or ["person", "organization", "location", "date"]
    return m.extract_entities(str(ARGS["text"])[:20000], labels)


def forecast():
    import torch
    from chronos import BaseChronosPipeline
    series = [float(x) for x in ARGS["series"]][-4096:]
    if len(series) < 3:
        raise ValueError("Give at least 3 numbers")
    horizon = max(1, min(256, int(ARGS.get("horizon", 12))))
    p = BaseChronosPipeline.from_pretrained("amazon/chronos-3-small", revision=REV["amazon/chronos-3-small"], device_map="cuda" if torch.cuda.is_available() else "cpu")
    q, _ = p.predict_quantiles(torch.tensor([[series]], dtype=torch.float32), prediction_length=horizon, quantile_levels=[0.1, 0.5, 0.9])
    t = q[0][0] if isinstance(q, list) else q[0]
    return {"low": [round(float(v), 4) for v in t[:, 0]], "median": [round(float(v), 4) for v in t[:, 1]], "high": [round(float(v), 4) for v in t[:, 2]]}


def visual_search():
    import torch
    from sentence_transformers import MultiVectorEncoder
    exts = (".png", ".jpg", ".jpeg", ".webp", ".bmp")
    files = [os.path.join(ARGS["folder"], f) for f in sorted(os.listdir(ARGS["folder"])) if f.lower().endswith(exts)][:300]
    if not files:
        raise ValueError("No images in that folder")
    m = MultiVectorEncoder("ibm-granite/granite-embedding-748m-vision-r2", revision=REV["ibm-granite/granite-embedding-748m-vision-r2"], trust_remote_code=True, model_kwargs={"dtype": torch.bfloat16})
    scores = m.similarity(m.encode_query([str(ARGS["query"])[:500]]), m.encode_document(files)).tolist()[0]
    ranked = sorted(zip(files, scores), key=lambda x: -x[1])
    return [{"file": f, "score": round(float(s), 3)} for f, s in ranked[:20]]


def svg():
    import torch
    from PIL import Image
    from transformers import AutoModelForCausalLM
    sv = AutoModelForCausalLM.from_pretrained("starvector/starvector-1b-im2svg", revision=REV["starvector/starvector-1b-im2svg"], torch_dtype=torch.float16, trust_remote_code=True)
    sv = sv.cuda().eval() if torch.cuda.is_available() else sv.eval()
    img = sv.model.processor(Image.open(ARGS["image"]).convert("RGB"), return_tensors="pt")["pixel_values"]
    img = img.cuda() if torch.cuda.is_available() else img
    if img.shape[0] != 1:
        img = img.squeeze(0)
    text = sv.generate_im2svg({"image": img}, max_length=4000)[0]
    with open(ARGS["out"], "w", encoding="utf-8") as f:
        f.write(text)
    return {"file": ARGS["out"], "chars": len(text)}


try:
    result = {"ok": True, "result": {"entities": entities, "forecast": forecast, "visual_search": visual_search, "svg": svg}[TASK]()}
except Exception as e:  # reported back to OLLM
    result = {"ok": False, "error": f"{type(e).__name__}: {e}"[:1500]}
json.dump(result, open(OUT, "w", encoding="utf-8"))
