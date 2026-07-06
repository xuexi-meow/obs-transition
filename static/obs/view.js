// ============================================================
// OBS 转场动画引擎
// ============================================================

(function() {
'use strict';

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// ---- 状态 ----
let currentAnim = null;
let animFrameId = null;
let images = {};           // 已加载图片缓存: { url: Image }
let connected = false;
let ws = null;
let serverBase = '';

// 分步模式：入场完成后暂停，等待继续指令
let stepPauseResolve = null; // Promise resolve 函数，用于恢复播放
let stepPaused = false;      // 当前是否处于分步暂停状态

// ---- WebSocket 连接 ----
function connect() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  serverBase = location.protocol + '//' + location.host;
  ws = new WebSocket(protocol + '//' + location.host + '/ws?client=obs');

  ws.onopen = () => {
    connected = true;
    updateStatus('● 已连接');
    send({ type: 'obs-ready' });
  };

  ws.onclose = () => {
    connected = false;
    updateStatus('● 未连接（2秒后重连）');
    setTimeout(connect, 2000);
  };

  ws.onerror = () => { /* onclose 会触发 */ };

  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      handleMessage(msg);
    } catch (err) {
      console.error('无效消息:', err);
    }
  };
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function updateStatus(text) {
  statusEl.textContent = text;
}

// ---- 消息处理 ----
async function handleMessage(msg) {
  switch (msg.type) {
    case 'play':
      await playAnimation(msg.config || msg);
      break;
    case 'stop':
      stopAnimation();
      break;
    case 'continue':
      // 分步模式：继续执行出场动画
      if (stepPauseResolve) {
        stepPauseResolve();
        stepPauseResolve = null;
        stepPaused = false;
      }
      break;
    case 'preview':
      await playAnimation(msg.config, 'full', true); // 预览模式：完整播放
      break;
    case 'ping':
      send({ type: 'pong' });
      break;
    default:
      console.log('未知消息类型:', msg.type);
  }
}

// ---- 图片加载 ----
function loadImage(src) {
  if (images[src]) return Promise.resolve(images[src]);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      images[src] = img;
      resolve(img);
    };
    img.onerror = () => reject(new Error('图片加载失败: ' + src));
    img.src = src;
  });
}

function getImageURL(filename) {
  if (!filename) return null;
  if (filename.startsWith('http://') || filename.startsWith('https://') || filename.startsWith('data:')) {
    return filename;
  }
  return serverBase + '/api/images/' + encodeURIComponent(filename);
}

