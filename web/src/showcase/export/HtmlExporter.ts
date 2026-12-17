import { stageLamp } from '../graphics/LampScenery'
/**
 * 单场景独立 HTML 导出与本地 PNG 下载模块（HtmlExporter）。
 *
 * 满足「支持每个分场景的 HTML 导出 + 截图相机导出全画幅 PNG」需求：
 * 1. `exportPaperCutLampHtml`  : 导出可离线打开、带 3D 视差倾斜、层叠展开与实时亮度调节的纸雕灯独立 HTML；
 * 2. `exportExhibitionWallHtml`: 导出带柔和射灯氛围与自适应比例框体的窗花剪纸展览墙独立 HTML；
 * 3. `exportAnimatedBoardHtml` : 导出按 GIF 原比例自适应排版的「剪纸动起来」动态展板独立 HTML；
 * 4. `downloadDataUrl`         : 通用全画幅 PNG 本地保存工具。
 */

import {
  buildDiffusedLightField,
  FRAME_FINISH_PALETTE,
  renderBackplateCanvas,
  renderBackgroundDecorationCanvas,
  renderForegroundMaskCanvas,
  renderInterLayerEmitterCanvas,
  renderLanternPanelCanvas,
  renderPaperLayerCanvas,
} from '../graphics/LampCompositor'
import {
  getLampKind,
  type AnimatedCutItem,
  type ExhibitionArtwork,
  type PaperCutLamp,
} from '../types'

