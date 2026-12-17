import { apiRequest } from './apiClient.js';
import {
  initEvaluationFormForm3,
  openForm3Tab,
  startForm3Notifications,
  stopForm3Notifications
} from './evaluationForm.js';
import {
  buildOverallReportHtml,
  buildSingleEvaluationReportHtml,
  printHtmlDocument,
  downloadWordDocument
} from './reportGenerator.js';

if (window.lucide) lucide.createIcons();

// ==================== 1. APP STATE ====================
let selectedLoginRole = 'user';
let systemRules = null;
let userProfile = {
  uid: '',
  fullName: '',
  department: '',
  role: 'user',
  email: '',
  photoURL: ''
};

let topics = [];
let topicRequests = [];
let adminUsers = [];
let pendingRequestCount = 0;
let allLogs = [];
let allEvaluations = [];
let latestSubmittedEvaluation = null;
let barChartInstance = null;
let doughnutChartInstance = null;

function isAdmin() {
  return userProfile && userProfile.role === 'admin';
}

// ==================== 2. UI HELPERS ====================
function showLoading(text = 'กำลังเชื่อมต่อเซิร์ฟเวอร์...') {
  document.getElementById('loading-text').textContent = text;
  document.getElementById('loading-overlay').classList.remove('hidden');
}

function hideLoading() {
  document.getElementById('loading-overlay').classList.add('hidden');
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  const bgClass = type === 'success' ? 'bg-slate-800 text-white' : (type === 'error' ? 'bg-red-600 text-white' : 'bg-blue-600 text-white');
  toast.className = `${bgClass} px-4 py-3 rounded-xl shadow-lg text-sm font-medium flex items-center gap-2 transition-all duration-300 transform translate-y-2 opacity-0`;
  const text = document.createElement('span');
  text.textContent = message;
  toast.appendChild(text);
  container.appendChild(toast);

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 3400);
}

function formatThaiDateTime(timestamp) {
  if (!timestamp) return '-';
  const date = new Date(timestamp);
  return date.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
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

function getEvaluationRules() {
  if (!systemRules) throw new Error('ยังโหลดกฎการทำงานของระบบไม่สำเร็จ');
  return systemRules.evaluation;
}

function getReportScoreRules() {
  const { minScore, maxScore } = getEvaluationRules();
  return { minScore, maxScore };
}

function getScoreQuality(avg) {
  const { minScore, maxScore } = getEvaluationRules();
  const normalizedScore = (avg - minScore) / (maxScore - minScore);
  if (normalizedScore >= 0.875) return 'ดีมาก (Excellent)';
  if (normalizedScore >= 0.625) return 'ดี (Good)';
  if (normalizedScore >= 0.375) return 'ปานกลาง (Fair)';
  return 'ควรปรับปรุง (Needs Work)';
}

function applySystemRulesToUI() {
  const { authentication, evaluation } = systemRules;
  const passwordInput = document.getElementById('admin-user-password');
  passwordInput.minLength = authentication.passwordMinLength;
  passwordInput.maxLength = authentication.passwordMaxLength;
  passwordInput.placeholder = `อย่างน้อย ${authentication.passwordMinLength} ตัวอักษร`;
  document.getElementById('login-password').maxLength = authentication.passwordMaxLength;
  document.getElementById('admin-user-email').maxLength = 254;
  document.getElementById('login-email').maxLength = 254;
  document.getElementById('admin-user-password-hint').textContent =
    `รหัสผ่านต้องมี ${authentication.passwordMinLength}-${authentication.passwordMaxLength} ตัวอักษร และจัดเก็บเป็น hash`;

  document.getElementById('reset-eval-confirm-word').textContent = evaluation.resetConfirmation;
  document.getElementById('reset-eval-confirm-input').placeholder = evaluation.resetConfirmation;
  document.getElementById('score-maximum-label').textContent = `/ ${evaluation.maxScore}.00`;
  document.getElementById('score-guide-title').append(
    document.createTextNode(` (${evaluation.minScore} - ${evaluation.maxScore})`)
  );
  document.getElementById('score-guide-list').innerHTML = Array.from(
    { length: evaluation.maxScore - evaluation.minScore + 1 },
    (_, index) => evaluation.minScore + index
  ).reverse().map(score => {
    const descriptions = {
      1: 'ต้องปรับปรุงเร่งด่วน',
      2: 'ควรปรับปรุง',
      3: 'ปานกลาง / พอใช้',
      4: 'ดี / พึงพอใจมาก',
      5: 'ดีมาก / พึงพอใจสูงสุด'
    };
    return `<li><strong>${score} คะแนน:</strong> ${descriptions[score] || 'คะแนนตามเกณฑ์'}</li>`;
  }).join('');

  const minimumTopicsText = `เลือกหัวข้อที่คุณต้องการให้คะแนนอย่างน้อย ${evaluation.minTopics} หัวข้อ`;
  const topicHint = document.getElementById('evaluation-topic-minimum');
  if (topicHint) topicHint.textContent = minimumTopicsText;
}

// ==================== 3. LOGIN ROLE SWITCH & AUTH ====================
document.querySelectorAll('.login-role-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    selectedLoginRole = btn.dataset.loginRole === 'admin' ? 'admin' : 'user';
    document.querySelectorAll('.login-role-btn').forEach(b => {
      if (b.dataset.loginRole === selectedLoginRole) {
        b.classList.add('role-btn-active');
        b.classList.remove('text-slate-500');
      } else {
        b.classList.remove('role-btn-active');
        b.classList.add('text-slate-500');
      }
    });

    const submitBtn = document.getElementById('btn-login-submit');

    if (selectedLoginRole === 'admin') {
      submitBtn.className = 'w-full bg-violet-700 hover:bg-violet-800 text-white font-semibold py-3 px-4 rounded-xl shadow-md shadow-violet-600/20 transition-all flex items-center justify-center gap-2 active:scale-[0.99]';
      submitBtn.innerHTML = '<i data-lucide="shield-check" class="w-4 h-4"></i> เข้าสู่ระบบ (ผู้ดูแลระบบ Admin)';
    } else {
      submitBtn.className = 'w-full bg-violet-700 hover:bg-violet-800 text-white font-semibold py-3 px-4 rounded-xl shadow-md shadow-violet-600/20 transition-all flex items-center justify-center gap-2 active:scale-[0.99]';
      submitBtn.innerHTML = '<i data-lucide="log-in" class="w-4 h-4"></i> เข้าสู่ระบบ (ผู้ใช้งานทั่วไป)';
    }
    if (window.lucide) lucide.createIcons();
  });
});

document.getElementById('custom-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!systemRules) {
    showToast('ยังโหลดกฎการทำงานของระบบไม่สำเร็จ', 'error');
    return;
  }
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  if (!email || !password) return;

  try {
    showLoading('กำลังตรวจสอบสิทธิ์และเข้าสู่ระบบ...');
    const { user, token } = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        role: selectedLoginRole
      })
    });

    userProfile = user;
    sessionStorage.setItem('active_user', JSON.stringify(userProfile));
    sessionStorage.setItem('active_session_token', token);
    document.getElementById('login-password').value = '';
    await enterAppShell();

    if (isAdmin() && pendingRequestCount > 0) {
      showToast(`แจ้งเตือน Admin: มีคำขอเพิ่มหัวข้อรออนุมัติ ${pendingRequestCount} รายการ`, 'info');
    } else {
      showToast(`เข้าสู่ระบบสำเร็จ (${isAdmin() ? 'Admin' : 'User'}): ${userProfile.fullName}`);
    }
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    hideLoading();
  }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  try {
    await apiRequest('/auth/logout', {
      method: 'POST'
    });
  } catch (err) {
    console.error(err);
  } finally {
    stopForm3Notifications();
    sessionStorage.removeItem('active_user');
    sessionStorage.removeItem('active_session_token');
    userProfile = { uid: '', fullName: '', department: '', role: 'user', email: '', photoURL: '' };
    switchTab('evaluate');
    document.getElementById('admin-alert-banner').classList.add('hidden');
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    showToast('ออกจากระบบเรียบร้อยแล้ว');
  }
});

