"""端到端冒烟测试：确认"所有功能留空"的情况下总流程仍可跑通。

运行：cd backend && python -m pytest tests -q
"""

from __future__ import annotations

import base64
import io
import sys
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.pipeline import run_pipeline  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)


def _test_image_data_url(size: int = 256) -> str:
    """生成一张带圆形主体的测试图。"""
    yy, xx = np.mgrid[0:size, 0:size]
    circle = (xx - size / 2) ** 2 + (yy - size / 2) ** 2 < (size / 3) ** 2
    rgb = np.zeros((size, size, 3), dtype=np.uint8)
    rgb[circle] = (220, 220, 220)
    rgb[~circle] = (20, 20, 20)
    buf = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def test_health_lists_all_stages() -> None:
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 10
    assert body["implemented"] == 5  # 图片、字形、分析、补桥、分层


def test_photo_transform_returns_mask() -> None:
    r = client.post(
        "/api/transform/photo",
        json={"imageDataUrl": _test_image_data_url(), "params": {"mode": "silhouette"}},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["stubbed"] is False
    assert body["layers"][0]["maskDataUrl"].startswith("data:image/png;base64,")


def test_text_and_glyph_transform() -> None:
    r = client.post("/api/transform/text", json={"prompt": "一只戴斗笠的熊猫"})
    assert r.status_code == 200 and r.json()["stubbed"] is True

    r = client.post("/api/transform/glyph", json={"text": "福"})
    assert r.status_code == 200 and r.json()["stubbed"] is False


def test_workbench_analyze_bridge_unfold() -> None:
    mask = client.post(
        "/api/transform/photo", json={"imageDataUrl": _test_image_data_url()}
    ).json()["layers"][0]["maskDataUrl"]

    r = client.post("/api/manufact/analyze", json={"maskDataUrl": mask, "minWidthPx": 6})
    assert r.status_code == 200
    report = r.json()
    assert report["nComponents"] >= 1
    assert report["stubbed"] is False

    r = client.post("/api/manufact/bridge", json={"maskDataUrl": mask})
    assert r.status_code == 200 and r.json()["report"]["stubbed"] is False

    r = client.post("/api/fold/unfold", json={"sectorMaskDataUrl": mask, "n": 8, "size": 512})
    assert r.status_code == 200 and r.json()["stubbed"] is True


def test_showcase_split_and_animate() -> None:
    mask = client.post(
        "/api/transform/photo", json={"imageDataUrl": _test_image_data_url()}
    ).json()["layers"][0]["maskDataUrl"]

    r = client.post("/api/layers/split", json={"maskDataUrl": mask, "nLayers": 4})
    assert r.status_code == 200 and len(r.json()["layers"]) == 4

    r = client.post("/api/animate/frames", json={"maskDataUrl": mask, "nFrames": 6, "fps": 6})
    assert r.status_code == 200 and len(r.json()["frames"]) == 6


def test_export_svg_and_png() -> None:
    mask = client.post(
        "/api/transform/photo", json={"imageDataUrl": _test_image_data_url()}
    ).json()["layers"][0]["maskDataUrl"]

    r = client.post("/api/export/svg", json={"maskDataUrl": mask, "pxPerMm": 4})
    assert r.status_code == 200 and "<svg" in r.json()["svg"]

    r = client.post("/api/export/png", json={"maskDataUrl": mask, "scale": 2})
    assert r.status_code == 200 and r.json()["dataUrl"].startswith("data:image/png;base64,")


def test_headless_pipeline_runs_end_to_end() -> None:
    result = run_pipeline(_test_image_data_url(), n_layers=3, n_frames=4)
    stage_names = [s["stage"] for s in result["steps"]]
    assert stage_names == [
        "transform.photo",
        "manufact.analyze",
        "manufact.bridge",
        "layers.split",
        "animate.frames",
        "export.svg",
        "export.png",
    ]
    assert result["allStubbed"] is False
    assert result["steps"][3]["stubbed"] is False
    assert len(result["layers"]) == 3
    assert len(result["frames"]) == 4
