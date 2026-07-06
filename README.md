# OBS 转场动画

基于 Web 的 OBS Studio 转场动画系统，提供 Windows 桌面 GUI 和浏览器 WebUI 控制面板。

## 功能特性

- **5 种动画类型**：淡入淡出、开合（双图分割）、百叶窗、拼贴填充、滑动
- **20+ 非线性缓动函数**：easeInOutCubic、easeOutElastic、easeOutBounce 等
- **自定义图片上传**：上传自己的图片用于转场
- **叠加层（贴纸/文字）**：可绑定到动画图片变换（相对位置），随图片缩放旋转
- **预设管理**：保存/加载/删除多个动画预设
- **分步动画**：开启分步模式后，先播放入场动画并暂停，点击继续后播放出场动画
- **丰富的自定义选项**：持续时间、缓动函数、方向、条纹数量、拼块大小、间距、填充模式、缩放/偏移/旋转、背景颜色等
- **实时控制**：WebUI 与 OBS 视图之间通过 WebSocket 通信
- **跨平台**：Linux 服务器 + Windows GUI + 浏览器访问

## 快速开始

### Linux

```bash
cd obs-transition
./obs-transition-server -port 8090
```

然后打开：
- **OBS 视图**（在 OBS 中作为浏览器源添加）：`http://localhost:8090/obs`
- **控制面板**（管理动画）：`http://localhost:8090/webui`

### Windows

运行 `obs-transition-server.exe`，然后在浏览器中打开 `http://localhost:8090/webui`。

在 OBS 中添加 **浏览器** 源，指向 `http://localhost:8090/obs`。

## 使用说明

### 控制面板 (WebUI)

1. 在浏览器中打开 `http://localhost:8090/webui`
2. 选择动画类型（淡入淡出、开合、百叶窗、拼贴填充、滑动）
3. 使用侧边栏的 **上传图片** 按钮上传图片
4. 配置动画参数（持续时间、缓动函数、方向等）
5. 添加叠加层（贴纸或文字），它们会随动画图片一起移动
6. 点击 **播放** 触发 OBS 视图的动画
7. 保存配置为 **预设**，方便快速复用

### 分步模式

勾选工具栏的 **分步模式** 复选框后：
- 点击 **▶ 入场** 播放入场动画（如淡入、展开、滑入）
- 入场动画完成后自动暂停，**▶ 出场** 按钮变为可用
- 点击 **▶ 出场** 继续播放出场动画（如淡出、闭合、滑出）

### 键盘快捷键

| 快捷键 | 操作 |
|--------|------|
| `Ctrl+S` | 保存预设 |
| `Ctrl+Enter` | 播放动画（分步模式下播放入场/出场） |
| `Esc` | 停止动画 |

### OBS 设置

1. 在 OBS Studio 中添加 **浏览器** 源
2. URL 设置为 `http://localhost:8090/obs`
3. 宽高设置为你的画布尺寸（如 1920×1080）
4. 画布背景为透明 —— 将此源放在场景内容上方

## 动画类型

### 淡入淡出
单张图片渐入、保持、渐出。  
选项：图片、持续时间、保持时间、缓动函数、背景色、变换。

### 开合（分割）
两张图片分开（展开）或合拢（闭合）。  
选项：图片 A/B、方向（水平/垂直）、模式（展开/闭合）、变换。

### 百叶窗
条纹逐条揭示下一张图片。  
选项：图片 A/B、方向、模式（显示/隐藏）、条纹数量、变换。

### 拼贴填充
小图标逐渐填满屏幕。  
选项：图片、拼块大小、间距、填充模式（逐行/螺旋/随机）、缩放进入、淡入。

### 滑动
图片从一侧滑入。  
选项：图片、方向（左/右/上/下）、变换。

## 数据存储

所有用户数据存储在 **项目文件夹之外**：

| 平台 | 位置 |
|------|------|
| Linux | `~/.config/obs-transition/` |
| Windows | `%APPDATA%\obs-transition\` |

- `presets/` — 已保存的动画预设（JSON）
- `uploads/` — 上传的图片
- `config.json` — 服务器配置

## 项目结构

```
obs-transition/
├── main.go                  # 服务器入口
├── server/
│   ├── server.go            # HTTP 路由、API 处理、配置
│   └── websocket.go         # WebSocket 集线器与客户端中继
├── static/
│   ├── obs/
│   │   ├── view.html        # OBS 浏览器源（画布）
│   │   └── view.js          # 动画引擎（5 种类型 + 缓动 + 分步）
│   └── webui/
│       ├── index.html       # 控制面板界面
│       ├── style.css        # 暗色主题样式
│       └── app.js           # 控制面板逻辑
├── gui/
│   └── gui_windows.go       # Windows GUI 启动器（构建标签）
└── README.md
```

## 构建

```bash
cd obs-transition
go mod tidy
go build -o obs-transition-server .
```

Windows 交叉编译：
```bash
GOOS=windows GOARCH=amd64 go build -o obs-transition-server.exe .
```

## 环境要求

- Go 1.22+
- 现代浏览器（Chrome、Firefox、Edge）
- OBS Studio（用于浏览器源捕获）

## 服务器参数

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `-port` | 8090 | HTTP 服务器端口 |
