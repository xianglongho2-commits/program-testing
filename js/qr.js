(function (global) {
  'use strict';

  const PREFIX = 'FSAE-TIRE:';
  let activeStream = null;
  let rafId = null;

  function encodePayload(code) {
    return PREFIX + String(code || '').trim();
  }

  function parsePayload(raw) {
    if (!raw) return '';
    const text = String(raw).trim();
    if (text.toUpperCase().startsWith(PREFIX)) {
      return text.slice(PREFIX.length).trim();
    }
    return text;
  }

  function renderSticker(canvas, tire) {
    const U = global.TireUtils;
    const width = 660;
    const height = 380;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    // Card background & crisp border
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, width - 16, height - 16);

    const tierInfo = U.TIERS[tire.tier] || U.TIERS.race_new;
    const typeInfo = U.TIRE_TYPES[tire.type] || U.TIRE_TYPES.slick;

    // Header bar
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(8, 8, width - 16, 62);
    ctx.fillStyle = tierInfo.color;
    ctx.fillRect(8, 8, 16, 62);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('FSAE TIRE TAG · 方程式轮胎档案', 38, 46);

    // Tier badge on top right
    ctx.fillStyle = tierInfo.color;
    ctx.fillRect(width - 150, 20, 126, 38);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 19px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tierInfo.label, width - 87, 46);
    ctx.textAlign = 'left';

    // QR Code
    const payload = encodePayload(tire.code);
    const qr = global.qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    const count = qr.getModuleCount();
    const qrSize = 236;
    const qrX = 34;
    const qrY = 98;
    const cell = qrSize / count;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(qrX - 8, qrY - 8, qrSize + 16, qrSize + 16);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.strokeRect(qrX - 8, qrY - 8, qrSize + 16, qrSize + 16);

    ctx.fillStyle = '#0F172A';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(
            Math.floor(qrX + c * cell),
            Math.floor(qrY + r * cell),
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }

    // Right-side specs
    const rx = 304;
    ctx.fillStyle = '#64748B';
    ctx.font = '600 15px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('轮胎编号 TIRE ID', rx, 114);

    ctx.fillStyle = '#0F172A';
    const codeText = String(tire.code || '');
    const codeFontSize = codeText.length > 12 ? 28 : 36;
    ctx.font = `800 ${codeFontSize}px "JetBrains Mono", "Consolas", monospace`;
    ctx.fillText(codeText, rx, 158, width - rx - 28);

    // Divider
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(rx, 174, width - rx - 28, 2);

    const rows = [
      ['类型', typeInfo.label],
      ['规格配方', tire.brandModel || '未填写'],
      ['生产批次', tire.batch || '未填写'],
      ['开胎日期', tire.openDate || '未填写'],
      ['当前轮位', U.POSITIONS[tire.position] || '库房']
    ];

    let y = 208;
    rows.forEach(([k, v]) => {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 16px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(k, rx, y);
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 17px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(String(v), rx + 84, y, width - rx - 110);
      y += 32;
    });

    // Footer hint
    ctx.fillStyle = '#94A3B8';
    ctx.font = '500 13px "Segoe UI", "PingFang SC", sans-serif';
    ctx.fillText('扫码秒开单胎档案与试车日志', qrX, height - 20);
  }

  function downloadSticker(canvas, tireCode) {
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `FSAE-Tire-${tireCode || 'QR'}.png`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => document.body.removeChild(a), 150);
  }

  function printSticker(canvas, tireCode) {
    const dataUrl = canvas.toDataURL('image/png');
    const win = window.open('', '_blank', 'width=760,height=520');
    if (!win) {
      alert('浏览器拦截了打印弹窗，请先下载图片后再打印。');
      return;
    }
    win.document.write(
      '<!DOCTYPE html><html><head><title>打印轮胎贴纸 ' +
      global.TireUtils.escapeHtml(tireCode) +
      '</title><style>body{margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#fff;}img{max-width:92mm;border:1px dashed #cbd5e1;}</style></head><body><img src="' +
      dataUrl +
      '" onload="window.print()" /></body></html>'
    );
    win.document.close();
  }

  function stopCamera() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
  }

  async function startCamera(videoEl, canvasEl, onDetected, onError) {
    stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onError('当前环境不支持调用摄像头（请使用 HTTPS / localhost，或使用下方“从相册识别二维码”）。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false
      });
      activeStream = stream;
      videoEl.srcObject = stream;
      videoEl.setAttribute('playsinline', 'true');
      await videoEl.play();

      const ctx = canvasEl.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (!activeStream) return;
        if (videoEl.readyState === videoEl.HAVE_ENOUGH_DATA) {
          canvasEl.width = videoEl.videoWidth;
          canvasEl.height = videoEl.videoHeight;
          ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
          const imageData = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
          const code = global.jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert'
          });
          if (code && code.data) {
            stopCamera();
            onDetected(parsePayload(code.data), code.data);
            return;
          }
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch (err) {
      onError('无法打开摄像头：' + (err && err.message ? err.message : '权限被拒绝或设备不可用'));
    }
  }

  function decodeImageFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('无法解析图片'));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDim = 1200;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const scale = maxDim / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const code = global.jsQR(imageData.data, imageData.width, imageData.height);
          if (code && code.data) {
            resolve(parsePayload(code.data));
          } else {
            reject(new Error('未在图片中识别到有效二维码'));
          }
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  global.TireQR = {
    encodePayload,
    parsePayload,
    renderSticker,
    downloadSticker,
    printSticker,
    startCamera,
    stopCamera,
    decodeImageFile
  };
})(window);
