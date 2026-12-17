"""Run from project root using Vite on :5196. Outputs stay under models/bench."""
import cv2
import numpy as np
import base64
import json
import mimetypes
import os
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path("backend").resolve()))
from app.main import app
from app.core.mask import decode_image, encode_mask
from app.stages import lamp_models, lamp_fields
from app.stages.layers import _paper, candidates

client = TestClient(app)
assets = Path("../demo/assets")
out = Path("models/bench")
out.mkdir(exist_ok=True, parents=True)


def url(path):
    if not path:
        return None
    return "data:" + mimetypes.guess_type(path)[0] + ";base64," + base64.b64encode(path.read_bytes()).decode()


def diagnostics(path):
    rgb = decode_image(url(path))
    h, w = rgb.shape[:2]
    scale = min(1., 960/max(h, w))
    rgb = cv2.resize(rgb, (round(w*scale), round(h*scale)), interpolation=cv2.INTER_AREA)
    args = rgb.tobytes(), rgb.shape
    depth = lamp_models.depth(*args)
    regions = lamp_models.regions(*args)
    flat = lamp_fields.flatten_objects(depth, regions)
    for suffix, grid in [("depth", depth*255), ("regions", regions.astype(float)*31 % 256)]:
        colored = cv2.applyColorMap(grid.astype(np.uint8), cv2.COLORMAP_TURBO)
        Image.fromarray(colored[:, :, ::-1]).save(out/f"{path.stem}-{suffix}.png")
    mask = _paper(rgb, flat)
    ids = np.minimum(2, (depth * 3).astype(int))
    stacks = {"uniform": [mask & (ids == i) for i in range(3)]}
    stacks.update(zip(("independent", "limited", "full"), candidates(flat, mask, 3)))
    return {key: [encode_mask(m) for m in layers] for key, layers in stacks.items()}


def route_split(route):
    response = client.post("/api/layers/split", json=route.request.post_data_json)
    route.fulfill(status=response.status_code, json=response.json())


def cases():
    for path in sorted(out.glob("*.jpg")):
        yield path.stem, path, None, "depth" if path.stem not in ("wave", "fuji") else "adaptive"
    for path in sorted(Path("pictures").glob("*.jpg")):
        yield path.stem, None, path, "auto"
    for name in ("butterfly", "pagoda", "koi", "tiananmen", "eagle", "bouquet", "rabbit", "dragon"):
        source = next((p for p in (assets/"inputs").glob("*"+name+".*")), None)
        svg = assets/"outputs/papercut"/(name+".svg")
        if source and svg.exists():
            yield name, source, svg, "auto"


RENDER = """async ([name, original, cut, mode]) => {
  const {patternInputAdapter: adapter} = await import('/src/showcase/input/PatternInputAdapter.ts')
  const {layerSplitterService: service} = await import('/src/showcase/input/LayerSplitterService.ts')
  const {composeLampFrontCanvas: compose} = await import('/src/showcase/graphics/LampCompositor.ts')
  const {createDefaultLampLighting} = await import('/src/showcase/types.ts')
  const pattern = await adapter.normalize({kind:'data-url', name, dataUrl:cut || original})
  pattern.inputType = cut ? original ? 'paired' : 'papercut' : 'image'
  if (cut) pattern.referenceUrl = original
  const inputs = {pattern, mode, layerCount:3}
  const result = await service.split(inputs)
  if (!result.backendUsed) throw new Error(result.note)
  const lamp = {id:name, name, aspectRatio:pattern.aspectRatio, width:pattern.width, height:pattern.height,
    lighting:createDefaultLampLighting(), layers:result.layers, frameColor:'obsidian',
    background:'none', foreground:'none', kind:'shadowbox', sourceDataUrl:pattern.originalDataUrl}
  if (name === 'lake') {
    for (const layerCount of [2,4,5]) {
      const check = await service.split({...inputs,layerCount})
      if (!check.backendUsed || check.layers.length !== layerCount) throw new Error(check.note)
      console.log('warm', layerCount, check.note)
    }
  }
  const local = await service.split({...inputs,preferBackend:false})
  const shot = async (item, ambient) => (await compose(item,520,ambient)).toDataURL()
  const images = {before:await shot({...lamp,layers:local.layers},1), after:await shot(lamp,1),
    dim:await shot(lamp,.4)}
  result.layers.forEach((layer,i)=>images['layer'+i]=layer.maskDataUrl)
  if (name === 'lake' || name === 'butterfly') {
    const {exportPaperCutLampHtml} = await import('/src/showcase/export/HtmlExporter.ts')
    const html = await exportPaperCutLampHtml(lamp)
    if (!html.includes('data:image')) throw new Error('missing export images')
    const {LampPreviewEngine} = await import('/src/showcase/engine/LampPreviewEngine.ts')
    const container = document.createElement('div')
    container.style.cssText='width:640px;height:480px'
    document.body.appendChild(container)
    const engine = new LampPreviewEngine(container)
    await engine.updateLamp(lamp)
    engine.setExploded(true)
    await new Promise(r=>setTimeout(r,1200))
    images.exploded=engine.capturePng()
    engine.dispose()
    container.remove()
  }
  window.compareLayers = async stacks => {
    const shots = {}
    for (const [key,masks] of Object.entries(stacks)) {
      const layers = masks.map((maskDataUrl,i)=>({visible:true,maskDataUrl,translucency:1-i*.275}))
      shots[key] = await shot({...lamp,layers},1)
    }
    return shots
  }
  return [result.note, images]
}"""


