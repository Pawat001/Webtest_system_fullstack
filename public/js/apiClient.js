const API_BASE = '/api';

export async function apiRequest(endpoint, options = {}) {
  const sessionToken = sessionStorage.getItem('active_session_token');

  const headers = {
    'Content-Type': 'application/json',
    ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
    ...(options.headers || {})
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
    if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/logout') {
      sessionStorage.removeItem('active_user');
      sessionStorage.removeItem('active_session_token');
      window.dispatchEvent(new Event('auth-expired'));
    }
    throw new Error(data.error || `เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ (${response.status})`);
  }

  return data;
}
