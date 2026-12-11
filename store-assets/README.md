# 商店视觉素材

本目录的视觉素材为小刷记原创设计，不使用力扣 Logo、截图或第三方图片。

生成环境需要 Chrome / Chrome for Testing（用于以真实 Chromium 引擎 1:1 渲染透明 SVG，可通过 `CHROME_BIN` 指定）；如本机安装了 ImageMagick 7（`magick`），会自动清理 PNG 元数据：

```bash
./scripts/generate-store-assets.sh --icons-only
node scripts/validate-package.mjs
```

可编辑的图标和宣传图源稿位于 `store-assets/source/`（包含 128px 主稿 `icon.svg` 及 16/32/48px 分尺寸光学调优稿 `icon-16.svg`、`icon-32.svg`、`icon-48.svg`）。脚本会生成：

- `public/icons/`：16、32、48、128 px 扩展图标；
- `promo-440x280.png`：Chrome Web Store 小型宣传图；
- `screenshots/`：4 张从最终扩展真实界面采集的 1280×800 中文截图，脚本不会生成或覆盖它们。

仓库不保留合成截图源稿。功能或布局发生变化后，必须重新从最终构建采集截图。