window.addEventListener('DOMContentLoaded', async () => {
  try {
    const result = await apiRequest('/system-rules');
    systemRules = result.rules;
    applySystemRulesToUI();
  } catch (error) {
    showToast(`โหลดกฎการทำงานของระบบไม่สำเร็จ: ${error.message}`, 'error');
    return;
  }

  const saved = sessionStorage.getItem('active_user');
  const token = sessionStorage.getItem('active_session_token');
  if (saved && token) {
    try {
      userProfile = JSON.parse(saved);
      if (userProfile && userProfile.uid) {
        await enterAppShell();
      }
    } catch (_) {
      sessionStorage.removeItem('active_user');
      sessionStorage.removeItem('active_session_token');
    }
  } else {
    sessionStorage.removeItem('active_user');
    sessionStorage.removeItem('active_session_token');
  }
});

window.addEventListener('auth-expired', () => {
  stopForm3Notifications();
  sessionStorage.removeItem('active_user');
  sessionStorage.removeItem('active_session_token');
  userProfile = { uid: '', fullName: '', department: '', role: 'user', email: '', photoURL: '' };
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  showToast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', 'error');
});

async function enterAppShell() {
  const topicRes = await apiRequest('/topics');
  topics = topicRes.topics || [];
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  updateUserUI();
  renderBulletTopics();
  renderScoringForm();
  renderAdminTopicsTable();
  await refreshData();
  startForm3Notifications();
  if (window.lucide) lucide.createIcons();
}