// ---- 画布尺寸适配 ----
function resizeCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.scale(dpr, dpr);
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ---- 缓动函数 ----
const Easing = {
  linear:        t => t,
  easeInQuad:    t => t * t,
  easeOutQuad:   t => t * (2 - t),
  easeInOutQuad: t => t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,
  easeInCubic:   t => t * t * t,
  easeOutCubic:  t => (--t) * t * t + 1,
  easeInOutCubic:t => t < 0.5 ? 4*t*t*t : (t-1)*(2*t-2)*(2*t-2)+1,
  easeInQuart:   t => t * t * t * t,
  easeOutQuart:  t => 1 - (--t) * t * t * t,
  easeInOutQuart:t => t < 0.5 ? 8*t*t*t*t : 1-8*(--t)*t*t*t,
  easeInQuint:   t => t * t * t * t * t,
  easeOutQuint:  t => 1 + (--t) * t * t * t * t,
  easeInOutQuint:t => t < 0.5 ? 16*t*t*t*t*t : 1+16*(--t)*t*t*t*t,
  easeInSine:    t => 1 - Math.cos(t * Math.PI / 2),
  easeOutSine:   t => Math.sin(t * Math.PI / 2),
  easeInOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
  easeInExpo:    t => t === 0 ? 0 : Math.pow(2, 10 * (t - 1)),
  easeOutExpo:   t => t === 1 ? 1 : 1 - Math.pow(2, -10 * t),
  easeInOutExpo: t => {
    if (t === 0) return 0; if (t === 1) return 1;
    return t < 0.5 ? Math.pow(2, 20*t-10)/2 : (2-Math.pow(2, -20*t+10))/2;
  },
  easeInCirc:    t => 1 - Math.sqrt(1 - t * t),
  easeOutCirc:   t => Math.sqrt(1 - (--t) * t),
  easeInOutCirc: t => t < 0.5 ? (1-Math.sqrt(1-4*t*t))/2 : (Math.sqrt(1-4*(--t)*t)+1)/2,
  easeInBack:    t => { const s = 1.70158; return t * t * ((s+1)*t - s); },
  easeOutBack:   t => { const s = 1.70158; return --t * t * ((s+1)*t + s) + 1; },
  easeInOutBack: t => {
    const s = 1.70158 * 1.525;
    return t < 0.5 ? (2*t)*(2*t)*((s+1)*2*t-s)/2 : ((2*t-2)*(2*t-2)*((s+1)*(2*t-2)+s)+2)/2;
  },
  easeOutElastic: t => {
    if (t === 0 || t === 1) return t;
    return Math.pow(2, -10*t) * Math.sin((t-1)*(2*Math.PI)/0.3) + 1;
  },
  easeInOutElastic: t => {
    if (t === 0 || t === 1) return t;
    t *= 2;
    if (t < 1) return -0.5 * Math.pow(2, 10*(t-1)) * Math.sin((t-1.1)*5*Math.PI/0.45);
    return 0.5 * Math.pow(2, -10*(t-1)) * Math.sin((t-1.1)*5*Math.PI/0.45) + 1;
  },
  easeOutBounce: t => {
    if (t < 1/2.75) return 7.5625 * t * t;
    else if (t < 2/2.75) { t -= 1.5/2.75; return 7.5625*t*t + 0.75; }
    else if (t < 2.5/2.75) { t -= 2.25/2.75; return 7.5625*t*t + 0.9375; }
    else { t -= 2.625/2.75; return 7.5625*t*t + 0.984375; }
  }
};

function getEasing(name) {
  return Easing[name] || Easing.easeInOutCubic;
}

// ---- 绘制辅助函数 ----
// 按适应模式绘制图片（保持宽高比，完整显示）
function drawImageCover(img, x, y, w, h, offsetX, offsetY, scale, rotation, opacity) {
  ctx.save();
  ctx.globalAlpha = (opacity !== undefined) ? opacity : 1.0;
  const cx = x + w / 2 + (offsetX || 0);
  const cy = y + h / 2 + (offsetY || 0);
  ctx.translate(cx, cy);
  if (rotation) ctx.rotate(rotation * Math.PI / 180);
  const s = scale || 1.0;
  const imgRatio = img.width / img.height;
  const rectRatio = w / h;
  let dw, dh;
  if (imgRatio > rectRatio) {
    dh = h * s;
    dw = dh * imgRatio;
  } else {
    dw = w * s;
    dh = dw / imgRatio;
  }
  ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}

// ---- 叠加层渲染 ----
function renderOverlays(overlays, W, H, boundImage) {
  if (!overlays || !overlays.length) return;
  for (const ov of overlays) {
    ctx.save();
    const ox = (ov.x / 100) * W;
    const oy = (ov.y / 100) * H;

    // 如果绑定到图片，则应用图片变换
    if (ov.bindToImage && boundImage) {
      const cx = boundImage.cx || W / 2;
      const cy = boundImage.cy || H / 2;
      ctx.translate(cx, cy);
      if (boundImage.rotation) ctx.rotate(boundImage.rotation * Math.PI / 180);
      if (boundImage.scale) ctx.scale(boundImage.scale, boundImage.scale);
      ctx.translate(ox - cx, oy - cy);
    } else {
      ctx.translate(ox, oy);
    }

    if (ov.rotation) ctx.rotate((ov.rotation || 0) * Math.PI / 180);
    const ovScale = ov.scale || 1.0;
    ctx.globalAlpha = (ov.opacity !== undefined) ? ov.opacity : 1.0;

    if (ov.type === 'sticker' && ov.image && images[ov.image]) {
      const img = images[ov.image];
      const sw = (ov.width || img.width) * ovScale;
      const sh = (ov.height || img.height) * ovScale;
      ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
    } else if (ov.type === 'text') {
      const font = (ov.fontSize || 24) * ovScale;
      ctx.font = `${ov.fontWeight || 'normal'} ${font}px ${ov.font || 'Arial, sans-serif'}`;
      ctx.fillStyle = ov.color || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (ov.textShadow) {
        ctx.shadowColor = ov.textShadow;
        ctx.shadowBlur = ov.shadowBlur || 4;
      }
      ctx.fillText(ov.text || '', 0, 0);
    }

    ctx.restore();
  }
}