/** 将文本内容作为文件触发浏览器本地下载 */
export function downloadTextFile(content: string, filename: string, mime = 'text/html;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 将 PNG / 图像 Data URL 下载到本地 */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 导出单个纸雕灯为独立离线交互 HTML（自动兼容相框式多层纸雕灯与四面红纸灯笼纸雕灯）。
 */
export async function exportPaperCutLampHtml(lamp: PaperCutLamp): Promise<string> {
  if (getLampKind(lamp) === 'lantern' && lamp.lantern) {
    return exportLanternLampHtml(lamp)
  }
  const ratio = Math.max(0.45, Math.min(2.2, lamp.aspectRatio || 1))
  const maxSide = 640
  const w = ratio >= 1 ? maxSide : Math.max(200, Math.round(maxSide * ratio))
  const h = ratio >= 1 ? Math.max(200, Math.round(maxSide / ratio)) : maxSide
  lamp = await stageLamp(lamp, w, h)
  const finish = FRAME_FINISH_PALETTE[lamp.frameColor]
  const { lighting } = lamp

  const backplateCanvas = renderBackplateCanvas(lighting, w, h, 1.0)
  const lightField = buildDiffusedLightField(backplateCanvas, lighting.scatterStrength)
  const backplateUrl = backplateCanvas.toDataURL('image/png')
  const bgCanvas = renderBackgroundDecorationCanvas(lamp.background, w, h)
  const bgUrl = bgCanvas ? bgCanvas.toDataURL('image/png') : null

  const visibleLayers = lamp.layers.filter((l) => l.visible)
  const layerUrls: Array<{ name: string; url: string; emitterBefore?: string }> = []
  for (let i = 0; i < visibleLayers.length; i++) {
    const l = visibleLayers[i]
    const lc = await renderPaperLayerCanvas(
      l.svgDataUrl ?? l.maskDataUrl,
      i,
      visibleLayers.length,
      lighting,
      w,
      h,
      l.translucency,
      1.0,
      lightField,
    )
    const emitterBefore =
      lighting.mode === 'interlayer' && i === Math.max(0, Math.min(visibleLayers.length - 1, lighting.activeInterLayerIndex))
        ? renderInterLayerEmitterCanvas(lighting, w, h, 1.0).toDataURL('image/png')
        : undefined
    layerUrls.push({ name: l.name, url: lc.toDataURL('image/png'), emitterBefore })
  }

  const fgMask = renderForegroundMaskCanvas(lamp.foreground, w, h)
  const fgUrl = fgMask
    ? (
        await renderPaperLayerCanvas(
          fgMask,
          visibleLayers.length,
          visibleLayers.length + 1,
          lighting,
          w,
          h,
          0.82,
          1.0,
          lightField,
        )
      ).toDataURL('image/png')
    : null

  const shadowX = lighting.pointKind !== 'none' ? ((0.5 - lighting.pointX) * 14).toFixed(1) : '0'
  const shadowY = lighting.pointKind !== 'none' ? ((0.5 - lighting.pointY) * 14 + 4).toFixed(1) : '6'

  const layerHtmlBlocks: string[] = []
  let zIdx = 0
  layerHtmlBlocks.push(
    `<div class="layer backplate" data-z="${zIdx++}"><img src="${backplateUrl}" alt="背板光源层" /></div>`,
  )
  if (bgUrl) {
    layerHtmlBlocks.push(
      `<div class="layer deco" data-z="${zIdx++}"><img src="${bgUrl}" alt="背景星光层" /></div>`,
    )
  }
  layerUrls.forEach((item, idx) => {
    if (item.emitterBefore) {
      layerHtmlBlocks.push(
        `<div class="layer emitter" data-z="${zIdx++}"><img src="${item.emitterBefore}" alt="夹层发光片" /></div>`,
      )
    }
    const blur = (6 + idx * 5) * lighting.shadowDepth
    layerHtmlBlocks.push(
      `<div class="layer paper" data-z="${zIdx++}" style="filter: drop-shadow(${shadowX}px ${shadowY}px ${blur.toFixed(1)}px rgba(5,2,10,${(0.5 + idx * 0.14).toFixed(2)}));"><img src="${item.url}" alt="${escapeHtml(item.name)}" /></div>`,
    )
  })
  if (fgUrl) {
    layerHtmlBlocks.push(
      `<div class="layer paper" data-z="${zIdx++}" style="filter: drop-shadow(${shadowX}px ${shadowY}px 16px rgba(4,2,8,0.82));"><img src="${fgUrl}" alt="前景帧景" /></div>`,
    )
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(lamp.name)} · 纸雕灯独立展示</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; width: 100%; height: 100%;
    background: radial-gradient(circle at 50% 42%, #241914 0%, #0e0a08 100%);
    color: #f4eadc; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    overflow: hidden;
  }
  .header { position: fixed; top: 20px; left: 24px; }
  .header h1 { margin: 0; font-size: 18px; letter-spacing: 0.14em; font-weight: 600; }
  .header p { margin: 4px 0 0; font-size: 12px; color: rgba(244,234,220,0.62); }
  .stage { perspective: 1200px; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .frame {
    position: relative;
    width: min(72vw, ${Math.round(520 * ratio)}px);
    aspect-ratio: ${w} / ${h};
    max-height: 74vh;
    transform-style: preserve-3d;
    transition: transform 0.25s ease-out;
    border: 18px solid ${finish.baseHex};
    border-radius: 6px;
    box-shadow: 0 28px 70px rgba(0,0,0,0.75), inset 0 0 28px rgba(0,0,0,0.55), 0 0 60px rgba(255,165,75,0.2);
    background: #0d090f;
  }
  .layer {
    position: absolute; inset: 0;
    transition: transform 0.6s cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
  }
  .layer img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .layer.deco, .layer.emitter { mix-blend-mode: screen; }
  .controls {
    position: fixed; bottom: 22px; display: flex; gap: 12px; align-items: center;
    padding: 8px 16px; border-radius: 999px;
    background: rgba(20, 15, 12, 0.8); border: 1px solid rgba(255,224,192,0.16);
    backdrop-filter: blur(12px); font-size: 12.5px;
  }
  button {
    border: 0; border-radius: 999px; padding: 6px 14px; cursor: pointer;
    background: linear-gradient(180deg, #df3f38, #c22c26); color: #fff; font: inherit;
  }
  button.secondary { background: rgba(255,235,210,0.12); color: #f6eadc; }
  label { display: inline-flex; align-items: center; gap: 8px; color: rgba(244,234,220,0.8); }
</style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(lamp.name)}</h1>
    <p>移动鼠标体验 3D 视差纵深 · 点击下方按钮展开纸层结构</p>
  </div>
  <div class="stage">
    <div class="frame" id="frame">
      ${layerHtmlBlocks.join('\n      ')}
    </div>
  </div>
  <div class="controls">
    <button id="btn-explode">展开层叠</button>
    <label>亮度 <input id="bright" type="range" min="0.55" max="1.45" step="0.02" value="1" /></label>
    <button class="secondary" id="btn-reset">重置视角</button>
  </div>
  <script>
    const frame = document.getElementById('frame');
    const layers = Array.from(document.querySelectorAll('.layer'));
    const bright = document.getElementById('bright');
    let exploded = false;
    function applyZ() {
      const gap = exploded ? 36 : 7;
      layers.forEach((el) => {
        const z = Number(el.dataset.z || 0);
        el.style.transform = 'translateZ(' + (z * gap) + 'px)';
      });
    }
    applyZ();
    document.getElementById('btn-explode').addEventListener('click', (e) => {
      exploded = !exploded;
      e.target.textContent = exploded ? '合拢灯箱' : '展开层叠';
      frame.style.transform = exploded ? 'rotateY(-26deg) rotateX(10deg)' : 'rotateY(0deg) rotateX(0deg)';
      applyZ();
    });
    document.getElementById('btn-reset').addEventListener('click', () => {
      exploded = false;
      document.getElementById('btn-explode').textContent = '展开层叠';
      frame.style.transform = 'rotateY(0deg) rotateX(0deg)';
      applyZ();
    });
    bright.addEventListener('input', () => {
      frame.style.filter = 'brightness(' + bright.value + ')';
    });
    window.addEventListener('pointermove', (e) => {
      if (exploded) return;
      const rx = ((e.clientY / window.innerHeight) - 0.5) * -14;
      const ry = ((e.clientX / window.innerWidth) - 0.5) * 18;
      frame.style.transform = 'rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)';
    });
  </script>
</body>
</html>`
}

/** 导出四面中式红纸雕灯笼为可 360° 拖拽旋转与调光的独立交互 HTML */
async function exportLanternLampHtml(lamp: PaperCutLamp): Promise<string> {
  const lantern = lamp.lantern!
  const finish = FRAME_FINISH_PALETTE[lamp.frameColor]
  const panelUrls = await Promise.all(
    lantern.panels.map(async (p) => {
      const c = await renderLanternPanelCanvas(p.svgDataUrl ?? p.maskDataUrl, lantern, 420, 630, 1.0)
      return { label: p.label, title: p.title, url: c.toDataURL('image/png') }
    }),
  )

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(lamp.name)} · 四面纸雕灯笼独立展示</title>
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; width: 100%; height: 100%;
    background: radial-gradient(circle at 50% 45%, #2b1a12 0%, #0e0907 100%);
    color: #f6ecde; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    overflow: hidden; user-select: none;
  }
  .header { position: fixed; top: 20px; left: 24px; }
  .header h1 { margin: 0; font-size: 18px; letter-spacing: 0.14em; font-weight: 600; }
  .header p { margin: 4px 0 0; font-size: 12px; color: rgba(246,236,222,0.62); }
  .stage { perspective: 1300px; width: 320px; height: 460px; display: flex; align-items: center; justify-content: center; cursor: grab; }
  .stage:active { cursor: grabbing; }
  .lantern {
    position: relative; width: 240px; height: 360px;
    transform-style: preserve-3d;
    transform: rotateX(-10deg) rotateY(-32deg);
    transition: filter 0.15s ease;
  }
  .face {
    position: absolute; inset: 0;
    border: 14px solid ${finish.baseHex};
    border-radius: 4px;
    background: #1a0d0a;
    box-shadow: inset 0 0 20px rgba(0,0,0,0.5), 0 0 42px ${lantern.glowColor}44;
    overflow: hidden;
  }
  .face img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .f0 { transform: translateZ(120px); }
  .f1 { transform: rotateY(90deg) translateZ(120px); }
  .f2 { transform: rotateY(180deg) translateZ(120px); }
  .f3 { transform: rotateY(-90deg) translateZ(120px); }
  .base {
    position: absolute; left: -18px; top: 356px; width: 276px; height: 276px;
    background: ${finish.baseHex}; transform: rotateX(90deg) translateZ(138px);
    box-shadow: 0 20px 60px rgba(0,0,0,0.7);
  }
  .controls {
    position: fixed; bottom: 22px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap;
    padding: 8px 16px; border-radius: 999px;
    background: rgba(20, 15, 12, 0.84); border: 1px solid rgba(255,224,192,0.18);
    backdrop-filter: blur(12px); font-size: 12px;
  }
  button {
    border: 0; border-radius: 999px; padding: 6px 12px; cursor: pointer;
    background: rgba(255,235,210,0.12); color: #f6eadc; font: inherit;
  }
  button.active { background: linear-gradient(180deg, #df3f38, #c22c26); color: #fff; }
  label { display: inline-flex; align-items: center; gap: 6px; color: rgba(246,236,222,0.82); }
</style>
</head>
<body>
  <div class="header">
    <h1>${escapeHtml(lamp.name)}</h1>
    <p>四面红纸雕灯笼 · 左右拖拽 360° 观赏四面单层红纸剪影</p>
  </div>
  <div class="stage" id="stage">
    <div class="lantern" id="lantern">
      ${panelUrls
        .map(
          (p, i) =>
            `<div class="face f${i}" title="${escapeHtml(p.label)} · ${escapeHtml(p.title)}"><img src="${p.url}" alt="${escapeHtml(p.title)}" /></div>`,
        )
        .join('\n      ')}
      <div class="base"></div>
    </div>
  </div>
  <div class="controls">
    <button id="btn-spin" class="active">自动旋转</button>
    ${panelUrls.map((p, i) => `<button data-face="${i}">${escapeHtml(p.label)}</button>`).join('')}
    <label>亮度 <input id="bright" type="range" min="0.45" max="1.65" step="0.02" value="1" /></label>
  </div>
  <script>
    const lantern = document.getElementById('lantern');
    const stage = document.getElementById('stage');
    const spinBtn = document.getElementById('btn-spin');
    const bright = document.getElementById('bright');
    let rotY = -32, rotX = -10, spinning = true, dragging = false, lastX = 0, lastY = 0;
    function render() {
      lantern.style.transform = 'rotateX(' + rotX.toFixed(1) + 'deg) rotateY(' + rotY.toFixed(1) + 'deg)';
    }
    function tick() {
      if (spinning && !dragging) { rotY += 0.32; render(); }
      requestAnimationFrame(tick);
    }
    tick();
    stage.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
    window.addEventListener('pointerup', () => { dragging = false; });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      rotY += (e.clientX - lastX) * 0.55;
      rotX = Math.max(-28, Math.min(22, rotX - (e.clientY - lastY) * 0.3));
      lastX = e.clientX; lastY = e.clientY;
      render();
    });
    spinBtn.addEventListener('click', () => {
      spinning = !spinning;
      spinBtn.classList.toggle('active', spinning);
    });
    document.querySelectorAll('[data-face]').forEach((btn) => {
      btn.addEventListener('click', () => {
        spinning = false;
        spinBtn.classList.remove('active');
        rotY = -Number(btn.dataset.face) * 90 + 16;
        rotX = -8;
        render();
      });
    });
    bright.addEventListener('input', () => {
      lantern.style.filter = 'brightness(' + bright.value + ')';
    });
  </script>
</body>
</html>`
}

/**
 * 导出「窗花剪纸展览墙」为独立离线 HTML（自适应比例相框 + 画廊顶射灯氛围）。
 */
export function exportExhibitionWallHtml(items: ExhibitionArtwork[]): string {
  const cards = items
    .map((it) => {
      const border =
        it.frameTone === 'ebony' ? '#1e1b1a' : it.frameTone === 'gold' ? '#b98f4a' : '#563622'
      const bg = it.hasPaperBacking ? '#f3eadb' : 'transparent'
      return `<figure class="art-card" style="flex: ${it.aspectRatio.toFixed(3)} 1 ${Math.round(210 * it.aspectRatio)}px;">
        <div class="art-frame" style="border-color: ${border}; background: ${bg}; aspect-ratio: ${it.width} / ${it.height};">
          <img src="${it.imageDataUrl}" alt="${escapeHtml(it.name)}" />
        </div>
        <figcaption>${escapeHtml(it.name)} <span>${it.width}×${it.height}</span></figcaption>
      </figure>`
    })
    .join('\n      ')

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>窗花剪纸展览墙 · 剪纸工作室</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; padding: 48px 32px 64px;
    background: radial-gradient(ellipse 80% 45% at 50% 0%, rgba(255,212,150,0.22), transparent 62%), #221812;
    color: #f5ebd9; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  header { max-width: 1120px; margin: 0 auto 32px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { margin: 0; font-size: 22px; letter-spacing: 0.16em; }
  .sub { font-size: 13px; color: rgba(245,235,217,0.62); }
  .wall {
    max-width: 1120px; margin: 0 auto; padding: 30px;
    border: 14px solid #593824; border-radius: 8px;
    background: radial-gradient(circle at 50% 10%, rgba(255,222,168,0.16), transparent 68%), #b58d61;
    box-shadow: 0 26px 65px rgba(0,0,0,0.6), inset 0 0 38px rgba(45,24,10,0.35);
    display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start;
  }
  .art-card { margin: 0; max-width: 340px; min-width: 160px; }
  .art-frame {
    width: 100%; border: 9px solid #563622; border-radius: 3px; padding: 8px;
    box-shadow: 0 12px 24px rgba(24,12,4,0.38); display: flex; align-items: center; justify-content: center;
  }
  .art-frame img { width: 100%; height: 100%; object-fit: contain; display: block; }
  figcaption {
    margin-top: 8px; font-size: 12.5px; color: #2b1a10; font-weight: 600;
    display: flex; justify-content: space-between;
  }
  figcaption span { font-weight: 400; opacity: 0.72; font-size: 11px; }
</style>
</head>
<body>
  <header>
    <h1>窗花剪纸展览墙</h1>
    <span class="sub">共 ${items.length} 件展品 · 框体按原图长宽比自适应装裱</span>
  </header>
  <main class="wall">
    ${cards}
  </main>
</body>
</html>`
}

/**
 * 导出「剪纸动起来」动态展板为独立离线 HTML（按实际 GIF 比例自适应排版）。
 */
export function exportAnimatedBoardHtml(items: AnimatedCutItem[]): string {
  const tiles = items
    .map((it) => {
      const content = it.gifDataUrl
        ? `<img src="${it.gifDataUrl}" alt="${escapeHtml(it.name)}" />`
        : `<div class="placeholder"><span>${escapeHtml(it.name)}</span><small>工作室内置微动示例</small></div>`
      return `<article class="tile" style="flex: ${it.aspectRatio.toFixed(3)} 1 ${Math.round(240 * it.aspectRatio)}px;">
        <div class="media" style="aspect-ratio: ${it.width} / ${it.height};">${content}</div>
        <footer><span>${escapeHtml(it.name)}</span><small>${it.width}×${it.height}</small></footer>
      </article>`
    })
    .join('\n      ')

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>剪纸动起来 · 动态剪纸展板</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; padding: 48px 32px 64px;
    background: radial-gradient(circle at 50% 0%, #2a1e18 0%, #130d0a 75%);
    color: #f6ecde; font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  header { max-width: 1120px; margin: 0 auto 28px; display: flex; justify-content: space-between; align-items: baseline; }
  h1 { margin: 0; font-size: 22px; letter-spacing: 0.16em; }
  .sub { font-size: 13px; color: rgba(246,236,222,0.62); }
  .board {
    max-width: 1120px; margin: 0 auto; padding: 26px;
    border: 12px solid #4d311f; border-radius: 10px;
    background: #231a15; box-shadow: 0 24px 64px rgba(0,0,0,0.62);
    display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start;
  }
  .tile {
    background: rgba(255,244,230,0.05); border: 1px solid rgba(255,224,192,0.14);
    border-radius: 10px; overflow: hidden; max-width: 380px; min-width: 170px;
  }
  .media { width: 100%; background: #f3eadb; display: flex; align-items: center; justify-content: center; }
  .media img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .placeholder { text-align: center; color: #9c221d; padding: 24px; display: flex; flex-direction: column; gap: 6px; }
  footer { padding: 10px 12px; display: flex; justify-content: space-between; font-size: 12.5px; }
  footer small { color: rgba(246,236,222,0.52); }
</style>
</head>
<body>
  <header>
    <h1>剪纸动起来</h1>
    <span class="sub">共 ${items.length} 件动态剪纸 · 按图像比例自适应排版</span>
  </header>
  <main class="board">
    ${tiles}
  </main>
</body>
</html>`
}
