"""Font-backed glyph masks, with explicit missing-glyph validation."""
import os
from pathlib import Path
import cv2
import numpy as np
from fastapi import HTTPException
from fontTools.ttLib import TTFont, TTLibError
from PIL import Image, ImageDraw, ImageFont
from ..config import CANVAS_SIZE, ROOT_DIR
from ..core.mask import encode_mask
from ..core.stage import Stage
from ..schemas import LayerModel, TransformResponse

_FONT_CANDIDATES = [
    str(ROOT_DIR / 'assets/fonts/NotoSansSC.ttf'),
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/STHeiti Medium.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
]


def load_font(text, size):
    for path in [os.environ.get('PAPERCUT_FONT', '')] + _FONT_CANDIDATES:
        if not Path(path).is_file():
            continue
        try:
            with TTFont(path, fontNumber=0) as font:
                cmap = font.getBestCmap() or {}
                if not all(ord(c) in cmap for c in text):
                    continue
            return ImageFont.truetype(path, size)
        except (OSError, ValueError, TTLibError, AssertionError):
            continue
    raise HTTPException(422, '没有覆盖输入字符的字体，请设置 PAPERCUT_FONT 为中文 TTF/TTC 字体路径')


class GlyphTransformStage(Stage):
    name = 'transform.glyph'
    owner = '输入端'
    implemented = True
    description = '字体字形排版、笔画加粗、可选边框'
    def run(self, req):
        text = req.text.strip()
        if not text or len(text) > 8 or any(c.isspace() for c in text):
            raise HTTPException(422, '请输入 1–8 个非空白字符')
        if req.font != 'default':
            raise HTTPException(422, '目前仅支持 default 字体配置')
        size = CANVAS_SIZE
        font = load_font(text, 256)
        box = font.getbbox(text)
        ratio = min((size-192)/max(1,box[2]-box[0]), (size-192)/max(1,box[3]-box[1]))
        font = load_font(text, max(1, int(256*ratio)))
        box = font.getbbox(text)
        img = Image.new('L', (size,size))
        draw = ImageDraw.Draw(img)
        draw.text(((size-(box[2]-box[0]))/2-box[0], (size-(box[3]-box[1]))/2-box[1]), text, fill=255, font=font)
        mask = (np.asarray(img)>127).astype(np.uint8)
        k = max(1, round(req.params.lineWidth*3))
        mask = cv2.dilate(mask, np.ones((k,k), np.uint8))
        if req.params.frame == 'square':
            cv2.rectangle(mask, (32,32), (size-33,size-33), 1, 12)
        elif req.params.frame == 'circle':
            cv2.circle(mask, (size//2,size//2), size//2-24, 1, 12)
        return TransformResponse(layers=[LayerModel(layerId='L0',name=text,maskDataUrl=encode_mask(mask>0))], note='字形初稿已生成；请检查孤岛并按需补桥。')