SCENES = """async source => {
  const {composeLampFrontCanvas: compose} = await import('/src/showcase/graphics/LampCompositor.ts')
  const {sceneSettings} = await import('/src/showcase/graphics/LampScenery.ts')
  const {createDefaultLampLighting} = await import('/src/showcase/types.ts')
  const {patternInputAdapter: adapter} = await import('/src/showcase/input/PatternInputAdapter.ts')
  const {layerSplitterService: service} = await import('/src/showcase/input/LayerSplitterService.ts')
  const {exportPaperCutLampHtml} = await import('/src/showcase/export/HtmlExporter.ts')
  const pattern = await adapter.normalize({kind:'data-url', name:'butterfly', dataUrl:source})
  const {layers} = await service.split({pattern,mode:'single'})
  const result = {}
  for (const [kind, ratio, subject, fg] of [['moonLake',.72,false],['oldTown',1.7,false],
    ['moonLake',1,true],['river',1.45,false,'forest'],['peaks',1,false,'walkers']]) {
    const settings = sceneSettings(kind==='oldTown' ? 'oldTown' : 'moonLake')
    const lamp = {name:kind,aspectRatio:ratio,frameColor:'obsidian',kind:'shadowbox',background:kind,
      foreground:fg || settings.foreground, lighting:{...createDefaultLampLighting(),...settings.lighting},
      layers:subject ? layers : [],subjectScale:.38,subjectOffset:.01}
    result[subject ? 'subject' : kind] = (await compose(lamp,760)).toDataURL()
    const html = await exportPaperCutLampHtml(lamp)
    if (!html.includes('data:image')) throw new Error('missing export images')
    if (subject) {
      const {LampPreviewEngine} = await import('/src/showcase/engine/LampPreviewEngine.ts')
      const container = document.createElement('div')
      container.style.cssText='width:640px;height:480px'
      document.body.appendChild(container)
      const engine = new LampPreviewEngine(container)
      await engine.updateLamp(lamp)
      result.preview = engine.capturePng()
      engine.dispose()
      container.remove()
    }
  }
  return result
}"""


def main():
    rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=os.getenv("BROWSER_CHANNEL", "msedge"), headless=True)
        page = browser.new_page()
        page.on("console", lambda msg: print(msg.text, flush=True) if msg.text.startswith("warm") else None)
        page.route("**/api/health", lambda route: route.fulfill(json=client.get("/api/health").json()))
        page.route("**/api/layers/split", route_split)
        page.goto("http://127.0.0.1:5196/")
        if sys.argv[1:] == ["scenery"]:
            images = page.evaluate(SCENES, url(assets/"outputs/papercut/butterfly.svg"))
            for key, data in images.items():
                (out/f"scene-{key}.png").write_bytes(base64.b64decode(data.split(",")[1]))
            browser.close()
            return
        for name, source, cut, mode in cases():
            if sys.argv[1:] and name not in sys.argv[1:]:
                continue
            note, images = page.evaluate(RENDER, [name, url(source), url(cut), mode])
            if mode == "depth":
                stacks = diagnostics(source)
                images.update(page.evaluate("stacks => window.compareLayers(stacks)", stacks))
            print(name, note, flush=True)
            rows.append((name, note))
            for key, data in images.items():
                (out/f"{name}-{key}.png").write_bytes(base64.b64decode(data.split(",")[1]))
        browser.close()
    (out/"results.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf8")
    grid = Image.new("RGB", (940, 164*len(rows)), "#181820")
    for row, (name, _) in enumerate(rows):
        ImageDraw.Draw(grid).text((4, 164*row+4), name)
        for col, key in enumerate(("before", "after", "layer0", "layer1", "layer2")):
            path = out/f"{name}-{key}.png"
            if path.exists():
                im = Image.open(path)
                im.thumbnail((180, 144))
                grid.paste(im, (4+188*col, 164*row+18))
    grid.save(out/"comparison.png")


if __name__ == "__main__":
    import subprocess
    import time
    server = subprocess.Popen(["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
                               "--port", "5196", "--strictPort", "--bypass-lock"], cwd="web")
    try:
        time.sleep(2)
        if server.poll() is not None:
            raise RuntimeError("Vite failed to start")
        main()
    finally:
        server.terminate()
        server.wait()
