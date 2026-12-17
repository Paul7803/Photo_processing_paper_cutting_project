import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.core.mask import decode_mask, encode_mask, encode_rgba
from app.main import app
from app.stages import lamp_models

client = TestClient(app)
y, x = np.indices((96, 144))
mask = ((x-72)**2 + (y-48)**2 < 44**2) & ((x-72)**2 + (y-48)**2 > 13**2)
source = encode_rgba(np.stack([x, y*2, x+y, 255+0*x], axis=2))


def split(**body):
    response = client.post("/api/layers/split", json=body)
    assert response.status_code == 200, response.text
    data = response.json()
    assert not data["stubbed"]
    return data, np.array([decode_mask(v["maskDataUrl"]) for v in data["layers"]])


@pytest.mark.parametrize("count", [2, 3, 4, 5, 8])
def test_cutouts_survive(count):
    _, layers = split(maskDataUrl=encode_mask(mask), nLayers=count)
    assert len(layers) == count
    assert np.array_equal(layers.any(axis=0), mask)


def test_custom_bright_is_near():
    _, layers = split(maskDataUrl=encode_mask(mask), depthMapDataUrl=source, nLayers=3)
    assert x[layers[0]].mean() < x[layers[-1]].mean()


@pytest.mark.parametrize("payload", [{}, {"maskDataUrl": "bad"}, {"inputType": "paired",
                          "maskDataUrl": encode_mask(mask)}, {"maskDataUrl": encode_mask(mask & False)}])
def test_invalid(payload):
    assert client.post("/api/layers/split", json=payload).status_code == 422


def test_degraded_pair(monkeypatch):
    def unavailable(*_):
        raise FileNotFoundError
    monkeypatch.setattr(lamp_models, "depth", unavailable)
    data, layers = split(inputType="paired", originalDataUrl=source, maskDataUrl=encode_mask(mask), mode="depth")
    assert data["warnings"] and "LAB" in data["algorithm"]
    assert np.array_equal(layers.any(axis=0), mask)


def test_adaptive():
    data, layers = split(inputType="image", originalDataUrl=source, mode="adaptive", nLayers=3)
    assert "LAB" in data["algorithm"]
    assert layers.shape == (3, 96, 144)
