// Initialize Lucide icons
if (window.lucide) lucide.createIcons();

const API_BASE = '/api';

// ==================== 1. APP STATE ====================
let userProfile = {
  uid: '',
  fullName: '',
  department: '',
  email: '',
  photoURL: ''
};

let topics = [];
let allLogs = [];
let allEvaluations = [];
let barChartInstance = null;
let doughnutChartInstance = null;

// ==================== 2. API HELPER ====================
async function apiRequest(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์');
  }
  return data;
}

// ==================== 3. UI HELPERS ====================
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
  }, 3200);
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

// ==================== 4. AUTH & SESSION ====================
document.getElementById('custom-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fullName = document.getElementById('login-fullname').value.trim();
  const department = document.getElementById('login-department').value.trim();
  if (!fullName || !department) return;

  try {
    showLoading('กำลังเข้าสู่ระบบผ่าน Backend API...');
    const { user } = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ fullName, department })
    });

    userProfile = user;
    sessionStorage.setItem('active_user', JSON.stringify(userProfile));
    await enterAppShell();
    showToast(`เข้าสู่ระบบสำเร็จ: ${userProfile.fullName}`);
  } catch (error) {
    console.error(error);
    showToast(error.message, 'error');
  } finally {
    hideLoading();
  }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  try {
    await apiRequest('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ user: userProfile })
    });
  } catch (err) {
    console.error(err);
  } finally {
    sessionStorage.removeItem('active_user');
    userProfile = { uid: '', fullName: '', department: '', email: '', photoURL: '' };
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    showToast('ออกจากระบบเรียบร้อยแล้ว');
  }
});

// กู้คืน Session หากรีเฟรชหน้าเว็บ
window.addEventListener('DOMContentLoaded', async () => {
  const saved = sessionStorage.getItem('active_user');
  if (saved) {
    try {
      userProfile = JSON.parse(saved);
      if (userProfile && userProfile.uid) {
        await enterAppShell();
      }
    } catch (e) {
      sessionStorage.removeItem('active_user');
    }
  }
});

async function enterAppShell() {
  const topicRes = await apiRequest('/topics');
  topics = topicRes.topics || [];
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  updateUserUI();
  renderBulletTopics();
  renderScoringForm();
  await refreshData();
}

function updateUserUI() {
  document.getElementById('nav-user-name').textContent = userProfile.fullName;
  document.getElementById('nav-user-dept').textContent = userProfile.department;
  document.getElementById('form-evaluator-label').textContent = `${userProfile.fullName} (${userProfile.department})`;
  const avatarUrl = userProfile.photoURL || `https://ui-avatars.com/api/?name=${encodeURIComponent(userProfile.fullName)}&background=2563eb&color=fff`;
  document.getElementById('nav-user-avatar').src = avatarUrl;
}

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

