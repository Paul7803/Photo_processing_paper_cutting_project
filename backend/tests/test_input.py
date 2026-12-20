import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cv2
import numpy as np
from fastapi.testclient import TestClient
from app.main import app
from app.core.connectivity import components
from app.core.mask import encode_mask, decode_mask
client = TestClient(app)


def test_labels_match_reference():
    rng = np.random.default_rng(42)
    for _ in range(20):
        mask = rng.random((30, 45)) > .6
        labels, regions = components(mask)
        n, reference = cv2.connectedComponents(mask.astype('uint8'), connectivity=4)
        assert len(regions) == n - 1
        assert sum(r.area for r in regions) == mask.sum()
        for i in range(1, n):
            assert len(np.unique(labels[reference == i])) == 1
    assert len(components(np.eye(4, dtype=bool))[1]) == 4


def test_bridge_preserves_paper_and_connects():
    mask = np.zeros((80,100), bool)
    mask[5:20,5:20] = True
    mask[50:60,70:80] = True
    mask[30:40,40:50] = True
    response = client.post('/api/manufact/bridge', json={'maskDataUrl':encode_mask(mask),'minWidthPx':4})
    assert response.status_code == 200
    body = response.json()
    out = decode_mask(body['maskDataUrl'])
    assert out[mask].all()
    assert body['report']['nComponents'] == 1
    assert len(body['report']['bridges']) == 2


def test_empty_mask_and_invalid_requests():
    empty = encode_mask(np.zeros((20,20),bool))
    assert client.post('/api/manufact/bridge',json={'maskDataUrl':empty}).json()['report']['nComponents'] == 0
    assert client.post('/api/transform/photo',json={'imageDataUrl':'broken'}).status_code == 422
    assert client.post('/api/transform/glyph',json={'text':'  '}).status_code == 422
    assert client.post('/api/manufact/analyze',json={'maskDataUrl':empty,'minWidthPx':-1}).status_code == 422


def test_glyphs_are_distinct_and_frame_works():
    masks = []
    for char in ['福','喜','囍']:
        r = client.post('/api/transform/glyph',json={'text':char})
        assert r.status_code == 200, r.text
        mask = decode_mask(r.json()['layers'][0]['maskDataUrl'])
        assert mask.any() and not mask.all()
        masks.append(mask)
    assert not np.array_equal(masks[0], masks[1])
    assert not np.array_equal(masks[1], masks[2])
    r = client.post('/api/transform/glyph',json={'text':'福','params':{'frame':'square'}})
    assert decode_mask(r.json()['layers'][0]['maskDataUrl'])[32,32]


def test_glyph_fonts_endpoint_and_fallback():
    res = client.get('/api/transform/fonts')
    assert res.status_code == 200
    fonts = res.json()
    assert any(f['id'] == 'default' for f in fonts)

    # Unsupported font preset returns 422
    bad = client.post('/api/transform/glyph', json={'text': '福', 'font': 'nonexistent'})
    assert bad.status_code == 422

    # 囍 may be absent in STXINGKA.TTF; backend must gracefully fall back instead of failing.
    r = client.post('/api/transform/glyph', json={'text': '囍', 'font': 'xingkai'})
    assert r.status_code == 200, r.text
    mask = decode_mask(r.json()['layers'][0]['maskDataUrl'])
    assert mask.any() and not mask.all()


def test_glyph_art_polarity_carving_frames_patterns_and_connectivity():
    # Relief vs intaglio produce inverted dominant paper coverage
    relief = client.post('/api/transform/glyph', json={
        'text': '福',
        'params': {'frame': 'diamond', 'glyphPolarity': 'relief', 'glyphConnect': True},
    })
    intaglio = client.post('/api/transform/glyph', json={
        'text': '福',
        'params': {'frame': 'diamond', 'glyphPolarity': 'intaglio', 'glyphConnect': True},
    })
    assert relief.status_code == 200 and intaglio.status_code == 200
    m_rel = decode_mask(relief.json()['layers'][0]['maskDataUrl'])
    m_int = decode_mask(intaglio.json()['layers'][0]['maskDataUrl'])
    assert m_int.sum() > m_rel.sum()
    assert len(components(m_rel)[1]) == 1
    assert len(components(m_int)[1]) == 1

    # Inner stroke carving removes interior pixels from solid strokes without emptying glyph
    solid = decode_mask(client.post('/api/transform/glyph', json={
        'text': '福',
        'params': {'lineWidth': 2.0, 'glyphCarving': 'none', 'glyphConnect': False},
    }).json()['layers'][0]['maskDataUrl'])
    for carving in ('hollow', 'crescent', 'dot'):
        carved = decode_mask(client.post('/api/transform/glyph', json={
            'text': '福',
            'params': {'lineWidth': 2.0, 'glyphCarving': carving, 'glyphConnect': False},
        }).json()['layers'][0]['maskDataUrl'])
        assert 0 < carved.sum() < solid.sum(), f'{carving} did not carve interior pixels'

    # Decorative frames & background lattices produce single cuttable component when connected
    for frame, pattern in [('petal', 'ice'), ('scallop', 'lattice'), ('circle', 'rays'), ('none', 'ice')]:
        r = client.post('/api/transform/glyph', json={
            'text': '春',
            'params': {'frame': frame, 'glyphPattern': pattern, 'glyphConnect': True},
        })
        assert r.status_code == 200, f'{frame}+{pattern}: {r.text}'
        m = decode_mask(r.json()['layers'][0]['maskDataUrl'])
        assert m.any() and not m.all()
        assert len(components(m)[1]) == 1, f'{frame}+{pattern} should be 1 component'


