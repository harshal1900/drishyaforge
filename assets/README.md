# DrishyaForge — brand asset pack

Approved layouts: horizontal (01) and vertical (02), plus the standalone ribbon icon. The wordmark is deep purple, with a light-purple adaptation for dark backgrounds. This is an editable vector recreation of the approved generated design, not a pixel-for-pixel trace. All logo PNGs have transparent backgrounds; SVG wordmarks are outlined (no installed font required).

## Main assets and pixel dimensions

| Asset | 1× | 2× | 4× |
| --- | --- | --- | --- |
| Symbol | 256×256 | 512×512 | 1024×1024 |
| Horizontal | 720×180 | 1440×360 | 2880×720 |
| Vertical | 540×370 | 1080×740 | 2160×1480 |

Use `svg/` for infinitely scalable originals and `png/` for transparent raster exports. The `purple` suffix is the primary wordmark (#5126A8); the `light-purple` suffix (#C7A5FF) is for dark surfaces. The film ribbon is the same design across layouts. Typography: Poppins Bold converted to outlines. Keep the proportions intact; don't stretch or recolor individual elements.

## Favicon

`favicon/` includes SVG, 16/32/48 PNGs, a three-resolution ICO, 180×180 (Apple touch icon source), 192×192 and 512×512 (app manifest). Example HTML:

```html
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="alternate icon" href="/favicon.ico">
<link rel="apple-touch-icon" href="/favicon-180x180.png">
```

The 16-pixel icon naturally loses some fine details due to resolution. Use larger sizes where possible.

## Color palette

- Primary wordmark: #5126A8
- Dark-background wordmark: #C7A5FF
- Ribbon: violet / magenta / teal gradient
- Play triangle and film perforations: white

These logo files are not covered by the code's MIT licence; see [third-party notices](../THIRD_PARTY_NOTICES.md).
