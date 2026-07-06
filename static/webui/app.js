// ============================================================
// OBS 转场 - WebUI 控制面板
// ============================================================

(function() {
'use strict';

// ---- 状态 ----
let ws = null;
let connected = false;
let presets = [];
let uploadedImages = [];
let activePreset = null;
let overlays = [];
let imagePickerCallback = null;
let stepPaused = false; // 分步模式下是否已暂停（等待出场）

// ---- DOM 引用 ----
const $ = (id) => document.getElementById(id);
const connStatus = $('conn-status');
const presetList = $('preset-list');
const imageFields = $('image-fields');
const typeOptionFields = $('type-option-fields');
const overlayList = $('overlay-list');
const modalImagePicker = $('modal-image-picker');
const imagePickerGrid = $('image-picker-grid');

// ---- 缓动函数选项 ----
const easingOptions = [
  'linear', 'easeInQuad', 'easeOutQuad', 'easeInOutQuad',
  'easeInCubic', 'easeOutCubic', 'easeInOutCubic',
  'easeInQuart', 'easeOutQuart', 'easeInOutQuart',
  'easeInQuint', 'easeOutQuint', 'easeInOutQuint',
  'easeInSine', 'easeOutSine', 'easeInOutSine',
  'easeInExpo', 'easeOutExpo', 'easeInOutExpo',
  'easeInCirc', 'easeOutCirc', 'easeInOutCirc',
  'easeInBack', 'easeOutBack', 'easeInOutBack',
  'easeOutElastic', 'easeInOutElastic', 'easeOutBounce'
];

function populateEasing() {
  const sel = $('cfg-easing');
  easingOptions.forEach(name => {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    if (name === 'easeInOutCubic') opt.selected = true;
    sel.appendChild(opt);
  });
}

// ---- WebSocket ----
function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(proto + '//' + location.host + '/ws?client=control');

  ws.onopen = () => {
    connected = true;
    connStatus.textContent = '● 已连接';
    connStatus.className = 'connection-status connected';
    refreshPresets();
    refreshImages();
  };

  ws.onclose = () => {
    connected = false;
    connStatus.textContent = '● 未连接（重连中）';
    connStatus.className = 'connection-status';
    setTimeout(connect, 2000);
  };

  ws.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data);
      handleMessage(msg);
    } catch (err) {
      console.error('无效消息:', err);
    }
  };

  ws.onerror = () => {};
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

// ---- 消息处理 ----
function handleMessage(msg) {
  switch (msg.type) {
    case 'obs-ready':
      console.log('OBS 视图已连接');
      break;
    case 'animation-start':
      console.log('动画开始:', msg.config);
      break;
    case 'animation-end':
      console.log('动画结束');
      stepPaused = false;
      updateStepButtons();
      break;
    case 'step-pause':
      // 分步模式：入场完成，启用出场按钮
      stepPaused = true;
      updateStepButtons();
      break;
    case 'presets-updated':
      refreshPresets();
      break;
    case 'images-updated':
      refreshImages();
      break;
    case 'error':
      alert('动画错误: ' + msg.message);
      stepPaused = false;
      updateStepButtons();
      break;
  }
}

// ---- 分步模式按钮切换 ----
function updateStepButtons() {
  const stepMode = $('cfg-stepMode').checked;
  const btnPlay = $('btn-play');
  const btnEntrance = $('btn-play-entrance');
  const btnExit = $('btn-play-exit');

  if (stepMode) {
    btnPlay.style.display = 'none';
    if (stepPaused) {
      btnEntrance.style.display = 'none';
      btnExit.style.display = '';
    } else {
      btnEntrance.style.display = '';
      btnExit.style.display = 'none';
    }
  } else {
    btnPlay.style.display = '';
    btnEntrance.style.display = 'none';
    btnExit.style.display = 'none';
  }
}

// ---- API 辅助函数 ----
async function apiGet(url) {
  const resp = await fetch(url);
  return resp.json();
}

async function apiPost(url, data) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  return resp.json();
}

async function apiDelete(url) {
  await fetch(url, { method: 'DELETE' });
}

