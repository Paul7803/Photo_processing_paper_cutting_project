"""Deterministic simple-background silhouette and line art."""
import cv2
import numpy as np
from ..config import CANVAS_SIZE
from ..core.connectivity import components
from ..core.mask import decode_image, encode_mask
from ..core.stage import Stage
from ..schemas import LayerModel, TransformResponse


def fill_holes(mask):
    """Fill enclosed background only; preserve gaps open to the outside."""
    padded = np.pad(mask.astype(np.uint8), 1)
    exterior = padded.copy()
    cv2.floodFill(exterior, None, (0, 0), 2, flags=8)
    return (padded | (exterior == 0).astype(np.uint8))[1:-1, 1:-1].astype(bool)


def silhouette(rgb, tolerance, fill):
    # Lab separates colour from luminance: bright feathers need not become sky.
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    border = np.concatenate((lab[0], lab[-1], lab[:, 0], lab[:, -1]))
    background = np.median(border, axis=0)
    distance = np.linalg.norm(lab - background, axis=2)
    border_distance = np.linalg.norm(border - background, axis=1)
    # Larger tolerance classifies more similar colours as background.
    threshold = max(8.0, float(np.percentile(border_distance, 90))) + 60*tolerance
    mask = (distance > threshold).astype(np.uint8)
    # Small closing repairs pinholes without broadly dilating feather tips.
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    return fill_holes(mask) if fill else mask.astype(bool)


class PhotoTransformStage(Stage):
    name = 'transform.photo'
    owner = '输入端'
    implemented = True
    description = '简单背景剪影 / Canny 线稿，等比例缩放与细节控制'
    def run(self, req):
        rgb = decode_image(req.imageDataUrl)
        h, w = rgb.shape[:2]
        scale = (CANVAS_SIZE - 64) / max(h, w)
        rgb = cv2.resize(rgb, (max(1, round(w*scale)), max(1, round(h*scale))), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
        gray = cv2.GaussianBlur(gray, (5,5), 0)
        p = req.params
        if p.mode == 'lineart':
            high = 220 - 160*p.detail
            mask = cv2.Canny(gray, high*0.4, high) > 0
        else:
            mask = silhouette(rgb, p.backgroundTolerance, p.fillHoles)
        labels, regions = components(mask)
        minimum = max(2, int((1-p.detail)*160))
        keep = np.array([False] + [r.area >= minimum for r in regions])
        mask = keep[labels].astype(np.uint8)
        k = max(1, round(p.lineWidth*2))
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k,k)))
        if p.mode == 'silhouette' and p.fillHoles:
            mask = fill_holes(mask).astype(np.uint8)
        out = np.zeros((CANVAS_SIZE, CANVAS_SIZE), bool)
        h,w = mask.shape
        y,x = (CANVAS_SIZE-h)//2, (CANVAS_SIZE-w)//2
        out[y:y+h,x:x+w] = mask > 0
        return TransformResponse(layers=[LayerModel(layerId='L0', name='照片剪纸', maskDataUrl=encode_mask(out))],
                                 note='完整主体剪影基于边缘背景颜色，默认填充内部孔洞；复杂背景或主体与背景颜色接近时需手工修整。请在下一步检查并补桥。')
