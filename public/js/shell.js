const API_BASE_READY = typeof API !== 'undefined';

function initials(name) {
  const parts = String(name || 'U').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join('') || 'U';
}

function activateTab(id) {
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === id));
  document.querySelectorAll('.tab-content').forEach((panel) => panel.classList.toggle('active', panel.id === id));
}
window.activateTab = activateTab;

function shellRole() {
  if (document.body.dataset.shell) return document.body.dataset.shell;
  if (location.pathname.endsWith('admin.html')) return 'admin';
  if (location.pathname.endsWith('staff.html')) return 'staff';
  if (location.pathname.endsWith('dashboard.html')) return 'user';
  return '';
}

function navItems(role) {
  if (role === 'admin') {
    return [
      ['dashboard', 'Admin Dashboard', 'analytics'],
      ['users', 'User Management', 'users'],
      ['stations', 'Fuel Station Management', 'stations'],
      ['prices', 'Fuel Price Management', 'prices'],
      ['analytics', 'Demand Analytics', 'analytics'],
      ['chatbot', 'Chatbot Knowledge', 'chatbot'],
      ['notifications', 'Notifications', 'notifications'],
      ['profile', 'My Profile', 'profile'],
      ['settings', 'Account Settings', 'settings'],
    ];
  }
  if (role === 'staff') {
    return [
      ['dashboard', 'Dashboard', 'dashboard'],
      ['station', 'Fuel Station Management', 'station'],
      ['queue', 'Queue Management', 'queue'],
      ['availability', 'Fuel Availability', 'availability'],
      ['notifications', 'Notifications', 'notifications'],
      ['profile', 'My Profile', 'profile'],
      ['settings', 'Account Settings', 'settings'],
    ];
  }
  return [
    ['dashboard', 'Dashboard', 'calculator'],
    ['prediction', 'Fuel Demand Prediction', 'prediction'],
    ['recommend', 'Fuel Station Recommendations', 'recommend'],
    ['calculator', 'Fuel Calculator', 'calculator'],
    ['cost', 'Fuel Cost Estimator', 'cost'],
    ['prices', 'Fuel Prices', 'prices'],
    ['weather', 'Weather', 'weather'],
    ['chatbot', 'Chatbot', 'chatbot'],
    ['profile', 'My Profile', 'profile'],
    ['settings', 'Account Settings', 'settings'],
    ['notifications', 'Notifications', 'notifications'],
  ];
}

function icon(name) {
  const paths = {
    dashboard: 'M4 10h6V4H4v6zm10 0h6V4h-6v6zM4 20h6v-6H4v6zm10 0h6v-6h-6v6z',
    prediction: 'M4 16l5-5 4 4 7-8',
    recommend: 'M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11z',
    calculator: 'M7 3h10v18H7zM9 7h6M9 11h2M13 11h2M9 15h2M13 15h2',
    cost: 'M12 3v18M16 7H9a3 3 0 000 6h6a3 3 0 010 6H8',
    prices: 'M4 7h16M4 12h16M4 17h10',
    weather: 'M7 16a4 4 0 01.5-8 5 5 0 019.6-1.5A3.5 3.5 0 0117 16H7z',
    chatbot: 'M5 16l-1 4 4-1a8 8 0 10-3-3z',
    users: 'M16 19v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M12 11a3 3 0 100-6 3 3 0 000 6z',
    stations: 'M4 20V9l8-5 8 5v11H4z',
    analytics: 'M4 19V9M10 19V5M16 19v-7M22 19H2',
    notifications: 'M6 16V11a6 6 0 1112 0v5l2 2H4l2-2z',
    profile: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 20a8 8 0 0116 0',
    settings: 'M12 15a3 3 0 100-6 3 3 0 000 6z',
    queue: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    availability: 'M5 13l4 4L19 7',
    logout: 'M9 6H5v12h4M10 12h9M16 9l3 3-3 3',
    station: 'M4 20V9l8-5 8 5v11H4z',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.dashboard}"/></svg>`;
}

