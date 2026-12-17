"""Local CPU models. Cache compact outputs, never upload user images."""
from functools import lru_cache
from pathlib import Path
from threading import Lock

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[3] / "models"
# Ultralytics reuses mutable predictor state across calls.
inference_lock = Lock()


@lru_cache(1)
def _session():
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    return ort.InferenceSession(str(ROOT / "depth-anything-v2-small/onnx/model.onnx"),
                                options, providers=["CPUExecutionProvider"])


@lru_cache(1)
def _sam():
    path = ROOT / "fastsam/FastSAM-s.pt"
    if not path.is_file():
        raise FileNotFoundError(path)
    from ultralytics import FastSAM
    return FastSAM(str(path))


@lru_cache(4)
def depth(pixels: bytes, shape: tuple) -> np.ndarray:
    h, w, _ = shape
    rgb = np.frombuffer(pixels, np.uint8).reshape(shape)
    scale = min(518 / min(w, h), 896 / max(w, h))
    size = tuple(max(1, round(x * scale / 14)) * 14 for x in (w, h))
    image = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC) / 255.
    image = (image - [.485, .456, .406]) / [.229, .224, .225]
    tensor = image.transpose(2, 0, 1)[None].astype(np.float32)
    field = _session().run(None, {"pixel_values": tensor})[0][0]
    lo, hi = np.percentile(field, [2, 98])
    if not hi > lo:
        raise ValueError("flat depth")
    field = np.clip((field - lo) / (hi - lo), 0, 1).astype(np.float32)
    return cv2.resize(cv2.bilateralFilter(field, 7, .05, 5), (w, h))


@lru_cache(4)
def regions(pixels: bytes, shape: tuple) -> np.ndarray:
    h, w, _ = shape
    bgr = np.frombuffer(pixels, np.uint8).reshape(shape)[:, :, ::-1].copy()
    result = _sam()(bgr, device="cpu", imgsz=640, max_det=80,
                    verbose=False, retina_masks=True, save=False)[0]
    labels = np.zeros((h, w), np.uint8)
    if result.masks is not None:
        masks = result.masks.data.cpu().numpy()
        # Large objects own their interior details. Skip scene-sized proposals.
        for i in np.argsort(-masks.mean(axis=(1, 2))):
            mask = masks[i] > .5
            if .001 < mask.mean() < .50 and (labels[mask] == 0).mean() > .65:
                labels[mask & (labels == 0)] = int(i) + 1
    return labels