// ---- 预设管理 ----
async function refreshPresets() {
  try {
    presets = await apiGet('/api/presets');
    renderPresetList();
  } catch (e) {
    console.error('获取预设失败:', e);
  }
}

function renderPresetList() {
  presetList.innerHTML = '';
  presets.forEach(name => {
    const div = document.createElement('div');
    div.className = 'preset-item' + (activePreset === name ? ' active' : '');
    div.innerHTML = `
      <span class="preset-item-name">${escHtml(name)}</span>
      <span class="preset-item-actions">
        <button class="btn-icon load-btn" title="加载">📂</button>
        <button class="btn-icon del-btn" title="删除">🗑</button>
      </span>
    `;
    div.querySelector('.preset-item-name').addEventListener('click', () => loadPreset(name));
    div.querySelector('.load-btn').addEventListener('click', (e) => { e.stopPropagation(); loadPreset(name); });
    div.querySelector('.del-btn').addEventListener('click', (e) => { e.stopPropagation(); deletePreset(name); });
    presetList.appendChild(div);
  });
}

async function loadPreset(name) {
  try {
    const preset = await apiGet('/api/presets/' + encodeURIComponent(name));
    activePreset = name;
    applyPreset(preset);
    renderPresetList();
  } catch (e) {
    alert('加载预设失败: ' + name);
  }
}

async function savePreset() {
  const config = buildConfig();
  if (!config.name) {
    alert('请输入预设名称。');
    return;
  }
  try {
    await apiPost('/api/presets', config);
    activePreset = config.name;
    renderPresetList();
  } catch (e) {
    alert('保存预设失败。');
  }
}

async function deletePreset(name) {
  if (!confirm('确定删除预设 "' + name + '"？')) return;
  try {
    await apiDelete('/api/presets/' + encodeURIComponent(name));
    if (activePreset === name) activePreset = null;
    refreshPresets();
  } catch (e) {
    alert('删除预设失败。');
  }
}

function newPreset() {
  activePreset = null;
  resetForm();
  renderPresetList();
}

// ---- 图片管理 ----
async function refreshImages() {
  try {
    uploadedImages = await apiGet('/api/images');
  } catch (e) {
    console.error('获取图片列表失败:', e);
  }
}

async function uploadImages(files) {
  for (const file of files) {
    const formData = new FormData();
    formData.append('image', file);
    try {
      await fetch('/api/upload', { method: 'POST', body: formData });
    } catch (e) {
      console.error('上传失败:', file.name, e);
    }
  }
  refreshImages();
}

function openImagePicker(callback) {
  imagePickerCallback = callback;
  imagePickerGrid.innerHTML = '';

  uploadedImages.forEach(name => {
    const div = document.createElement('div');
    div.className = 'image-grid-item';
    div.innerHTML = `
      <img src="/api/images/${encodeURIComponent(name)}" alt="${escHtml(name)}" loading="lazy">
      <div class="img-name">${escHtml(name)}</div>
    `;
    div.addEventListener('click', () => {
      modalImagePicker.style.display = 'none';
      if (imagePickerCallback) imagePickerCallback(name);
      imagePickerCallback = null;
    });
    imagePickerGrid.appendChild(div);
  });

  if (uploadedImages.length === 0) {
    imagePickerGrid.innerHTML = '<p style="color:var(--text2);padding:20px;text-align:center">还没有上传图片。请使用侧边栏的"上传图片"按钮上传。</p>';
  }

  modalImagePicker.style.display = 'flex';
}