// ============================================================
// 动画：淡入淡出（单张图片渐入→保持→渐出）
// ============================================================
async function animFade(config, phase) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const duration = config.duration || 1500;
  const holdDuration = config.holdDuration || 1000;
  const easingFn = getEasing(config.easing || 'easeInOutCubic');
  const bgColor = config.backgroundColor || 'transparent';
  const stepMode = config.stepMode && phase !== 'exit';

  let img = null;
  if (config.image) {
    try {
      img = await loadImage(getImageURL(config.image));
    } catch (e) {
      send({ type: 'error', message: '图片加载失败: ' + config.image });
      return;
    }
  }

  // 预加载叠加层图片
  if (config.overlays) {
    for (const ov of config.overlays) {
      if (ov.type === 'sticker' && ov.image) {
        try { await loadImage(getImageURL(ov.image)); } catch(e) {}
      }
    }
  }

  return new Promise((resolve) => {
    const startTime = performance.now();
    let pausedAt = 0;  // 分步暂停时的已过时间

    // 入场阶段：渐入 + 保持（分步模式在此暂停）
    // 出场阶段：渐出
    const entranceEnd = duration + holdDuration;
    const exitDuration = duration;

    function frame(now) {
      if (stepPaused) {
        animFrameId = requestAnimationFrame(frame);
        return; // 分步暂停中，等待继续信号
      }

      const elapsed = now - startTime - pausedAt;

      if (phase === 'entrance' || (phase === 'full' && !stepMode)) {
        // 完整播放：渐入→保持→渐出
        const totalDuration = duration * 2 + holdDuration;
        if (elapsed >= totalDuration) {
          ctx.clearRect(0, 0, W, H);
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawFadeFrame(elapsed, duration, holdDuration, totalDuration);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'entrance' && stepMode) {
        // 分步入场：渐入→保持，然后暂停
        if (elapsed >= entranceEnd) {
          // 入场完成，发送暂停信号
          drawFadeFrame(entranceEnd, duration, holdDuration, entranceEnd + exitDuration);
          send({ type: 'step-pause' });
          stepPaused = true;
          pausedAt = performance.now() - startTime - entranceEnd;
          // 更新状态文字
          updateStatus('● 已连接 · 等待继续');
          animFrameId = requestAnimationFrame(frame);
          return;
        }
        drawFadeFrame(elapsed, duration, holdDuration, entranceEnd + exitDuration);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'exit') {
        // 出场：仅渐出
        if (elapsed >= exitDuration) {
          ctx.clearRect(0, 0, W, H);
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }
        drawFadeFrameExit(elapsed, exitDuration);
        animFrameId = requestAnimationFrame(frame);
      } else {
        // phase === 'full' with stepMode
        // 先入场→暂停→等待 continue→出场
        if (elapsed >= entranceEnd && !stepPaused && stepMode) {
          drawFadeFrame(entranceEnd, duration, holdDuration, entranceEnd + exitDuration);
          send({ type: 'step-pause' });
          stepPaused = true;
          pausedAt = performance.now() - startTime - entranceEnd;
          updateStatus('● 已连接 · 等待继续');
          animFrameId = requestAnimationFrame(frame);
          return;
        }
        if (elapsed >= entranceEnd + exitDuration && stepPaused === false) {
          ctx.clearRect(0, 0, W, H);
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }

        // 渐入部分
        if (elapsed < duration) {
          drawFadeInOnly(elapsed, duration);
        } else if (elapsed < entranceEnd) {
          // 保持部分
          drawFadeInOnly(duration, duration); // 不透明度=1
        } else if (!stepPaused) {
          // 渐出部分
          const exitElapsed = elapsed - entranceEnd;
          drawFadeOutOnly(exitElapsed, exitDuration);
        } else {
          // 暂停中，保持显示
          drawFadeInOnly(duration, duration);
        }
        animFrameId = requestAnimationFrame(frame);
      }
    }

    function drawFadeFrame(elapsed, dur, hold, total) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      let opacity = 0;
      if (elapsed < dur) {
        opacity = easingFn(elapsed / dur);
      } else if (elapsed < dur + hold) {
        opacity = 1;
      } else {
        opacity = 1 - easingFn((elapsed - dur - hold) / dur);
      }
      if (img) {
        drawImageCover(img, 0, 0, W, H, config.offsetX||0, config.offsetY||0,
          config.scale||1, config.rotation||0, opacity);
        renderOverlays(config.overlays, W, H, {
          cx: W/2+(config.offsetX||0), cy: H/2+(config.offsetY||0),
          scale: config.scale||1, rotation: config.rotation||0
        });
      }
    }

    function drawFadeFrameExit(elapsed, dur) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      const opacity = 1 - easingFn(elapsed / dur);
      if (img) {
        drawImageCover(img, 0, 0, W, H, config.offsetX||0, config.offsetY||0,
          config.scale||1, config.rotation||0, opacity);
        renderOverlays(config.overlays, W, H, {
          cx: W/2+(config.offsetX||0), cy: H/2+(config.offsetY||0),
          scale: config.scale||1, rotation: config.rotation||0
        });
      }
    }

    function drawFadeInOnly(elapsed, dur) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      const opacity = Math.min(1, easingFn(elapsed / dur));
      if (img) {
        drawImageCover(img, 0, 0, W, H, config.offsetX||0, config.offsetY||0,
          config.scale||1, config.rotation||0, opacity);
        renderOverlays(config.overlays, W, H, {
          cx: W/2+(config.offsetX||0), cy: H/2+(config.offsetY||0),
          scale: config.scale||1, rotation: config.rotation||0
        });
      }
    }

    function drawFadeOutOnly(elapsed, dur) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      const opacity = 1 - easingFn(elapsed / dur);
      if (img) {
        drawImageCover(img, 0, 0, W, H, config.offsetX||0, config.offsetY||0,
          config.scale||1, config.rotation||0, opacity);
        renderOverlays(config.overlays, W, H, {
          cx: W/2+(config.offsetX||0), cy: H/2+(config.offsetY||0),
          scale: config.scale||1, rotation: config.rotation||0
        });
      }
    }

    animFrameId = requestAnimationFrame(frame);
  });
}

