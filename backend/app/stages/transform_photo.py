"""Deterministic simple-background silhouette and line art."""
import cv2
import numpy as np
from ..config import CANVAS_SIZE
from ..core.connectivity import components
from ..core.mask import decode_image, encode_mask
from ..core.stage import Stage
from ..schemas import LayerModel, TransformResponse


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
            threshold, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            threshold = np.clip(threshold + (p.hollowRatio - 0.3)*100, 0, 254)
            border = np.r_[gray[0], gray[-1], gray[:,0], gray[:,-1]]
            mask = gray > threshold if np.median(border) <= threshold else gray <= threshold
        labels, regions = components(mask)
        minimum = max(2, int((1-p.detail)*160))
        keep = np.array([False] + [r.area >= minimum for r in regions])
        mask = keep[labels].astype(np.uint8)
        k = max(1, round(p.lineWidth*2))
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k,k)))
        out = np.zeros((CANVAS_SIZE, CANVAS_SIZE), bool)
        h,w = mask.shape
        y,x = (CANVAS_SIZE-h)//2, (CANVAS_SIZE-w)//2
        out[y:y+h,x:x+w] = mask > 0
        return TransformResponse(layers=[LayerModel(layerId='L0', name='照片剪纸', maskDataUrl=encode_mask(out))],
                                 note='传统算法初稿；剪影适合简单背景，复杂背景需手工修整。请在下一步检查并补桥。')
