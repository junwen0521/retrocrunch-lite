![RetroCrunch demo — PSX-style texture crunching, palette quantization, dithering and 2D normal maps](docs/demo.gif)

# RetroCrunch Lite — Free Online PSX / Retro Texture Cruncher

**▶ Live Free Online Demo → https://junwen0521.github.io/retrocrunch-lite/**

**★ Full Version ($3.99, Gumroad) → https://wuyoung.gumroad.com/l/mywqtl**

RetroCrunch Lite is a free, browser-only demo of **RetroCrunch**, a PSX texture converter / retro texture cruncher. Upload your own PNG / JPG / WebP texture or sprite (or pick one of the 3 built-in demo textures) and turn it into retro, low-resolution, low-color art — then download the result as a PNG **for free**.

Everything runs locally in your browser. Your images are never uploaded.

## What you can do for free in Lite

- **Before / After split-screen preview** with draggable divider, zoom and pan.
- **PSX-style downscale** — by factor (2×/4×/8×) or target max size (32–512 px), Nearest / Box / Bilinear filters, optional crisp upscale back, alpha cutout.
- **Color-depth crunch** — PSX 15-bit RGB555, 12-bit RGB444, 9-bit RGB333, 6-bit RGB222.
- **Pixel art palette quantizer** — all built-in retro palettes, auto-extracted palettes (Median-Cut / K-Means, 4–256 colors) and an editable custom palette.
- **Dithering tool online free** — Bayer 2×2 / 4×4 / 8×8, Floyd-Steinberg, Atkinson, Sierra Lite, with strength control, plus brightness / contrast / saturation / sharpen.
- **2D sprite normal map generator** — alpha-bevel normal maps (Sobel / Scharr / Prewitt kernels, strength, bevel, blur, X/Y invert, alpha mask).
- **Live 2D point-light preview** — move the mouse to see normal-mapped lighting in real time.
- **6 built-in Style Presets** (PSX-Style 1998, PSX-Style Fog, Handheld 4-Color Green, …).
- **Free downloads:** the processed `_retro.png` and the `_normal.png` normal map, one image at a time.

## Free Lite vs. Full RetroCrunch

| | **RetroCrunch Lite (free)** | **Full RetroCrunch ($3.99)** |
|---|---|---|
| Where it runs | Browser (this GitHub Pages demo) | Offline single-file HTML5 app + Unity Editor |
| Full crunch pipeline, palettes, dithering, normal maps, light preview | ✅ | ✅ |
| Download single processed PNG / normal map | ✅ | ✅ |
| Built-in Style Presets | ✅ | ✅ |
| Batch Queue / multi-image ZIP export | — | ✅ |
| `.retrocrunch.json` preset export / import | — | ✅ |
| Custom `.hex` / `.gpl` / `.pal` palette import | — | ✅ |
| Unity Editor package (Editor-only) with automatic TextureImporter setup | — | ✅ |
| Price | Free | [$3.99 on Gumroad](https://wuyoung.gumroad.com/l/mywqtl) |

## Run locally

```bash
git clone https://github.com/junwen0521/retrocrunch-lite.git
cd retrocrunch-lite
python3 -m http.server 8000
# open http://localhost:8000/
```

## AI-assistance disclosure

RetroCrunch and this Lite demo were developed with the assistance of AI coding tools, under human direction and review. All demo textures and UI graphics are original procedural artwork; no third-party game assets are included.

## License

The RetroCrunch Lite demo in this repository is released under the [MIT License](LICENSE).
Output images you create with it belong to you.

Copyright (c) 2026 Zhang Jun Wen