// ============================================================
// 动画：开合（两张图片分开/合拢）
// ============================================================
async function animSplit(config, phase) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const duration = config.duration || 1500;
  const easingFn = getEasing(config.easing || 'easeInOutCubic');
  const direction = config.direction || 'horizontal';
  const mode = config.mode || 'open';
  const bgColor = config.backgroundColor || 'transparent';
  const stepMode = config.stepMode && phase !== 'exit';

  let imgA = null, imgB = null;
  const loadImg = async (name) => {
    if (!name) return null;
    try { return await loadImage(getImageURL(name)); } catch(e) { return null; }
  };
  imgA = await loadImg(config.imageA);
  imgB = await loadImg(config.imageB);

  if (config.overlays) {
    for (const ov of config.overlays) {
      if (ov.type === 'sticker' && ov.image) {
        try { await loadImage(getImageURL(ov.image)); } catch(e) {}
      }
    }
  }

  return new Promise((resolve) => {
    const startTime = performance.now();
    let pausedAt = 0;

    // 入场=打开，出场=关闭（或反向）
    const entranceMode = mode;        // 'open' 或 'close'
    const exitMode = mode === 'open' ? 'close' : 'open';

    function frame(now) {
      if (stepPaused) {
        animFrameId = requestAnimationFrame(frame);
        return;
      }

      const elapsed = now - startTime - pausedAt;

      if (phase === 'full' && !stepMode) {
        // 完整播放
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawSplitFrame(elapsed, duration, entranceMode);
        animFrameId = requestAnimationFrame(frame);

      } else if ((phase === 'entrance' || (phase === 'full' && stepMode)) && !stepPaused) {
        // 入场阶段
        if (elapsed >= duration) {
          drawSplitFrame(duration, duration, entranceMode);
          if (stepMode) {
            send({ type: 'step-pause' });
            stepPaused = true;
            pausedAt = performance.now() - startTime - duration;
            updateStatus('● 已连接 · 等待继续');
            animFrameId = requestAnimationFrame(frame);
            return;
          }
          // 非分步模式入场结束
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawSplitFrame(elapsed, duration, entranceMode);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'exit') {
        // 出场阶段
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          // 出场后显示 imageA（从哪来回哪去）
          if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }
        drawSplitFrame(elapsed, duration, exitMode);
        animFrameId = requestAnimationFrame(frame);
      }
    }

    function drawSplitFrame(elapsed, totalDur, currentMode) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      let t = easingFn(elapsed / totalDur);
      if (currentMode === 'close') t = 1 - t;

      if (direction === 'horizontal') {
        const offset = (W / 2) * t;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, W/2+offset+1, H); ctx.clip();
        if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
        ctx.restore();
        ctx.save();
        ctx.beginPath(); ctx.rect(W/2-offset-1, 0, W/2+offset+1, H); ctx.clip();
        if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
        ctx.restore();
      } else {
        const offset = (H / 2) * t;
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, W, H/2+offset+1); ctx.clip();
        if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
        ctx.restore();
        ctx.save();
        ctx.beginPath(); ctx.rect(0, H/2-offset-1, W, H/2+offset+1); ctx.clip();
        if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
        ctx.restore();
      }
      renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
    }

    animFrameId = requestAnimationFrame(frame);
  });
}