// ---- 表单：从 UI 构建配置 ----
function buildConfig() {
  const animType = document.querySelector('input[name="anim-type"]:checked').value;
  const stepMode = $('cfg-stepMode').checked;
  const config = {
    type: animType,
    name: $('cfg-name').value.trim() || '未命名',
    duration: parseInt($('cfg-duration').value) || 1500,
    easing: $('cfg-easing').value,
    backgroundColor: $('cfg-bgcolor').value || 'transparent',
    offsetX: parseFloat($('cfg-offsetX').value) || 0,
    offsetY: parseFloat($('cfg-offsetY').value) || 0,
    scale: parseFloat($('cfg-scale').value) || 1.0,
    rotation: parseFloat($('cfg-rotation').value) || 0,
    stepMode: stepMode,
    overlays: collectOverlays(),
  };

  // 类型相关配置
  switch (animType) {
    case 'fade':
      config.image = document.querySelector('#image-fields [data-field="image"]')?.value || '';
      config.holdDuration = parseInt($('cfg-holdDuration').value) || 1000;
      break;
    case 'split':
      config.imageA = document.querySelector('#image-fields [data-field="imageA"]')?.value || '';
      config.imageB = document.querySelector('#image-fields [data-field="imageB"]')?.value || '';
      config.direction = $('cfg-direction').value;
      config.mode = $('cfg-mode').value;
      break;
    case 'blinds':
      config.imageA = document.querySelector('#image-fields [data-field="imageA"]')?.value || '';
      config.imageB = document.querySelector('#image-fields [data-field="imageB"]')?.value || '';
      config.direction = $('cfg-direction-blinds').value;
      config.mode = $('cfg-mode-blinds').value;
      config.stripCount = parseInt($('cfg-stripCount').value) || 8;
      break;
    case 'tile-fill':
      config.image = document.querySelector('#image-fields [data-field="image"]')?.value || '';
      config.tileSize = parseInt($('cfg-tileSize').value) || 60;
      config.gap = parseInt($('cfg-gap').value) || 8;
      config.fillPattern = $('cfg-fillPattern').value;
      config.scaleIn = $('cfg-scaleIn').checked;
      config.fadeIn = $('cfg-fadeIn').checked;
      break;
    case 'slide':
      config.image = document.querySelector('#image-fields [data-field="image"]')?.value || '';
      config.direction = $('cfg-direction-slide').value;
      break;
  }

  return config;
}

// ---- 表单：将预设应用到 UI ----
function applyPreset(preset) {
  resetForm();

  $('cfg-name').value = preset.name || '';
  $('cfg-duration').value = preset.config?.duration || preset.duration || 1500;
  $('cfg-easing').value = preset.config?.easing || preset.easing || 'easeInOutCubic';
  $('cfg-bgcolor').value = preset.config?.backgroundColor || preset.backgroundColor || 'transparent';
  $('cfg-offsetX').value = preset.config?.offsetX || preset.offsetX || 0;
  $('cfg-offsetY').value = preset.config?.offsetY || preset.offsetY || 0;
  $('cfg-scale').value = preset.config?.scale || preset.scale || 1.0;
  $('cfg-rotation').value = preset.config?.rotation || preset.rotation || 0;
  $('cfg-stepMode').checked = preset.config?.stepMode || preset.stepMode || false;

  const cfg = preset.config || preset;
  const type = cfg.type || 'fade';

  const radio = document.querySelector(`input[name="anim-type"][value="${type}"]`);
  if (radio) radio.checked = true;
  updateTypeSections(type);
  updateStepButtons();

  // 类型相关值
  switch (type) {
    case 'fade':
      setImageFieldValue('image', cfg.image || '');
      $('cfg-holdDuration').value = cfg.holdDuration || 1000;
      break;
    case 'split':
      setImageFieldValue('imageA', cfg.imageA || '');
      setImageFieldValue('imageB', cfg.imageB || '');
      $('cfg-direction').value = cfg.direction || 'horizontal';
      $('cfg-mode').value = cfg.mode || 'open';
      break;
    case 'blinds':
      setImageFieldValue('imageA', cfg.imageA || '');
      setImageFieldValue('imageB', cfg.imageB || '');
      $('cfg-direction-blinds').value = cfg.direction || 'horizontal';
      $('cfg-mode-blinds').value = cfg.mode || 'reveal';
      $('cfg-stripCount').value = cfg.stripCount || 8;
      break;
    case 'tile-fill':
      setImageFieldValue('image', cfg.image || '');
      $('cfg-tileSize').value = cfg.tileSize || 60;
      $('cfg-gap').value = cfg.gap || 8;
      $('cfg-fillPattern').value = cfg.fillPattern || 'rows';
      $('cfg-scaleIn').checked = cfg.scaleIn !== false;
      $('cfg-fadeIn').checked = cfg.fadeIn !== false;
      break;
    case 'slide':
      setImageFieldValue('image', cfg.image || '');
      $('cfg-direction-slide').value = cfg.direction || 'left';
      break;
  }

  overlays = (cfg.overlays || []).map(o => ({...o}));
  renderOverlays();
}

