(function (global) {
  'use strict';

  const U = global.TireUtils;
  const DB = global.TireDB;
  const QR = global.TireQR;

  const state = {
    tires: [],
    filters: {
      search: '',
      tier: 'all',
      type: 'all',
      health: 'all',
      position: 'all',
      sort: 'updated_desc'
    },
    currentDetailTireId: null,
    currentQRTire: null,
    pendingTirePhotos: [],
    existingTirePhotos: [],
    pendingLogPhotos: []
  };

  let toastTimer = null;

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg, isError) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('toast-error', !!isError);
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2800);
  }

  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('hidden');
    if (id === 'modalScan') {
      QR.stopCamera();
    }
    const anyOpen = document.querySelector('.modal:not(.hidden), .lightbox:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  function openLightbox(src, caption) {
    $('lightboxImg').src = src;
    $('lightboxCaption').textContent = caption || '';
    $('lightbox').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeLightbox() {
    $('lightbox').classList.add('hidden');
    $('lightboxImg').src = '';
    const anyOpen = document.querySelector('.modal:not(.hidden)');
    if (!anyOpen) {
      document.body.style.overflow = '';
    }
  }

  // ==================== Data Loading & Filtering ====================
  async function loadTires() {
    state.tires = await DB.getAllTires();
    renderAll();
  }

  function getFilteredTires() {
    const f = state.filters;
    const kw = f.search.trim().toLowerCase();

    const list = state.tires.filter((t) => {
      if (f.tier !== 'all' && t.tier !== f.tier) return false;
      if (f.type !== 'all' && t.type !== f.type) return false;
      if (f.health !== 'all' && t.health !== f.health) return false;
      if (f.position !== 'all' && t.position !== f.position) return false;
      if (kw) {
        const hay = [t.code, t.batch, t.brandModel, t.notes]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      switch (f.sort) {
        case 'wear_desc': {
          const wa = U.getWearStats(a).min;
          const wb = U.getWearStats(b).min;
          if (wa === null && wb === null) return 0;
          if (wa === null) return 1;
          if (wb === null) return -1;
          return wb - wa;
        }
        case 'wear_asc': {
          const wa = U.getWearStats(a).min;
          const wb = U.getWearStats(b).min;
          if (wa === null && wb === null) return 0;
          if (wa === null) return 1;
          if (wb === null) return -1;
          return wa - wb;
        }
        case 'endurance_asc':
          return (a.enduranceCount || 0) - (b.enduranceCount || 0);
        case 'endurance_desc':
          return (b.enduranceCount || 0) - (a.enduranceCount || 0);
        case 'heat_asc':
          return (a.heatCycles || 0) - (b.heatCycles || 0);
        case 'updated_desc':
        default:
          return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      }
    });

    return list;
  }

  function hasActiveFilters() {
    const f = state.filters;
    return (
      f.search.trim() !== '' ||
      f.tier !== 'all' ||
      f.type !== 'all' ||
      f.health !== 'all' ||
      f.position !== 'all'
    );
  }

  function renderKPIs() {
    const tires = state.tires;
    $('kpiTotal').textContent = tires.length;
    $('kpiRaceNew').textContent = tires.filter((t) => t.tier === 'race_new').length;
    $('kpiTestMid').textContent = tires.filter((t) => t.tier === 'test_mid').length;
    $('kpiPracticeOld').textContent = tires.filter((t) => t.tier === 'practice_old').length;
    $('kpiDamaged').textContent = tires.filter((t) => t.health === 'damaged').length;

    const f = state.filters;
    document.querySelectorAll('#kpiStrip .kpi-card').forEach((card) => {
      const k = card.dataset.kpi;
      let isActive = false;
      if (k === 'all') {
        isActive = f.tier === 'all' && f.health === 'all';
      } else if (k === 'damaged') {
        isActive = f.health === 'damaged';
      } else {
        isActive = f.tier === k && f.health === 'all';
      }
      card.classList.toggle('active', isActive);
    });

    document.querySelectorAll('#tierPills .pill').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.tier === f.tier);
    });
  }

  function renderTireList() {
    const list = getFilteredTires();
    const container = $('tireList');
    const emptyState = $('emptyState');

    $('listCountText').textContent = `显示 ${list.length} / 共 ${state.tires.length} 条轮胎`;
    $('btnResetFilters').classList.toggle('hidden', !hasActiveFilters());

    if (list.length === 0) {
      container.innerHTML = '';
      emptyState.classList.remove('hidden');
      if (state.tires.length === 0) {
        $('emptyTitle').textContent = '还没有登记任何轮胎';
        $('emptyDesc').textContent = '点击下方按钮新建第一条轮胎档案，记录批次、开胎时间、三点磨损与邵氏硬度。';
        $('btnEmptyAdd').classList.remove('hidden');
      } else {
        $('emptyTitle').textContent = '没有符合筛选条件的轮胎';
        $('emptyDesc').textContent = '尝试清空搜索关键词或点击“重置筛选”查看全部轮胎档案。';
        $('btnEmptyAdd').classList.add('hidden');
      }
      return;
    }

    emptyState.classList.add('hidden');
    container.innerHTML = list.map((t) => renderTireCard(t)).join('');
  }

  function renderTireCard(t) {
    const tierInfo = U.TIERS[t.tier] || U.TIERS.race_new;
    const typeInfo = U.TIRE_TYPES[t.type] || U.TIRE_TYPES.slick;
    const healthInfo = U.HEALTHS[t.health] || U.HEALTHS.normal;
    const posLabel = U.POSITIONS[t.position] || t.position || '库房';
    const ws = U.getWearStats(t);

    const pressureStr =
      t.coldPressure != null || t.hotPressure != null
        ? `${t.coldPressure ?? '—'}/${t.hotPressure ?? '—'}`
        : '—';

    const cardClasses = [
      'tire-card',
      `tier-border-${t.tier || 'race_new'}`,
      t.health === 'damaged' ? 'is-damaged' : '',
      t.health === 'retired' ? 'is-retired' : ''
    ]
      .filter(Boolean)
      .join(' ');

    return `
      <article class="${cardClasses}" data-id="${U.escapeHtml(t.id)}">
        <div class="tc-head">
          <div class="tc-code-wrap">
            <h3 class="tc-code mono" data-action="detail" data-id="${U.escapeHtml(t.id)}">${U.escapeHtml(t.code)}</h3>
            <div class="tc-sub">
              <span>${U.escapeHtml(t.brandModel || '未填配方规格')}</span>
              ${t.batch ? `<span class="mono">批次:${U.escapeHtml(t.batch)}</span>` : ''}
              ${t.openDate ? `<span>开胎:${U.escapeHtml(t.openDate)}</span>` : ''}
            </div>
          </div>
          <div class="tc-badges">
            <span class="badge ${tierInfo.cls}">${tierInfo.label}</span>
            <span class="badge ${healthInfo.cls}">${healthInfo.label}</span>
            <span class="badge ${typeInfo.cls}">${typeInfo.short}</span>
            <span class="badge pos-badge">${U.escapeHtml(posLabel)}</span>
            ${ws.uneven ? `<span class="badge warn-badge" title="内外侧磨损差值达 ${ws.diff.toFixed(2)} mm">偏磨 Δ${ws.diff.toFixed(1)}</span>` : ''}
          </div>
        </div>

        <div class="tc-metrics">
          <div class="metric-cell">
            <span class="metric-k">耐久次数</span>
            <span class="metric-v mono">${t.enduranceCount || 0} 次</span>
          </div>
          <div class="metric-cell">
            <span class="metric-k">热循环</span>
            <span class="metric-v mono">${t.heatCycles || 0} 次</span>
          </div>
          <div class="metric-cell">
            <span class="metric-k">冷/热胎压</span>
            <span class="metric-v mono">${U.escapeHtml(pressureStr)}</span>
          </div>
          <div class="metric-cell">
            <span class="metric-k">邵氏硬度</span>
            <span class="metric-v mono">${U.fmtNum(t.hardness, 'A', 1)}</span>
          </div>
        </div>

        <div class="tc-wear-bar">
          <div class="wear-points mono">
            <span>内:${U.fmtNum(t.wearInner, '', 2)}</span>
            <span>中:${U.fmtNum(t.wearCenter, '', 2)}</span>
            <span>外:${U.fmtNum(t.wearOuter, '', 2)}</span>
          </div>
          <span class="mono">最小余量: <strong>${ws.min !== null ? ws.min.toFixed(2) + ' mm' : '—'}</strong></span>
        </div>

        ${t.notes ? `<p class="tc-note">${U.escapeHtml(t.notes)}</p>` : ''}

        <div class="tc-actions">
          <button class="btn btn-outline" type="button" data-action="detail" data-id="${U.escapeHtml(t.id)}">档案详情</button>
          <button class="btn btn-primary" type="button" data-action="log" data-id="${U.escapeHtml(t.id)}">+ 试车日志</button>
          <button class="btn btn-outline btn-qr-icon" type="button" data-action="qr" data-id="${U.escapeHtml(t.id)}" title="查看二维码贴纸">QR</button>
        </div>
      </article>
    `;
  }

  function renderAll() {
    renderKPIs();
    renderTireList();
  }

  // ==================== Tire Detail Modal ====================
  async function openDetail(tireId) {
    const tire = state.tires.find((t) => t.id === tireId) || (await DB.getTireById(tireId));
    if (!tire) {
      showToast('未找到该轮胎档案', true);
      return;
    }
    state.currentDetailTireId = tire.id;
    $('detailCodeTitle').textContent = tire.code;

    const [logs, photos] = await Promise.all([
      DB.getLogsByTire(tire.id),
      DB.getPhotosByTire(tire.id)
    ]);

    const tierInfo = U.TIERS[tire.tier] || U.TIERS.race_new;
    const typeInfo = U.TIRE_TYPES[tire.type] || U.TIRE_TYPES.slick;
    const healthInfo = U.HEALTHS[tire.health] || U.HEALTHS.normal;
    const posLabel = U.POSITIONS[tire.position] || tire.position || '库房';
    const ws = U.getWearStats(tire);

    const photosByLog = {};
    const archivePhotos = [];
    photos.forEach((p) => {
      if (p.logId) {
        if (!photosByLog[p.logId]) photosByLog[p.logId] = [];
        photosByLog[p.logId].push(p);
      } else {
        archivePhotos.push(p);
      }
    });

    const pressureStr =
      tire.coldPressure != null || tire.hotPressure != null
        ? `${tire.coldPressure ?? '—'} / ${tire.hotPressure ?? '—'} kPa`
        : '—';

    const photoHtml = (list) =>
      list
        .map(
          (p) => `
          <div class="thumb-item">
            <img src="${p.dataUrl}" alt="${U.escapeHtml(U.PHOTO_TAGS[p.tag] || '照片')}" data-lightbox-src="${p.dataUrl}" data-lightbox-cap="${U.escapeHtml((U.PHOTO_TAGS[p.tag] || '照片') + ' · ' + U.formatDateTime(p.createdAt))}" />
            <span class="thumb-tag">${U.escapeHtml(U.PHOTO_TAGS[p.tag] || '其他')}</span>
            <button type="button" class="thumb-del" data-del-photo="${U.escapeHtml(p.id)}" title="删除照片">&times;</button>
          </div>`
        )
        .join('');

    const logsHtml =
      logs.length === 0
        ? '<p class="hint-text">暂无上赛道试车日志，点击上方“+ 记录试车日志”即可开始追踪。</p>'
        : logs
            .map((l) => {
              const evLabel = U.EVENTS[l.eventType] || l.eventType || '试车';
              const lPos = U.POSITIONS[l.position] || l.position || '';
              const lPhotos = photosByLog[l.id] || [];
              const lTier = l.tierAfter ? U.TIERS[l.tierAfter] : null;
              return `
              <div class="log-card ${l.hasDamage ? 'log-damaged' : ''}">
                <div class="log-head">
                  <div class="log-title">
                    <span>${U.escapeHtml(evLabel)}</span>
                    ${lPos ? `<span class="badge pos-badge">${U.escapeHtml(lPos)}</span>` : ''}
                    ${l.isEndurance ? '<span class="badge tier-race-new">耐久 +1</span>' : ''}
                    ${l.hasDamage ? '<span class="badge health-damaged">新增损伤</span>' : ''}
                    ${lTier ? `<span class="badge ${lTier.cls}">→ ${lTier.label}</span>` : ''}
                  </div>
                  <span class="log-date mono">${U.escapeHtml(U.formatDateTime(l.date))}</span>
                </div>
                <div class="log-specs mono">
                  ${l.distance ? `<span>里程:${U.escapeHtml(l.distance)}</span>` : ''}
                  <span>热循环:+${l.heatCycleDelta ?? 1}</span>
                  ${l.coldPressure != null || l.hotPressure != null ? `<span>胎压:${l.coldPressure ?? '—'}/${l.hotPressure ?? '—'} kPa</span>` : ''}
                  ${l.wearInner != null || l.wearCenter != null || l.wearOuter != null ? `<span>磨损:${U.fmtNum(l.wearInner, '', 2)}/${U.fmtNum(l.wearCenter, '', 2)}/${U.fmtNum(l.wearOuter, '', 2)} mm</span>` : ''}
                  ${l.hardness != null ? `<span>硬度:${U.fmtNum(l.hardness, 'A', 1)}</span>` : ''}
                </div>
                ${l.note ? `<p class="log-note">${U.escapeHtml(l.note)}</p>` : ''}
                ${lPhotos.length ? `<div class="thumb-grid">${photoHtml(lPhotos)}</div>` : ''}
                <div class="log-foot">
                  <button type="button" class="link-btn" data-del-log="${U.escapeHtml(l.id)}">删除此条日志</button>
                </div>
              </div>
            `;
            })
            .join('');

    $('detailBody').innerHTML = `
      <div class="detail-stack">
        <div class="detail-banner">
          <div class="detail-badges">
            <span class="badge ${tierInfo.cls}">${tierInfo.label}</span>
            <span class="badge ${healthInfo.cls}">${healthInfo.label}</span>
            <span class="badge ${typeInfo.cls}">${typeInfo.label}</span>
            <span class="badge pos-badge">轮位：${U.escapeHtml(posLabel)}</span>
            ${ws.uneven ? `<span class="badge warn-badge">偏磨预警 Δ${ws.diff.toFixed(2)} mm</span>` : ''}
          </div>
          <div class="detail-meta-grid">
            <div class="meta-item">
              <span class="meta-k">品牌规格与配方</span>
              <span class="meta-v">${U.escapeHtml(tire.brandModel || '—')}</span>
            </div>
            <div class="meta-item">
              <span class="meta-k">生产批次</span>
              <span class="meta-v mono">${U.escapeHtml(tire.batch || '—')}</span>
            </div>
            <div class="meta-item">
              <span class="meta-k">开胎时间</span>
              <span class="meta-v mono">${U.escapeHtml(tire.openDate || '—')}</span>
            </div>
          </div>
        </div>

        <div class="eng-panel">
          <div class="eng-panel-head">
            <h3 class="eng-panel-title">当前底盘工程参数</h3>
            <span class="hint-text mono">最小余量：${ws.min !== null ? ws.min.toFixed(2) + ' mm' : '—'}</span>
          </div>
          <div class="eng-grid-4">
            <div class="eng-stat-box">
              <div class="eng-stat-k">累计耐久</div>
              <div class="eng-stat-v mono">${tire.enduranceCount || 0} 次</div>
            </div>
            <div class="eng-stat-box">
              <div class="eng-stat-k">累计热循环</div>
              <div class="eng-stat-v mono">${tire.heatCycles || 0} 次</div>
            </div>
            <div class="eng-stat-box">
              <div class="eng-stat-k">最新冷 / 热胎压</div>
              <div class="eng-stat-v mono">${U.escapeHtml(pressureStr)}</div>
            </div>
            <div class="eng-stat-box">
              <div class="eng-stat-k">邵氏硬度</div>
              <div class="eng-stat-v mono">${U.fmtNum(tire.hardness, 'Shore A', 1)}</div>
            </div>
          </div>
          <div class="wear-3col">
            <div class="eng-stat-box">
              <div class="eng-stat-k">内侧磨损深度</div>
              <div class="eng-stat-v mono">${U.fmtNum(tire.wearInner, 'mm', 2)}</div>
            </div>
            <div class="eng-stat-box">
              <div class="eng-stat-k">中间磨损深度</div>
              <div class="eng-stat-v mono">${U.fmtNum(tire.wearCenter, 'mm', 2)}</div>
            </div>
            <div class="eng-stat-box">
              <div class="eng-stat-k">外侧磨损深度</div>
              <div class="eng-stat-v mono">${U.fmtNum(tire.wearOuter, 'mm', 2)}</div>
            </div>
          </div>
          ${tire.notes ? `<p class="log-note" style="margin-top:10px;"><strong>备注/损伤记录：</strong>${U.escapeHtml(tire.notes)}</p>` : ''}
        </div>

        <div class="detail-actions-bar">
          <button id="btnDetailAddLog" class="btn btn-primary" type="button">+ 记录试车日志</button>
          <button id="btnDetailDeleteTire" class="btn btn-danger" type="button">删除轮胎档案</button>
        </div>

        <div class="eng-panel">
          <div class="eng-panel-head">
            <h3 class="eng-panel-title">轮胎照片库 (${photos.length})</h3>
          </div>
          ${
            photos.length === 0
              ? '<p class="hint-text">暂无照片，可在“编辑”或“记录试车日志”中拍照上传。</p>'
              : `<div class="thumb-grid">${photoHtml(archivePhotos.concat(logs.flatMap((l) => photosByLog[l.id] || [])))}</div>`
          }
        </div>

        <div class="eng-panel">
          <div class="eng-panel-head">
            <h3 class="eng-panel-title">上赛道使用日志时间线 (${logs.length})</h3>
          </div>
          <div class="timeline-list">${logsHtml}</div>
        </div>
      </div>
    `;

    $('btnDetailAddLog').onclick = () => openLogModal(tire.id);
    $('btnDetailDeleteTire').onclick = async () => {
      if (!confirm(`确定永久删除轮胎「${tire.code}」及其全部试车日志和照片吗？`)) return;
      await DB.deleteTireCascade(tire.id);
      closeModal('modalDetail');
      state.currentDetailTireId = null;
      await loadTires();
      showToast(`已删除轮胎 ${tire.code}`);
    };

    openModal('modalDetail');
  }

  // ==================== Create / Edit Tire Form ====================
  async function openTireForm(tireId, prefillCode) {
    state.pendingTirePhotos = [];
    state.existingTirePhotos = [];
    const form = $('tireForm');
    form.reset();

    if (tireId) {
      const tire = state.tires.find((t) => t.id === tireId) || (await DB.getTireById(tireId));
      if (!tire) return;
      $('tireFormTitle').textContent = `编辑档案 · ${tire.code}`;
      $('tfId').value = tire.id;
      $('tfCode').value = tire.code || '';
      $('tfType').value = tire.type || 'slick';
      const tierRadio = form.querySelector(`input[name="tfTier"][value="${tire.tier || 'race_new'}"]`);
      if (tierRadio) tierRadio.checked = true;
      $('tfBrand').value = tire.brandModel || '';
      $('tfBatch').value = tire.batch || '';
      $('tfOpenDate').value = tire.openDate || '';
      $('tfPosition').value = tire.position || 'stock';
      $('tfHealth').value = tire.health || 'normal';
      $('tfEndurance').value = tire.enduranceCount ?? 0;
      $('tfHeat').value = tire.heatCycles ?? 0;
      $('tfColdP').value = tire.coldPressure ?? '';
      $('tfHotP').value = tire.hotPressure ?? '';
      $('tfHardness').value = tire.hardness ?? '';
      $('tfWearIn').value = tire.wearInner ?? '';
      $('tfWearMid').value = tire.wearCenter ?? '';
      $('tfWearOut').value = tire.wearOuter ?? '';
      $('tfNotes').value = tire.notes || '';

      const allPhotos = await DB.getPhotosByTire(tire.id);
      state.existingTirePhotos = allPhotos.filter((p) => !p.logId);
    } else {
      $('tireFormTitle').textContent = '新建轮胎档案';
      $('tfId').value = '';
      $('tfCode').value = prefillCode || '';
      $('tfOpenDate').value = U.todayStr();
      $('tfEndurance').value = 0;
      $('tfHeat').value = 0;
      const defaultTier = form.querySelector('input[name="tfTier"][value="race_new"]');
      if (defaultTier) defaultTier.checked = true;
    }

    renderTireFormPhotos();
    openModal('modalTireForm');
  }

  function renderTireFormPhotos() {
    const container = $('tfPhotoPreview');
    const items = [];
    state.existingTirePhotos.forEach((p) => {
      items.push(`
        <div class="thumb-item">
          <img src="${p.dataUrl}" alt="档案图" data-lightbox-src="${p.dataUrl}" />
          <span class="thumb-tag">${U.escapeHtml(U.PHOTO_TAGS[p.tag] || '其他')}</span>
          <button type="button" class="thumb-del" data-remove-existing-photo="${U.escapeHtml(p.id)}">&times;</button>
        </div>
      `);
    });
    state.pendingTirePhotos.forEach((p, idx) => {
      items.push(`
        <div class="thumb-item">
          <img src="${p.dataUrl}" alt="待保存图" data-lightbox-src="${p.dataUrl}" />
          <span class="thumb-tag">${U.escapeHtml(U.PHOTO_TAGS[p.tag] || '其他')}</span>
          <button type="button" class="thumb-del" data-remove-pending-tire-photo="${idx}">&times;</button>
        </div>
      `);
    });
    container.innerHTML = items.join('');
  }

  async function handleTireFormSubmit(e) {
    e.preventDefault();
    const id = $('tfId').value.trim();
    const code = $('tfCode').value.trim();
    if (!code) {
      showToast('请填写轮胎编号', true);
      return;
    }

    const dup = state.tires.find((t) => t.code.toLowerCase() === code.toLowerCase() && t.id !== id);
    if (dup) {
      showToast(`轮胎编号「${code}」已存在，请使用唯一编号`, true);
      return;
    }

    const existing = id ? state.tires.find((t) => t.id === id) : null;
    const now = new Date().toISOString();
    const tierEl = $('tireForm').querySelector('input[name="tfTier"]:checked');

    const tireObj = {
      id: id || U.uuid(),
      code,
      type: $('tfType').value,
      tier: tierEl ? tierEl.value : 'race_new',
      brandModel: $('tfBrand').value.trim(),
      batch: $('tfBatch').value.trim(),
      openDate: $('tfOpenDate').value,
      position: $('tfPosition').value,
      health: $('tfHealth').value,
      enduranceCount: Math.max(0, parseInt($('tfEndurance').value, 10) || 0),
      heatCycles: Math.max(0, parseInt($('tfHeat').value, 10) || 0),
      coldPressure: U.parseNum($('tfColdP').value),
      hotPressure: U.parseNum($('tfHotP').value),
      hardness: U.parseNum($('tfHardness').value),
      wearInner: U.parseNum($('tfWearIn').value),
      wearCenter: U.parseNum($('tfWearMid').value),
      wearOuter: U.parseNum($('tfWearOut').value),
      notes: $('tfNotes').value.trim(),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now
    };

    await DB.saveTire(tireObj);

    if (state.pendingTirePhotos.length > 0) {
      const photosToSave = state.pendingTirePhotos.map((p) => ({
        id: U.uuid(),
        tireId: tireObj.id,
        logId: null,
        tag: p.tag,
        dataUrl: p.dataUrl,
        createdAt: now
      }));
      await DB.savePhotos(photosToSave);
    }

    closeModal('modalTireForm');
    await loadTires();
    if (state.currentDetailTireId === tireObj.id && !$('modalDetail').classList.contains('hidden')) {
      await openDetail(tireObj.id);
    }
    showToast(id ? `已更新轮胎 ${tireObj.code}` : `已创建轮胎 ${tireObj.code}`);
  }

  // ==================== Add Track Session Log Form ====================
  function openLogModal(tireId) {
    const tire = state.tires.find((t) => t.id === tireId);
    if (!tire) return;

    state.pendingLogPhotos = [];
    const form = $('logForm');
    form.reset();

    $('lfTireId').value = tire.id;
    $('logFormTireCode').textContent = tire.code;
    $('lfDate').value = U.nowDateTimeLocal();
    $('lfEvent').value = 'test';
    $('lfPosition').value = tire.position || 'FL';
    $('lfIsEndurance').checked = false;
    $('lfHeatDelta').value = 1;

    $('lfColdP').value = tire.coldPressure ?? '';
    $('lfHotP').value = tire.hotPressure ?? '';
    $('lfHardness').value = tire.hardness ?? '';
    $('lfWearIn').value = tire.wearInner ?? '';
    $('lfWearMid').value = tire.wearCenter ?? '';
    $('lfWearOut').value = tire.wearOuter ?? '';

    const tierRadio = form.querySelector(`input[name="lfTier"][value="${tire.tier || 'race_new'}"]`);
    if (tierRadio) tierRadio.checked = true;

    renderLogFormPhotos();
    openModal('modalLogForm');
  }

  function renderLogFormPhotos() {
    const container = $('lfPhotoPreview');
    container.innerHTML = state.pendingLogPhotos
      .map(
        (p, idx) => `
        <div class="thumb-item">
          <img src="${p.dataUrl}" alt="现场图" data-lightbox-src="${p.dataUrl}" />
          <span class="thumb-tag">${U.escapeHtml(U.PHOTO_TAGS[p.tag] || '其他')}</span>
          <button type="button" class="thumb-del" data-remove-pending-log-photo="${idx}">&times;</button>
        </div>
      `
      )
      .join('');
  }

  async function handleLogFormSubmit(e) {
    e.preventDefault();
    const tireId = $('lfTireId').value;
    const tire = state.tires.find((t) => t.id === tireId) || (await DB.getTireById(tireId));
    if (!tire) return;

    const now = new Date().toISOString();
    const isEndurance = $('lfIsEndurance').checked;
    const heatDelta = Math.max(0, parseInt($('lfHeatDelta').value, 10) || 0);
    const tierEl = $('logForm').querySelector('input[name="lfTier"]:checked');
    const newTier = tierEl ? tierEl.value : tire.tier;
    const hasDamage = $('lfHasDamage').checked;

    const coldP = U.parseNum($('lfColdP').value);
    const hotP = U.parseNum($('lfHotP').value);
    const hardness = U.parseNum($('lfHardness').value);
    const wearIn = U.parseNum($('lfWearIn').value);
    const wearMid = U.parseNum($('lfWearMid').value);
    const wearOut = U.parseNum($('lfWearOut').value);
    const note = $('lfNote').value.trim();

    const logObj = {
      id: U.uuid(),
      tireId: tire.id,
      date: $('lfDate').value || U.nowDateTimeLocal(),
      eventType: $('lfEvent').value,
      position: $('lfPosition').value,
      distance: $('lfDistance').value.trim(),
      isEndurance,
      heatCycleDelta: heatDelta,
      coldPressure: coldP,
      hotPressure: hotP,
      hardness,
      wearInner: wearIn,
      wearCenter: wearMid,
      wearOuter: wearOut,
      tierAfter: newTier !== tire.tier ? newTier : null,
      hasDamage,
      note,
      createdAt: now
    };

    await DB.saveLog(logObj);

    if (state.pendingLogPhotos.length > 0) {
      const photosToSave = state.pendingLogPhotos.map((p) => ({
        id: U.uuid(),
        tireId: tire.id,
        logId: logObj.id,
        tag: p.tag,
        dataUrl: p.dataUrl,
        createdAt: now
      }));
      await DB.savePhotos(photosToSave);
    }

    const updatedTire = Object.assign({}, tire, {
      position: logObj.position,
      tier: newTier,
      enduranceCount: (tire.enduranceCount || 0) + (isEndurance ? 1 : 0),
      heatCycles: (tire.heatCycles || 0) + heatDelta,
      coldPressure: coldP !== null ? coldP : tire.coldPressure,
      hotPressure: hotP !== null ? hotP : tire.hotPressure,
      hardness: hardness !== null ? hardness : tire.hardness,
      wearInner: wearIn !== null ? wearIn : tire.wearInner,
      wearCenter: wearMid !== null ? wearMid : tire.wearCenter,
      wearOuter: wearOut !== null ? wearOut : tire.wearOuter,
      health: hasDamage ? 'damaged' : tire.health,
      notes: hasDamage && note ? (tire.notes ? `${tire.notes} | ${note}` : note) : tire.notes,
      updatedAt: now
    });

    await DB.saveTire(updatedTire);
    closeModal('modalLogForm');
    await loadTires();
    if (state.currentDetailTireId === tire.id && !$('modalDetail').classList.contains('hidden')) {
      await openDetail(tire.id);
    }
    showToast(`已记录 ${tire.code} 试车日志并同步参数`);
  }

  // ==================== QR Sticker & Scanner ====================
  function openQRModal(tire) {
    if (!tire) return;
    state.currentQRTire = tire;
    QR.renderSticker($('qrStickerCanvas'), tire);
    openModal('modalQR');
  }

  async function handleScannedCode(rawCode) {
    const clean = QR.parsePayload(rawCode);
    if (!clean) {
      showToast('未识别到有效轮胎编号', true);
      return;
    }
    const found =
      state.tires.find((t) => t.code.toLowerCase() === clean.toLowerCase()) ||
      (await DB.getTireByCode(clean));

    closeModal('modalScan');
    if (found) {
      showToast(`已定位轮胎 ${found.code}`);
      await openDetail(found.id);
    } else {
      if (confirm(`未找到编号「${clean}」的档案，是否立即以此编号新建轮胎？`)) {
        openTireForm(null, clean);
      }
    }
  }

  function openScanModal() {
    $('scanManualInput').value = '';
    $('scanStatus').textContent = '正在启动摄像头，请对准轮胎二维码贴纸...';
    openModal('modalScan');
    QR.startCamera(
      $('scanVideo'),
      $('scanCanvas'),
      (code) => {
        handleScannedCode(code);
      },
      (errMsg) => {
        $('scanStatus').textContent = errMsg;
      }
    );
  }

  // ==================== Photo Upload Helper ====================
  async function compressFilesToList(files, tag, targetList, renderFn) {
    const arr = Array.from(files || []);
    if (!arr.length) return;
    showToast(`正在压缩 ${arr.length} 张图片...`);
    let added = 0;
    for (const file of arr) {
      try {
        const res = await U.compressImage(file, 1280, 0.78);
        targetList.push({
          tag,
          dataUrl: res.dataUrl,
          width: res.width,
          height: res.height,
          sizeKB: res.sizeKB
        });
        added++;
      } catch (err) {
        showToast(err.message || '图片处理失败', true);
      }
    }
    renderFn();
    if (added > 0) showToast(`已添加 ${added} 张照片`);
  }

  // ==================== Event Wiring ====================
  function bindEvents() {
    // Header buttons
    $('btnOpenScan').addEventListener('click', openScanModal);
    $('btnOpenBackup').addEventListener('click', () => openModal('modalBackup'));

    // New Tire triggers
    $('btnNewTireTop').addEventListener('click', () => openTireForm(null));
    $('btnEmptyAdd').addEventListener('click', () => openTireForm(null));
    $('fabNewTire').addEventListener('click', () => openTireForm(null));

    // Search & Filters
    $('searchInput').addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderTireList();
    });

    $('kpiStrip').addEventListener('click', (e) => {
      const card = e.target.closest('.kpi-card');
      if (!card) return;
      const k = card.dataset.kpi;
      if (k === 'all') {
        state.filters.tier = 'all';
        state.filters.health = 'all';
      } else if (k === 'damaged') {
        state.filters.tier = 'all';
        state.filters.health = 'damaged';
      } else {
        state.filters.tier = k;
        state.filters.health = 'all';
      }
      $('filterHealth').value = state.filters.health;
      renderAll();
    });

    $('tierPills').addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      state.filters.tier = pill.dataset.tier;
      renderAll();
    });

    $('filterType').addEventListener('change', (e) => {
      state.filters.type = e.target.value;
      renderTireList();
    });

    $('filterHealth').addEventListener('change', (e) => {
      state.filters.health = e.target.value;
      renderAll();
    });

    $('filterPosition').addEventListener('change', (e) => {
      state.filters.position = e.target.value;
      renderTireList();
    });

    $('sortSelect').addEventListener('change', (e) => {
      state.filters.sort = e.target.value;
      renderTireList();
    });

    $('btnResetFilters').addEventListener('click', () => {
      state.filters = {
        search: '',
        tier: 'all',
        type: 'all',
        health: 'all',
        position: 'all',
        sort: $('sortSelect').value
      };
      $('searchInput').value = '';
      $('filterType').value = 'all';
      $('filterHealth').value = 'all';
      $('filterPosition').value = 'all';
      renderAll();
    });

    // Card Actions Delegation
    $('tireList').addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      const id = target.dataset.id;
      if (action === 'detail') openDetail(id);
      else if (action === 'log') openLogModal(id);
      else if (action === 'qr') {
        const tire = state.tires.find((t) => t.id === id);
        openQRModal(tire);
      }
    });

    // Detail Modal Header & Delegation
    $('btnDetailQR').addEventListener('click', () => {
      const tire = state.tires.find((t) => t.id === state.currentDetailTireId);
      openQRModal(tire);
    });

    $('btnDetailEdit').addEventListener('click', () => {
      if (state.currentDetailTireId) openTireForm(state.currentDetailTireId);
    });

    $('detailBody').addEventListener('click', async (e) => {
      const delPhotoBtn = e.target.closest('[data-del-photo]');
      if (delPhotoBtn) {
        const pid = delPhotoBtn.dataset.delPhoto;
        if (!confirm('确定删除这张照片吗？')) return;
        await DB.deletePhoto(pid);
        await openDetail(state.currentDetailTireId);
        showToast('已删除照片');
        return;
      }

      const delLogBtn = e.target.closest('[data-del-log]');
      if (delLogBtn) {
        const lid = delLogBtn.dataset.delLog;
        if (!confirm('确定删除这条试车日志及其关联照片吗？（主档案累计次数不会自动回退，如需修正请在“编辑”中修改）')) return;
        await DB.deleteLogCascade(lid);
        await openDetail(state.currentDetailTireId);
        showToast('已删除试车日志');
      }
    });

    // Tire Form Events
    $('tireForm').addEventListener('submit', handleTireFormSubmit);
    $('tfPhotoInput').addEventListener('change', async (e) => {
      const tag = $('tfPhotoTag').value;
      await compressFilesToList(e.target.files, tag, state.pendingTirePhotos, renderTireFormPhotos);
      e.target.value = '';
    });
    $('tfPhotoPreview').addEventListener('click', async (e) => {
      const remPending = e.target.closest('[data-remove-pending-tire-photo]');
      if (remPending) {
        const idx = Number(remPending.dataset.removePendingTirePhoto);
        state.pendingTirePhotos.splice(idx, 1);
        renderTireFormPhotos();
        return;
      }
      const remExisting = e.target.closest('[data-remove-existing-photo]');
      if (remExisting) {
        const pid = remExisting.dataset.removeExistingPhoto;
        await DB.deletePhoto(pid);
        state.existingTirePhotos = state.existingTirePhotos.filter((p) => p.id !== pid);
        renderTireFormPhotos();
        showToast('已删除档案照片');
      }
    });

    // Log Form Events
    $('lfEvent').addEventListener('change', (e) => {
      $('lfIsEndurance').checked = e.target.value === 'endurance';
    });
    $('logForm').addEventListener('submit', handleLogFormSubmit);
    $('lfPhotoInput').addEventListener('change', async (e) => {
      const tag = $('lfPhotoTag').value;
      await compressFilesToList(e.target.files, tag, state.pendingLogPhotos, renderLogFormPhotos);
      e.target.value = '';
    });
    $('lfPhotoPreview').addEventListener('click', (e) => {
      const rem = e.target.closest('[data-remove-pending-log-photo]');
      if (!rem) return;
      const idx = Number(rem.dataset.removePendingLogPhoto);
      state.pendingLogPhotos.splice(idx, 1);
      renderLogFormPhotos();
    });

    // QR Modal Actions
    $('btnDownloadQR').addEventListener('click', () => {
      if (!state.currentQRTire) return;
      QR.downloadSticker($('qrStickerCanvas'), state.currentQRTire.code);
    });
    $('btnPrintQR').addEventListener('click', () => {
      if (!state.currentQRTire) return;
      QR.printSticker($('qrStickerCanvas'), state.currentQRTire.code);
    });

    // Scan Modal Actions
    $('scanImageInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        $('scanStatus').textContent = '正在识别图片中的二维码...';
        const code = await QR.decodeImageFile(file);
        await handleScannedCode(code);
      } catch (err) {
        $('scanStatus').textContent = err.message || '未识别到二维码';
        showToast(err.message || '未识别到二维码', true);
      }
    });

    $('btnScanManualGo').addEventListener('click', () => {
      const val = $('scanManualInput').value.trim();
      if (!val) {
        showToast('请输入轮胎编号', true);
        return;
      }
      handleScannedCode(val);
    });

    $('scanManualInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('btnScanManualGo').click();
      }
    });

    // Backup & CSV Export Actions
    $('btnExportTiresCSV').addEventListener('click', () => {
      if (state.tires.length === 0) {
        showToast('当前没有轮胎数据可导出', true);
        return;
      }
      const csv = U.buildTiresCSV(state.tires);
      U.triggerDownload(`FSAE-Tires-${U.todayStr()}.csv`, csv, 'text/csv;charset=utf-8');
      showToast(`已导出 ${state.tires.length} 条轮胎汇总 CSV`);
    });

    $('btnExportLogsCSV').addEventListener('click', async () => {
      const logs = await DB.getAllLogs();
      if (logs.length === 0) {
        showToast('当前没有试车日志可导出', true);
        return;
      }
      const tireMap = {};
      state.tires.forEach((t) => { tireMap[t.id] = t; });
      const csv = U.buildLogsCSV(logs, tireMap);
      U.triggerDownload(`FSAE-Tire-Logs-${U.todayStr()}.csv`, csv, 'text/csv;charset=utf-8');
      showToast(`已导出 ${logs.length} 条试车日志 CSV`);
    });

    $('btnExportJSON').addEventListener('click', async () => {
      const data = await DB.exportAllData();
      const json = JSON.stringify(data, null, 2);
      U.triggerDownload(`FSAE-Tire-Backup-${U.todayStr()}.json`, json, 'application/json');
      showToast(`已导出完整备份（${data.tires.length} 条轮胎，${data.logs.length} 条日志，${data.photos.length} 张照片）`);
    });

    $('importJSONInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const modeEl = document.querySelector('input[name="importMode"]:checked');
      const mode = modeEl ? modeEl.value : 'merge';
      if (mode === 'overwrite' && !confirm('覆盖还原将清空当前浏览器内的全部轮胎、日志和照片，确定继续吗？')) {
        return;
      }
      try {
        const text = await file.text();
        const payload = JSON.parse(text);
        const res = await DB.importAllData(payload, mode);
        await loadTires();
        closeModal('modalBackup');
        showToast(`导入成功：${res.tires} 条轮胎、${res.logs} 条日志、${res.photos} 张照片`);
      } catch (err) {
        showToast('导入失败：' + (err.message || '文件解析错误'), true);
      }
    });

    // Global Modal Close & Lightbox
    document.addEventListener('click', (e) => {
      const closeTarget = e.target.closest('[data-close]');
      if (closeTarget) {
        closeModal(closeTarget.dataset.close);
        return;
      }
      const lbImg = e.target.closest('[data-lightbox-src]');
      if (lbImg) {
        openLightbox(lbImg.dataset.lightboxSrc, lbImg.dataset.lightboxCap || '');
      }
    });

    $('lightboxClose').addEventListener('click', closeLightbox);
    $('lightbox').addEventListener('click', (e) => {
      if (e.target === $('lightbox')) closeLightbox();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('lightbox').classList.contains('hidden')) {
          closeLightbox();
          return;
        }
        const openModals = Array.from(document.querySelectorAll('.modal:not(.hidden)'));
        if (openModals.length > 0) {
          closeModal(openModals[openModals.length - 1].id);
        }
      }
    });
  }

  // ==================== Init ====================
  async function init() {
    bindEvents();
    try {
      await DB.openDB();
      await loadTires();
    } catch (err) {
      showToast(err.message || '初始化本地数据库失败', true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