function updateUserUI() {
  document.getElementById('nav-user-name').textContent = userProfile.fullName;
  document.getElementById('nav-user-dept').textContent = userProfile.department;
  document.getElementById('form-evaluator-label').textContent = `${userProfile.fullName} (${userProfile.department})`;

  const roleBadge = document.getElementById('nav-role-badge');
  const adminTabBtn = document.getElementById('nav-tab-admin');
  const adminTopicHint = document.getElementById('admin-topic-hint');
  const userRequestBox = document.getElementById('user-request-topic-box');
  const summaryAdminToolbar = document.getElementById('summary-admin-toolbar');
  const adminBell = document.getElementById('btn-admin-bell');

  if (isAdmin()) {
    roleBadge.textContent = 'Admin (ผู้ดูแลระบบ)';
    roleBadge.className = 'px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200';
    adminTabBtn.classList.remove('hidden');
    adminTopicHint.classList.remove('hidden');
    summaryAdminToolbar.classList.remove('hidden');
    adminBell.classList.remove('hidden');
    userRequestBox.classList.add('hidden');
  } else {
    roleBadge.textContent = 'User (ผู้ใช้งาน)';
    roleBadge.className = 'px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200';
    adminTabBtn.classList.add('hidden');
    adminTopicHint.classList.add('hidden');
    summaryAdminToolbar.classList.add('hidden');
    adminBell.classList.add('hidden');
    userRequestBox.classList.remove('hidden');
  }

  const avatarBg = isAdmin() ? '7c3aed' : '2563eb';
  const avatarUrl = userProfile.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(userProfile.fullName)}&background=${avatarBg}&color=fff`;
  document.getElementById('nav-user-avatar').src = avatarUrl;
}

document.getElementById('btn-goto-admin-topics').addEventListener('click', () => {
  if (isAdmin()) switchTab('admin');
});
document.getElementById('btn-admin-bell').addEventListener('click', () => {
  if (isAdmin()) switchTab('admin');
});
document.getElementById('btn-banner-review').addEventListener('click', () => {
  if (isAdmin()) switchTab('admin');
});

// Edit Profile Modal
document.getElementById('btn-edit-profile').addEventListener('click', () => {
  document.getElementById('edit-fullname').value = userProfile.fullName;
  document.getElementById('edit-department').value = userProfile.department;
  document.getElementById('profile-modal').classList.remove('hidden');
});
document.getElementById('close-profile-modal').addEventListener('click', () => document.getElementById('profile-modal').classList.add('hidden'));
document.getElementById('cancel-profile-modal').addEventListener('click', () => document.getElementById('profile-modal').classList.add('hidden'));

document.getElementById('edit-profile-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const newName = document.getElementById('edit-fullname').value.trim();
  const newDept = document.getElementById('edit-department').value.trim();
  if (!newName || !newDept) return;

  try {
    showLoading('กำลังอัปเดตโปรไฟล์...');
    const { user } = await apiRequest(`/users/${encodeURIComponent(userProfile.uid)}`, {
      method: 'PUT',
      body: JSON.stringify({ fullName: newName, department: newDept })
    });
    userProfile = user;
    sessionStorage.setItem('active_user', JSON.stringify(userProfile));
    updateUserUI();
    await refreshData();
    document.getElementById('profile-modal').classList.add('hidden');
    showToast('อัปเดตข้อมูลโปรไฟล์เรียบร้อยแล้ว');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    hideLoading();
  }
});

// ==================== 4. USER REQUEST NEW TOPIC (APPROVAL FLOW) ====================
document.getElementById('btn-submit-topic-request').addEventListener('click', async () => {
  const labelInput = document.getElementById('user-req-topic-label');
  const descInput = document.getElementById('user-req-topic-desc');
  const label = labelInput.value.trim();
  const desc = descInput.value.trim();

  if (!label) {
    showToast('กรุณาระบุชื่อหัวข้อที่ต้องการเสนอเพิ่ม', 'error');
    return;
  }

  try {
    showLoading('กำลังส่งคำขอเพิ่มหัวข้อให้ Admin อนุมัติ...');
    await apiRequest('/topic-requests', {
      method: 'POST',
      body: JSON.stringify({ label, desc })
    });
    labelInput.value = '';
    descInput.value = '';
    await refreshData();
    showToast('ส่งคำขอเพิ่มหัวข้อเรียบร้อยแล้ว ระบบได้แจ้งเตือนไปยัง Admin เพื่อรออนุมัติ');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

function renderUserOwnRequests() {
  const wrapper = document.getElementById('user-own-requests-wrapper');
  const list = document.getElementById('user-own-requests-list');
  if (!wrapper || !list || isAdmin()) return;

  if (!topicRequests || topicRequests.length === 0) {
    wrapper.classList.add('hidden');
    return;
  }

  wrapper.classList.remove('hidden');
  list.innerHTML = '';

  topicRequests.forEach(reqItem => {
    const statusMap = {
      pending: { text: 'รออนุมัติ', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
      approved: { text: 'อนุมัติแล้ว', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
      rejected: { text: 'ไม่อนุมัติ', cls: 'bg-red-100 text-red-800 border-red-200' }
    };
    const st = statusMap[reqItem.status] || statusMap.pending;

    const div = document.createElement('div');
    div.className = 'p-2 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between gap-2';
    div.innerHTML = `
      <span class="font-medium text-slate-700 truncate" title="${escapeHtml(reqItem.label)}">• ${escapeHtml(reqItem.label)}</span>
      <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${st.cls}">${st.text}</span>
    `;
    list.appendChild(div);
  });
}

// ==================== 5. EVALUATION FORM (USER & ADMIN) ====================
function renderBulletTopics() {
  const container = document.getElementById('bullet-topics-list');
  container.innerHTML = '';

  if (topics.length === 0) {
    container.innerHTML = '<p class="text-xs text-slate-400 text-center py-4">ยังไม่มีหัวข้อประเมินในระบบ</p>';
    return;
  }

  topics.forEach((topic) => {
    const label = document.createElement('label');
    label.className = `flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition select-none ${
      topic.selected ? 'bg-blue-50/70 border-blue-300 shadow-xs' : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
    }`;

    label.innerHTML = `
      <input type="checkbox" data-topic-id="${escapeHtml(topic.id)}" ${topic.selected ? 'checked' : ''} class="mt-1 w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500" />
      <div class="flex-1">
        <span class="block text-sm font-semibold ${topic.selected ? 'text-blue-900' : 'text-slate-700'}">• ${escapeHtml(topic.label)}</span>
        ${topic.desc ? `<span class="block text-xs text-slate-500 mt-0.5">${escapeHtml(topic.desc)}</span>` : ''}
      </div>
    `;

    const checkbox = label.querySelector('input');
    checkbox.addEventListener('change', (e) => {
      topic.selected = e.target.checked;
      renderBulletTopics();
      renderScoringForm();
    });

    container.appendChild(label);
  });
}

document.getElementById('btn-select-all-topics').addEventListener('click', () => {
  const allSelected = topics.every(t => t.selected);
  topics.forEach(t => t.selected = !allSelected);
  renderBulletTopics();
  renderScoringForm();
});

function renderScoringForm() {
  const container = document.getElementById('scoring-items-container');
  const selectedTopics = topics.filter(t => t.selected);
  const { minScore, maxScore } = getEvaluationRules();

  if (selectedTopics.length === 0) {
    container.innerHTML = `
      <div class="text-center py-10 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
        <p class="text-slate-500 text-sm font-medium">ยังไม่ได้เลือกหัวข้อประเมิน</p>
        <p class="text-xs text-slate-400 mt-1">กรุณาติ๊กเลือกหัวข้อทางด้านซ้ายเพื่อเริ่มให้คะแนน</p>
      </div>
    `;
    document.getElementById('live-average-score').textContent = '0.00';
    return;
  }

  container.innerHTML = '';
  selectedTopics.forEach((topic, idx) => {
    const card = document.createElement('div');
    card.className = 'p-4 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white transition';

    const scoreLabels = {
      1: '1 - ต้องปรับปรุงเร่งด่วน',
      2: '2 - ควรปรับปรุง',
      3: '3 - ปานกลาง',
      4: '4 - ดี',
      5: '5 - ดีมาก'
    };

    const storedScore = Number(topic.score);
    const currentScore = Number.isInteger(storedScore)
      ? Math.min(maxScore, Math.max(minScore, storedScore))
      : maxScore;
    topic.score = currentScore;
    let starsHtml = '';
    for (let s = minScore; s <= maxScore; s++) {
      const active = s <= currentScore;
      starsHtml += `
        <button type="button" data-topic-id="${escapeHtml(topic.id)}" data-score="${s}"
          class="star-btn w-10 h-10 rounded-xl font-bold text-sm flex items-center justify-center border transition ${
            active
              ? 'bg-amber-400 border-amber-500 text-slate-900 shadow-xs'
              : 'bg-white border-slate-200 text-slate-400 hover:border-amber-300'
          }">
          ${s}
        </button>
      `;
    }

    card.innerHTML = `
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span class="inline-block text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md mb-1">หัวข้อที่ ${idx + 1}</span>
          <h4 class="font-semibold text-slate-800 text-sm">• ${escapeHtml(topic.label)}</h4>
          <p class="text-xs text-slate-500 mt-0.5">ระดับคะแนน: <span class="font-semibold text-amber-600">${scoreLabels[currentScore] || `${currentScore} คะแนน`}</span></p>
        </div>
        <div class="flex items-center gap-1.5">
          ${starsHtml}
        </div>
      </div>
    `;

    card.querySelectorAll('.star-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        topic.score = parseInt(btn.dataset.score, 10);
        renderScoringForm();
      });
    });

    container.appendChild(card);
  });

  updateLiveAverage();
}

function updateLiveAverage() {
  const selectedTopics = topics.filter(t => t.selected);
  const { maxScore } = getEvaluationRules();
  if (selectedTopics.length === 0) {
    document.getElementById('live-average-score').textContent = '0.00';
    return;
  }
  const sum = selectedTopics.reduce((acc, t) => acc + (t.score || maxScore), 0);
  const avg = (sum / selectedTopics.length).toFixed(2);
  document.getElementById('live-average-score').textContent = avg;
}

document.getElementById('btn-reset-form').addEventListener('click', () => {
  topics.forEach(t => t.score = getEvaluationRules().maxScore);
  document.getElementById('evaluation-comment').value = '';
  renderScoringForm();
  showToast('รีเซ็ตคะแนนในฟอร์มเป็นค่าเริ่มต้นแล้ว');
});

document.getElementById('evaluation-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const selectedTopics = topics.filter(t => t.selected);
  const { minTopics, maxScore } = getEvaluationRules();
  if (selectedTopics.length < minTopics) {
    showToast(`กรุณาเลือกหัวข้อประเมินอย่างน้อย ${minTopics} หัวข้อ`, 'error');
    return;
  }

  const comment = document.getElementById('evaluation-comment').value.trim();
  const items = selectedTopics.map(t => ({
    topicId: t.id,
    topicLabel: t.label,
    score: t.score || maxScore
  }));

  try {
    showLoading('กำลังบันทึกผลการประเมิน...');
    const { evaluation } = await apiRequest('/evaluations', {
      method: 'POST',
      body: JSON.stringify({
        items,
        comment: comment || '-'
      })
    });

    latestSubmittedEvaluation = evaluation;
    await refreshData();
    document.getElementById('evaluation-comment').value = '';
    switchTab('summary');
    openPostEvaluationDocModal(evaluation);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

// ==================== 6. DOCUMENT REPORT EXPORT HANDLERS ====================
async function logExportAction(reportScope, format, targetId = null) {
  try {
    await apiRequest('/reports/export-log', {
      method: 'POST',
      body: JSON.stringify({ reportScope, format, targetId })
    });
    await refreshData();
  } catch (err) {
    console.error('Failed to log report export:', err);
  }
}

function openPostEvaluationDocModal(evaluation) {
  const box = document.getElementById('post-eval-summary-box');
  box.innerHTML = `
    <div class="flex justify-between">
      <span class="text-slate-500">ผู้ประเมิน:</span>
      <span class="font-semibold text-slate-800">${escapeHtml(evaluation.evaluatorName)}</span>
    </div>
    <div class="flex justify-between">
      <span class="text-slate-500">จำนวนหัวข้อที่ประเมิน:</span>
      <span class="font-semibold text-slate-800">${evaluation.topicCount} หัวข้อ</span>
    </div>
    <div class="flex justify-between">
      <span class="text-slate-500">คะแนนเฉลี่ยรอบนี้:</span>
      <span class="font-bold text-blue-600">${Number(evaluation.averageScore).toFixed(2)} / ${getEvaluationRules().maxScore}.00</span>
    </div>
  `;
  document.getElementById('post-eval-doc-modal').classList.remove('hidden');
  if (window.lucide) lucide.createIcons();
}

document.getElementById('btn-close-post-eval-modal').addEventListener('click', () => {
  document.getElementById('post-eval-doc-modal').classList.add('hidden');
});

document.getElementById('btn-post-eval-print-pdf').addEventListener('click', async () => {
  if (!latestSubmittedEvaluation) return;
  try {
    const html = buildSingleEvaluationReportHtml({
      evaluation: latestSubmittedEvaluation,
      ...getReportScoreRules()
    });
    printHtmlDocument(html);
    document.getElementById('post-eval-doc-modal').classList.add('hidden');
    await logExportAction('single', 'pdf', latestSubmittedEvaluation.id);
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btn-post-eval-download-word').addEventListener('click', async () => {
  if (!latestSubmittedEvaluation) return;
  const html = buildSingleEvaluationReportHtml({
    evaluation: latestSubmittedEvaluation,
    ...getReportScoreRules()
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadWordDocument(html, `evaluation_summary_${dateTag}.doc`);
  document.getElementById('post-eval-doc-modal').classList.add('hidden');
  showToast('ดาวน์โหลดเอกสารสรุปผล (.doc) เรียบร้อยแล้ว');
  await logExportAction('single', 'word', latestSubmittedEvaluation.id);
});

// Overall Report Export Buttons (Tab 2)
document.getElementById('btn-export-overall-pdf').addEventListener('click', async () => {
  try {
    const html = buildOverallReportHtml({
      evaluations: allEvaluations,
      generatedBy: userProfile,
      ...getReportScoreRules()
    });
    printHtmlDocument(html);
    await logExportAction('overall', 'pdf');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

document.getElementById('btn-export-overall-word').addEventListener('click', async () => {
  const html = buildOverallReportHtml({
    evaluations: allEvaluations,
    generatedBy: userProfile,
    ...getReportScoreRules()
  });
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadWordDocument(html, `evaluation_overall_report_${dateTag}.doc`);
  showToast('ดาวน์โหลดรายงานสรุปผลภาพรวม (.doc) เรียบร้อยแล้ว');
  await logExportAction('overall', 'word');
});

function renderIndividualEvaluationsTable() {
  const tbody = document.getElementById('individual-evaluations-body');
  if (!tbody) return;

  if (allEvaluations.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-8 text-center text-slate-400">ยังไม่มีรายการประเมินในระบบ</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  allEvaluations.forEach(ev => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(formatThaiDateTime(ev.createdAt))}</td>
      <td class="py-3.5 px-4 font-semibold text-slate-800 whitespace-nowrap">${escapeHtml(ev.evaluatorName)}</td>
      <td class="py-3.5 px-4 text-xs text-slate-600">${escapeHtml(ev.department)}</td>
      <td class="py-3.5 px-4 text-center font-bold text-blue-600">${Number(ev.averageScore || 0).toFixed(2)} / ${getEvaluationRules().maxScore}</td>
      <td class="py-3.5 px-4 text-xs text-slate-600 max-w-xs truncate" title="${escapeHtml(ev.comment || '-')}">${escapeHtml(ev.comment || '-')}</td>
      <td class="py-3.5 px-4 text-right whitespace-nowrap space-x-1">
        <button type="button" class="btn-single-pdf px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition">
          PDF / พิมพ์
        </button>
        <button type="button" class="btn-single-word px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition">
          Word (.doc)
        </button>
      </td>
    `;

    tr.querySelector('.btn-single-pdf').addEventListener('click', async () => {
      try {
        const html = buildSingleEvaluationReportHtml({ evaluation: ev, ...getReportScoreRules() });
        printHtmlDocument(html);
        await logExportAction('single', 'pdf', ev.id);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    tr.querySelector('.btn-single-word').addEventListener('click', async () => {
      const html = buildSingleEvaluationReportHtml({ evaluation: ev, ...getReportScoreRules() });
      const dateTag = new Date(ev.createdAt || Date.now()).toISOString().slice(0, 10);
      downloadWordDocument(html, `evaluation_${ev.evaluatorName}_${dateTag}.doc`);
      showToast('ดาวน์โหลดเอกสารสรุปผล (.doc) เรียบร้อยแล้ว');
      await logExportAction('single', 'word', ev.id);
    });

    tbody.appendChild(tr);
  });
}

