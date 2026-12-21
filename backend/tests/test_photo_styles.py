"""Exercise the two photo modes without relying on private sample photographs."""
import sys
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.mask import decode_mask, encode_rgba
from app.core.papercut.finish import clean, join_nearby, reinforce
from app.core.papercut.subject import prepare
from app.main import app
from app.schemas import PhotoGuide

client = TestClient(app)


def photo():
    rgba = np.full((220, 320, 4), (172, 207, 242, 255), np.uint8)
    cv2.ellipse(rgba, (132, 115), (75, 42), -18, 0, 360, (45, 38, 65, 255), -1)
    cv2.circle(rgba, (185, 65), 31, (53, 31, 36, 255), -1)
    cv2.ellipse(rgba, (121, 110), (41, 13), -22, 0, 360, (225, 209, 160, 255), -1)
    return rgba


def post(image, **params):
    return client.post('/api/transform/photo', json={
        'imageDataUrl': encode_rgba(image),
        'params': params,
    })


def generate(image, **params):
    response = post(image, **params)
    assert response.status_code == 200, response.text[:300]
    data = response.json()
    assert not data['stubbed'] and len(data['layers']) == 1
    mask = decode_mask(data['layers'][0]['maskDataUrl'])
    assert mask.shape == (1024, 1024) and mask.any()
    assert not mask[:30].any() and not mask[:, :30].any()
    return mask


def test_feather_reproducible_and_parameterised():
    image = photo()
    first = generate(image, mode='feather')
    second = generate(image, mode='feather')
    np.testing.assert_array_equal(first, second)
    plain = generate(image, mode='feather', ornament=0)
    assert np.count_nonzero(plain ^ first) > 500
    uncropped = generate(image, mode='feather', centerSubject=False)
    assert np.ptp(np.nonzero(uncropped)[1]) < np.ptp(np.nonzero(first)[1])


def test_guides_and_invalid_positions():
    image = photo()
    with_eye = generate(image, mode='feather', guides=[dict(x=.58, y=.30, kind='eye')])
    plain = generate(image, mode='feather')
    assert (with_eye ^ plain).any()
    outside = post(image, mode='feather', guides=[dict(x=.99, y=.99, kind='eye')])
    assert outside.status_code == 422 and '点睛' in outside.json()['detail']
    for params in [dict(ornament=2), dict(mirror='middle'),
                   dict(guides=[dict(kind='keep', x=1.1, y=.2)]),
                   dict(guides=[dict(kind='keep', x=.3, y=.4)] * 65)]:
        assert post(image, mode='feather', **params).status_code == 422


def test_separate_marked_subjects_and_background():
    bgr = np.full((540, 960, 3), 235, np.uint8)
    cv2.circle(bgr, (280, 270), 140, (40, 20, 40), -1)
    cv2.circle(bgr, (700, 270), 90, (40, 20, 40), -1)
    guides = [PhotoGuide(x=x/960, y=.5, kind='keep') for x in (280, 700)]
    subject = prepare(bgr, False, guides, False, 'auto')
    assert subject.mask[274, 284] and subject.mask[274, 695]
    guides[1].kind = 'remove'
    subject = prepare(bgr, False, guides, False, 'auto')
    assert subject.mask[274, 284] and not subject.mask[274, 695]


@pytest.mark.parametrize('side', ['left', 'right'])
def test_building_symmetry_is_opt_in(side):
    rgba = np.full((190, 320, 4), 255, np.uint8)
    rgba[55:170, 50:250, :3] = 90
    rgba[20:70, 122:166, :3] = 40
    for x in [74, 126, 183]:
        rgba[90:143, x:x+21, :3] = 230
    natural = generate(rgba, mode='architecture')
    assert not np.array_equal(natural, np.fliplr(natural))
    mirrored = generate(rgba, mode='architecture', mirror=side)
    np.testing.assert_array_equal(mirrored, np.fliplr(mirrored))


def test_degenerate_inputs():
    blank = np.full((100, 100, 4), 255, np.uint8)
    for mode in ['architecture', 'feather']:
        assert post(blank, mode=mode).status_code == 422
        assert post(blank[:1], mode=mode).status_code == 422
        generate(photo(), mode=mode, extraction='whole')
        generate(photo(), mode=mode, extraction='center')