function setImageFieldValue(fieldName, value) {
  const input = document.querySelector(`#image-fields [data-field="${fieldName}"]`);
  if (input) {
    input.value = value;
    const preview = input.parentElement?.parentElement?.querySelector('.image-preview');
    if (preview && value) {
      preview.src = '/api/images/' + encodeURIComponent(value);
      preview.style.display = '';
    } else if (preview) {
      preview.style.display = 'none';
    }
  }
}

function resetForm() {
  $('cfg-name').value = '';
  $('cfg-duration').value = 1500;
  $('cfg-easing').value = 'easeInOutCubic';
  $('cfg-bgcolor').value = 'transparent';
  $('cfg-offsetX').value = 0;
  $('cfg-offsetY').value = 0;
  $('cfg-scale').value = 1.0;
  $('cfg-rotation').value = 0;
  $('cfg-stepMode').checked = false;
  overlays = [];
  renderOverlays();
  updateStepButtons();
}

// ---- 动画类型区域切换 ----
function updateTypeSections(type) {
  ['fade', 'split', 'blinds', 'slide', 'tile'].forEach(t => {
    const sec = document.getElementById('section-' + t + '-extra');
    if (sec) sec.style.display = 'none';
  });

  const extraMap = {
    'fade': 'section-fade-extra',
    'split': 'section-split-extra',
    'blinds': 'section-blinds-extra',
    'slide': 'section-slide-extra',
    'tile-fill': 'section-tile-extra',
  };
  const secId = extraMap[type];
  if (secId) {
    const sec = document.getElementById(secId);
    if (sec) sec.style.display = '';
  }

  buildImageFields(type);
}

function buildImageFields(type) {
  imageFields.innerHTML = '';

  const fields = [];
  switch (type) {
    case 'fade':
    case 'slide':
    case 'tile-fill':
      fields.push({ id: 'image', label: '图片' });
      break;
    case 'split':
    case 'blinds':
      fields.push({ id: 'imageA', label: '图片 A（从）' });
      fields.push({ id: 'imageB', label: '图片 B（到）' });
      break;
  }

  fields.forEach(f => {
    const div = document.createElement('div');
    div.className = 'form-field image-pick-field';
    div.innerHTML = `
      <label>${f.label}</label>
      <div class="image-pick-row">
        <input type="text" data-field="${f.id}" placeholder="选择或输入文件名" style="flex:1">
        <img class="image-preview" src="" alt="" style="display:none">
        <button class="img-pick-btn" data-target="${f.id}">浏览...</button>
      </div>
    `;
    div.querySelector('.img-pick-btn').addEventListener('click', () => {
      openImagePicker((selected) => {
        setImageFieldValue(f.id, selected);
      });
    });
    imageFields.appendChild(div);
  });
}

// ---- 叠加层 ----
function collectOverlays() {
  const result = [];
  document.querySelectorAll('.overlay-item').forEach(item => {
    const ov = {
      type: item.dataset.ovType,
      bindToImage: item.querySelector('[data-ov="bindToImage"]')?.checked || false,
      x: parseFloat(item.querySelector('[data-ov="x"]')?.value) || 50,
      y: parseFloat(item.querySelector('[data-ov="y"]')?.value) || 50,
      scale: parseFloat(item.querySelector('[data-ov="scale"]')?.value) || 1.0,
      rotation: parseFloat(item.querySelector('[data-ov="rotation"]')?.value) || 0,
      opacity: parseFloat(item.querySelector('[data-ov="opacity"]')?.value) || 1.0,
    };
    if (ov.type === 'sticker') {
      ov.image = item.querySelector('[data-ov="image"]')?.value || '';
      ov.width = parseFloat(item.querySelector('[data-ov="width"]')?.value) || 0;
      ov.height = parseFloat(item.querySelector('[data-ov="height"]')?.value) || 0;
    } else if (ov.type === 'text') {
      ov.text = item.querySelector('[data-ov="text"]')?.value || '';
      ov.font = item.querySelector('[data-ov="font"]')?.value || 'Arial, sans-serif';
      ov.fontSize = parseInt(item.querySelector('[data-ov="fontSize"]')?.value) || 24;
      ov.color = item.querySelector('[data-ov="color"]')?.value || '#ffffff';
      ov.fontWeight = item.querySelector('[data-ov="fontWeight"]')?.value || 'normal';
      ov.textShadow = item.querySelector('[data-ov="textShadow"]')?.value || '';
      ov.shadowBlur = parseInt(item.querySelector('[data-ov="shadowBlur"]')?.value) || 4;
    }
    result.push(ov);
  });
  return result;
}