def test_photo_aspect_ratio_and_line_width():
    import base64, io
    from PIL import Image
    rgb = np.full((100,200,3),255,np.uint8)
    rgb[30:70,40:160] = 0
    buf=io.BytesIO(); Image.fromarray(rgb).save(buf,format='PNG')
    url='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()
    def generate(params):
        r=client.post('/api/transform/photo',json={'imageDataUrl':url,'params':params})
        assert r.status_code == 200
        return decode_mask(r.json()['layers'][0]['maskDataUrl'])
    mask=generate({'mode':'silhouette'})
    y,x=np.nonzero(mask)
    assert 2.8 < (x.max()-x.min())/(y.max()-y.min()) < 3.2
    thin=generate({'mode':'lineart','lineWidth':1})
    thick=generate({'mode':'lineart','lineWidth':4})
    assert thick.sum() > thin.sum() > 0


def test_colour_silhouette_preserves_bright_subject():
    from app.stages.transform_photo import silhouette
    rgb = np.full((120,160,3), (65,140,210), np.uint8)
    rgb[25:100,30:130] = (65,40,25)
    rgb[40:70,60:100] = (245,245,235)
    mask = silhouette(rgb, .3, True)
    assert mask[55,80] and mask[80,80]
    assert not mask[0,0]


def test_fill_holes_preserves_open_gaps():
    from app.stages.transform_photo import fill_holes, silhouette
    mask = np.zeros((60,60),bool)
    mask[10:50,10:50] = True
    mask[20:25,20:25] = False
    mask[10:30,35:40] = False
    out = fill_holes(mask)
    assert out[22,22]
    assert not out[20,37]
    rgb = np.full((60,60,3),(60,130,210),np.uint8)
    rgb[mask] = (20,20,20)
    assert not silhouette(rgb,.3,False)[22,22]
    assert silhouette(rgb,.3,True)[22,22]


def test_traditional_photo_matches_algorithm():
    from app.core.mask import encode_rgba
    from traditional_transfer.src.papercut import paper_mask

    rgba = np.full((160, 240, 4), 255, np.uint8)
    cv2.circle(rgba, (120, 80), 65, (170, 30, 10, 255), -1)
    cv2.circle(rgba, (100, 60), 22, (255, 255, 255, 255), -1)
    bgr = cv2.resize(cv2.cvtColor(rgba, cv2.COLOR_RGBA2BGR), (960, 640), interpolation=cv2.INTER_AREA)
    for crescents in (True, False):
        params = {'mode': 'traditional'}
        if not crescents:
            params['crescents'] = False
        response = client.post('/api/transform/photo', json={
            'imageDataUrl': encode_rgba(rgba), 'params': params,
        })
        assert response.status_code == 200
        mask = decode_mask(response.json()['layers'][0]['maskDataUrl'])
        expected = paper_mask(bgr, crescents=crescents) > 0
        assert mask.shape == (1024, 1024)
        assert mask.sum() == expected.sum() > 0
        np.testing.assert_array_equal(mask[192:832, 32:992], expected)


def test_bridge_pairs_equal_distance_connections_on_symmetric_paper():
    for width in (99, 100):
        mask = np.zeros((80, width), bool)
        mask[5:15, 5:-5] = True
        mask[30:40, 20:-20] = True
        response = client.post('/api/manufact/bridge', json={
            'maskDataUrl': encode_mask(mask), 'minWidthPx': 4,
        }).json()
        out = decode_mask(response['maskDataUrl'])
        assert np.array_equal(out, out[:, ::-1])
        assert out[22, 20] and out[22, -21]
        assert len(response['report']['bridges']) == 2
        assert response['report']['nComponents'] == 1
