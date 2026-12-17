// UI module สำหรับ "แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓)"
// ครอบคลุม 6 ส่วน: ข้อมูลผู้รับการประเมิน / สรุปผลประเมิน (Admin) / แผนพัฒนารายบุคคล (Admin)
// / การรับทราบผล / ความเห็นผู้บังคับบัญชา (Admin) / ไฟล์แนบ (PDF + ภาพผลงาน .jpg)
// ทำงานร่วมกับ apiClient.js และถูกเรียกใช้จาก app.js ผ่าน initEvaluationFormForm3(deps)

import { apiRequest, apiUpload, apiFetchBlobUrl } from './apiClient.js';

// ==================== 1. Dependencies ที่ฉีดจาก app.js ====================
// module นี้ไม่ import app.js โดยตรง (กัน circular import) จึงรับ helper ที่ต้องใช้ผ่าน init
const deps = {
  showToast: () => {},
  isAdmin: () => false,
  getUserProfile: () => ({ uid: '', fullName: '', role: 'user', department: '' }),
  getEvaluationRules: () => ({ rounds: [], performanceLevels: [], componentWeights: {}, maxImagesPerForm: 10 }),
  // callback ให้ app.js อัปเดตส่วนที่เกี่ยวข้อง (เช่น badge/ตารางคำขอเพิ่มหัวข้อ) เมื่อมีสัญญาณ SSE
  onAdminNotification: () => {}
};

// ==================== 2. Module state ====================
const state = {
  formId: null,
  form: null,
  documents: [],
  workImages: [],
  objectUrls: new Set(),
  loadToken: 0,
  staticOptionsReady: false,
  eventSource: null
};