// ==================== 5. BULLET TOPICS & SCORING LOGIC ====================
function renderBulletTopics() {
  const container = document.getElementById('bullet-topics-list');
  container.innerHTML = '';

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

document.getElementById('btn-add-topic').addEventListener('click', async () => {
  const input = document.getElementById('new-topic-input');
  const val = input.value.trim();
  if (!val) {
    showToast('กรุณาระบุชื่อหัวข้อประเมินก่อนเพิ่ม', 'error');
    return;
  }

  try {
    const { topic } = await apiRequest('/topics', {
      method: 'POST',
      body: JSON.stringify({ label: val })
    });
    topics.push(topic);
    input.value = '';
    renderBulletTopics();
    renderScoringForm();
    showToast(`เพิ่มหัวข้อ "${val}" เรียบร้อยแล้ว`);
  } catch (error) {
    showToast(error.message, 'error');
  }
});

function renderScoringForm() {
  const container = document.getElementById('scoring-items-container');
  const selectedTopics = topics.filter(t => t.selected);

  if (selectedTopics.length === 0) {
    container.innerHTML = `
      <div class="text-center py-10 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
        <p class="text-slate-500 text-sm font-medium">ยังไม่ได้เลือกหัวข้อประเมิน</p>
        <p class="text-xs text-slate-400 mt-1">กรุณาติ๊กเลือกหัวข้อ Bullet ทางด้านซ้ายเพื่อเริ่มให้คะแนน</p>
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

    let starsHtml = '';
    for (let s = 1; s <= 5; s++) {
      const active = s <= topic.score;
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
          <p class="text-xs text-slate-500 mt-0.5">ระดับคะแนน: <span class="font-semibold text-amber-600">${scoreLabels[topic.score]}</span></p>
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
  if (selectedTopics.length === 0) {
    document.getElementById('live-average-score').textContent = '0.00';
    return;
  }
  const sum = selectedTopics.reduce((acc, t) => acc + t.score, 0);
  const avg = (sum / selectedTopics.length).toFixed(2);
  document.getElementById('live-average-score').textContent = avg;
}

document.getElementById('btn-reset-form').addEventListener('click', () => {
  topics.forEach(t => t.score = 5);
  document.getElementById('evaluation-comment').value = '';
  renderScoringForm();
  showToast('รีเซ็ตคะแนนเป็นค่าเริ่มต้นแล้ว');
});

document.getElementById('evaluation-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const selectedTopics = topics.filter(t => t.selected);
  if (selectedTopics.length === 0) {
    showToast('กรุณาเลือกหัวข้อประเมินอย่างน้อย 1 หัวข้อ', 'error');
    return;
  }

  const comment = document.getElementById('evaluation-comment').value.trim();
  const items = selectedTopics.map(t => ({
    topicId: t.id,
    topicLabel: t.label,
    score: t.score
  }));

  const totalScore = items.reduce((sum, item) => sum + item.score, 0);
  const averageScore = parseFloat((totalScore / items.length).toFixed(2));

  try {
    showLoading('กำลังส่งข้อมูลไปยัง Server...');
    await apiRequest('/evaluations', {
      method: 'POST',
      body: JSON.stringify({
        uid: userProfile.uid,
        evaluatorName: userProfile.fullName,
        department: userProfile.department,
        items,
        totalScore,
        averageScore,
        topicCount: items.length,
        comment: comment || '-'
      })
    });

    await refreshData();
    document.getElementById('evaluation-comment').value = '';
    showToast('บันทึกผลการประเมินลง Server เรียบร้อยแล้ว!');
    switchTab('summary');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    hideLoading();
  }
});

// ==================== 6. ANALYTICS & DASHBOARD ====================
async function refreshData() {
  const data = await apiRequest('/data');
  allEvaluations = data.evaluations || [];
  allLogs = data.audit_logs || [];
  document.getElementById('log-badge').textContent = allLogs.length;
  renderSummaryDashboard();
  renderLogsTable();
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
    updateCharts([], [0, 0, 0, 0, 0]);
    return;
  }

  const sumAvg = allEvaluations.reduce((acc, ev) => acc + (ev.averageScore || 0), 0);
  document.getElementById('stat-overall-avg').textContent = (sumAvg / totalSubs).toFixed(2);

  const uniqueNames = new Set(allEvaluations.map(ev => ev.evaluatorName));
  document.getElementById('stat-unique-users').textContent = uniqueNames.size.toLocaleString();

  const topicStatsMap = Object.create(null);
  const scoreCounts = [0, 0, 0, 0, 0];

  allEvaluations.forEach(ev => {
    (ev.items || []).forEach(item => {
      if (!topicStatsMap[item.topicLabel]) {
        topicStatsMap[item.topicLabel] = { label: item.topicLabel, count: 0, totalScore: 0 };
      }
      topicStatsMap[item.topicLabel].count += 1;
      topicStatsMap[item.topicLabel].totalScore += item.score;

      if (item.score >= 1 && item.score <= 5) {
        scoreCounts[item.score - 1] += 1;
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
    if (t.avg >= 4.5) {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">ดีมาก (Excellent)</span>';
    } else if (t.avg >= 3.5) {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">ดี (Good)</span>';
    } else if (t.avg >= 2.5) {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-700">ปานกลาง (Fair)</span>';
    } else {
      badgeHtml = '<span class="px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700">ควรปรับปรุง (Needs Work)</span>';
    }

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-5 font-medium text-slate-800">• ${escapeHtml(t.label)}</td>
      <td class="py-3.5 px-5 text-center text-slate-600">${t.count} ครั้ง</td>
      <td class="py-3.5 px-5 text-center font-bold text-blue-600">${t.avg.toFixed(2)} / 5.00</td>
      <td class="py-3.5 px-5">${badgeHtml}</td>
    `;
    tbody.appendChild(tr);
  });

  updateCharts(topicStatsArr, scoreCounts);
}

