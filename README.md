# 剪纸工作台（骨架版）

照片 / 文字描述 → 剪纸图案 → 工作台（折叠·裁剪·展开·旋转·平移·挖洞）→ 3D 分层灯箱 + 循环动画 → 导出。

**输入端已实现第一版**：照片传统剪纸、花鸟剪纸、建筑剪纸、剪影和线稿、汉字排版、四邻域连通分析和自动补桥已接入。自然语言生成及其它未认领阶段仍为占位实现。
这样 4 个人可以并行认领模块，不会互相阻塞。

## 快速开始

```bash
# 1. 后端（Python 3.11+，已验证 3.13）
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
# 接口文档：http://127.0.0.1:8000/docs

# 2. 前端（Node 20+）
cd web
npm install
npm run dev
# 打开 http://127.0.0.1:5173
```

### 一键单终端启动（推荐，跨 Windows / macOS / Linux）

```bash
# 项目根目录执行（自动同时拉起后端 8000 + 前端 5173，按 Ctrl+C 一并关闭）
node scripts/dev.mjs
# 如需就绪后自动打开浏览器：
node scripts/dev.mjs --open
```

Windows 下也可以直接双击根目录的 `start.bat`，或在 PowerShell 中运行 `.\scripts\dev.ps1`，或在 `web/` 目录运行 `pnpm run dev:all` / `npm run dev:all`。Linux/macOS 亦保留 `bash scripts/dev.sh`。

## 验证

```bash
cd backend && python -m pytest tests -q     # 端到端冒烟测试（7 项）
cd web && npm run typecheck                  # 类型检查
cd web && npm run build                      # 生产构建
```

## 目录

```
backend/
  app/
    main.py            FastAPI 入口
    schemas.py         数据契约（与前端 types/project.ts 对应）
    config.py          画布尺寸、纸色、CORS
    core/
      mask.py          掩码编解码
      stage.py         阶段基类
      registry.py      阶段注册表 + 占位回退
      pipeline.py      无界面总流程（冒烟测试/批量跑案例用）
    stages/            10 个算法阶段（run 留空，stub 可跑通）
    routers/           HTTP 路由（只做解析→调用→返回）
  tests/test_smoke.py  端到端测试
web/
  src/
    types/project.ts   数据契约
    api/client.ts      后端调用唯一出口
    store/useProject.ts 全局状态 + 撤销/重做
    lib/               掩码编解码、文件与下载
    canvas/            画布渲染 + 工具注册表
    three/LightBox.tsx 3D 多层灯箱（原生 three.js）
    stages/            五个流程阶段面板
    components/        通用 UI
docs/
  前端方案选型.md
  数据契约与扩展指南.md
scripts/dev.sh
TODO.md                任务规划与分工
```

## 我要认领一个模块

见 [docs/数据契约与扩展指南.md](docs/数据契约与扩展指南.md) 第 4–6 节：

- **后端算法**：改 `backend/app/stages/*.py` 的 `run()`，填 `owner`，把 `implemented` 置 `True`。
- **前端工具**：在 `web/src/canvas/tools.ts` 追加一个工具对象。
- **3D 灯箱**：改 `web/src/three/LightBox.tsx`。

改完跑一遍 `pytest` + `npm run typecheck`。界面右上角的"后端阶段 x/10 已实现"会实时反映进度。

## 技术选型

前端：Vite 8 + React 19 + TypeScript + Tailwind CSS 4 + zustand + 原生 three.js（不用 R3F）。
理由与备选方案见 [docs/前端方案选型.md](docs/前端方案选型.md)。


## 输入端第一版

本机已准备依赖，可在项目根目录运行 `bash scripts/dev-local.sh`，打开 http://127.0.0.1:5173。
其它电脑按上方快速开始安装依赖；字体随项目放在 `backend/assets/fonts`，许可证见同目录 OFL.txt，也可用环境变量 `PAPERCUT_FONT` 指定中文字体。

使用：输入照片或 1–8 个字符（福、喜、囍有快捷按钮），调整参数后生成；在变换页点击“分析”，粉色表示孤岛，橙色表示细部风险；点击“自动补桥”后进入工作台，支持撤销。重新生成会保留上一版撤销快照。

算法：照片等比例居中、Lab 颜色空间的边缘背景估计与颜色距离分离、封闭孔洞填充、Canny 线稿、按面积清除小噪点；汉字字体覆盖检查与排版加粗；手写游程+并查集四邻域连通域；每个孤岛通过最近锚点连接至最大纸块。二值 mask 的 True/255 代表保留纸张。