def test_bounded_joins_and_width_reinforcement():
    a = np.zeros((60, 180), np.uint8)
    for x in (10, 38, 66, 150):
        a[15:45, x:x + 20] = 1
    joined = join_nearby(a, max_gap=12)
    assert np.all(joined[a != 0])
    assert cv2.connectedComponents(joined, connectivity=4)[0] == 3
    assert not joined[:, 90:145].any()
    assert not a[:, 30:38].any()
    a[30, 30:38] = 1
    reinforced = reinforce(a)
    assert reinforced[29, 34] and reinforced[31, 34]
    assert np.all(reinforced >= a)
    assert not reinforced[:, 90:145].any()


def test_small_hole_and_diagonal_island():
    a = np.zeros((32, 32), np.uint8)
    a[2:17, 2:17] = 1
    a[17, 17] = 1
    a[8, 8] = 0
    b = clean(a, 2, 2)
    assert b[8, 8] and not b[17, 17] and not b[0, 0]


@pytest.mark.parametrize('style', ['circle', 'double'])
def test_frame_meets_subject_and_has_a_margin(style):
    a = generate(photo(), mode='feather', photoFrame=style)
    assert cv2.connectedComponents(a.astype('uint8'), connectivity=4)[0] == 2
    assert a[512, 33] and a[33, 512]
    assert not a[:32].any() and not a[:, :32].any()


@pytest.mark.parametrize('mirror', ['left', 'right'])
@pytest.mark.parametrize('simplify', [False, True])
def test_mirror_with_frame_preserves_symmetry_and_separate_beam(mirror, simplify):
    rgba = np.full((160, 220, 4), 255, np.uint8)
    rgba[25:135, 48:166, :3] = 30
    rgba[50:120:10, 66:156, :3] = 245
    rgba[60:130, 78:145:14, :3] = 240
    before = generate(rgba, mode='architecture', simplifyArchitecture=simplify, mirror=mirror)
    out = generate(rgba, mode='architecture', simplifyArchitecture=simplify, mirror=mirror, photoFrame='double')
    np.testing.assert_array_equal(out, np.fliplr(out))
    # This isolated beam is farther from the façade than the 23 px bridge
    # budget. The frame should meet the façade, without inventing a column.
    count, labels = cv2.connectedComponents(np.uint8(before), connectivity=4)
    if simplify:
        # The simplified relief merges the thin grid into the wall before framing.
        assert count == cv2.connectedComponents(np.uint8(out), connectivity=4)[0] == 2
        return
    assert count == 3
    distance = cv2.distanceTransform(np.uint8(labels != 1), cv2.DIST_L2, 5)
    assert distance[labels == 2].min() > 23
    assert cv2.connectedComponents(np.uint8(out), connectivity=4)[0] == count


def test_simplification_reduces_roof_texture_without_filling_large_window():
    image = np.full((240, 320, 4), 255, np.uint8)
    image[25:215, 35:285, :3] = 72
    for x in range(60, 260, 12):
        image[40:100, x:x+4, :3] = 125
    image[124:190, 130:190, :3] = 245
    original = generate(image, mode='architecture', simplifyArchitecture=False)
    simple = generate(image, mode='architecture')
    roof = np.s_[270:420, 200:820]
    assert simple[roof].mean() > .95
    assert simple[roof].mean() > original[roof].mean()
    assert not simple[650, 512]


def test_preview_strokes_overlap_and_match_segmentation():
    from app.core.papercut.subject import segment
    from app.stages.transform_photo import photo_input

    image = encode_rgba(photo())
    guides = [
        dict(kind='keep', x=.2, y=.5, path=[[.7, .5]], radius=.035),
        dict(kind='remove', x=.45, y=.45, path=[[.45, .55]], radius=.012),
    ]
    payload = dict(imageDataUrl=image, params=dict(mode='architecture', guides=guides))
    url = '/api/transform/photo/subject'
    result = client.post(url, json=payload)
    assert result.status_code == 200 and not result.json()['empty']
    mask = segment(cv2.cvtColor(photo_input(image), cv2.COLOR_RGB2BGR), True,
                   [PhotoGuide(**g) for g in guides])
    from app.core.mask import decode_image
    overlay = decode_image(result.json()['overlay'])
    np.testing.assert_array_equal(overlay[:, :, 0] < 128, mask > 0)
    assert mask[330, 300] and mask[330, 580] and not mask[330, 432]
    guides[0]['path'] = [[1.1, .5]]
    assert client.post(url, json=payload).status_code == 422