function updateCharts(topicStatsArr, scoreCounts) {
  if (!window.Chart) return;
  const barCtx = document.getElementById('topicBarChart').getContext('2d');
  if (barChartInstance) barChartInstance.destroy();

  barChartInstance = new Chart(barCtx, {
    type: 'bar',
    data: {
      labels: topicStatsArr.map(t => t.label.length > 25 ? t.label.substring(0, 25) + '...' : t.label),
      datasets: [{
        label: 'คะแนนเฉลี่ย (เต็ม 5)',
        data: topicStatsArr.map(t => t.avg),
        backgroundColor: '#2563eb',
        borderRadius: 8,
        maxBarThickness: 42
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { beginAtZero: true, max: 5, ticks: { stepSize: 1 } } },
      plugins: { legend: { display: false } }
    }
  });

  const doughnutCtx = document.getElementById('scoreDoughnutChart').getContext('2d');
  if (doughnutChartInstance) doughnutChartInstance.destroy();

  doughnutChartInstance = new Chart(doughnutCtx, {
    type: 'doughnut',
    data: {
      labels: ['1 ดาว', '2 ดาว', '3 ดาว', '4 ดาว', '5 ดาว'],
      datasets: [{
        data: scoreCounts,
        backgroundColor: ['#ef4444', '#f97316', '#eab308', '#3b82f6', '#10b981'],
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

// ==================== 7. LOGS TABLE & CSV EXPORT ====================
function renderLogsTable() {
  const tbody = document.getElementById('logs-table-body');
  const searchQuery = document.getElementById('log-search-input').value.toLowerCase().trim();
  const filterType = document.getElementById('log-filter-type').value;

  const filtered = allLogs.filter(log => {
    const matchType = filterType === 'ALL' || log.actionType === filterType;
    const textToSearch = `${log.fullName || ''} ${log.department || ''} ${log.actionLabel || ''}`.toLowerCase();
    const matchSearch = !searchQuery || textToSearch.includes(searchQuery);
    return matchType && matchSearch;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="py-8 text-center text-slate-400">ไม่พบข้อมูล Log ที่ตรงกับเงื่อนไข</td></tr>`;
    return;
  }

  tbody.innerHTML = '';
  filtered.forEach(log => {
    const isEval = log.actionType === 'SUBMIT_EVALUATION';
    const badgeClass = isEval
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : (log.actionType === 'LOGIN' ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-700 border-slate-200');

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50 transition';
    tr.innerHTML = `
      <td class="py-3.5 px-4 text-xs text-slate-500 whitespace-nowrap">${escapeHtml(formatThaiDateTime(log.createdAt || log.clientTimestamp))}</td>
      <td class="py-3.5 px-4 font-semibold text-slate-800 whitespace-nowrap">${escapeHtml(log.fullName || '-')}</td>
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
              <span class="font-bold text-amber-600 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200">${escapeHtml(it.score)} / 5</span>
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
        <span class="font-semibold text-slate-800 text-sm">${escapeHtml(log.fullName || '-')}</span>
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

  const headers = ['Timestamp', 'Full Name', 'Department', 'Action Type', 'Summary', 'Details'];
  const rows = allLogs.map(log => {
    const timeStr = formatThaiDateTime(log.createdAt || log.clientTimestamp);
    const detailStr = log.details && log.details.items
      ? log.details.items.map(i => `${i.topicLabel}: ${i.score}`).join(' | ') + ` (Comment: ${log.details.comment || '-'})`
      : JSON.stringify(log.details || {});

    return [timeStr, log.fullName, log.department, log.actionType, log.actionLabel, detailStr]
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

// ==================== 8. TAB NAVIGATION ====================
function switchTab(tabName) {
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
}

document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
