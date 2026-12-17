# 单色剪纸画

将照片、线稿或插画转换成红色剪纸 SVG。使用传统图像算法，无需模型权重。SVG 为可缩放的矢量图片，可直接用浏览器打开。

![剪纸效果选览](assets/comparisons/overview.png)

## 目录

```text
src/
  __init__.py             Python 包入口
  papercut.py             图片读取、剪纸风格化和命令行入口
  vectorize_papercut.py   碎点清理、轮廓提取和 SVG 生成
assets/
  inputs/                全部 29 张测试原图、素材来源与许可
    holdout/             两张未参与调参的测试图
  outputs/
    papercut/            当前算法生成的 29 份 SVG 成品
    legacy/              旧版成品、高清预览及效果对照，供参考
  comparisons/           效果对照图及算法流程示意图
README.md
requirements.txt
```

[全部当前成品](assets/outputs/papercut/) · [原有 7 图对照](assets/comparisons/original.png) · [静物与纹理](assets/comparisons/objects.png) · [黑白线稿](assets/comparisons/lines.png) · [彩色插画](assets/comparisons/color.png) · [保留图对照](assets/comparisons/holdout.png)

对照图中的旧版结果仅供比较，`assets/outputs/papercut/` 对应保留的核心代码。旧版实验实现、批处理和画廊生成脚本、参数扫描、滤波中间图及性能记录已清理。

## 安装与运行

在项目根目录执行，先安装 Python 和依赖：

```powershell
python -m pip install -r requirements.txt
python src/papercut.py assets/inputs/banana.png assets/outputs/banana.svg
python src/papercut.py assets/inputs/input_xiaohei.jpg assets/outputs/plain.svg --plain --transparent
```

也支持模块方式运行：

```powershell
python -m src.papercut assets/inputs/input_sheep.png assets/outputs/sheep.svg
```

命令的两个位置参数分别是输入图片路径和输出 SVG 路径。输出文件夹会自动创建，输出文件名必须以 `.svg` 结尾；同名输出会被覆盖。

- 默认红纸配暖白底，输入透明区域按白底合成。
- `--plain` 关闭装饰月牙纹，保留来自原图的结构线。
- `--transparent` 去掉底纸矩形，让镂空处透出下层颜色。
- 支持灰度、彩色和带透明通道的 PNG，以及 JPEG 等 OpenCV 可解码的图片。

## Python 接口

从项目根目录导入：

```python
from pathlib import Path
from src.papercut import convert, load_bgr, paper_mask

convert(
    Path("assets/inputs/banana.png"),
    Path("assets/outputs/banana.svg"),
    crescents=True,
    transparent=False,
)

# 如需二值剪纸稿：255 表示留纸，0 表示镂空。
mask = paper_mask(load_bgr(Path("assets/inputs/banana.png")))
```

## 算法与适用范围

算法依次估计背景和主体、通过保边平滑与明暗关系组织红白块面、刻入结构线和可选月牙纹、清理碎点，最后提取连续场的零等值线，生成带二次贝塞尔曲线的 SVG。滤波和线宽随图像短边调整，所有输入使用同一套参数。

[查看算法流程图](assets/comparisons/pipeline.svg)。流程图引用 Evan-Amos 的 [Orange-Fruit-Pieces](https://commons.wikimedia.org/wiki/File:Orange-Fruit-Pieces.jpg)，经缩放、分解和风格化，按 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 共享。

背景干净、主体分明的静物和简笔画更适合。密集排线、毛发和树叶可能合并，弱反差边界可能断开；复杂背景也可能影响主体估计。算法允许分离的小块，不保证实体剪纸所需的全局连通性。需要保留原有笔画节奏时可先试 `--plain`。

## 素材来源

[测试素材的作者、来源及许可](assets/inputs/README.md)随原图保留，涉及相同方式共享许可的衍生图按对应许可共享。素材许可与算法代码分开。
