"""Generate side-by-side photo drafts from the local project examples."""
import argparse
import base64
import io
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'backend'))
from app.core.mask import decode_mask, paper_rgba
from app.schemas import PhotoTransformRequest
from app.stages.transform_photo import PhotoTransformStage

SAMPLES = ROOT / '测试结果'
ARCH = ROOT / '建筑测试图片'
FONT = ROOT / 'backend/assets/fonts/NotoSansSC.ttf'
GROUPS = [
    ('01-重点对照', [SAMPLES / name for name in ('公鸡.jpg', '喜鹊-1.jpeg', '喜鹊-2.jpg', '埃菲尔铁塔.jpeg')]),
    ('02-楼阁与宫殿', [SAMPLES / '泰姬陵.jpg', ARCH / '天坛-祈年殿.jpg', ROOT / '天安门.jpg', ARCH / '故宫-太和殿.jpg']),
    ('03-城市地标', [ARCH / name for name in ('伦敦塔桥.jpg', '比萨斜塔.jpg', '东方明珠.jpg', '大本钟.jpg')]),
    ('04-更多样片', [ROOT / '鹰.jpg', ARCH / '自由女神像.jpg', ARCH / '布达拉宫.jpg', ARCH / '鸟巢.jpg']),
]
BIRDS = {'公鸡', '喜鹊-1', '喜鹊-2', '鹰'}


def photo_url(path):
    # Approximate the web upload limit without requiring a running server.
    image = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
    if max(image.size) <= 2048:
        data = path.read_bytes()
    else:
        image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        image.save(buf, format='JPEG', quality=92)
        data = buf.getvalue()
    return 'data:image/jpeg;base64,' + base64.b64encode(data).decode()


def render(url, mode, **options):
    req = PhotoTransformRequest(imageDataUrl=url, params={'mode': mode, **options})
    layer = PhotoTransformStage().run(req).layers[0]
    mask = decode_mask(layer.maskDataUrl)
    count, _, stats, _ = cv2.connectedComponentsWithStats(np.uint8(mask), connectivity=4)
    metrics = {
        'mode': mode, 'components': count - 1, 'paper_pixels': int(mask.sum()),
        'largest_share': round(float(stats[1:, 4].max() / mask.sum()), 5) if mask.any() else 0,
    }
    return Image.fromarray(paper_rgba(mask, layer.paperColor)), metrics


def board(title, rows):
    w, h = 1350, 369
    bg, text, red = '#faf7ef', '#332923', '#b51426'
    page = Image.new('RGB', (w, 150 + h * len(rows) + 58), bg)
    draw = ImageDraw.Draw(page)
    fonts = {s: ImageFont.truetype(str(FONT), s) for s in (18, 21, 24, 35)}
    draw.text((42, 23), '剪纸对照  /  ' + title[3:], text, fonts[35])
    draw.text((w-44, 31), title[:2] + '   /   04', red, fonts[24], anchor='ra')
    for j, label in enumerate(('输入照片', '传统剪纸', '花鸟 / 建筑剪纸')):
        draw.text((245 + 430*j, 95), label, red if j == 2 else text, fonts[24], anchor='ma')
    for i, (name, images, metrics) in enumerate(rows):
        top = 147 + i * h
        draw.line((40, top, w - 40, top), '#ded6c8', width=2)
        for j, src in enumerate(images):
            im = src.copy()
            im.thumbnail((384, 300), Image.Resampling.LANCZOS)
            x = 245 + 430*j
            page.paste(im, (x - im.width//2, top + 160 - im.height//2), im if j else None)
            caption = name if not j else f"{metrics[j-1]['components']} 个纸块"
            draw.text((x, top+315), caption, text if not j else '#7b655a', fonts[21], anchor='ma')
    draw.text((40, page.height - 44), '同一输入，默认参数，无手动标记。纸块按四邻域统计，实剪前仍需检查细线。', '#776962', fonts[18])
    return page


def framed_examples(out):
    """Demonstrate manual controls separately. No guides are used in the benchmark."""
    examples = [
        (SAMPLES / '公鸡.jpg', (.589, .120), 'none'),
        (SAMPLES / '喜鹊-1.jpeg', (.590, .200), 'none'),
        (SAMPLES / '喜鹊-2.jpg', (.598, .382), 'none'),
        (SAMPLES / '埃菲尔铁塔.jpeg', None, 'left'),
        (SAMPLES / '泰姬陵.jpg', None, 'left'),
        (ARCH / '天坛-祈年殿.jpg', None, 'left'),
    ]
    target = out / '窗花示范'
    target.mkdir(parents=True, exist_ok=True)
    board = Image.new('RGB', (1620, 1250), '#faf7ef')
    draw = ImageDraw.Draw(board)
    title = ImageFont.truetype(str(FONT), 38)
    label = ImageFont.truetype(str(FONT), 24)
    draw.text((46, 28), '双环菱纹窗花', '#34231e', title)
    draw.text((1570, 43), '上排手动点睛   /   下排左侧镜像', '#855449', label, anchor='ra')
    draw.line((46, 101, 1574, 101), '#d9cabb', width=2)
    records = []
    for i, (path, eye, mirror) in enumerate(examples):
        if not path.is_file():
            continue
        params = dict(mode='feather' if eye else 'architecture', photoFrame='double',
                      mirror=mirror, detail=.42 if eye else .5)
        if eye:
            params['guides'] = [dict(kind='eye', x=eye[0], y=eye[1])]
        image, metrics = render(photo_url(path), **params)
        image.save(target / (path.stem + '.png'))
        records.append({'source': str(path.relative_to(ROOT)), 'params': params, **metrics})
        x, y = 270 + (i % 3) * 540, 121 + (i // 3) * 556
        image.thumbnail((500, 500), Image.Resampling.LANCZOS)
        board.paste(image, (x - 250, y), image)
        draw.text((x, y + 500), path.stem, '#472d24', label, anchor='ma')
    if records:
        board.save(out / '窗花示范.jpg', quality=95, subsampling=0)
        (target / 'params.json').write_text(json.dumps(records, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def main(out):
    png = out / '透明PNG'
    png.mkdir(parents=True, exist_ok=True)
    records = []
    for title, paths in GROUPS:
        rows = []
        for path in paths:
            if not path.is_file():
                print('跳过缺失样图', path)
                continue
            mode = 'feather' if path.stem in BIRDS else 'architecture'
            url = photo_url(path)
            old, before = render(url, 'traditional')
            new, after = render(url, mode)
            new.save(png / (path.stem + '.png'))
            original = ImageOps.exif_transpose(Image.open(path)).convert('RGB')
            rows.append((path.stem, (original, old, new), (before, after)))
            records.append({'source': str(path.relative_to(ROOT)), 'before': before, 'after': after})
            print(path.name, before['components'], '→', after['components'], flush=True)
        if rows:
            board(title, rows).save(out / (title + '.jpg'), quality=94, subsampling=0)
    framed_examples(out)
    (out / 'metrics.json').write_text(json.dumps(records, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=SAMPLES / '优化对照')
    main(parser.parse_args().out)
