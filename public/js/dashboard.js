requireAuthPage(['user']);

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function activateTab(id) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === id));
  document.querySelectorAll('.tab-content').forEach((c) => c.classList.toggle('active', c.id === id));
}
window.activateTab = activateTab;

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});

function setTodayDefaults() {
  const today = DAYS[new Date().getDay()];
  ['predictDay', 'recDay'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = today;
  });
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  ['predictTime', 'recTime'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = time;
  });
}

window.onAuthReady = async (user) => {
  setTodayDefaults();
  loadVehicleTypes(user.vehicleType);
  loadCalcHistory();
  loadAllStations();
  loadFuelPrices();
  loadWeather();
  loadNotificationPreferences();
};

async function loadVehicleTypes(defaultType) {
  const types = await API.get('/api/user/vehicle-types');
  const select = document.getElementById('calcVehicle');
  select.innerHTML = types.map((t) =>
    `<option value="${t}" ${t === defaultType ? 'selected' : ''}>${t}</option>`
  ).join('');
}

document.getElementById('calcForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const result = await API.post('/api/user/calculate', {
      vehicleType: document.getElementById('calcVehicle').value,
      distance: parseFloat(document.getElementById('calcDistance').value),
    });
    document.getElementById('calcResult').innerHTML = `
      <div class="result-box">
        <h3>Fuel Required</h3>
        <div class="result-value">${result.requiredFuel} ${result.unit}</div>
        <p>Vehicle: ${result.vehicleType} | Distance: ${result.distance} km | Efficiency: ${result.efficiency} km/L</p>
      </div>`;

    loadCalcHistory();
    loadFuelCostEstimator(result.requiredFuel);
  } catch (err) {
    document.getElementById('calcResult').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
});

async function loadCalcHistory() {
  try {
    const history = await API.get('/api/user/history');
    if (history.length === 0) {
      document.getElementById('calcHistory').innerHTML = '<p>No calculations yet.</p>';
      return;
    }
    document.getElementById('calcHistory').innerHTML = `
      <table>
        <thead><tr><th>Date</th><th>Vehicle</th><th>Distance (km)</th><th>Fuel Required (L)</th></tr></thead>
        <tbody>${history.map((h) => `
          <tr>
            <td>${new Date(h.created_at).toLocaleString()}</td>
            <td>${h.vehicle_type}</td>
            <td>${h.distance}</td>
            <td>${h.required_fuel}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  } catch {
    document.getElementById('calcHistory').innerHTML = '<p>Unable to load history.</p>';
  }
}

document.getElementById('predictForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const day = document.getElementById('predictDay').value;
  const time = document.getElementById('predictTime').value;
  document.getElementById('predictResult').innerHTML = '<p class="loading">Predicting...</p>';
  try {
    const data = await API.get(`/api/user/predict?day=${day}&time=${time}`);
    document.getElementById('predictResult').innerHTML = `
      <div class="alert alert-info">Predictions for <strong>${data.day}</strong> at <strong>${data.time}</strong></div>
      ${data.predictions.map((p) => `
        <div class="station-card">
          <h4>${p.stationName}</h4>
          <p>${p.location} (${p.area})</p>
          <p>Predicted Demand: ${demandBadge(p.predictedDemand)} Current: ${demandBadge(p.currentDemandLevel)}</p>
          <p style="font-size:0.85rem;color:var(--text-muted);margin-top:0.5rem;">${p.reasoning}</p>
        </div>`).join('')}`;
    const emailStatus = document.getElementById('predictionEmailStatus');
    if (document.getElementById('sendPredictionEmail').checked) {
      emailStatus.textContent = 'Sending prediction email...';
      try {
        const mail = await API.post('/api/user/predict/email', { day, time });
        emailStatus.textContent = mail.message;
      } catch (mailErr) {
        emailStatus.textContent = mailErr.message;
      }
    } else {
      emailStatus.textContent = '';
    }
  } catch (err) {
    document.getElementById('predictResult').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
});

document.getElementById('recommendForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const day = document.getElementById('recDay').value;
  const time = document.getElementById('recTime').value;
  document.getElementById('recommendResult').innerHTML = '<p class="loading">Finding best stations...</p>';
  try {
    const data = await API.get(`/api/user/recommend?day=${day}&time=${time}`);
    if (data.topRecommendation) {
      const top = data.topRecommendation;
      document.getElementById('recommendResult').innerHTML = `
        <div class="result-box" style="margin-bottom:1.5rem;">
          <h3>Top Recommendation</h3>
          <p><strong>${top.stationName}</strong> — ${top.location}</p>
          <p>${top.crowdLevel} | Queue: ${top.queueLength} | Wait: ${top.waitTimeMinutes} min</p>
        </div>
        ${data.recommendations.map((s) => `
          <div class="station-card ${s.isTopRecommendation ? 'top-pick' : ''}">
            <h4><span class="rank-badge">${s.rank}</span>${s.stationName}</h4>
            <p>${s.location} (${s.area})</p>
            <div class="station-meta">
              <span>${s.crowdLevel}</span>
              <span>Queue: ${s.queueLength}</span>
              <span>Wait: ${s.waitTimeMinutes} min</span>
              <span>Demand: ${demandBadge(s.predictedDemand)}</span>
              <span>Hours: ${s.operatingHours}</span>
            </div>
            <p style="font-size:0.85rem;color:var(--text-muted);margin-top:0.5rem;">${s.reasoning}</p>
          </div>`).join('')}`;
    }
  } catch (err) {
    document.getElementById('recommendResult').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
});