// ==================== 7. ADMIN APPROVAL QUEUE, TOPICS & RESET ====================
function updateAdminNotificationsUI() {
  const bellBadge = document.getElementById('bell-pending-badge');
  const tabBadge = document.getElementById('admin-tab-pending-badge');
  const banner = document.getElementById('admin-alert-banner');
  const alertText = document.getElementById('admin-alert-text');
  const pendingSummary = document.getElementById('admin-pending-summary');

  if (!isAdmin()) {
    banner.classList.add('hidden');
    return;
  }

  if (pendingSummary) {
    pendingSummary.textContent = `รออนุมัติ ${pendingRequestCount} รายการ`;
  }

  if (pendingRequestCount > 0) {
    bellBadge.textContent = pendingRequestCount;
    bellBadge.classList.remove('hidden');
    tabBadge.textContent = pendingRequestCount;
    tabBadge.classList.remove('hidden');
    alertText.textContent = `แจ้งเตือนผู้ดูแลระบบ: มีคำขอเพิ่มหัวข้อประเมินใหม่จากผู้ใช้งานรอการอนุมัติจำนวน ${pendingRequestCount} รายการ`;
    banner.classList.remove('hidden');
  } else {
    bellBadge.classList.add('hidden');
    tabBadge.classList.add('hidden');
    banner.classList.add('hidden');
  }
}

function renderAdminRequestsTable() {
  const tbody = document.getElementById('admin-requests-table-body');
  if (!tbody || !isAdmin()) return;

  if (!topicRequests || topicRequests.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-8 text-center text-slate-400">ยังไม่มีคำขอเพิ่มหัวข้อประเมินจากผู้ใช้งาน</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  topicRequests.forEach(reqItem => {
    const isPending = reqItem.status === 'pending';
    const statusBadge = isPending
      ? '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">รออนุมัติ</span>'
      : (reqItem.status === 'approved'
        ? '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">อนุมัติแล้ว</span>'
        : '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">ไม่อนุมัติ</span>');

    const actionHtml = isPending
      ? `
        <button type="button" class="btn-approve-req px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition">
          อนุมัติ
        </button>
        <button type="button" class="btn-reject-req px-3 py-1.5 rounded-lg text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition">
          ไม่อนุมัติ
        </button>
      `
      : `<span class="text-xs text-slate-400">พิจารณาโดย ${escapeHtml(reqItem.reviewedByName || 'Admin')}</span>`;

    const tr = document.createElement('tr');
    tr.className = isPending ? 'bg-amber-50/30 hover:bg-amber-50/60 transition' : 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(formatThaiDateTime(reqItem.createdAt))}</td>
      <td class="py-3.5 px-4">
        <p class="font-semibold text-slate-800 text-xs">${escapeHtml(reqItem.requestedByName)}</p>
        <p class="text-[11px] text-slate-500">${escapeHtml(reqItem.department)}</p>
      </td>
      <td class="py-3.5 px-4">
        <p class="font-semibold text-slate-800">${escapeHtml(reqItem.label)}</p>
        <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(reqItem.desc || '-')}</p>
      </td>
      <td class="py-3.5 px-4 text-center">${statusBadge}</td>
      <td class="py-3.5 px-4 text-right whitespace-nowrap space-x-1">${actionHtml}</td>
    `;

    if (isPending) {
      tr.querySelector('.btn-approve-req').addEventListener('click', () => handleReviewRequest(reqItem, 'approve'));
      tr.querySelector('.btn-reject-req').addEventListener('click', () => handleReviewRequest(reqItem, 'reject'));
    }

    tbody.appendChild(tr);
  });
}

async function handleReviewRequest(reqItem, decision) {
  const actionTitle = decision === 'approve' ? 'อนุมัติ' : 'ไม่อนุมัติ';
  const confirmed = window.confirm(`ยืนยันการ "${actionTitle}" หัวข้อ "${reqItem.label}" ที่เสนอโดย ${reqItem.requestedByName} ใช่หรือไม่?`);
  if (!confirmed) return;

  try {
    showLoading(`กำลังบันทึกผลการ${actionTitle}...`);
    const { topic } = await apiRequest(`/topic-requests/${encodeURIComponent(reqItem.id)}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision })
    });

    if (topic) {
      topics.push(topic);
      renderBulletTopics();
      renderScoringForm();
      renderAdminTopicsTable();
    }

    await refreshData();
    showToast(`${actionTitle}คำขอหัวข้อ "${reqItem.label}" เรียบร้อยแล้ว`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
}

