# Hymnix Orbit 品牌徽标

- `hymnix-future-orbit-source.png`：用户提供的原始图片（1254×1254，深色背景），原样保存。
- `hymnix-future-orbit-mark.png`：抠出的透明背景徽标（1024×1024，RGBA），用于应用内界面融合。
- `hymnix-future-orbit-logo-white.png`：白色背景版本（1024×1024，RGB），用于 Windows 窗口/托盘/安装包图标与文档展示。
- 应用内品牌图：`desktop/src/renderer/assets/hymnix-future-orbit.png`（透明抠图版本，侧栏 30px、欢迎页 96px、关于页 46px）；窗口/托盘打包资源：`assets/hymnix-future-orbit-window.png`（由白底稿复制）。
- Windows 图标：`server/assets/hymnix-future-orbit.ico`（16–256 多尺寸，白底版本）与 `server/assets/hymnix-future-orbit.png`。

## 抠图参数

使用 Pillow + NumPy，以背景色 (1, 6, 20) 为基准，按最大通道亮度 105–175 生成平滑 alpha，反混合去除深色背景污染后重采样到 1024×1024，四周留白 48px。