async function loadAllStations() {
  try {
    const stations = await API.get('/api/stations');
    document.getElementById('allStations').innerHTML = stations.map((s) => `
      <div class="station-card">
        <h4>${s.station_name}</h4>
        <p>${s.location} — ${s.area}</p>
        <div class="station-meta">
          <span>Demand: ${demandBadge(s.demand_level)}</span>
          <span>Queue: ${s.queue_length || 0}</span>
          <span>Wait: ${s.wait_time_minutes || 0} min</span>
          <span>Hours: ${s.operating_hours}</span>
          <span>${s.fuel_available ? 'Fuel Available' : 'No Fuel'}</span>
        </div>
      </div>`).join('');
  } catch {
    document.getElementById('allStations').innerHTML = '<p>Unable to load stations.</p>';
  }
}

document.getElementById('chatSend').addEventListener('click', sendChat);
document.getElementById('chatInput').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendChat();
});

async function sendChat() {
  const input = document.getElementById('chatInput');
  const message = input.value.trim();
  if (!message) return;

  const messages = document.getElementById('chatMessages');
  messages.innerHTML += `<div class="chat-message user">${message}</div>`;
  input.value = '';

  try {
    const data = await API.post('/api/chatbot/query', { message });
    messages.innerHTML += `<div class="chat-message bot">${data.answer}</div>`;
  } catch {
    messages.innerHTML += `<div class="chat-message bot">Sorry, I couldn't process that request.</div>`;
  }
  messages.scrollTop = messages.scrollHeight;

  
}

async function loadFuelPrices() {

  try {

    const prices =
    await API.get('/api/admin/fuel-prices');

    document.getElementById('fuelPricesContainer').innerHTML = `

      <div class="fuel-price-grid">

        ${prices.map(price => `

          <div class="fuel-price-card">

            <h3>${price.fuel_type}</h3>

            <div class="fuel-price-value">
              Rs. ${price.price}
            </div>

          </div>

        `).join('')}

      </div>

    `;

  } catch (err) {

    console.error(err);

    document.getElementById('fuelPricesContainer').innerHTML =
      '<p>Unable to load fuel prices.</p>';

  }

}

async function loadWeather() {

  try {

    const weather = await API.get('/api/weather');

    document.getElementById('weatherTemp').innerText =
      weather.temperature_2m + '°C';

    document.getElementById('weatherHumidity').innerText =
      'Humidity: ' + weather.relative_humidity_2m + '%';

    document.getElementById('weatherWind').innerText =
      'Wind Speed: ' + weather.wind_speed_10m + ' km/h';

    let condition = 'Clear Sky';

    switch(weather.weather_code){

      case 0:
        condition = 'Clear Sky';
        break;

      case 1:
      case 2:
      case 3:
        condition = 'Partly Cloudy';
        break;

      case 45:
      case 48:
        condition = 'Foggy';
        break;

      case 51:
      case 53:
      case 55:
        condition = 'Drizzle';
        break;

      case 61:
      case 63:
      case 65:
        condition = 'Rainy';
        break;

      case 71:
      case 73:
      case 75:
        condition = 'Snow';
        break;

      default:
        condition = 'Weather Update';
    }

    document.getElementById('weatherCondition').innerText =
      condition;

  } catch (err) {

    console.error(err);

    document.getElementById('weatherCondition').innerText =
      'Weather unavailable';

  }

}

async function loadNotificationPreferences() {
  try {
    const prefs = await API.get('/api/user/notification-preferences');
    if (window.applyPreferenceForm) window.applyPreferenceForm(prefs);
    else {
      document.getElementById('prefDemand').checked = prefs.fuelDemandAlerts;
      document.getElementById('prefQueue').checked = prefs.queueAlerts;
      document.getElementById('prefPrice').checked = prefs.priceAlerts;
      document.getElementById('prefSystem').checked = prefs.systemNotifications;
    }
    if (window.loadStationSubscriptions) await window.loadStationSubscriptions();
  } catch (err) {
    document.getElementById('preferenceStatus').textContent = err.message;
  }
}

document.getElementById('preferenceForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const status = document.getElementById('preferenceStatus');
  try {
    const payload = window.preferencePayload ? window.preferencePayload() : {
      fuelDemandAlerts: document.getElementById('prefDemand').checked,
      queueAlerts: document.getElementById('prefQueue').checked,
      priceAlerts: document.getElementById('prefPrice').checked,
      systemNotifications: document.getElementById('prefSystem').checked,
    };
    const saved = await API.put('/api/user/notification-preferences', payload);
    if (window.saveStationSubscriptions) await window.saveStationSubscriptions();
    status.textContent = saved.message;
  } catch (err) {
    status.textContent = err.message;
  }
});

document.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;
  const sidebarId = tab.dataset.tab === 'manageStations' ? 'stations'
    : tab.dataset.tab === 'fuelPrices' ? 'prices'
    : tab.dataset.tab === 'analytics' ? 'analytics'
    : tab.dataset.tab;
  if (document.getElementById('appSidebar') && window.setSidebarActive) window.setSidebarActive(sidebarId);
});

async function loadFuelCostEstimator(requiredFuel) {

  try {

    const prices = await API.get('/api/admin/fuel-prices');

    document.getElementById('fuelCostResult').innerHTML = `

      <div class="card" style="margin-top:20px;">

        <h3>💰 Estimated Fuel Cost</h3>

        <div class="fuel-price-grid">

          ${prices.map(price => `

            <div class="fuel-price-card">

              <h4>${price.fuel_type}</h4>

              <div class="fuel-price-value">

                Rs. ${(requiredFuel * parseFloat(price.price)).toFixed(2)}

              </div>

            </div>

          `).join('')}

        </div>

      </div>

    `;

  } catch(err) {

    console.error(err);

  }

}