function addOverlay(type) {
  overlays.push({
    type: type,
    bindToImage: true,
    x: 50, y: 50,
    scale: 1.0, rotation: 0, opacity: 1.0,
    ...(type === 'sticker' ? { image: '', width: 0, height: 0 } : {}),
    ...(type === 'text' ? { text: '新文字', font: 'Arial, sans-serif', fontSize: 24, color: '#ffffff', fontWeight: 'normal', textShadow: '', shadowBlur: 4 } : {}),
  });
  renderOverlays();
}

function removeOverlay(index) {
  overlays.splice(index, 1);
  renderOverlays();
}

function renderOverlays() {
  overlayList.innerHTML = '';

  overlays.forEach((ov, i) => {
    const div = document.createElement('div');
    div.className = 'overlay-item';
    div.dataset.ovType = ov.type;

    let fieldsHTML = '';
    if (ov.type === 'sticker') {
      fieldsHTML = `
        <div class="form-field"><label>图片</label>
          <div class="image-pick-row" style="display:flex;gap:4px;align-items:center">
            <input type="text" data-ov="image" value="${escHtml(ov.image || '')}" placeholder="文件名" style="flex:1">
            <button class="img-pick-btn ov-img-pick">浏览</button>
          </div>
        </div>
        <div class="form-field"><label>宽度（0=自动）</label><input type="number" data-ov="width" value="${ov.width || 0}" step="1"></div>
        <div class="form-field"><label>高度（0=自动）</label><input type="number" data-ov="height" value="${ov.height || 0}" step="1"></div>
      `;
    } else {
      fieldsHTML = `
        <div class="form-field"><label>文字</label><input type="text" data-ov="text" value="${escHtml(ov.text || '')}"></div>
        <div class="form-field"><label>字体</label><input type="text" data-ov="font" value="${escHtml(ov.font || 'Arial, sans-serif')}"></div>
        <div class="form-field"><label>字号</label><input type="number" data-ov="fontSize" value="${ov.fontSize || 24}" min="8" max="200"></div>
        <div class="form-field"><label>颜色</label><input type="text" data-ov="color" value="${escHtml(ov.color || '#ffffff')}"></div>
        <div class="form-field"><label>粗细</label><select data-ov="fontWeight"><option value="normal" ${ov.fontWeight==='normal'?'selected':''}>正常</option><option value="bold" ${ov.fontWeight==='bold'?'selected':''}>粗体</option></select></div>
        <div class="form-field"><label>阴影颜色</label><input type="text" data-ov="textShadow" value="${escHtml(ov.textShadow || '')}" placeholder="如 rgba(0,0,0,0.5)"></div>
        <div class="form-field"><label>阴影模糊</label><input type="number" data-ov="shadowBlur" value="${ov.shadowBlur || 4}" min="0" max="50"></div>
      `;
    }

    div.innerHTML = `
      <div class="overlay-item-header">
        <strong>${ov.type === 'sticker' ? '🖼 贴纸' : '📝 文字'} #${i + 1}</strong>
        <button class="btn-icon ov-remove" title="移除">✕</button>
      </div>
      <div class="overlay-item-grid">
        ${fieldsHTML}
        <div class="form-field"><label>X 位置 (%)</label><input type="number" data-ov="x" value="${ov.x}" min="0" max="100" step="0.5"></div>
        <div class="form-field"><label>Y 位置 (%)</label><input type="number" data-ov="y" value="${ov.y}" min="0" max="100" step="0.5"></div>
        <div class="form-field"><label>缩放</label><input type="number" data-ov="scale" value="${ov.scale}" min="0.1" max="5" step="0.05"></div>
        <div class="form-field"><label>旋转 (°)</label><input type="number" data-ov="rotation" value="${ov.rotation}" min="-360" max="360" step="1"></div>
        <div class="form-field"><label>不透明度</label><input type="number" data-ov="opacity" value="${ov.opacity}" min="0" max="1" step="0.05"></div>
        <div class="form-field"><label>绑定到图片</label><input type="checkbox" data-ov="bindToImage" ${ov.bindToImage ? 'checked' : ''}></div>
      </div>
    `;

    div.querySelector('.ov-remove').addEventListener('click', () => removeOverlay(i));
    const ovImgPick = div.querySelector('.ov-img-pick');
    if (ovImgPick) {
      ovImgPick.addEventListener('click', () => {
        openImagePicker((selected) => {
          const imgInput = div.querySelector('[data-ov="image"]');
          if (imgInput) imgInput.value = selected;
        });
      });
    }

    overlayList.appendChild(div);
  });
}