function renderAdminTopicsTable() {
  const tbody = document.getElementById('admin-topics-table-body');
  const countBadge = document.getElementById('admin-topics-count');
  if (!tbody) return;

  countBadge.textContent = `${topics.length} หัวข้อ`;

  if (topics.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-8 text-center text-slate-400">ยังไม่มีหัวข้อประเมินในระบบ</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  topics.forEach((topic, index) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-4 text-center text-xs font-semibold text-slate-500">${index + 1}</td>
      <td class="py-3.5 px-4">
        <p class="font-semibold text-slate-800">${escapeHtml(topic.label)}</p>
        <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(topic.desc || '-')}</p>
      </td>
      <td class="py-3.5 px-4 text-center">
        <span class="px-2.5 py-1 rounded-full text-xs font-medium ${topic.selected ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-500'}">
          ${topic.selected ? 'เลือกไว้' : 'ไม่เลือก'}
        </span>
      </td>
      <td class="py-3.5 px-4 text-right whitespace-nowrap space-x-1">
        <button type="button" class="btn-edit-topic px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition">
          แก้ไข
        </button>
        <button type="button" class="btn-delete-topic px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition">
          ลบ
        </button>
      </td>
    `;

    tr.querySelector('.btn-edit-topic').addEventListener('click', () => openEditTopicModal(topic));
    tr.querySelector('.btn-delete-topic').addEventListener('click', () => handleDeleteTopic(topic));
    tbody.appendChild(tr);
  });
}

function resetAdminUserForm() {
  const form = document.getElementById('admin-user-form');
  if (!form) return;
  form.reset();
  document.getElementById('admin-user-uid').value = '';
  document.getElementById('admin-user-form-title').textContent = 'สร้างบัญชีผู้ใช้';
  document.getElementById('admin-user-submit').textContent = 'สร้างบัญชี';
  document.getElementById('admin-user-cancel').classList.add('hidden');
  document.getElementById('admin-user-password').required = true;
  document.getElementById('admin-user-password').disabled = false;
  document.getElementById('admin-user-password-required').classList.remove('hidden');
  const { passwordMinLength, passwordMaxLength } = systemRules.authentication;
  document.getElementById('admin-user-password-hint').textContent =
    `รหัสผ่านต้องมี ${passwordMinLength}-${passwordMaxLength} ตัวอักษร และจัดเก็บเป็น hash`;
  document.getElementById('admin-user-role').disabled = false;
  document.getElementById('admin-user-active').disabled = false;
}

function openAdminUserForm(user) {
  const ownAccount = user.uid === userProfile.uid;
  document.getElementById('admin-user-uid').value = user.uid;
  document.getElementById('admin-user-email').value = user.email || '';
  document.getElementById('admin-user-fullname').value = user.fullName || '';
  document.getElementById('admin-user-department').value = user.department || '';
  document.getElementById('admin-user-password').value = '';
  document.getElementById('admin-user-password').required = !user.hasPassword && !ownAccount;
  document.getElementById('admin-user-password').disabled = false;
  document.getElementById('admin-user-password-required').classList.toggle('hidden', user.hasPassword || ownAccount);
  document.getElementById('admin-user-password-hint').textContent = ownAccount
    ? 'เว้นว่างไว้หากไม่ต้องการเปลี่ยนรหัสผ่าน การเปลี่ยนจะออกจาก session อื่นทั้งหมด'
    : user.hasPassword
      ? 'เว้นว่างไว้หากไม่ต้องการเปลี่ยนรหัสผ่าน'
      : 'บัญชีเดิมยังไม่มีรหัสผ่าน กรุณากำหนดรหัสผ่านเพื่อเปิดใช้การเข้าสู่ระบบ';
  document.getElementById('admin-user-role').value = user.role === 'admin' ? 'admin' : 'user';
  document.getElementById('admin-user-role').disabled = ownAccount;
  document.getElementById('admin-user-active').checked = user.isActive !== false;
  document.getElementById('admin-user-active').disabled = ownAccount;
  document.getElementById('admin-user-form-title').textContent = 'แก้ไขบัญชีผู้ใช้';
  document.getElementById('admin-user-submit').textContent = 'บันทึกการแก้ไข';
  document.getElementById('admin-user-cancel').classList.remove('hidden');
  document.getElementById('admin-user-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderAdminUsersTable() {
  const tbody = document.getElementById('admin-users-table-body');
  const count = document.getElementById('admin-users-count');
  if (!tbody || !count) return;

  count.textContent = `${adminUsers.length} บัญชี`;
  if (adminUsers.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-8 text-center text-slate-400">ยังไม่มีบัญชีผู้ใช้</td></tr>';
    return;
  }

  tbody.innerHTML = '';
  adminUsers.forEach(user => {
    const row = document.createElement('tr');
    row.className = 'hover:bg-slate-50 transition';
    const roleLabel = user.role === 'admin' ? 'Admin' : 'User';
    const statusClass = user.isActive
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-slate-100 text-slate-500 border-slate-200';
    const statusLabel = user.isActive ? 'ใช้งาน' : 'ปิดใช้งาน';
    const passwordStatus = user.hasPassword
      ? ''
      : '<span class="ml-1 px-2 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">ตั้งรหัสผ่าน</span>';
    row.innerHTML = `
      <td class="py-3 px-4">
        <p class="font-semibold text-slate-800">${escapeHtml(user.fullName || '-')}</p>
        <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(user.department || '-')}</p>
      </td>
      <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(user.email || 'ยังไม่กำหนด')}</td>
      <td class="py-3 px-4 whitespace-nowrap">
        <span class="px-2 py-1 rounded-full text-[11px] font-semibold ${user.role === 'admin' ? 'bg-violet-50 text-violet-700 border border-violet-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}">${roleLabel}</span>
        <span class="ml-1 px-2 py-1 rounded-full text-[11px] font-semibold border ${statusClass}">${statusLabel}</span>
        ${passwordStatus}
      </td>
      <td class="py-3 px-4 text-right whitespace-nowrap">
        <button type="button" class="btn-edit-admin-user px-2.5 py-1.5 rounded-lg text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 transition">แก้ไข</button>
        ${user.uid === userProfile.uid ? '' : '<button type="button" class="btn-delete-admin-user ml-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition">ลบ</button>'}
      </td>
    `;
    row.querySelector('.btn-edit-admin-user').addEventListener('click', () => openAdminUserForm(user));
    const deleteButton = row.querySelector('.btn-delete-admin-user');
    if (deleteButton) {
      deleteButton.addEventListener('click', () => handleDeleteUser(user));
    }
    tbody.appendChild(row);
  });
}

async function loadAdminUsers() {
  const result = await apiRequest('/users');
  adminUsers = result.users || [];
  renderAdminUsersTable();
}

async function handleDeleteUser(user) {
  if (!isAdmin() || user.uid === userProfile.uid) return;
  const confirmed = window.confirm(
    `ยืนยันการลบบัญชี "${user.fullName}" (${user.email || 'ไม่มีอีเมล'}) ใช่หรือไม่?\n\nบัญชีและ session จะถูกลบถาวร แต่ประวัติการประเมินและ Audit Log จะยังคงอยู่`
  );
  if (!confirmed) return;

  try {
    showLoading('กำลังลบบัญชีผู้ใช้...');
    await apiRequest(`/users/${encodeURIComponent(user.uid)}/account`, { method: 'DELETE' });
    if (document.getElementById('admin-user-uid').value === user.uid) {
      resetAdminUserForm();
    }
    await loadAdminUsers();
    await refreshData();
    showToast(`ลบบัญชี "${user.fullName}" เรียบร้อยแล้ว`);
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    hideLoading();
  }
}

document.getElementById('admin-user-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!isAdmin()) return;

  const uid = document.getElementById('admin-user-uid').value;
  const password = document.getElementById('admin-user-password').value;
  const payload = {
    email: document.getElementById('admin-user-email').value.trim(),
    fullName: document.getElementById('admin-user-fullname').value.trim(),
    department: document.getElementById('admin-user-department').value.trim(),
    password,
    role: document.getElementById('admin-user-role').value,
    isActive: document.getElementById('admin-user-active').checked
  };

  try {
    showLoading(uid ? 'กำลังบันทึกข้อมูลบัญชี...' : 'กำลังสร้างบัญชีผู้ใช้...');
    const result = await apiRequest(uid ? `/users/${encodeURIComponent(uid)}/account` : '/users', {
      method: uid ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    if (result.user && result.user.uid === userProfile.uid) {
      userProfile = result.user;
      sessionStorage.setItem('active_user', JSON.stringify(userProfile));
      updateUserUI();
    }
    resetAdminUserForm();
    await loadAdminUsers();
    await refreshData();
    showToast(uid ? 'บันทึกข้อมูลบัญชีเรียบร้อยแล้ว' : 'สร้างบัญชีผู้ใช้เรียบร้อยแล้ว');
  } catch (error) {
    showToast(error.message, 'error');
  } finally {
    hideLoading();
  }
});

document.getElementById('admin-user-cancel').addEventListener('click', resetAdminUserForm);

document.getElementById('admin-add-topic-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isAdmin()) return;

  const labelInput = document.getElementById('admin-topic-label');
  const descInput = document.getElementById('admin-topic-desc');
  const selectedInput = document.getElementById('admin-topic-selected');

  const label = labelInput.value.trim();
  const desc = descInput.value.trim();
  const selected = selectedInput.checked;

  if (!label) return;

  try {
    showLoading('กำลังเพิ่มหัวข้อประเมิน...');
    const { topic } = await apiRequest('/topics', {
      method: 'POST',
      body: JSON.stringify({ label, desc, selected })
    });

    topics.push(topic);
    labelInput.value = '';
    descInput.value = '';
    selectedInput.checked = true;

    renderBulletTopics();
    renderScoringForm();
    renderAdminTopicsTable();
    await refreshData();
    showToast(`เพิ่มหัวข้อ "${topic.label}" เรียบร้อยแล้ว`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

function openEditTopicModal(topic) {
  document.getElementById('edit-topic-id').value = topic.id;
  document.getElementById('edit-topic-label').value = topic.label;
  document.getElementById('edit-topic-desc').value = topic.desc || '';
  document.getElementById('edit-topic-selected').checked = Boolean(topic.selected);
  document.getElementById('edit-topic-modal').classList.remove('hidden');
}

document.getElementById('close-edit-topic-modal').addEventListener('click', () => document.getElementById('edit-topic-modal').classList.add('hidden'));
document.getElementById('cancel-edit-topic-modal').addEventListener('click', () => document.getElementById('edit-topic-modal').classList.add('hidden'));

document.getElementById('edit-topic-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isAdmin()) return;

  const id = document.getElementById('edit-topic-id').value;
  const label = document.getElementById('edit-topic-label').value.trim();
  const desc = document.getElementById('edit-topic-desc').value.trim();
  const selected = document.getElementById('edit-topic-selected').checked;

  try {
    showLoading('กำลังบันทึกการแก้ไขหัวข้อ...');
    const { topic } = await apiRequest(`/topics/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ label, desc, selected })
    });

    const idx = topics.findIndex(t => t.id === id);
    if (idx !== -1) {
      topics[idx] = { ...topics[idx], ...topic };
    }

    document.getElementById('edit-topic-modal').classList.add('hidden');
    renderBulletTopics();
    renderScoringForm();
    renderAdminTopicsTable();
    await refreshData();
    showToast('แก้ไขหัวข้อประเมินเรียบร้อยแล้ว');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