// ============================================================
// 动画：百叶窗
// ============================================================
async function animBlinds(config, phase) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const duration = config.duration || 1500;
  const easingFn = getEasing(config.easing || 'easeInOutCubic');
  const direction = config.direction || 'horizontal';
  const stripCount = config.stripCount || 8;
  const mode = config.mode || 'reveal';
  const bgColor = config.backgroundColor || 'transparent';
  const stepMode = config.stepMode && phase !== 'exit';

  let imgA = null, imgB = null;
  const loadImg = async (name) => {
    if (!name) return null;
    try { return await loadImage(getImageURL(name)); } catch(e) { return null; }
  };
  imgA = await loadImg(config.imageA);
  imgB = await loadImg(config.imageB);

  if (config.overlays) {
    for (const ov of config.overlays) {
      if (ov.type === 'sticker' && ov.image) {
        try { await loadImage(getImageURL(ov.image)); } catch(e) {}
      }
    }
  }

  return new Promise((resolve) => {
    const startTime = performance.now();
    let pausedAt = 0;

    const entranceMode = mode;
    const exitMode = mode === 'reveal' ? 'hide' : 'reveal';

    function frame(now) {
      if (stepPaused) {
        animFrameId = requestAnimationFrame(frame);
        return;
      }

      const elapsed = now - startTime - pausedAt;

      if (phase === 'full' && !stepMode) {
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawBlindsFrame(elapsed, duration, entranceMode);
        animFrameId = requestAnimationFrame(frame);

      } else if ((phase === 'entrance' || (phase === 'full' && stepMode)) && !stepPaused) {
        if (elapsed >= duration) {
          drawBlindsFrame(duration, duration, entranceMode);
          if (stepMode) {
            send({ type: 'step-pause' });
            stepPaused = true;
            pausedAt = performance.now() - startTime - duration;
            updateStatus('● 已连接 · 等待继续');
            animFrameId = requestAnimationFrame(frame);
            return;
          }
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawBlindsFrame(elapsed, duration, entranceMode);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'exit') {
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }
        drawBlindsFrame(elapsed, duration, exitMode);
        animFrameId = requestAnimationFrame(frame);
      }
    }

    function drawBlindsFrame(elapsed, totalDur, currentMode) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      let t = easingFn(elapsed / totalDur);
      if (currentMode === 'hide') t = 1 - t;

      if (direction === 'horizontal') {
        const stripH = H / stripCount;
        for (let i = 0; i < stripCount; i++) {
          const y = i * stripH;
          const reveal = stripH * t;
          ctx.save();
          ctx.beginPath(); ctx.rect(0, y+stripH-reveal, W, reveal); ctx.clip();
          if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          ctx.restore();
          ctx.save();
          ctx.beginPath(); ctx.rect(0, y, W, stripH-reveal+1); ctx.clip();
          if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          ctx.restore();
        }
      } else {
        const stripW = W / stripCount;
        for (let i = 0; i < stripCount; i++) {
          const x = i * stripW;
          const reveal = stripW * t;
          ctx.save();
          ctx.beginPath(); ctx.rect(x+stripW-reveal, 0, reveal, H); ctx.clip();
          if (imgB) drawImageCover(imgB, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          ctx.restore();
          ctx.save();
          ctx.beginPath(); ctx.rect(x, 0, stripW-reveal+1, H); ctx.clip();
          if (imgA) drawImageCover(imgA, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          ctx.restore();
        }
      }
      renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
    }

    animFrameId = requestAnimationFrame(frame);
  });
}

