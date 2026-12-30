const API = {
  async request(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...options.headers },
      credentials: 'same-origin',
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },

  get: (url) => API.request(url),
  post: (url, body) => API.request(url, { method: 'POST', body: JSON.stringify(body) }),
  put: (url, body) => API.request(url, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (url) => API.request(url, { method: 'DELETE' }),
  async postForm(url, formData) {
    const res = await fetch(url, { method: 'POST', body: formData, credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  },
};

function demandBadge(level) {
  const cls = {
    Low: 'badge-low',
    Medium: 'badge-medium',
    High: 'badge-high',
    'Very High': 'badge-very-high',
  }[level] || 'badge-medium';
  return `<span class="badge ${cls}">${level}</span>`;
}

function showAlert(containerId, message, type = 'error') {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = `<div class="alert alert-${type}">${message}</div>`;
  setTimeout(() => { el.innerHTML = ''; }, 5000);
}

async function checkAuth() {
  try {
    return await API.get('/api/auth/me');
  } catch {
    return null;
  }
}

async function logout() {
  await API.post('/api/auth/logout');
  window.location.href = '/login.html';
}

function requireAuthPage(allowedRoles) {
  checkAuth().then((user) => {
    if (!user) {
      window.location.href = '/login.html';
      return;
    }
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      if (user.role === 'admin') window.location.href = '/admin.html';
      else if (user.role === 'staff') window.location.href = '/staff.html';
      else window.location.href = '/dashboard.html';
      return;
    }
    const nameEl = document.getElementById('userName');
    if (nameEl) nameEl.textContent = user.name;
    window.__currentUser = user;
    if (window.onAuthReady) window.onAuthReady(user);
  });
}