限制：复杂背景不自动语义分割；补桥可能穿过重要字洞，请人工复核。细部风险使用形态学开运算筛查，未计算精确最小线宽、强度或评分。超过 128 个碎片时要求先简化。自然语言、风格迁移模型、文本 adapter 尚未接入。图片输出单层，分层由后续阶段处理。

验证：`backend/.venv/bin/python -m pytest backend/tests -q`。测试依赖另装 `pytest httpx`。


### 花鸟与建筑剪纸

在「① 输入 → 照片」选择图片，从「模式」切换到「花鸟剪纸」或「建筑剪纸」。点击「预览效果」可在原图旁看结果。「对比传统剪纸」将左侧切换为同伴算法的默认结果，再点「返回原图」可以继续标记。调整参数后点击「更新预览」。只有「生成剪纸」会写入工程并进入变换页。

- **花鸟剪纸**（`feather`）适合单只鸟或有清晰轮廓的动物。细节低时轮廓概括得更多。羽纹密度 `ornament` 默认为 0.55，设为 0 可关闭。选择「点睛」并点击鸟眼中心，会在指定位置刻出开口眼纹。点睛不会改变前景分割。
- **建筑剪纸**（`architecture`）使用局部明暗和直线检测突出梁柱、屋檐与窗格。默认保留原视角。正拍对称建筑可以选择保留左半边或右半边，另一半将被镜像替换。斜拍、非对称建筑和带字的门楼建议保持关闭。
- **主体提取**默认为自动。主体居中、四周都是杂草或碎石时可试「居中主体」。主体贴边或想保留场景时可选「保留整图」。自动和居中模式支持点击原图标记保留或去除区域。点击标记可删除，换图会清空标记。分割利用颜色和边缘，复杂背景可能粘连，浅色鸟腹也可能漏掉。
- **窗花边框**可选圆框、双环菱纹。算法用最小外接圆把图案放入圆框，双环之间用菱形连接。开启后会自动居中。短桥默认开启，只连接邻近纸块，并局部加固细线。请在「② 工作台」右侧的可制造性面板检查孤岛和过细的连接，再决定是否继续补桥。
- 新模式沿用 `POST /api/transform/photo` 和 1024 × 1024 单层画布。网页对长边超过 2048 像素的图片进行预缩放。完整参数见 [后端模型](backend/app/schemas.py)，算法在 [papercut](backend/app/core/papercut/) 中。没有新增模型权重或运行依赖。

本地样图齐全时，在项目根目录运行以下命令可重新生成对照图、透明 PNG 和连通统计。默认会更新 `测试结果/优化对照/` 中的同名输出，可用 `--out` 指定其他目录。

```bash
backend/.venv/bin/python experiments/photo-styles/compare.py
```

前四组对照使用同一输入和默认参数，不带手动标记。窗花示范单独保存，点睛坐标和镜像设置见 `窗花示范/params.json`。统计中的纸块只按上下左右相邻判断。连成一片不代表适合实际剪刻。

### 传统剪纸

在「输入 → 照片」上传图片，默认选择「传统剪纸」。勾选「添加月牙纹」可加入装饰，取消后重新生成可对比原图结构线。进入变换页后可下载透明 PNG 或检查孤岛。

后端直接调用同级目录 `traditional_transfer/src/papercut.py` 的 `paper_mask`，请保留该源码目录。图片按比例缩放至长边 960 像素，居中放入 1024 × 1024 画布。接口 `POST /api/transform/photo` 使用 `params.mode="traditional"` 和 `params.crescents`（默认开启）。省略模式的旧请求仍使用剪影。框架使用二值图层，同伴的曲线 SVG 生成方式见 [独立脚本说明](traditional_transfer/README.md)。

### 完整主体剪影

照片的剪影模式默认填充内部封闭孔洞，保留与外部背景连通的间隙。背景分离容差越大，越多相近颜色被归为背景；主体缺失时应调低。取消“填充内部孔洞”可保留封闭的自然孔洞。此设置不影响线稿或汉字。

该方法适合背景颜色相对一致且主体不占据大部分画面边缘的图片；复杂背景可切换到花鸟或建筑模式，使用带标记的 GrabCut 分割。旧 hollowRatio 字段仅保留接口兼容，不再参与剪影计算；新字段为 backgroundTolerance（默认 0.3）和 fillHoles（默认 true）。