function profilePanelHtml() {
  return `
    <div id="profile" class="tab-content shell-panel">
      <div class="account-card profile-header">
        <div class="profile-photo-wrap">
          <img id="profilePhoto" class="profile-photo" alt="" hidden>
          <div id="profileFallback" class="profile-fallback">U</div>
          <div class="profile-photo-actions">
            <label class="btn btn-primary btn-sm" for="profilePhotoInput">Upload photo</label>
            <input id="profilePhotoInput" type="file" accept="image/jpeg,image/png,image/webp" hidden>
            <button type="button" id="removePhotoBtn" class="btn btn-outline btn-sm">Remove photo</button>
          </div>
        </div>
        <div class="profile-main">
          <div class="profile-title-row">
            <h2 id="profileName">Profile</h2>
            <span id="profileVerified" class="verify-badge">Verified</span>
          </div>
          <p id="profileEmail" class="profile-email"></p>
          <dl class="profile-facts">
            <div><dt>Phone</dt><dd id="profilePhone">Not added</dd></div>
            <div><dt>Role</dt><dd id="profileRole"></dd></div>
            <div><dt>Vehicle type</dt><dd id="profileVehicle"></dd></div>
            <div><dt>Vehicle model</dt><dd id="profileModel">Not added</dd></div>
            <div><dt>Account created</dt><dd id="profileCreated"></dd></div>
          </dl>
          <div class="profile-actions">
            <button type="button" id="editProfileBtn" class="btn btn-primary">Edit Profile</button>
            <button type="button" id="changePasswordBtn" class="btn btn-outline">Change Password</button>
            <button type="button" id="accountSettingsBtn" class="btn btn-outline">Account Settings</button>
          </div>
        </div>
      </div>
      <form id="profileForm" class="account-card" hidden>
        <h3>Edit profile</h3>
        <div class="profile-form-grid">
          <div class="form-group"><label for="profileNameInput">Full Name</label><input id="profileNameInput" class="form-control" required maxlength="100"></div>
          <div class="form-group"><label for="profilePhoneInput">Phone Number</label><input id="profilePhoneInput" class="form-control" maxlength="20" placeholder="07XXXXXXXX"></div>
          <div class="form-group"><label for="profileVehicleInput">Vehicle Type</label><select id="profileVehicleInput" class="form-control"></select></div>
          <div class="form-group"><label for="profileModelInput">Vehicle Model</label><input id="profileModelInput" class="form-control" maxlength="100" placeholder="Vehicle model"></div>
        </div>
        <div class="profile-actions">
          <button type="submit" class="btn btn-primary">Save Profile</button>
          <button type="button" id="cancelProfileBtn" class="btn btn-outline">Cancel</button>
        </div>
        <p id="profileStatus" class="account-status"></p>
      </form>
    </div>`;
}

function settingsExtrasHtml() {
  return `
    <div class="account-card" id="emailChangeCard">
      <h3>Email verification</h3>
      <p id="emailStatusText"></p>
      <form id="emailChangeForm">
        <div class="form-group"><label for="newEmail">New email address</label><input id="newEmail" type="email" class="form-control" required></div>
        <div class="form-group"><label for="emailCurrentPassword">Current password</label><input id="emailCurrentPassword" type="password" class="form-control" required></div>
        <button type="submit" class="btn btn-primary">Send verification code</button>
      </form>
      <form id="emailVerifyForm">
        <div class="form-group"><label for="emailCode">Verification code</label><input id="emailCode" class="form-control" inputmode="numeric" maxlength="6"></div>
        <button type="submit" class="btn btn-secondary">Confirm new email</button>
      </form>
      <p id="emailChangeStatus" class="account-status"></p>
    </div>
    <div class="account-card">
      <h3>Account security</h3>
      <p>Password changes and email changes require your current password. Security emails are sent through Brevo and are separate from optional fuel alerts. Your role cannot be changed from this page.</p>
    </div>`;
}