const STATUS_META = {
  draft: { label: 'ร่าง', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  submitted: { label: 'รอตรวจ', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  admin_reviewed: { label: 'ตรวจแล้ว', cls: 'bg-purple-100 text-purple-700 border-purple-200' },
  acknowledged: { label: 'รับทราบแล้ว', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' }
};

const PART1_FIELD_IDS = [
  'f3-round', 'f3-fiscal-year', 'f3-source-type', 'f3-position', 'f3-position-type',
  'f3-position-level', 'f3-department', 'f3-evaluator-name', 'f3-evaluator-position'
];

// ==================== 3. Generic helpers ====================
function $(id) {
  return document.getElementById(id);
}

function rules() {
  return deps.getEvaluationRules() || {};
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function num(id) {
  const el = $(id);
  const value = el ? Number(el.value) : 0;
  return Number.isFinite(value) ? value : 0;
}

function formatThaiDateTime(timestamp) {
  if (!timestamp) return '-';
  return new Date(timestamp).toLocaleString('th-TH', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function formatFileSize(bytes) {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function setDisabled(id, disabled) {
  const el = $(id);
  if (!el) return;
  el.disabled = disabled;
  el.classList.toggle('opacity-60', disabled);
  el.classList.toggle('cursor-not-allowed', disabled);
}

function revokeObjectUrls() {
  state.objectUrls.forEach(url => {
    try { URL.revokeObjectURL(url); } catch (_) { /* ignore */ }
  });
  state.objectUrls.clear();
}

function findLevelByScore(totalScore) {
  return (rules().performanceLevels || []).find(
    level => totalScore >= Number(level.minScore) && totalScore <= Number(level.maxScore)
  ) || null;
}

function isForm3TabVisible() {
  const tab = $('tab-form3');
  return Boolean(tab) && !tab.classList.contains('hidden');
}

// ==================== 4. Static options (รอบ / ระดับผล) ====================
function ensureStaticOptions() {
  if (state.staticOptionsReady) return;
  const evaluation = rules();

  const roundSelect = $('f3-round');
  if (roundSelect) {
    roundSelect.innerHTML = (evaluation.rounds || []).map(
      round => `<option value="${escapeHtml(String(round.round))}">${escapeHtml(round.label)} (${escapeHtml(round.period)})</option>`
    ).join('');
  }

  const levelSelect = $('f3-level');
  if (levelSelect) {
    levelSelect.innerHTML = (evaluation.performanceLevels || []).map(
      level => `<option value="${escapeHtml(level.code)}">${escapeHtml(level.label)} (${escapeHtml(String(level.minScore))} - ${escapeHtml(String(level.maxScore))})</option>`
    ).join('');
  }

  setText('f3-max-images', String(evaluation.maxImagesPerForm || 10));
  state.staticOptionsReady = true;
}

// ==================== 5. List & pending badge ====================
function updateForm3PendingBadge(count) {
  const badge = $('form3-pending-badge');
  if (!badge) return;
  const pending = Number(count) || 0;
  if (deps.isAdmin() && pending > 0) {
    badge.textContent = `รอตรวจ ${pending}`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function renderForm3Table(forms) {
  const tbody = $('form3-forms-body');
  if (!tbody) return;
  if (!forms.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="py-8 text-center text-slate-400">ยังไม่มีแบบประเมินในระบบ</td></tr>';
    return;
  }

  tbody.innerHTML = forms.map(form => {
    const meta = STATUS_META[form.status] || { label: form.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    const sourceLabel = form.sourceType === 'pdf_upload' ? 'อัปโหลด PDF' : 'กรอกผ่านเว็บ';
    const roundText = `${escapeHtml(form.roundLabel || `รอบที่ ${form.evaluationRound}`)} / ${escapeHtml(String(form.fiscalYear || '-'))}`;
    const scoreText = (form.totalScore === null || form.totalScore === undefined)
      ? '<span class="text-slate-400">-</span>'
      : Number(form.totalScore).toFixed(2);
    const levelText = form.performanceLevelLabel
      ? `<span class="block text-[11px] text-purple-600">${escapeHtml(form.performanceLevelLabel)}</span>`
      : '';
    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-3.5 px-4">
          <p class="font-semibold text-slate-800">${escapeHtml(form.evaluateeName)}</p>
          <p class="text-[11px] text-slate-500">${escapeHtml(form.position || '-')} · ${escapeHtml(form.department || '-')}</p>
        </td>
        <td class="py-3.5 px-4 text-slate-600 whitespace-nowrap">${roundText}</td>
        <td class="py-3.5 px-4">
          <span class="px-2 py-0.5 rounded-full text-[11px] bg-indigo-50 text-indigo-700 border border-indigo-100">${escapeHtml(sourceLabel)}</span>
        </td>
        <td class="py-3.5 px-4 text-center">
          <span class="px-2.5 py-1 rounded-full text-xs font-semibold border ${meta.cls}">${escapeHtml(meta.label)}</span>
        </td>
        <td class="py-3.5 px-4 text-center font-semibold text-slate-700">${scoreText}${levelText}</td>
        <td class="py-3.5 px-4 text-center text-xs text-slate-500 whitespace-nowrap">PDF ${Number(form.documentCount) || 0} · ภาพ ${Number(form.imageCount) || 0}</td>
        <td class="py-3.5 px-4 text-right">
          <button type="button" class="btn-f3-open-form px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition" data-form-id="${escapeHtml(form.id)}">เปิด / แก้ไข</button>
        </td>
      </tr>`;
  }).join('');
}

// รีเฟรชเฉพาะตารางรายการแบบประเมิน (เรียกซ้ำได้โดยไม่กระทบฟอร์มที่กำลังแก้ไข)
export async function refreshForm3List() {
  const tbody = $('form3-forms-body');
  if (!tbody) return;
  try {
    const data = await apiRequest('/evaluation-forms');
    updateForm3PendingBadge(data.pendingEvaluationForms);
    renderForm3Table(data.forms || []);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-red-500 text-xs">${escapeHtml(err.message)}</td></tr>`;
  }
}

// ==================== 6. Section visibility & permissions ====================
function updateForm3SectionVisibility() {
  const admin = deps.isAdmin();
  const isNew = !state.formId;
  const toggle = (id, visible) => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !visible);
  };
  toggle('form3-section2', !isNew && admin);
  toggle('form3-section3', !isNew && admin);
  toggle('form3-section4', !isNew);
  toggle('form3-section5', !isNew && admin);
  toggle('form3-section6', !isNew);
}

function applyForm3Part1Permission() {
  const admin = deps.isAdmin();
  const form = state.form;
  const profile = deps.getUserProfile();
  const owner = form && (form.evaluateeUid === profile.uid || form.createdByUid === profile.uid);
  const canEdit = !form ? true : (admin || owner);
  const locked = !canEdit || (form && form.status === 'acknowledged');

  PART1_FIELD_IDS.forEach(id => {
    const el = $(id);
    if (el) el.disabled = locked;
  });
  setDisabled('btn-f3-save-part1', locked);

  // ส่วนที่ 4: User บันทึกไม่ได้ถ้าผู้ประเมินยังไม่บันทึกผล (backend บังคับเช่นกัน)
  const ackLocked = Boolean(form) && !admin && form.status === 'submitted';
  setDisabled('btn-f3-save-ack', ackLocked);
}

// ==================== 7. Populate form fields ====================
function resetForm3Fields() {
  PART1_FIELD_IDS.forEach(id => {
    const el = $(id);
    if (el) el.value = '';
  });
  ['f3-c1-score', 'f3-c1-weight', 'f3-c2-score', 'f3-c2-weight'].forEach(id => {
    const el = $(id);
    if (el) el.value = '';
  });
  if ($('f3-level')) $('f3-level').value = '';
  if ($('f3-refusal-reason')) $('f3-refusal-reason').value = '';
  if ($('f3-witness-name')) $('f3-witness-name').value = '';
  if ($('f3-sup-detail')) $('f3-sup-detail').value = '';
  if ($('f3-sup-date')) $('f3-sup-date').value = '';
  document.querySelectorAll('input[name="f3-ack-status"]').forEach(r => { r.checked = false; });
  document.querySelectorAll('input[name="f3-sup-opinion"]').forEach(r => { r.checked = false; });
}

function populateForm3Defaults() {
  const profile = deps.getUserProfile();
  const now = new Date();
  const month = now.getMonth(); // 0 = ม.ค.
  // รอบที่ 1 = ต.ค.-มี.ค. | รอบที่ 2 = เม.ย.-ก.ย.
  const round = (month >= 3 && month <= 8) ? 2 : 1;
  const fiscalYear = now.getFullYear() + 543 + (month >= 9 ? 1 : 0);

  if ($('f3-round')) $('f3-round').value = String(round);
  if ($('f3-fiscal-year')) $('f3-fiscal-year').value = fiscalYear;
  if ($('f3-source-type')) $('f3-source-type').value = 'web';
  if ($('f3-evaluatee-name')) $('f3-evaluatee-name').value = profile.fullName || '';
  if ($('f3-department')) $('f3-department').value = profile.department || '';
}

function populateForm3Fields(form) {
  ensureStaticOptions();
  const defaults = rules().componentWeights || { achievement: 70, behavior: 30 };

  const set = (id, value) => { const el = $(id); if (el) el.value = value ?? ''; };
  set('f3-round', String(form.evaluationRound));
  set('f3-fiscal-year', form.fiscalYear);
  set('f3-source-type', form.sourceType || 'web');
  set('f3-evaluatee-name', form.evaluateeName);
  set('f3-position', form.position);
  set('f3-position-type', form.positionType);
  set('f3-position-level', form.positionLevel);
  set('f3-department', form.department);
  set('f3-evaluator-name', form.evaluatorName);
  set('f3-evaluator-position', form.evaluatorPosition);

  set('f3-c1-score', form.component1Score === null || form.component1Score === undefined ? '' : form.component1Score);
  set('f3-c1-weight', form.component1Weight === null || form.component1Weight === undefined ? defaults.achievement : form.component1Weight);
  set('f3-c2-score', form.component2Score === null || form.component2Score === undefined ? '' : form.component2Score);
  set('f3-c2-weight', form.component2Weight === null || form.component2Weight === undefined ? defaults.behavior : form.component2Weight);

  computeForm3Totals();
  if (form.performanceLevel && $('f3-level')) $('f3-level').value = form.performanceLevel;
}

// ==================== 8. Live score calculation ====================
function computeForm3Totals() {
  const c1s = num('f3-c1-score');
  const c1w = num('f3-c1-weight');
  const c2s = num('f3-c2-score');
  const c2w = num('f3-c2-weight');

  const c1Total = (c1s * c1w) / 100;
  const c2Total = (c2s * c2w) / 100;
  const totalWeight = c1w + c2w;
  const totalScore = c1Total + c2Total;

  setText('f3-c1-total', c1Total.toFixed(2));
  setText('f3-c2-total', c2Total.toFixed(2));
  setText('f3-total-weight', Number(totalWeight.toFixed(2)).toString());
  setText('f3-total-score', totalScore.toFixed(2));

  const level = findLevelByScore(totalScore);
  setText('f3-level-hint', level ? `${level.label} (${level.minScore} - ${level.maxScore})` : '-');
  // คำนวณอัตโนมัติเป็นค่าเริ่มต้น แต่ Admin ยังเลือกทับได้ก่อนบันทึก
  if (level && $('f3-level')) $('f3-level').value = level.code;

  return { c1s, c1w, c2s, c2w, totalScore, totalWeight };
}

// ==================== 9. Section 3: development plans ====================
function renderForm3Plans(plans) {
  const tbody = $('f3-plans-body');
  if (!tbody) return;
  if (!plans.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-6 text-center text-slate-400 text-xs">ยังไม่มีแผนพัฒนารายบุคคล</td></tr>';
    return;
  }
  tbody.innerHTML = plans.map(plan => `
    <tr>
      <td class="py-3 px-3 text-slate-700">${escapeHtml(plan.knowledge)}</td>
      <td class="py-3 px-3 text-slate-700">${escapeHtml(plan.developmentMethod)}</td>
      <td class="py-3 px-3 text-slate-700">${escapeHtml(plan.timeframe)}</td>
      <td class="py-3 px-3 text-center">
        <button type="button" class="btn-f3-del-plan px-2.5 py-1 rounded-lg text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition" data-plan-id="${escapeHtml(plan.id)}">ลบ</button>
      </td>
    </tr>`).join('');
}

async function addForm3Plan() {
  if (!state.formId) { deps.showToast('กรุณาบันทึกข้อมูลส่วนที่ 1 ก่อน', 'error'); return; }
  const knowledge = $('f3-plan-knowledge').value.trim();
  const developmentMethod = $('f3-plan-method').value.trim();
  const timeframe = $('f3-plan-timeframe').value.trim();
  if (!knowledge || !developmentMethod || !timeframe) {
    deps.showToast('กรุณากรอกข้อมูลแผนพัฒนาให้ครบทั้ง 3 ช่อง', 'error');
    return;
  }
  try {
    const res = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/plans`, {
      method: 'POST',
      body: JSON.stringify({ knowledge, developmentMethod, timeframe })
    });
    renderForm3Plans(res.plans || []);
    $('f3-plan-knowledge').value = '';
    $('f3-plan-method').value = '';
    $('f3-plan-timeframe').value = '';
    deps.showToast('เพิ่มแผนพัฒนารายบุคคลเรียบร้อยแล้ว');
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

async function deleteForm3Plan(planId) {
  try {
    const res = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/plans/${encodeURIComponent(planId)}`, { method: 'DELETE' });
    renderForm3Plans(res.plans || []);
    deps.showToast('ลบแผนพัฒนารายบุคคลเรียบร้อยแล้ว');
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 10. Section 4 & 5: acknowledgement & supervisor ====================
function syncAckRefusalFields() {
  const selected = document.querySelector('input[name="f3-ack-status"]:checked');
  const refused = Boolean(selected) && selected.value === 'refused';
  ['f3-refusal-reason', 'f3-witness-name'].forEach(id => {
    const el = $(id);
    if (el) el.disabled = !refused;
  });
}

function renderAckSection(form) {
  const info = $('f3-ack-info');
  document.querySelectorAll('input[name="f3-ack-status"]').forEach(r => { r.checked = false; });
  if ($('f3-refusal-reason')) $('f3-refusal-reason').value = '';
  if ($('f3-witness-name')) $('f3-witness-name').value = '';

  if (!form) {
    if (info) info.textContent = 'บันทึกข้อมูลส่วนที่ 1 ก่อน เพื่อเปิดใช้งานการรับทราบผล';
    syncAckRefusalFields();
    return;
  }

  const meta = STATUS_META[form.acknowledgementStatus] || null;
  if (form.acknowledgementStatus === 'refused') {
    const radio = document.querySelector('input[name="f3-ack-status"][value="refused"]');
    if (radio) radio.checked = true;
    if ($('f3-refusal-reason')) $('f3-refusal-reason').value = form.refusalReason || '';
    if ($('f3-witness-name')) $('f3-witness-name').value = form.witnessName || '';
  } else if (form.acknowledgementStatus === 'acknowledged') {
    const radio = document.querySelector('input[name="f3-ack-status"][value="acknowledged"]');
    if (radio) radio.checked = true;
  }

  if (info) {
    if (form.acknowledgedAt) {
      info.textContent = `รับทราบผลเมื่อ ${formatThaiDateTime(form.acknowledgedAt)}` +
        (form.acknowledgementStatus === 'refused' ? ' (กรณีไม่ลงนาม — มีพยาน)' : ' (ลงนามรับทราบ)');
    } else {
      info.textContent = 'ยังไม่มีการบันทึกการรับทราบผล';
    }
  }
  syncAckRefusalFields();
}

async function saveForm3Ack() {
  if (!state.formId) return;
  const selected = document.querySelector('input[name="f3-ack-status"]:checked');
  if (!selected) { deps.showToast('กรุณาเลือกสถานะการรับทราบผล', 'error'); return; }

  const payload = { status: selected.value };
  if (selected.value === 'refused') {
    payload.refusalReason = $('f3-refusal-reason').value.trim();
    payload.witnessName = $('f3-witness-name').value.trim();
    if (!payload.refusalReason || !payload.witnessName) {
      deps.showToast('กรณีไม่ลงนาม ต้องระบุเหตุผลและชื่อพยานให้ครบ', 'error');
      return;
    }
  }

  try {
    const res = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/acknowledgement`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    state.form = res.form;
    renderAckSection(res.form);
    applyForm3Part1Permission();
    updateForm3SectionVisibility();
    deps.showToast('บันทึกการรับทราบผลเรียบร้อยแล้ว');
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

function toDateInputValue(timestamp) {
  if (!timestamp) return '';
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function renderSupervisorSection(form) {
  document.querySelectorAll('input[name="f3-sup-opinion"]').forEach(r => { r.checked = false; });
  if ($('f3-sup-detail')) $('f3-sup-detail').value = '';
  if ($('f3-sup-date')) $('f3-sup-date').value = '';
  if (!form) return;

  if (form.supervisorOpinionStatus === 'agree' || form.supervisorOpinionStatus === 'disagree') {
    const radio = document.querySelector(`input[name="f3-sup-opinion"][value="${form.supervisorOpinionStatus}"]`);
    if (radio) radio.checked = true;
  }
  if ($('f3-sup-detail')) $('f3-sup-detail').value = form.supervisorOpinionDetail || '';
  if ($('f3-sup-date')) $('f3-sup-date').value = toDateInputValue(form.supervisorOpinionDate);
}

async function saveForm3Opinion() {
  if (!state.formId) return;
  const selected = document.querySelector('input[name="f3-sup-opinion"]:checked');
  if (!selected) { deps.showToast('กรุณาเลือกความเห็นของผู้บังคับบัญชา', 'error'); return; }

  const payload = { status: selected.value, detail: $('f3-sup-detail').value.trim() };
  if (selected.value === 'disagree' && !payload.detail) {
    deps.showToast('กรณีมีความเห็นต่าง ต้องระบุรายละเอียด', 'error');
    return;
  }
  const dateValue = $('f3-sup-date').value;
  if (dateValue) payload.date = new Date(dateValue).getTime();

  try {
    const res = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/supervisor-opinion`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    state.form = res.form;
    renderSupervisorSection(res.form);
    deps.showToast('บันทึกความเห็นผู้บังคับบัญชาเรียบร้อยแล้ว');
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 11. Section 2: admin review ====================
async function saveForm3Review() {
  if (!state.formId) return;
  const totals = computeForm3Totals();
  if (Math.abs(totals.totalWeight - 100) > 0.001) {
    deps.showToast(`น้ำหนักรวมของทั้งสององค์ประกอบต้องเท่ากับ 100 (ปัจจุบัน ${totals.totalWeight})`, 'error');
    return;
  }

  const payload = {
    component1Score: totals.c1s,
    component1Weight: totals.c1w,
    component2Score: totals.c2s,
    component2Weight: totals.c2w
  };
  const level = $('f3-level').value;
  if (level) payload.performanceLevel = level;

  try {
    const res = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/review`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    state.form = res.form;
    populateForm3Fields(res.form);
    renderAckSection(res.form);
    updateForm3SectionVisibility();
    deps.showToast(`บันทึกผลการประเมินแล้ว (รวม ${Number(res.form.totalScore).toFixed(2)} คะแนน)`);
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 12. Section 1: create / update ====================
function collectPart1Payload() {
  return {
    evaluationRound: Number($('f3-round').value),
    fiscalYear: Number($('f3-fiscal-year').value),
    position: $('f3-position').value.trim(),
    positionType: $('f3-position-type').value.trim(),
    positionLevel: $('f3-position-level').value.trim(),
    department: $('f3-department').value.trim(),
    evaluatorName: $('f3-evaluator-name').value.trim(),
    evaluatorPosition: $('f3-evaluator-position').value.trim(),
    sourceType: $('f3-source-type').value
  };
}

async function saveForm3Part1() {
  const payload = collectPart1Payload();
  try {
    if (state.formId) {
      await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      deps.showToast('บันทึกข้อมูลส่วนที่ 1 เรียบร้อยแล้ว');
      await refreshForm3List();
      await loadForm3Editor(state.formId);
    } else {
      const res = await apiRequest('/evaluation-forms', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      deps.showToast('สร้างแบบประเมิน (แบบที่ ๓) เรียบร้อยแล้ว');
      await refreshForm3List();
      await loadForm3Editor(res.form.id);
    }
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 13. Section 6: attachments ====================
function renderForm3Documents(documents) {
  const box = $('f3-documents-list');
  if (!box) return;
  if (!documents.length) {
    box.innerHTML = '<p class="text-xs text-slate-400">ยังไม่มีเอกสารแบบประเมิน (PDF)</p>';
    return;
  }
  box.innerHTML = documents.map(doc => `
    <div class="flex items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
      <div class="min-w-0">
        <p class="text-sm font-medium text-slate-800 truncate">${escapeHtml(doc.originalName)}</p>
        <p class="text-[11px] text-slate-500">${escapeHtml(formatFileSize(doc.sizeBytes))} · ${escapeHtml(formatThaiDateTime(doc.createdAt))}</p>
      </div>
      <button type="button" class="btn-f3-open-doc px-3 py-1.5 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition whitespace-nowrap" data-file-id="${escapeHtml(doc.id)}">เปิดไฟล์</button>
    </div>`).join('');
}

async function renderForm3Images(images) {
  const gallery = $('f3-images-gallery');
  if (!gallery) return;
  revokeObjectUrls();

  if (!images.length) {
    gallery.innerHTML = '<p class="text-xs text-slate-400 col-span-full">ยังไม่มีภาพผลงาน</p>';
    return;
  }

  gallery.innerHTML = images.map(image => `
    <div class="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
      <img alt="${escapeHtml(image.originalName)}" data-image-id="${escapeHtml(image.id)}" class="w-full h-32 object-cover" />
      <button type="button" class="btn-f3-del-image absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/60 hover:bg-red-600 text-white text-xs font-bold flex items-center justify-center transition" data-image-id="${escapeHtml(image.id)}" title="ลบภาพ">×</button>
    </div>`).join('');

  for (const image of images) {
    const img = gallery.querySelector(`img[data-image-id="${image.id}"]`);
    if (!img) continue;
    try {
      const url = await apiFetchBlobUrl(`/evaluation-forms/${encodeURIComponent(state.formId)}/files/${encodeURIComponent(image.id)}`);
      state.objectUrls.add(url);
      img.src = url;
    } catch (_) {
      /* ภาพอาจถูกลบไปแล้ว */
    }
  }
}

async function refreshForm3Attachments() {
  if (!state.formId) return;
  const data = await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}`);
  state.documents = data.documents || [];
  state.workImages = data.workImages || [];
  renderForm3Documents(state.documents);
  await renderForm3Images(state.workImages);
}

async function uploadForm3Document() {
  if (!state.formId) { deps.showToast('กรุณาบันทึกข้อมูลส่วนที่ 1 ก่อน', 'error'); return; }
  const input = $('f3-document-input');
  const file = input && input.files && input.files[0];
  if (!file) { deps.showToast('กรุณาเลือกไฟล์เอกสาร PDF ที่ต้องการอัปโหลด', 'error'); return; }
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
    deps.showToast('อัปโหลดได้เฉพาะไฟล์ PDF เท่านั้น', 'error');
    return;
  }

  const formData = new FormData();
  formData.append('document', file);
  try {
    await apiUpload(`/evaluation-forms/${encodeURIComponent(state.formId)}/document`, formData);
    input.value = '';
    deps.showToast('อัปโหลดเอกสารแบบประเมิน (PDF) เรียบร้อยแล้ว');
    await refreshForm3Attachments();
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

async function uploadForm3Images() {
  if (!state.formId) { deps.showToast('กรุณาบันทึกข้อมูลส่วนที่ 1 ก่อน', 'error'); return; }
  const input = $('f3-images-input');
  const files = Array.from(input && input.files ? input.files : []);
  if (!files.length) { deps.showToast('กรุณาเลือกภาพผลงาน (.jpg) ที่ต้องการอัปโหลด', 'error'); return; }

  const invalid = files.find(file => file.type !== 'image/jpeg' && !/\.jpe?g$/i.test(file.name));
  if (invalid) { deps.showToast('อัปโหลดได้เฉพาะภาพนามสกุล .jpg / .jpeg เท่านั้น', 'error'); return; }

  const maxImages = Number(rules().maxImagesPerForm) || 10;
  if (state.workImages.length + files.length > maxImages) {
    deps.showToast(`อัปโหลดภาพผลงานได้ไม่เกินฟอร์มละ ${maxImages} ภาพ (ปัจจุบัน ${state.workImages.length} ภาพ)`, 'error');
    return;
  }

  const formData = new FormData();
  files.forEach(file => formData.append('images', file));
  try {
    await apiUpload(`/evaluation-forms/${encodeURIComponent(state.formId)}/images`, formData);
    input.value = '';
    deps.showToast(`อัปโหลดภาพผลงาน ${files.length} ภาพเรียบร้อยแล้ว`);
    await refreshForm3Attachments();
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

async function deleteForm3Image(imageId) {
  if (!window.confirm('ต้องการลบภาพผลงานนี้ใช่หรือไม่?')) return;
  try {
    await apiRequest(`/evaluation-forms/${encodeURIComponent(state.formId)}/images/${encodeURIComponent(imageId)}`, { method: 'DELETE' });
    deps.showToast('ลบภาพผลงานเรียบร้อยแล้ว');
    await refreshForm3Attachments();
    await refreshForm3List();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

async function openForm3Attachment(fileId) {
  try {
    const url = await apiFetchBlobUrl(`/evaluation-forms/${encodeURIComponent(state.formId)}/files/${encodeURIComponent(fileId)}`);
    window.open(url, '_blank', 'noopener');
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 14. Editor open/load ====================
export function openForm3EditorNew() {
  ensureStaticOptions();
  state.loadToken += 1;
  state.formId = null;
  state.form = null;
  state.documents = [];
  state.workImages = [];
  revokeObjectUrls();

  resetForm3Fields();
  populateForm3Defaults();
  renderForm3Plans([]);
  renderForm3Documents([]);
  renderForm3Images([]);
  renderAckSection(null);
  renderSupervisorSection(null);
  syncAckRefusalFields();
  computeForm3Totals();

  updateForm3SectionVisibility();
  applyForm3Part1Permission();

  const editor = $('form3-editor');
  if (editor) editor.classList.remove('hidden');
  setText('form3-editor-title', 'แบบประเมินใหม่');
  setText('form3-editor-status', 'ยังไม่บันทึก');
  if (window.lucide) lucide.createIcons();
}

export async function loadForm3Editor(formId) {
  ensureStaticOptions();
  const token = ++state.loadToken;
  try {
    const data = await apiRequest(`/evaluation-forms/${encodeURIComponent(formId)}`);
    if (token !== state.loadToken) return;

    state.formId = formId;
    state.form = data.form;
    state.documents = data.documents || [];
    state.workImages = data.workImages || [];

    populateForm3Fields(state.form);
    renderForm3Plans(data.developmentPlans || []);
    renderForm3Documents(state.documents);
    await renderForm3Images(state.workImages);
    renderAckSection(state.form);
    renderSupervisorSection(state.form);

    updateForm3SectionVisibility();
    applyForm3Part1Permission();

    const editor = $('form3-editor');
    if (editor) editor.classList.remove('hidden');
    setText('form3-editor-title', `${state.form.evaluateeName} · ${state.form.roundLabel || ''} ${state.form.fiscalYear}`.trim());
    setText('form3-editor-status', (STATUS_META[state.form.status] || {}).label || state.form.status);
    if (window.lucide) lucide.createIcons();
  } catch (err) {
    deps.showToast(err.message, 'error');
  }
}

// ==================== 15. Real-time notifications (SSE) ====================
function handleStreamPayload(payload) {
  if (!payload || typeof payload !== 'object') return;
  updateForm3PendingBadge(payload.pendingEvaluationForms);
  deps.onAdminNotification(payload);

  if (payload.type === 'snapshot') return;

  if (payload.message) deps.showToast(payload.message, 'info');

  const isForm3Event = payload.type === 'evaluation_form.submitted'
    || payload.type === 'evaluation_document.uploaded'
    || payload.type === 'evaluation_work_image.uploaded';
  // รีเฟรชเฉพาะตารางรายการ (ไม่รีโหลดทั้งหน้า/ไม่ล้างฟอร์มที่กำลังแก้ไข)
  if (isForm3Event && isForm3TabVisible()) {
    refreshForm3List();
  }
}

export function startForm3Notifications() {
  stopForm3Notifications();
  if (!deps.isAdmin()) return;
  const token = sessionStorage.getItem('active_session_token');
  if (!token || typeof window.EventSource !== 'function') return;

  try {
    state.eventSource = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(token)}`);
    state.eventSource.onmessage = event => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch (_) {
        return;
      }
      handleStreamPayload(payload);
    };
    // ปล่อยให้ EventSource reconnect เองอัตโนมัติเมื่อหลุด
    state.eventSource.onerror = () => {};
  } catch (_) {
    state.eventSource = null;
  }
}

export function stopForm3Notifications() {
  if (state.eventSource) {
    try { state.eventSource.close(); } catch (_) { /* ignore */ }
    state.eventSource = null;
  }
}

// ==================== 16. Init ====================
export async function openForm3Tab() {
  ensureStaticOptions();
  await refreshForm3List();
}

export function initEvaluationFormForm3(injectedDeps = {}) {
  Object.assign(deps, injectedDeps);

  const on = (id, event, handler) => {
    const el = $(id);
    if (el) el.addEventListener(event, handler);
  };

  on('btn-form3-new', 'click', openForm3EditorNew);
  on('btn-form3-close-editor', 'click', () => {
    const editor = $('form3-editor');
    if (editor) editor.classList.add('hidden');
  });

  on('btn-f3-save-part1', 'click', saveForm3Part1);
  on('btn-f3-save-review', 'click', saveForm3Review);
  on('btn-f3-add-plan', 'click', addForm3Plan);
  on('btn-f3-save-ack', 'click', saveForm3Ack);
  on('btn-f3-save-opinion', 'click', saveForm3Opinion);
  on('btn-f3-upload-document', 'click', uploadForm3Document);
  on('btn-f3-upload-images', 'click', uploadForm3Images);

  ['f3-c1-score', 'f3-c1-weight', 'f3-c2-score', 'f3-c2-weight'].forEach(id => {
    on(id, 'input', computeForm3Totals);
  });

  document.querySelectorAll('input[name="f3-ack-status"]').forEach(radio => {
    radio.addEventListener('change', syncAckRefusalFields);
  });

  const formsBody = $('form3-forms-body');
  if (formsBody) {
    formsBody.addEventListener('click', event => {
      const btn = event.target.closest('.btn-f3-open-form');
      if (btn) loadForm3Editor(btn.dataset.formId);
    });
  }

  const plansBody = $('f3-plans-body');
  if (plansBody) {
    plansBody.addEventListener('click', event => {
      const btn = event.target.closest('.btn-f3-del-plan');
      if (btn) deleteForm3Plan(btn.dataset.planId);
    });
  }

  const gallery = $('f3-images-gallery');
  if (gallery) {
    gallery.addEventListener('click', event => {
      const btn = event.target.closest('.btn-f3-del-image');
      if (btn) deleteForm3Image(btn.dataset.imageId);
    });
  }

  const docsList = $('f3-documents-list');
  if (docsList) {
    docsList.addEventListener('click', event => {
      const btn = event.target.closest('.btn-f3-open-doc');
      if (btn) openForm3Attachment(btn.dataset.fileId);
    });
  }

  syncAckRefusalFields();
}
