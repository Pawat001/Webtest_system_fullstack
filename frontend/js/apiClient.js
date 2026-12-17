const API_BASE = '/api';

function authHeaders(extraHeaders) {
  const sessionToken = sessionStorage.getItem('active_session_token');
  return {
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    ...(extraHeaders || {})
  };
}

function handleAuthFailure(response, endpoint) {
  if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/logout') {
    sessionStorage.removeItem('active_user');
    sessionStorage.removeItem('active_session_token');
    window.dispatchEvent(new Event('auth-expired'));
  }
}

export async function apiRequest(endpoint, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...authHeaders(options.headers)
  };

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  let data = {};
  try {
    data = await response.json();
  } catch (_) {
    data = {};
  }

  if (!response.ok) {
    handleAuthFailure(response, endpoint);
    throw new Error(data.error || `เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ (${response.status})`);
  }

  return data;
}

// อัปโหลดไฟล์ (multipart/form-data) — ห้ามตั้ง Content-Type เอง ให้ browser ใส่ boundary ให้อัตโนมัติ
export async function apiUpload(endpoint, formData) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: authHeaders(),
    body: formData
  });

  let data = {};
  try {
    data = await response.json();
  } catch (_) {
    data = {};
  }

  if (!response.ok) {
    handleAuthFailure(response, endpoint);
    throw new Error(data.error || `อัปโหลดไฟล์ไม่สำเร็จ (${response.status})`);
  }

  return data;
}

// ดาวน์โหลดไฟล์แนบที่ต้องยืนยันตัวตน (PDF/ภาพ) — คืน blob URL สำหรับเปิด/แสดงผล
export async function apiFetchBlobUrl(endpoint) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: authHeaders()
  });

  if (!response.ok) {
    handleAuthFailure(response, endpoint);
    let message = `ไม่สามารถเปิดไฟล์ได้ (${response.status})`;
    try {
      const data = await response.json();
      if (data && data.error) message = data.error;
    } catch (_) {
      /* ไม่ใช่ JSON */
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}
