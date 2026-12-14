# 剪纸工作台（骨架版）

照片 / 文字描述 → 剪纸图案 → 工作台（折叠·裁剪·展开·旋转·平移·挖洞）→ 3D 分层灯箱 + 循环动画 → 导出。

**输入端已实现第一版**：照片剪影/线稿、汉字排版、四邻域连通分析和自动补桥已接入。自然语言生成及其它未认领阶段仍为占位实现。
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

或直接运行 `bash scripts/dev.sh`（同时拉起前后端）。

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


### 完整主体剪影

照片的剪影模式默认填充内部封闭孔洞，保留与外部背景连通的间隙。背景分离容差越大，越多相近颜色被归为背景；主体缺失时应调低。取消“填充内部孔洞”可保留封闭的自然孔洞。此设置不影响线稿或汉字。

该方法适合背景颜色相对一致且主体不占据大部分画面边缘的图片；复杂背景仍需手工修整，框选 GrabCut 尚未接入。旧 hollowRatio 字段仅保留接口兼容，不再参与剪影计算；新字段为 backgroundTolerance（默认 0.3）和 fillHoles（默认 true）。