function settingsPanelHtml() {
  return `
    <div id="settings" class="tab-content shell-panel">
      <div class="account-card">
        <h2>Change password</h2>
        <form id="passwordForm">
          <div class="form-group"><label for="currentPassword">Current Password</label><input id="currentPassword" type="password" class="form-control" required autocomplete="current-password"></div>
          <div class="form-group"><label for="newPassword">New Password</label><input id="newPassword" type="password" class="form-control" required minlength="8" autocomplete="new-password"></div>
          <div class="form-group"><label for="confirmNewPassword">Confirm New Password</label><input id="confirmNewPassword" type="password" class="form-control" required minlength="8" autocomplete="new-password"></div>
          <p id="passwordFeedback" class="password-feedback"></p>
          <button type="submit" class="btn btn-primary">Update password</button>
        </form>
        <p id="passwordStatus" class="account-status"></p>
      </div>
      <div class="account-card">
        <h2>Email notification preferences</h2>
        <p>Optional alerts stay off until you enable them.</p>
        <form id="preferenceForm">
          <label class="inline-check"><input type="checkbox" id="prefDemand"> Fuel demand email alerts</label>
          <label class="inline-check"><input type="checkbox" id="prefQueue"> Queue update emails</label>
          <label class="inline-check"><input type="checkbox" id="prefAvailability"> Fuel availability emails</label>
          <label class="inline-check"><input type="checkbox" id="prefStationStatus"> Station status emails</label>
          <label class="inline-check"><input type="checkbox" id="prefPrice"> Fuel price update emails</label>
          <label class="inline-check"><input type="checkbox" id="prefSystem"> Other optional system notifications</label>
          <label class="inline-check"><input type="checkbox" id="prefInApp" checked> In-app notifications</label>
          <h3>Station subscriptions</h3>
          <p>Follow one or more stations. Optional emails are sent only for those stations.</p>
          <div id="stationSubscriptionList"></div>
          <button type="submit" class="btn btn-primary">Save preferences</button>
        </form>
        <p id="preferenceStatus" class="account-status"></p>
      </div>
      ${settingsExtrasHtml()}
    </div>`;
}

function notificationsPanelHtml() {
  return `
    <div id="notifications" class="tab-content shell-panel">
      <div class="account-card">
        <div class="notification-head">
          <h2>Notifications</h2>
          <button type="button" id="markAllRead" class="btn btn-outline btn-sm">Mark all read</button>
        </div>
        <div id="notificationList"><p>No notifications yet.</p></div>
      </div>
    </div>`;
}