async function handleDeleteTopic(topic) {
  if (!isAdmin()) return;
  const confirmed = window.confirm(`ยืนยันการลบหัวข้อ "${topic.label}" ออกจากแบบประเมินใช่หรือไม่?`);
  if (!confirmed) return;

  try {
    showLoading('กำลังลบหัวข้อประเมิน...');
    await apiRequest(`/topics/${encodeURIComponent(topic.id)}`, {
      method: 'DELETE'
    });

    topics = topics.filter(t => t.id !== topic.id);
    renderBulletTopics();
    renderScoringForm();
    renderAdminTopicsTable();
    await refreshData();
    showToast(`ลบหัวข้อ "${topic.label}" เรียบร้อยแล้ว`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
}

// Reset All Evaluations Modal Handlers
function openResetEvalModal() {
  if (!isAdmin()) return;
  document.getElementById('reset-eval-reason').value = '';
  document.getElementById('reset-eval-confirm-input').value = '';
  document.getElementById('reset-eval-modal').classList.remove('hidden');
}

document.getElementById('btn-open-reset-eval-modal').addEventListener('click', openResetEvalModal);
document.getElementById('btn-admin-tab-reset-eval').addEventListener('click', openResetEvalModal);
document.getElementById('close-reset-eval-modal').addEventListener('click', () => document.getElementById('reset-eval-modal').classList.add('hidden'));
document.getElementById('cancel-reset-eval-modal').addEventListener('click', () => document.getElementById('reset-eval-modal').classList.add('hidden'));

document.getElementById('reset-eval-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isAdmin()) return;

  const reason = document.getElementById('reset-eval-reason').value.trim();
  const confirmText = document.getElementById('reset-eval-confirm-input').value.trim();

  try {
    showLoading('กำลังล้างผลการประเมินทั้งหมด...');
    const { clearedCount } = await apiRequest('/evaluations', {
      method: 'DELETE',
      body: JSON.stringify({ confirmText, reason })
    });

    document.getElementById('reset-eval-modal').classList.add('hidden');
    await refreshData();
    showToast(`ล้างผลการประเมินเรียบร้อยแล้ว (${clearedCount} รายการ)`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

// ==================== 8. ANALYTICS & DASHBOARD ====================
async function refreshData() {
  const data = await apiRequest('/data');
  allEvaluations = data.evaluations || [];
  allLogs = data.audit_logs || [];
  topicRequests = data.topic_requests || [];
  pendingRequestCount = Number(data.pending_request_count) || 0;

  document.getElementById('log-badge').textContent = allLogs.length;
  const adminEvalCount = document.getElementById('admin-eval-count-label');
  if (adminEvalCount) adminEvalCount.textContent = allEvaluations.length;

  updateAdminNotificationsUI();
  renderUserOwnRequests();
  renderAdminRequestsTable();
  renderSummaryDashboard();
  renderIndividualEvaluationsTable();
  renderLogsTable();
  if (window.lucide) lucide.createIcons();
}

// รีเฟรชเฉพาะคิวของ Admin (คำขอเพิ่มหัวข้อ + audit log) เมื่อมีสัญญาณ SSE
// โดยไม่แตะฟอร์มแบบที่ ๓ ที่ Admin กำลังกรอก และไม่รีโหลดทั้งหน้า
async function refreshAdminQueues() {
  if (!isAdmin()) return;
  try {
    const data = await apiRequest('/data');
    topicRequests = data.topic_requests || [];
    allLogs = data.audit_logs || [];
    pendingRequestCount = Number(data.pending_request_count) || 0;
    document.getElementById('log-badge').textContent = allLogs.length;
    updateAdminNotificationsUI();
    renderAdminRequestsTable();
    renderLogsTable();
  } catch (_) {
    /* เป็นการรีเฟรชเบื้องหลัง: ถ้าล้มเหลวให้เงียบไว้ ไม่รบกวนผู้ใช้ */
  }
}

// callback รับสัญญาณเรียลไทม์จาก evaluationForm.js (SSE hub)
function handleAdminRealtimeNotification(payload) {
  if (!isAdmin() || !payload) return;
  if (payload.type === 'snapshot') {
    if (typeof payload.pendingTopicRequests === 'number') {
      pendingRequestCount = payload.pendingTopicRequests;
      updateAdminNotificationsUI();
    }
    return;
  }
  refreshAdminQueues();
}

function renderSummaryDashboard() {
  const totalSubs = allEvaluations.length;
  document.getElementById('stat-total-submissions').textContent = totalSubs.toLocaleString();

  if (totalSubs === 0) {
    document.getElementById('stat-overall-avg').textContent = '0.00';
    document.getElementById('stat-unique-users').textContent = '0';
    document.getElementById('stat-top-topic').textContent = '-';
    document.getElementById('summary-table-body').innerHTML = `
      <tr><td colspan="4" class="py-8 text-center text-slate-400">ยังไม่มีข้อมูลการประเมินในระบบ</td></tr>
    `;
    const { minScore, maxScore } = getEvaluationRules();
    updateCharts([], new Array(maxScore - minScore + 1).fill(0));
    return;
  }

  const sumAvg = allEvaluations.reduce((acc, ev) => acc + (ev.averageScore || 0), 0);
  document.getElementById('stat-overall-avg').textContent = (sumAvg / totalSubs).toFixed(2);

  const uniqueNames = new Set(allEvaluations.map(ev => ev.evaluatorName));
  document.getElementById('stat-unique-users').textContent = uniqueNames.size.toLocaleString();

  const topicStatsMap = Object.create(null);
  const { minScore, maxScore } = getEvaluationRules();
  const scoreCounts = new Array(maxScore - minScore + 1).fill(0);

  allEvaluations.forEach(ev => {
    (ev.items || []).forEach(item => {
      if (!topicStatsMap[item.topicLabel]) {
        topicStatsMap[item.topicLabel] = { label: item.topicLabel, count: 0, totalScore: 0 };
      }
      topicStatsMap[item.topicLabel].count += 1;
      topicStatsMap[item.topicLabel].totalScore += item.score;

      if (item.score >= minScore && item.score <= maxScore) {
        scoreCounts[item.score - minScore] += 1;
      }
    });
  });

  const topicStatsArr = Object.values(topicStatsMap).map(t => ({
    ...t,
    avg: parseFloat((t.totalScore / t.count).toFixed(2))
  })).sort((a, b) => b.avg - a.avg);

  document.getElementById('stat-top-topic').textContent = topicStatsArr.length > 0 ? topicStatsArr[0].label : '-';

  const tbody = document.getElementById('summary-table-body');
  tbody.innerHTML = '';
  topicStatsArr.forEach(t => {
    let badgeHtml = '';
    const quality = getScoreQuality(t.avg);
    if (quality === 'ดีมาก (Excellent)') {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">ดีมาก (Excellent)</span>';
    } else if (quality === 'ดี (Good)') {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">ดี (Good)</span>';
    } else if (quality === 'ปานกลาง (Fair)') {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">ปานกลาง (Fair)</span>';
    } else {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">ควรปรับปรุง (Needs Work)</span>';
    }

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-5 font-medium text-slate-800">• ${escapeHtml(t.label)}</td>
      <td class="py-3.5 px-5 text-center text-slate-600">${t.count} ครั้ง</td>
      <td class="py-3.5 px-5 text-center font-bold text-blue-600">${t.avg.toFixed(2)} / ${maxScore}.00</td>
      <td class="py-3.5 px-5">${badgeHtml}</td>
    `;
    tbody.appendChild(tr);
  });

  updateCharts(topicStatsArr, scoreCounts);
}

function updateCharts(topicStatsArr, scoreCounts) {
  if (!window.Chart) return;
  const { minScore, maxScore } = getEvaluationRules();
  const barCtx = document.getElementById('topicBarChart').getContext('2d');
  if (barChartInstance) barChartInstance.destroy();

  barChartInstance = new Chart(barCtx, {
    type: 'bar',
    data: {
      labels: topicStatsArr.map(t => t.label.length > 25 ? t.label.substring(0, 25) + '...' : t.label),
      datasets: [{
        label: `คะแนนเฉลี่ย (เต็ม ${maxScore})`,
        data: topicStatsArr.map(t => t.avg),
        backgroundColor: '#2563eb',
        borderRadius: 8,
        maxBarThickness: 42
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { min: minScore, max: maxScore, ticks: { stepSize: 1 } } },
      plugins: { legend: { display: false } }
    }
  });

  const doughnutCtx = document.getElementById('scoreDoughnutChart').getContext('2d');
  if (doughnutChartInstance) doughnutChartInstance.destroy();

  doughnutChartInstance = new Chart(doughnutCtx, {
    type: 'doughnut',
    data: {
      labels: Array.from(
        { length: maxScore - minScore + 1 },
        (_, index) => `${minScore + index} คะแนน`
      ),
      datasets: [{
        data: scoreCounts,
        backgroundColor: ['#ef4444', '#f97316', '#eab308', '#3b82f6', '#10b981'].slice(minScore - 1, maxScore),
        borderWidth: 2,
        borderColor: '#ffffff'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { family: 'Prompt', size: 11 } } } }
    }
  });
}

// ==================== 9. LOGS TABLE & CSV EXPORT ====================
function renderLogsTable() {
  const tbody = document.getElementById('logs-table-body');
  const searchQuery = document.getElementById('log-search-input').value.toLowerCase().trim();
  const filterType = document.getElementById('log-filter-type').value;

  const filtered = allLogs.filter(log => {
    const matchType =
      filterType === 'ALL' ||
      (filterType === 'ADMIN' && String(log.actionType || '').startsWith('ADMIN_')) ||
      log.actionType === filterType;
    const textToSearch = `${log.fullName || ''} ${log.department || ''} ${log.actionLabel || ''} ${log.role || ''}`.toLowerCase();
    const matchSearch = !searchQuery || textToSearch.includes(searchQuery);
    return matchType && matchSearch;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">ไม่พบข้อมูล Log ที่ตรงกับเงื่อนไข</td></tr>`;
    return;
  }

  tbody.innerHTML = '';
  filtered.forEach(log => {
    const isEval = log.actionType === 'SUBMIT_EVALUATION';
    const isReset = log.actionType === 'ADMIN_RESET_EVALUATIONS';
    const isAdminAction = String(log.actionType || '').startsWith('ADMIN_');
    const isReq = log.actionType === 'USER_REQUEST_TOPIC';
    const isDocExport = log.actionType === 'EXPORT_DOCUMENT_REPORT';

    const badgeClass = isReset
      ? 'bg-red-50 text-red-700 border-red-200'
      : (isEval
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : (isDocExport
          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
          : (isReq
            ? 'bg-amber-50 text-amber-800 border-amber-200'
            : (isAdminAction
              ? 'bg-purple-50 text-purple-700 border-purple-200'
              : (log.actionType === 'LOGIN' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200')))));

    const rolePill = log.role === 'admin'
      ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-100 text-purple-800">Admin</span>'
      : '<span class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600">User</span>';

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(formatThaiDateTime(log.createdAt || log.clientTimestamp))}</td>
      <td class="py-3.5 px-4 font-semibold text-slate-800 whitespace-nowrap">${escapeHtml(log.fullName || '-')}</td>
      <td class="py-3.5 px-4 whitespace-nowrap">${rolePill}</td>
      <td class="py-3.5 px-4 text-xs text-slate-600">${escapeHtml(log.department || '-')}</td>
      <td class="py-3.5 px-4">
        <span class="px-2.5 py-1 rounded-lg text-xs font-medium border ${badgeClass}">
          ${escapeHtml(log.actionType)}
        </span>
      </td>
      <td class="py-3.5 px-4 text-xs text-slate-700">${escapeHtml(log.actionLabel || '')}</td>
      <td class="py-3.5 px-4 text-center">
        <button class="btn-view-log text-blue-600 hover:bg-blue-50 p-1.5 rounded-lg transition" title="ดูรายละเอียด">
          <i data-lucide="eye" class="w-4 h-4"></i>
        </button>
      </td>
    `;

    tr.querySelector('.btn-view-log').addEventListener('click', () => openLogModal(log));
    tbody.appendChild(tr);
  });

  if (window.lucide) lucide.createIcons();
}

document.getElementById('log-search-input').addEventListener('input', renderLogsTable);
document.getElementById('log-filter-type').addEventListener('change', renderLogsTable);

function openLogModal(log) {
  const content = document.getElementById('log-modal-content');
  let itemsHtml = '';

  if (log.details && Array.isArray(log.details.items)) {
    itemsHtml = `
      <div class="mt-3">
        <p class="font-semibold text-slate-700 mb-2">รายการหัวข้อที่ประเมินและคะแนน:</p>
        <div class="space-y-2">
          ${log.details.items.map(it => `
            <div class="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <span class="text-slate-700">• ${escapeHtml(it.topicLabel)}</span>
              <span class="font-bold text-amber-600 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200">${escapeHtml(it.score)} / ${getEvaluationRules().maxScore}</span>
            </div>
          `).join('')}
        </div>
        <div class="mt-3 p-3 bg-blue-50/70 rounded-xl border border-blue-100">
          <span class="text-xs text-blue-600 font-semibold block">ข้อเสนอแนะเพิ่มเติม:</span>
          <p class="text-slate-700 mt-0.5">${escapeHtml(log.details.comment || '-')}</p>
        </div>
      </div>
    `;
  }

  content.innerHTML = `
    <div class="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
      <div>
        <span class="text-slate-400 block">ผู้ดำเนินการ</span>
        <span class="font-semibold text-slate-800 text-sm">${escapeHtml(log.fullName || '-')} (${escapeHtml(log.role || 'user')})</span>
      </div>
      <div>
        <span class="text-slate-400 block">แผนก / ตำแหน่ง</span>
        <span class="font-semibold text-slate-800 text-sm">${escapeHtml(log.department || '-')}</span>
      </div>
      <div>
        <span class="text-slate-400 block">วัน-เวลาที่บันทึก</span>
        <span class="font-medium text-slate-700">${escapeHtml(formatThaiDateTime(log.createdAt || log.clientTimestamp))}</span>
      </div>
      <div>
        <span class="text-slate-400 block">ประเภทกิจกรรม</span>
        <span class="font-medium text-blue-600">${escapeHtml(log.actionType)}</span>
      </div>
    </div>
    <div>
      <span class="text-xs text-slate-400 block">สรุปรายการ</span>
      <p class="font-medium text-slate-800">${escapeHtml(log.actionLabel || '')}</p>
    </div>
    ${itemsHtml}
  `;

  document.getElementById('log-detail-modal').classList.remove('hidden');
}

document.getElementById('close-log-modal').addEventListener('click', () => {
  document.getElementById('log-detail-modal').classList.add('hidden');
});

document.getElementById('btn-export-csv').addEventListener('click', () => {
  if (allLogs.length === 0) {
    showToast('ไม่มีข้อมูลสำหรับ Export', 'error');
    return;
  }

  const headers = ['Timestamp', 'Full Name', 'Role', 'Department', 'Action Type', 'Summary', 'Details'];
  const rows = allLogs.map(log => {
    const timeStr = formatThaiDateTime(log.createdAt || log.clientTimestamp);
    const detailStr = log.details && log.details.items
      ? log.details.items.map(i => `${i.topicLabel}: ${i.score}`).join(' | ') + ` (Comment: ${log.details.comment || '-'})`
      : JSON.stringify(log.details || {});

    return [timeStr, log.fullName, log.role || 'user', log.department, log.actionType, log.actionLabel, detailStr]
      .map(val => `"${String(val || '').replace(/"/g, '""')}"`)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `evaluation_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  showToast('ดาวน์โหลดไฟล์ CSV เรียบร้อยแล้ว');
});

// ==================== 10. TAB NAVIGATION ====================
function switchTab(tabName) {
  if (tabName === 'admin' && !isAdmin()) {
    showToast('เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่เข้าถึงหน้านี้ได้', 'error');
    return;
  }

  document.querySelectorAll('.nav-tab').forEach(btn => {
    if (btn.dataset.tab === tabName) {
      btn.classList.add('tab-active');
      btn.classList.remove('text-slate-500');
    } else {
      btn.classList.remove('tab-active');
      btn.classList.add('text-slate-500');
    }
  });

  document.querySelectorAll('.tab-content').forEach(sec => {
    if (sec.id === `tab-${tabName}`) {
      sec.classList.remove('hidden');
    } else {
      sec.classList.add('hidden');
    }
  });

  if (tabName === 'admin') {
    loadAdminUsers().catch(error => showToast(error.message, 'error'));
  }
  if (tabName === 'form3') {
    openForm3Tab().catch(error => showToast(error.message, 'error'));
  }
}

document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ผูกโมดูลแบบประเมิน (แบบที่ ๓) เข้ากับ app shell
initEvaluationFormForm3({
  showToast,
  isAdmin,
  getUserProfile: () => userProfile,
  getEvaluationRules,
  onAdminNotification: handleAdminRealtimeNotification
});