// ============================================================
// 动画：图标填充（小图标逐渐填满屏幕）
// ============================================================
async function animTileFill(config, phase) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const duration = config.duration || 2000;
  const easingFn = getEasing(config.easing || 'easeInOutCubic');
  const tileSize = config.tileSize || 60;
  const gap = config.gap || 8;
  const fillPattern = config.fillPattern || 'rows';
  const scaleIn = config.scaleIn !== false;
  const fadeIn = config.fadeIn !== false;
  const bgColor = config.backgroundColor || 'transparent';
  const stepMode = config.stepMode && phase !== 'exit';

  let tileImg = null;
  if (config.image) {
    try {
      tileImg = await loadImage(getImageURL(config.image));
    } catch (e) {
      send({ type: 'error', message: '图标加载失败: ' + config.image });
      return;
    }
  }

  if (config.overlays) {
    for (const ov of config.overlays) {
      if (ov.type === 'sticker' && ov.image) {
        try { await loadImage(getImageURL(ov.image)); } catch(e) {}
      }
    }
  }

  // 计算网格
  const cols = Math.floor(W / (tileSize + gap)) + 1;
  const rows = Math.floor(H / (tileSize + gap)) + 1;
  const totalTiles = cols * rows;

  // 根据填充模式构建瓦片顺序
  let tileOrder = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tileOrder.push({ r, c, x: c * (tileSize + gap), y: r * (tileSize + gap) });
    }
  }

  if (fillPattern === 'spiral') {
    const cr = Math.floor(rows / 2);
    const cc = Math.floor(cols / 2);
    tileOrder.sort((a, b) => {
      const da = Math.abs(a.r - cr) + Math.abs(a.c - cc);
      const db = Math.abs(b.r - cr) + Math.abs(b.c - cc);
      if (da !== db) return da - db;
      return Math.atan2(a.r - cr, a.c - cc) - Math.atan2(b.r - cr, b.c - cc);
    });
  } else if (fillPattern === 'random') {
    for (let i = tileOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [tileOrder[i], tileOrder[j]] = [tileOrder[j], tileOrder[i]];
    }
  }

  return new Promise((resolve) => {
    const startTime = performance.now();
    let pausedAt = 0;

    function drawTile(tile, scale, alpha) {
      if (!tileImg) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      const cx = tile.x + tileSize / 2;
      const cy = tile.y + tileSize / 2;
      ctx.translate(cx, cy);
      ctx.scale(scale, scale);
      ctx.drawImage(tileImg, -tileSize/2, -tileSize/2, tileSize, tileSize);
      ctx.restore();
    }

    function drawAllTiles(progress) {
      const tilesToShow = Math.floor(progress * totalTiles);
      for (let i = 0; i < totalTiles; i++) {
        if (i >= tilesToShow) break;
        const tile = tileOrder[i];
        const tileStartFrac = i / totalTiles;
        const tileEndFrac = Math.min(1, (i + 1) / totalTiles);
        const tileDuration = tileEndFrac - tileStartFrac;
        let tileProgress = 0;
        if (tileDuration > 0) {
          tileProgress = Math.min(1, Math.max(0, (progress - tileStartFrac) / tileDuration));
        } else {
          tileProgress = 1;
        }
        const s = scaleIn ? tileProgress : 1.0;
        const a = fadeIn ? tileProgress : 1.0;
        drawTile(tile, s, a);
      }
    }

    function frame(now) {
      if (stepPaused) {
        animFrameId = requestAnimationFrame(frame);
        return;
      }

      const elapsed = now - startTime - pausedAt;

      if (phase === 'full' && !stepMode) {
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          for (const tile of tileOrder) { drawTile(tile, 1.0, 1.0); }
          renderOverlays(config.overlays, W, H, null);
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        ctx.clearRect(0, 0, W, H);
        if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
        const progress = easingFn(elapsed / duration);
        drawAllTiles(progress);
        renderOverlays(config.overlays, W, H, null);
        animFrameId = requestAnimationFrame(frame);

      } else if ((phase === 'entrance' || (phase === 'full' && stepMode)) && !stepPaused) {
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          for (const tile of tileOrder) { drawTile(tile, 1.0, 1.0); }
          renderOverlays(config.overlays, W, H, null);
          if (stepMode) {
            send({ type: 'step-pause' });
            stepPaused = true;
            pausedAt = performance.now() - startTime - duration;
            updateStatus('● 已连接 · 等待继续');
            animFrameId = requestAnimationFrame(frame);
            return;
          }
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        ctx.clearRect(0, 0, W, H);
        if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
        const progress = easingFn(elapsed / duration);
        drawAllTiles(progress);
        renderOverlays(config.overlays, W, H, null);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'exit') {
        // 出场：反向擦除瓦片
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }
        ctx.clearRect(0, 0, W, H);
        if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
        const progress = 1 - easingFn(elapsed / duration);
        drawAllTiles(progress);
        renderOverlays(config.overlays, W, H, null);
        animFrameId = requestAnimationFrame(frame);
      }
    }

    animFrameId = requestAnimationFrame(frame);
  });
}

