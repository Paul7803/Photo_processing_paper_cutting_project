# 相框纸雕灯分层与视觉回归

在相框创作页选择「上传剪纸」或「上传风景原图」。已有剪纸可以再点「为剪纸配原图」。默认完整保留剪纸。智能、深度和自适应分层均为 Beta 实验版，建议从三层开始。对纯线稿优先使用剪纸结构，对风景照片可以强制选择深度模式。灰度深度图亮近暗远，应与当前画布对齐。

## 环境

在项目根目录使用工作区虚拟环境。后端依赖见 backend/requirements-lamp.txt。把模型放在下列位置，运行时不会自动下载权重。

- models/depth-anything-v2-small/onnx/model.onnx
- models/fastsam/FastSAM-s.pt

```powershell
../.venv/Scripts/python.exe -m pip install -r backend/requirements-lamp.txt pytest httpx playwright
../.venv/Scripts/python.exe -m uvicorn app.main:app --app-dir backend --port 8000
# 另一终端
npm --prefix web run dev
```

## 接口与算法

POST /api/layers/split 接受 inputType（papercut、image、paired）、mode（auto、depth、adaptive）、preset（balanced、silhouette、composition）、nLayers（2～8）及 PNG 掩码 maskDataUrl、原图 originalDataUrl、可选灰度图 depthMapDataUrl。旧客户端仅传掩码和层数仍可用。前端默认 3 层，接口保持旧默认 4 层。输出按远到近排列，白色为纸。有效景别少于请求数时会省去空层并返回提示。

自动分流基于颜色熵和低梯度占比。真实原图使用相对逆深度和实例区域中位数，连续地形保留深度变化。插画以 LAB 色块、相对明暗、位置、贴边、对比度和区域面积估计景别。纯剪纸以局部笔画宽度、对称性、嵌套轮廓和构图生成层次。配对优先匹配全图或主体包围盒，不能纠正旋转、透视或大幅姿态变化。

面积加权一维聚类后比较独立、局部承托和逐层累积三个方案。按叠合保真、面积分布、模拟透光、连通域数量和过暗比例评分，额外约束重复覆盖。剪纸模式保留归一化掩码内的镂空，默认不新增外部装饰或搭桥。SVG 是近似轮廓，极细笔画仍可能被平滑。输出适用于展示，未验证实体切割。

## 回归测试

```powershell
Push-Location backend
../../.venv/Scripts/python.exe -m pytest -q
Pop-Location
npm --prefix web run build
../.venv/Scripts/python.exe scripts/lamp_bench.py
```

视觉脚本需要 web 已安装依赖，默认使用 Edge，临时启动 5196 端口上的 Vite，通过 FastAPI TestClient 处理分层。可在命令后追加 lake butterfly 等样例名。输出放在已忽略的 models/bench。comparison.png 各列依次为本地回退、新版合成、远中近各层。dim 为降低环境亮度的合成，exploded 为 Three.js 展开图。照片另有 depth、regions、uniform、independent、limited、full 对照。对照使用同一剪影，uniform 仅按原深度等距分层。HTML 测试检查资源嵌入，未逐像素比对独立页面。

本机 18 例，包括 pictures 下 5 张、demo 原图配 SVG 8 组、外部 5 张。CPU 单次实测剪纸约 0.18～0.25 秒，湖景首次约 3.06 秒，缓存后切换 2、4、5 层分别 120、124、151 毫秒，仅计后端。时延随机器负载变化。相同原图的深度与区域结果各缓存最近四份，进程退出即清除。

## 外部样图

从 Wikimedia Commons 获取以下文件存入 models/bench，使用下列本地名。素材和生成图不进入版本库。tetons 为早期下载时使用的本地代号，实际内容是带十字架的门洞。

- [hills.jpg · Bucegi mountains，Marcin Szala / Pudelek](https://commons.wikimedia.org/wiki/File:Bucegi_mountains.jpg)，[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)，该照片的分层、缩放和渲染衍生图按同许可提供。
- [lake.jpg · Moraine Lake，Gorgo](https://commons.wikimedia.org/wiki/File:Moraine_Lake_17092005.jpg)
- [tetons.jpg · Ansel Adams，79-AA-Q01](https://commons.wikimedia.org/wiki/File:Ansel_Adams_-_National_Archives_79-AA-Q01.jpg)
- [wave.jpg · 葛饰北斋《神奈川冲浪里》](https://commons.wikimedia.org/wiki/File:Great_Wave_off_Kanagawa2.jpg)
- [fuji.jpg · 葛饰北斋《凯风快晴》](https://commons.wikimedia.org/wiki/File:Katsushika_Hokusai_-_Fine_Wind,_Clear_Morning_(Gaifū_kaisei)_-_Google_Art_Project.jpg)

## 独立纸雕衬景

在前景和背景设置中可以直接套用「月下同行」或「金陵灯火」，也可单独选择背景、前景和主体的位置与尺寸。新建时套用组合会隐藏内置示范图层，已导入的作品保持可见。山水与城桥在渲染时生成三层衬纸，前景另算一层，不写入主体掩码。单独导出主体 SVG 不包含衬景。运行 scripts/lamp_bench.py scenery 可重新生成横幅、竖幅、蝴蝶合成与 3D 预览。