// ---- 播放 / 停止 / 继续 ----
function playEntrance() {
  const config = buildConfig();
  stepPaused = false;
  send({ type: 'play', config });
}

function playExit() {
  stepPaused = false;
  updateStepButtons();
  send({ type: 'continue' });
}

function playAnimation() {
  const config = buildConfig();
  stepPaused = false;
  updateStepButtons();
  send({ type: 'play', config });
}

function stopAnimation() {
  stepPaused = false;
  updateStepButtons();
  send({ type: 'stop' });
}

function previewAnimation() {
  const config = buildConfig();
  send({ type: 'preview', config });
}

// ---- 事件绑定 ----
function bindEvents() {
  // 动画类型切换
  document.querySelectorAll('input[name="anim-type"]').forEach(radio => {
    radio.addEventListener('change', () => {
      updateTypeSections(radio.value);
    });
  });

  // 分步模式切换
  $('cfg-stepMode').addEventListener('change', () => {
    stepPaused = false;
    updateStepButtons();
  });

  // 工具栏按钮
  $('btn-play').addEventListener('click', playAnimation);
  $('btn-play-entrance').addEventListener('click', playEntrance);
  $('btn-play-exit').addEventListener('click', playExit);
  $('btn-stop').addEventListener('click', stopAnimation);
  $('btn-preview').addEventListener('click', previewAnimation);

  // 预设管理
  $('btn-new-preset').addEventListener('click', newPreset);
  $('btn-save-preset').addEventListener('click', savePreset);
  $('btn-delete-preset').addEventListener('click', () => {
    if (activePreset) deletePreset(activePreset);
  });

  // 叠加层
  $('btn-add-sticker').addEventListener('click', () => addOverlay('sticker'));
  $('btn-add-text').addEventListener('click', () => addOverlay('text'));

  // 图片上传
  $('file-upload').addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
      uploadImages(e.target.files);
      e.target.value = '';
    }
  });

  // 图片选择器弹窗关闭
  $('btn-image-picker-close').addEventListener('click', () => {
    modalImagePicker.style.display = 'none';
    imagePickerCallback = null;
  });
  document.querySelector('#modal-image-picker .modal-overlay').addEventListener('click', () => {
    modalImagePicker.style.display = 'none';
    imagePickerCallback = null;
  });

  // 键盘快捷键
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 's') {
        e.preventDefault();
        savePreset();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if ($('cfg-stepMode').checked) {
          if (stepPaused) playExit();
          else playEntrance();
        } else {
          playAnimation();
        }
      }
    } else if (e.key === 'Escape') {
      stopAnimation();
    }
  });
}

// ---- 辅助函数 ----
function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---- 初始化 ----
function init() {
  populateEasing();
  updateTypeSections('fade');
  updateStepButtons();
  bindEvents();
  connect();
}

init();

})();