// ============================================================
// 动画：滑动（图片从一侧滑入/滑出）
// ============================================================
async function animSlide(config, phase) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const duration = config.duration || 1200;
  const easingFn = getEasing(config.easing || 'easeInOutCubic');
  const direction = config.direction || 'left';
  const bgColor = config.backgroundColor || 'transparent';
  const stepMode = config.stepMode && phase !== 'exit';

  let img = null;
  if (config.image) {
    try {
      img = await loadImage(getImageURL(config.image));
    } catch (e) {
      send({ type: 'error', message: '图片加载失败: ' + config.image });
      return;
    }
  }

  if (config.overlays) {
    for (const ov of config.overlays) {
      if (ov.type === 'sticker' && ov.image) {
        try { await loadImage(getImageURL(ov.image)); } catch(e) {}
      }
    }
  }

  // 反向方向用于出场
  const oppositeDir = { left: 'right', right: 'left', up: 'down', down: 'up' };

  return new Promise((resolve) => {
    const startTime = performance.now();
    let pausedAt = 0;
    const currentDir = phase === 'exit' ? (oppositeDir[direction] || direction) : direction;

    function frame(now) {
      if (stepPaused) {
        animFrameId = requestAnimationFrame(frame);
        return;
      }

      const elapsed = now - startTime - pausedAt;

      if (phase === 'full' && !stepMode) {
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
          if (img) drawImageCover(img, 0, 0, W, H, config.offsetX||0, config.offsetY||0, config.scale||1, config.rotation||0, 1.0);
          renderOverlays(config.overlays, W, H, {cx:W/2+(config.offsetX||0),cy:H/2+(config.offsetY||0),scale:config.scale||1,rotation:config.rotation||0});
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawSlideFrame(elapsed, duration, currentDir, 1);
        animFrameId = requestAnimationFrame(frame);

      } else if ((phase === 'entrance' || (phase === 'full' && stepMode)) && !stepPaused) {
        if (elapsed >= duration) {
          drawSlideFrame(duration, duration, currentDir, 1);
          if (stepMode) {
            send({ type: 'step-pause' });
            stepPaused = true;
            pausedAt = performance.now() - startTime - duration;
            updateStatus('● 已连接 · 等待继续');
            animFrameId = requestAnimationFrame(frame);
            return;
          }
          resolve();
          send({ type: 'animation-end' });
          return;
        }
        drawSlideFrame(elapsed, duration, currentDir, 1);
        animFrameId = requestAnimationFrame(frame);

      } else if (phase === 'exit') {
        // 出场：反向滑出
        if (elapsed >= duration) {
          ctx.clearRect(0, 0, W, H);
          resolve();
          send({ type: 'animation-end' });
          updateStatus('● 已连接');
          return;
        }
        drawSlideFrame(elapsed, duration, currentDir, -1);
        animFrameId = requestAnimationFrame(frame);
      }
    }

    function drawSlideFrame(elapsed, totalDur, dir, sign) {
      ctx.clearRect(0, 0, W, H);
      if (bgColor !== 'transparent') { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, W, H); }
      const t = easingFn(elapsed / totalDur);
      let dx = 0, dy = 0;
      // sign=1: 滑入 (从外到内), sign=-1: 滑出 (从内到外)
      switch (dir) {
        case 'left':  dx = W * (t - 1) * sign; break;
        case 'right': dx = W * (1 - t) * sign; break;
        case 'up':    dy = H * (t - 1) * sign; break;
        case 'down':  dy = H * (1 - t) * sign; break;
      }

      if (img) {
        drawImageCover(img, dx+(config.offsetX||0), dy+(config.offsetY||0), W, H,
          0, 0, config.scale||1, config.rotation||0, 1.0);
      }
      renderOverlays(config.overlays, W, H, {
        cx: W/2+dx+(config.offsetX||0), cy: H/2+dy+(config.offsetY||0),
        scale: config.scale||1, rotation: config.rotation||0
      });
    }

    animFrameId = requestAnimationFrame(frame);
  });
}

