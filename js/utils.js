(function (global) {
  'use strict';

  const TIRE_TYPES = {
    slick: { label: '干胎 Slick', short: '干胎', cls: 'type-slick' },
    wet: { label: '雨胎 Wet', short: '雨胎', cls: 'type-wet' }
  };

  const TIERS = {
    race_new: { label: '赛场新胎', cls: 'tier-race-new', color: '#059669' },
    test_mid: { label: '试车中胎', cls: 'tier-test-mid', color: '#2563EB' },
    practice_old: { label: '练车旧胎', cls: 'tier-practice-old', color: '#D97706' }
  };

  const HEALTHS = {
    normal: { label: '正常', cls: 'health-normal', color: '#059669' },
    damaged: { label: '损伤待观察', cls: 'health-damaged', color: '#DC2626' },
    retired: { label: '已报废', cls: 'health-retired', color: '#64748B' }
  };

  const POSITIONS = {
    stock: '库房',
    FL: '左前 FL',
    FR: '右前 FR',
    RL: '左后 RL',
    RR: '右后 RR'
  };

  const EVENTS = {
    endurance: '耐久赛',
    autocross: '高速避障',
    skidpad: '八字绕环',
    accel: '直线加速',
    test: '日常试车'
  };

  const PHOTO_TAGS = {
    open: '开胎',
    wear: '磨损',
    damage: '损伤',
    other: '其他'
  };

  function uuid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      try {
        return global.crypto.randomUUID();
      } catch (_) {}
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function nowDateTimeLocal() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDateTime(val) {
    if (!val) return '—';
    return String(val).replace('T', ' ').slice(0, 16);
  }

  function parseNum(val) {
    if (val === '' || val === null || val === undefined) return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  function fmtNum(val, unit, digits) {
    if (val === null || val === undefined || val === '') return '—';
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const s = typeof digits === 'number' ? n.toFixed(digits) : String(n);
    return unit ? `${s} ${unit}` : s;
  }

  // Compute wear statistics from 3-point depths (mm)
  function getWearStats(tire) {
    const vals = [tire.wearInner, tire.wearCenter, tire.wearOuter]
      .map(parseNum)
      .filter((v) => v !== null);
    if (vals.length === 0) {
      return { min: null, max: null, avg: null, diff: null, uneven: false };
    }
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const diff = max - min;
    return {
      min,
      max,
      avg,
      diff,
      uneven: vals.length >= 2 && diff >= 0.6
    };
  }

  // Compress uploaded image via Canvas to JPEG data URL
  function compressImage(file, maxDim, quality) {
    maxDim = maxDim || 1280;
    quality = quality || 0.78;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = (e) => {
        const img = new Image();
        img.onerror = () => reject(new Error('图片格式无法解析'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({
            dataUrl,
            width: w,
            height: h,
            sizeKB: Math.round((dataUrl.length * 3) / 4 / 1024)
          });
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function csvCell(val) {
    const s = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function buildTiresCSV(tires) {
    const headers = [
      '轮胎编号', '类型', '分级标签', '健康状态', '当前轮位',
      '品牌规格与配方', '生产批次', '开胎时间',
      '累计耐久次数', '累计热循环', '最新冷胎压(kPa)', '最新热胎压(kPa)',
      '内侧磨损(mm)', '中间磨损(mm)', '外侧磨损(mm)', '最小余量(mm)',
      '邵氏硬度(Shore A)', '损伤与备注', '更新时间'
    ];
    const rows = [headers.map(csvCell).join(',')];
    tires.forEach((t) => {
      const ws = getWearStats(t);
      rows.push([
        t.code,
        (TIRE_TYPES[t.type] && TIRE_TYPES[t.type].label) || t.type,
        (TIERS[t.tier] && TIERS[t.tier].label) || t.tier,
        (HEALTHS[t.health] && HEALTHS[t.health].label) || t.health,
        POSITIONS[t.position] || t.position,
        t.brandModel || '',
        t.batch || '',
        t.openDate || '',
        t.enduranceCount || 0,
        t.heatCycles || 0,
        t.coldPressure ?? '',
        t.hotPressure ?? '',
        t.wearInner ?? '',
        t.wearCenter ?? '',
        t.wearOuter ?? '',
        ws.min !== null ? ws.min.toFixed(2) : '',
        t.hardness ?? '',
        t.notes || '',
        formatDateTime(t.updatedAt)
      ].map(csvCell).join(','));
    });
    return '\uFEFF' + rows.join('\r\n');
  }

  function buildLogsCSV(logs, tireMap) {
    const headers = [
      '轮胎编号', '记录时间', '项目', '轮位', '圈数/里程',
      '计入耐久', '热循环增量', '冷胎压(kPa)', '热胎压(kPa)',
      '内侧磨损(mm)', '中间磨损(mm)', '外侧磨损(mm)', '邵氏硬度(Shore A)',
      '调整后分级', '是否新增损伤', '损伤与试车备注'
    ];
    const rows = [headers.map(csvCell).join(',')];
    logs.forEach((l) => {
      const tire = tireMap[l.tireId];
      rows.push([
        tire ? tire.code : l.tireId,
        formatDateTime(l.date),
        EVENTS[l.eventType] || l.eventType,
        POSITIONS[l.position] || l.position || '',
        l.distance || '',
        l.isEndurance ? '是' : '否',
        l.heatCycleDelta ?? 1,
        l.coldPressure ?? '',
        l.hotPressure ?? '',
        l.wearInner ?? '',
        l.wearCenter ?? '',
        l.wearOuter ?? '',
        l.hardness ?? '',
        l.tierAfter ? ((TIERS[l.tierAfter] && TIERS[l.tierAfter].label) || l.tierAfter) : '',
        l.hasDamage ? '是' : '否',
        l.note || ''
      ].map(csvCell).join(','));
    });
    return '\uFEFF' + rows.join('\r\n');
  }

  function triggerDownload(filename, content, mimeType) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 200);
  }

  global.TireUtils = {
    TIRE_TYPES,
    TIERS,
    HEALTHS,
    POSITIONS,
    EVENTS,
    PHOTO_TAGS,
    uuid,
    escapeHtml,
    todayStr,
    nowDateTimeLocal,
    formatDateTime,
    parseNum,
    fmtNum,
    getWearStats,
    compressImage,
    buildTiresCSV,
    buildLogsCSV,
    triggerDownload
  };
})(window);