function ensurePanels() {
  const host = document.querySelector('.container.dashboard') || document.body;
  if (!document.getElementById('profile')) host.insertAdjacentHTML('beforeend', profilePanelHtml());
  if (!document.getElementById('notifications')) host.insertAdjacentHTML('beforeend', notificationsPanelHtml());
  if (!document.getElementById('settings')) host.insertAdjacentHTML('beforeend', settingsPanelHtml());
  else if (!document.getElementById('emailChangeCard')) {
    document.getElementById('settings').insertAdjacentHTML('beforeend', settingsExtrasHtml());
  }
  if (!document.getElementById('accountModal')) {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="accountModal" class="account-modal" hidden>
        <div class="account-modal-card" role="dialog" aria-modal="true" aria-labelledby="accountModalTitle">
          <div id="accountModalIcon" class="modal-icon"></div>
          <h2 id="accountModalTitle"></h2>
          <p id="accountModalMessage"></p>
          <div class="account-modal-actions">
            <button type="button" id="accountModalClose" class="btn btn-primary">Close</button>
            <button type="button" id="accountModalProfile" class="btn btn-outline">Back to profile</button>
          </div>
        </div>
      </div>`);
    document.getElementById('accountModalClose').addEventListener('click', closeAccountModal);
    document.getElementById('accountModalProfile').addEventListener('click', () => {
      closeAccountModal();
      openSection('profile');
    });
  }
}

function closeAccountModal() {
  const modal = document.getElementById('accountModal');
  if (modal) modal.hidden = true;
}

function showAccountModal({ success, title, message, showProfile }) {
  const modal = document.getElementById('accountModal');
  document.getElementById('accountModalTitle').textContent = title;
  document.getElementById('accountModalMessage').textContent = message;
  document.getElementById('accountModalIcon').textContent = success ? '✓' : '!';
  document.getElementById('accountModalIcon').className = 'modal-icon ' + (success ? 'success' : 'error');
  document.getElementById('accountModalProfile').hidden = !showProfile;
  modal.hidden = false;
}

window.submitPasswordForm = async function submitPasswordForm(form) {
  const status = document.getElementById('passwordStatus');
  const feedback = form.querySelector('.password-feedback') || document.getElementById('passwordFeedback');
  const currentPassword = form.querySelector('#currentPassword').value;
  const newPassword = form.querySelector('#newPassword').value;
  const confirmPassword = form.querySelector('#confirmNewPassword').value;
  const strengthError = passwordStrengthMessage(newPassword);
  if (newPassword !== confirmPassword || strengthError) {
    const message = newPassword !== confirmPassword
      ? 'Password and confirmation password do not match.'
      : strengthError;
    if (status) status.textContent = '';
    if (feedback) feedback.textContent = message;
    showAccountModal({ success: false, title: 'Password Update Failed', message });
    return;
  }
  if (feedback) feedback.textContent = '';
  try {
    const result = await API.put('/api/user/password', { currentPassword, newPassword, confirmPassword });
    if (!result.passwordUpdated) {
      showAccountModal({ success: false, title: 'Password Update Failed', message: 'The password was not changed.' });
      return;
    }
    form.reset();
    if (status) status.textContent = '';
    const delivered = result.securityEmail && result.securityEmail.delivered;
    showAccountModal({
      success: true,
      title: 'Password Updated Successfully!',
      showProfile: true,
      message: delivered
        ? 'Your password has been changed successfully. A security notification has been sent to your registered email address.'
        : 'Your password has been changed successfully. The security email could not be sent.',
    });
  } catch (err) {
    if (status) status.textContent = '';
    showAccountModal({ success: false, title: 'Password Update Failed', message: err.message });
  }
};

function setSidebarActive(id) {
  document.querySelectorAll('.sidebar-link').forEach((link) => {
    const active = link.dataset.section === id;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

window.setSidebarActive = setSidebarActive;

function scrollToId(selector) {
  const el = document.querySelector(selector);
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showStaffWork() {
  const work = document.getElementById('staffWork');
  if (work) work.hidden = false;
  document.querySelectorAll('.shell-panel').forEach((panel) => panel.classList.remove('active'));
}

function openSection(id) {
  const role = shellRole();
  if (role === 'user' && id === 'prices') {
    activateTab('calculator');
    scrollToId('#fuelPricesContainer');
    setSidebarActive('prices');
    return;
  }
  if (role === 'user' && id === 'weather') {
    scrollToId('#weatherTemp');
    setSidebarActive('weather');
    return;
  }
  if (role === 'user' && id === 'cost') {
    activateTab('calculator');
    scrollToId('#fuelCostResult');
    setSidebarActive('cost');
    return;
  }
  if (role === 'staff' && id === 'dashboard') {
    showStaffWork();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setSidebarActive('dashboard');
    return;
  }
  if (role === 'staff' && (id === 'queue' || id === 'station' || id === 'availability')) {
    showStaffWork();
    scrollToId(id === 'queue' ? '#queueCard' : '#stationCard');
    setSidebarActive(id);
    return;
  }
  if (id === 'dashboard') {
    const first = document.querySelector('.tab');
    if (first) activateTab(first.dataset.tab);
    showStaffWork();
    setSidebarActive('dashboard');
    return;
  }
  const target = id === 'settings' ? 'settings'
    : id === 'stations' ? 'manageStations'
    : id === 'prices' ? 'fuelPrices'
    : id;
  if (document.getElementById(target)) {
    if (document.getElementById('staffWork')) document.getElementById('staffWork').hidden = true;
    activateTab(target);
    setSidebarActive(id);
    const panel = document.getElementById(target);
    if (panel && panel.classList.contains('shell-panel')) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}
window.openSection = openSection;

function renderSidebar(profile) {
  let aside = document.getElementById('appSidebar');
  if (!aside) {
    const frame = document.createElement('div');
    frame.className = 'app-frame';
    const main = document.querySelector('.container.dashboard');
    aside = document.createElement('aside');
    aside.id = 'appSidebar';
    aside.className = 'app-sidebar';
    aside.setAttribute('aria-label', 'Main navigation');
    if (main && main.parentNode) {
      main.parentNode.insertBefore(frame, main);
      frame.appendChild(aside);
      frame.appendChild(main);
    }
  }
  const role = shellRole();
  const photo = profile && profile.profilePhoto
    ? `<img src="${profile.profilePhoto}" alt="" class="sidebar-photo">`
    : `<div class="sidebar-fallback">${initials(profile && profile.name)}</div>`;
  const links = navItems(role).map(([id, label, iconName]) =>
    `<button type="button" class="sidebar-link" data-section="${id}">${icon(iconName)}<span>${label}</span></button>`
  ).join('');
  aside.innerHTML = `
    <div class="sidebar-brand">
      <img src="/images/logo.png" alt="" class="sidebar-logo">
      <div><strong>FuelNet</strong><span>Negombo</span></div>
    </div>
    <div class="sidebar-user">${photo}<div><strong id="sidebarName">${profile ? profile.name : ''}</strong><span>${role}</span></div></div>
    <nav>${links}</nav>
    <button type="button" class="sidebar-link sidebar-logout" id="sidebarLogout">${icon('logout')}<span>Logout</span></button>
    <button type="button" id="sidebarCollapse" class="sidebar-collapse">Collapse</button>`;
  aside.querySelectorAll('[data-section]').forEach((button) => {
    button.addEventListener('click', () => {
      openSection(button.dataset.section);
      document.body.classList.remove('sidebar-open');
    });
  });
  document.getElementById('sidebarLogout').addEventListener('click', logout);
  document.getElementById('sidebarCollapse').addEventListener('click', () => {
    document.body.classList.toggle('sidebar-collapsed');
  });
}

function applyPhoto(profile) {
  const img = document.getElementById('profilePhoto');
  const fallback = document.getElementById('profileFallback');
  if (!img || !fallback) return;
  if (profile.profilePhoto) {
    img.hidden = false;
    img.src = profile.profilePhoto;
    fallback.hidden = true;
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    fallback.hidden = false;
    fallback.textContent = initials(profile.name);
  }
  document.querySelectorAll('.admin-avatar').forEach((avatar) => {
    avatar.textContent = '';
    if (profile.profilePhoto) {
      const photo = document.createElement('img');
      photo.src = profile.profilePhoto;
      photo.alt = '';
      avatar.appendChild(photo);
    } else {
      avatar.textContent = initials(profile.name);
    }
  });
}

function fillProfile(profile) {
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set('profileName', profile.name);
  set('profileEmail', profile.email);
  set('profilePhone', profile.phone || 'Not added');
  set('profileRole', profile.role);
  set('profileVehicle', profile.vehicleType || '');
  set('profileModel', profile.vehicleModel || 'Not added');
  set('profileVerified', profile.emailVerified ? 'Verified' : 'Not verified');
  const verified = document.getElementById('profileVerified');
  if (verified) verified.classList.toggle('unverified', !profile.emailVerified);
  set('profileCreated', profile.createdAt ? new Date(profile.createdAt).toLocaleString() : 'Not available');
  const nameInput = document.getElementById('profileNameInput');
  if (nameInput) nameInput.value = profile.name || '';
  const phoneInput = document.getElementById('profilePhoneInput');
  if (phoneInput) phoneInput.value = profile.phone || '';
  const modelInput = document.getElementById('profileModelInput');
  if (modelInput) modelInput.value = profile.vehicleModel || '';
  const emailStatus = document.getElementById('emailStatusText');
  if (emailStatus) {
    emailStatus.textContent = profile.emailVerified
      ? `Verified address: ${profile.email}`
      : `Unverified address: ${profile.email}`;
    if (profile.pendingEmail) emailStatus.textContent += ` A code was sent to ${profile.pendingEmail}.`;
  }
  applyPhoto(profile);
  const nameEl = document.getElementById('userName');
  if (nameEl) nameEl.textContent = profile.name;
}

async function loadVehicleOptions(selected) {
  const select = document.getElementById('profileVehicleInput');
  if (!select || select.options.length) {
    if (select && selected) select.value = selected;
    return;
  }
  const types = await API.get('/api/user/vehicle-types');
  select.innerHTML = types.map((type) => `<option value="${type}">${type}</option>`).join('');
  if (selected) select.value = selected;
}

async function loadNotifications() {
  const list = document.getElementById('notificationList');
  const rows = await API.get('/api/user/notifications');
  const badge = document.getElementById('notificationCount');
  if (badge) {
    const unread = rows.filter((item) => !item.read).length;
    badge.hidden = unread === 0;
    badge.textContent = unread > 9 ? '9+' : String(unread);
  }
  if (!list) return;
  if (!rows.length) {
    list.textContent = 'No notifications yet.';
    return;
  }
  list.innerHTML = '';
  rows.forEach((item) => {
    const article = document.createElement('article');
    article.className = 'notice-item' + (item.read ? '' : ' unread');
    const title = document.createElement('strong');
    title.textContent = item.title;
    const body = document.createElement('p');
    body.textContent = item.body;
    const time = document.createElement('time');
    time.textContent = item.createdAt ? new Date(item.createdAt).toLocaleString() : '';
    article.appendChild(title);
    article.appendChild(time);
    article.appendChild(body);
    if (item.link) {
      const open = document.createElement('a');
      open.href = item.link;
      open.textContent = 'Open';
      article.appendChild(open);
    }
    if (!item.read) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-outline btn-sm';
      button.textContent = 'Mark read';
      button.addEventListener('click', async () => {
        await API.put(`/api/user/notifications/${item.id}/read`);
        loadNotifications();
      });
      article.appendChild(button);
    }
    list.appendChild(article);
  });
}

function applyPreferenceForm(data) {
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(value);
  };
  set('prefDemand', data.fuelDemandAlerts);
  set('prefQueue', data.queueAlerts);
  set('prefPrice', data.priceAlerts);
  set('prefSystem', data.systemNotifications);
  set('prefAvailability', data.availabilityAlerts);
  set('prefStationStatus', data.stationStatusAlerts);
  set('prefInApp', data.inAppNotifications !== false);
}

function preferencePayload() {
  const box = (id) => Boolean(document.getElementById(id) && document.getElementById(id).checked);
  return {
    fuelDemandAlerts: box('prefDemand'),
    queueAlerts: box('prefQueue'),
    priceAlerts: box('prefPrice'),
    systemNotifications: box('prefSystem'),
    availabilityAlerts: box('prefAvailability'),
    stationStatusAlerts: box('prefStationStatus'),
    inAppNotifications: box('prefInApp'),
  };
}

async function loadStationSubscriptions() {
  const host = document.getElementById('stationSubscriptionList');
  if (!host || host.dataset.loaded) return;
  const [stations, selected] = await Promise.all([
    API.get('/api/stations'),
    API.get('/api/user/station-subscriptions'),
  ]);
  host.innerHTML = '';
  stations.forEach((station) => {
    const label = document.createElement('label');
    label.className = 'inline-check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = station.station_id;
    input.checked = selected.includes(station.station_id);
    label.appendChild(input);
    label.append(` ${station.station_name}`);
    host.appendChild(label);
  });
  host.dataset.loaded = '1';
}

async function saveStationSubscriptions() {
  const host = document.getElementById('stationSubscriptionList');
  if (!host) return;
  const stationIds = [...host.querySelectorAll('input:checked')].map((input) => Number(input.value));
  await API.put('/api/user/station-subscriptions', { stationIds });
}

window.applyPreferenceForm = applyPreferenceForm;
window.preferencePayload = preferencePayload;
window.loadStationSubscriptions = loadStationSubscriptions;
window.saveStationSubscriptions = saveStationSubscriptions;

async function refreshAccount() {
  if (!API_BASE_READY || !shellRole()) return;
  const profile = await API.get('/api/user/profile');
  fillProfile(profile);
  renderSidebar(profile);
  await loadVehicleOptions(profile.vehicleType);
  await loadNotifications();
  const prefs = document.getElementById('prefDemand');
  if (prefs && !prefs.dataset.bound) {
    prefs.dataset.bound = '1';
    const data = await API.get('/api/user/notification-preferences');
    applyPreferenceForm(data);
    await loadStationSubscriptions();
  }
}

function passwordStrengthMessage(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password must be 72 characters or fewer.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must include at least one letter and one number.';
  return '';
}

function enhancePasswordForm(form) {
  if (!form || form.dataset.enhanced) return;
  form.dataset.enhanced = '1';
  form.querySelectorAll('input[type="password"]').forEach((input) => {
    const wrap = document.createElement('div');
    wrap.className = 'password-field';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'password-toggle';
    toggle.textContent = 'Show';
    toggle.setAttribute('aria-label', 'Show password');
    toggle.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      toggle.textContent = showing ? 'Show' : 'Hide';
      toggle.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    });
    wrap.appendChild(toggle);
  });
  if (!form.querySelector('.password-feedback')) {
    const feedback = document.createElement('p');
    feedback.className = 'password-feedback';
    const submit = form.querySelector('button[type="submit"]');
    form.insertBefore(feedback, submit);
  }
  const next = form.querySelector('#newPassword');
  const confirm = form.querySelector('#confirmNewPassword');
  const feedback = form.querySelector('.password-feedback');
  const updateFeedback = () => {
    if (!feedback || !next) return;
    if (!next.value && !(confirm && confirm.value)) {
      feedback.textContent = '';
      return;
    }
    const strength = passwordStrengthMessage(next.value);
    if (strength) feedback.textContent = strength;
    else if (confirm && confirm.value && confirm.value !== next.value) feedback.textContent = 'Confirmation does not match.';
    else feedback.textContent = 'Password strength looks good.';
  };
  if (next) next.addEventListener('input', updateFeedback);
  if (confirm) confirm.addEventListener('input', updateFeedback);
  updateFeedback();
}

function bindAccountForms() {
  const profileForm = document.getElementById('profileForm');
  const editBtn = document.getElementById('editProfileBtn');
  if (editBtn && profileForm && !profileForm.dataset.bound) {
    profileForm.dataset.bound = '1';
    editBtn.addEventListener('click', () => { profileForm.hidden = false; });
    const cancelBtn = document.getElementById('cancelProfileBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', () => { profileForm.hidden = true; });
    const passwordShortcut = document.getElementById('changePasswordBtn');
    if (passwordShortcut) {
      passwordShortcut.addEventListener('click', () => {
        openSection('settings');
        const field = document.getElementById('currentPassword');
        if (field) field.focus();
      });
    }
    const settingsShortcut = document.getElementById('accountSettingsBtn');
    if (settingsShortcut) settingsShortcut.addEventListener('click', () => openSection('settings'));
    profileForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = document.getElementById('profileStatus');
      try {
        const saved = await API.put('/api/user/profile', {
          name: document.getElementById('profileNameInput').value,
          phone: document.getElementById('profilePhoneInput').value,
          vehicleType: document.getElementById('profileVehicleInput').value,
          vehicleModel: document.getElementById('profileModelInput').value,
        });
        status.textContent = saved.message;
        await refreshAccount();
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }
  const photoInput = document.getElementById('profilePhotoInput');
  if (photoInput) {
    photoInput.addEventListener('change', async () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;
      const preview = URL.createObjectURL(file);
      const img = document.getElementById('profilePhoto');
      const fallback = document.getElementById('profileFallback');
      if (img) {
        img.hidden = false;
        img.src = preview;
      }
      if (fallback) fallback.hidden = true;
      const body = new FormData();
      body.append('photo', file);
      try {
        await API.postForm('/api/user/profile/photo', body);
        await refreshAccount();
      } catch (err) {
        showAccountModal({ success: false, title: 'Photo upload failed', message: err.message });
        await refreshAccount();
      }
      URL.revokeObjectURL(preview);
      photoInput.value = '';
    });
  }
  const removeBtn = document.getElementById('removePhotoBtn');
  if (removeBtn) {
    removeBtn.addEventListener('click', async () => {
      await API.delete('/api/user/profile/photo');
      await refreshAccount();
    });
  }
  const passwordForm = document.getElementById('passwordForm');
  enhancePasswordForm(passwordForm);
  if (passwordForm && !passwordForm.dataset.bound) {
    passwordForm.dataset.bound = '1';
    passwordForm.addEventListener('submit', (event) => {
      event.preventDefault();
      window.submitPasswordForm(passwordForm);
    });
  }
  const emailForm = document.getElementById('emailChangeForm');
  if (emailForm) {
    emailForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = document.getElementById('emailChangeStatus');
      try {
        const result = await API.post('/api/user/profile/email', {
          email: document.getElementById('newEmail').value,
          currentPassword: document.getElementById('emailCurrentPassword').value,
        });
        status.textContent = result.message;
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }
  const verifyForm = document.getElementById('emailVerifyForm');
  if (verifyForm) {
    verifyForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = document.getElementById('emailChangeStatus');
      try {
        const result = await API.post('/api/user/profile/email/verify', {
          otp: document.getElementById('emailCode').value,
        });
        status.textContent = result.message;
        await refreshAccount();
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }
  const markAll = document.getElementById('markAllRead');
  if (markAll) {
    markAll.addEventListener('click', async () => {
      await API.put('/api/user/notifications/read-all');
      loadNotifications();
    });
  }
  const preferenceForm = document.getElementById('preferenceForm');
  if (preferenceForm && !preferenceForm.dataset.shellBound && !document.querySelector('script[src="/js/dashboard.js"]')) {
    preferenceForm.dataset.shellBound = '1';
    preferenceForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const status = document.getElementById('preferenceStatus');
      try {
        const saved = await API.put('/api/user/notification-preferences', preferencePayload());
        await saveStationSubscriptions();
        status.textContent = saved.message;
      } catch (err) {
        status.textContent = err.message;
      }
    });
  }
}

function ensureNotificationBell() {
  if (document.getElementById('notificationBell')) return;
  const nav = document.querySelector('.navbar-nav');
  if (!nav) return;
  const button = document.createElement('button');
  button.id = 'notificationBell';
  button.type = 'button';
  button.className = 'notification-bell';
  button.setAttribute('aria-label', 'Notifications');
  button.innerHTML = `${icon('notifications')}<span id="notificationCount" hidden>0</span>`;
  button.addEventListener('click', () => openSection('notifications'));
  nav.insertBefore(button, nav.firstChild);
}

function bootShell() {
  if (!shellRole()) return;
  ensurePanels();
  bindAccountForms();
  ensureNotificationBell();
  if (!document.getElementById('sidebarToggle')) {
    const toggle = document.createElement('button');
    toggle.id = 'sidebarToggle';
    toggle.type = 'button';
    toggle.className = 'sidebar-toggle';
    toggle.textContent = 'Menu';
    toggle.setAttribute('aria-label', 'Open navigation');
    const nav = document.querySelector('.navbar .container') || document.body;
    nav.appendChild(toggle);
    toggle.addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
  }
}

if (!window.__shellWrapped) {
  window.__shellWrapped = true;
  const prior = window.onAuthReady;
  window.onAuthReady = async (user) => {
    window.__currentUser = user;
    if (prior) await prior(user);
    try { await refreshAccount(); } catch (err) { console.error(err); }
  };
}

bootShell();
if (window.__currentUser && !document.getElementById('appSidebar')) {
  refreshAccount().catch((err) => console.error(err));
}