// ============================================================
// 播放 / 停止
// ============================================================

// 保存当前动画配置以便继续分步播放
let currentConfig = null;

async function playAnimation(config, phase, isPreview) {
  // 如果收到 phase='full' 或未指定 phase，根据 stepMode 决定
  if (!phase || phase === 'full') {
    phase = 'full';
  }

  // 非继续播放时停止当前动画
  if (phase !== 'exit') {
    stopAnimation();
  }

  if (!config || !config.type) {
    console.error('未指定动画类型');
    return;
  }

  currentConfig = config;

  // 如果分步模式且 phase='full'，实际应该先执行入场
  if (config.stepMode && phase === 'full') {
    phase = 'entrance';
  }

  send({ type: 'animation-start', config: config, phase: phase });

  switch (config.type) {
    case 'fade':
      await animFade(config, phase);
      break;
    case 'split':
      await animSplit(config, phase);
      break;
    case 'blinds':
      await animBlinds(config, phase);
      break;
    case 'tile-fill':
      await animTileFill(config, phase);
      break;
    case 'slide':
      await animSlide(config, phase);
      break;
    default:
      send({ type: 'error', message: '未知动画类型: ' + config.type });
  }
}

function stopAnimation() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  stepPauseResolve = null;
  stepPaused = false;
  currentConfig = null;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
}

// ---- 初始化 ----
resizeCanvas();
connect();

// 暴露 API
window.ObsTransition = {
  play: playAnimation,
  stop: stopAnimation,
  loadImage: (src) => loadImage(getImageURL(src)),
};

})();
