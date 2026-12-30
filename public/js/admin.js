requireAuthPage(['admin']);

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(tab.dataset.tab).classList.add('active');
  });
});

window.onAuthReady = () => {
  loadAnalytics();
  loadUsers();
  loadAdminStations();
  loadFuelPrices();
  loadChatbot();
};

async function loadAnalytics() {
  try {
    const data = await API.get('/api/admin/analytics');
    const stationNames =
    data.demandByStation.map(
    s => s.station_name
    );

    const queueData =
    data.demandByStation.map(
    s => s.queue_length || 0
    );

    const demandCounts = {
    Low:0,
    Medium:0,
    High:0,
    'Very High':0
    };

    data.demandByStation.forEach(station=>{
    if(demandCounts[station.demand_level] !== undefined){
    demandCounts[station.demand_level]++;
    }
    });
    const s = data.summary;
    document.getElementById('summaryCards').innerHTML = `
      <div class="card feature-card"><div class="feature-icon">👥</div><h3>${s.totalUsers}</h3><p>Registered Users</p></div>
      <div class="card feature-card"><div class="feature-icon">⛽</div><h3>${s.totalStations}</h3><p>Fuel Stations</p></div>
      <div class="card feature-card"><div class="feature-icon">🧮</div><h3>${s.totalCalculations}</h3><p>Fuel Calculations</p></div>
      <div class="card feature-card"><div class="feature-icon">📊</div><h3>${s.totalPredictions}</h3><p>Demand Predictions</p></div>`;

    document.getElementById('demandTable').innerHTML = `
      <table>
        <thead><tr><th>Station</th><th>Demand</th><th>Queue</th><th>Wait (min)</th></tr></thead>
        <tbody>${data.demandByStation.map((d) => `
          <tr>
            <td>${d.station_name}</td>
            <td>${demandBadge(d.demand_level)}</td>
            <td>${d.queue_length || 0}</td>
            <td>${d.wait_time_minutes || 0}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
      // DESTROY OLD CHARTS IF THEY EXIST
      if (window.demandChartInstance) {
        window.demandChartInstance.destroy();
      }

      if (window.queueChartInstance) {
        window.queueChartInstance.destroy();
      }

      // DEMAND CHART

      const demandCtx =
      document.getElementById('demandChart').getContext('2d');

      const demandGradient =
      demandCtx.createLinearGradient(0, 0, 0, 400);

      demandGradient.addColorStop(0, '#60a5fa');
      demandGradient.addColorStop(1, '#2563eb');

      window.demandChartInstance =
      new Chart(demandCtx, {
        type: 'bar',
        data: {
          labels: ['Low', 'Medium', 'High', 'Very High'],
          datasets: [{
            label: 'Stations',
            data: [
              demandCounts.Low,
              demandCounts.Medium,
              demandCounts.High,
              demandCounts['Very High']
            ],
            backgroundColor: demandGradient,
            borderRadius: 12,
            borderSkipped: false
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: {
                color: '#ffffff'
              }
            }
          },
          scales: {
            x: {
              ticks: {
                color: '#cbd5e1'
              },
              grid: {
                display: false
              }
            },
            y: {
              ticks: {
                color: '#cbd5e1'
              },
              grid: {
                color: 'rgba(255,255,255,.08)'
              }
            }
          }
        }
      });

      // QUEUE CHART

      const queueCtx =
      document.getElementById('queueChart').getContext('2d');

      const queueGradient =
      queueCtx.createLinearGradient(0, 0, 0, 400);

      queueGradient.addColorStop(0, 'rgba(34,197,94,.45)');
      queueGradient.addColorStop(1, 'rgba(34,197,94,0)');

      window.queueChartInstance =
      new Chart(queueCtx, {
        type: 'line',
        data: {
          labels: stationNames,
          datasets: [{
            label: 'Queue Length',
            data: queueData,
            borderColor: '#22c55e',
            backgroundColor: queueGradient,
            fill: true,
            tension: .4,
            borderWidth: 4,
            pointRadius: 6,
            pointHoverRadius: 8,
            pointBackgroundColor: '#22c55e',
            pointBorderColor: '#ffffff',
            pointBorderWidth: 2
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: {
              labels: {
                color: '#ffffff'
              }
            }
          },
          scales: {
            x: {
              ticks: {
                color: '#cbd5e1'
              },
              grid: {
                display: false
              }
            },
            y: {
              ticks: {
                color: '#cbd5e1'
              },
              grid: {
                color: 'rgba(255,255,255,.08)'
              }
            }
          }
        }
      });
  } catch (err) {
    document.getElementById('demandTable').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
}

async function loadUsers() {
  try {
    const users = await API.get('/api/admin/users');
    document.getElementById('usersTable').innerHTML = `
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Vehicle</th><th>Joined</th><th>Action</th></tr></thead>
        <tbody>${users.map((u) => `
          <tr>
            <td>${u.name}</td>
            <td>${u.email}</td>
            <td>${u.role}</td>
            <td>${u.vehicle_type}</td>
            <td>${new Date(u.created_at).toLocaleDateString()}</td>
            <td>${u.role !== 'admin' ? `<button class="btn btn-danger btn-sm" onclick="deleteUser(${u.user_id})">Delete</button>` : '-'}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (err) {
    document.getElementById('usersTable').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
}

async function deleteUser(id) {
  if (!confirm('Delete this user?')) return;
  try {
    await API.delete(`/api/admin/users/${id}`);
    showAlert('alertBox', 'User deleted', 'success');
    loadUsers();
  } catch (err) {
    showAlert('alertBox', err.message);
  }
}

async function loadAdminStations() {
  try {
    const stations = await API.get('/api/admin/stations');
    document.getElementById('adminStations').innerHTML = `
      <table>
        <thead><tr><th>Name</th><th>Location</th><th>Area</th><th>Demand</th><th>Action</th></tr></thead>
        <tbody>${stations.map((s) => `
          <tr>
            <td>${s.station_name}</td>
            <td>${s.location}</td>
            <td>${s.area}</td>
            <td>${demandBadge(s.demand_level)}</td>
            <td><button class="btn btn-danger btn-sm" onclick="deleteStation(${s.station_id})">Delete</button></td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (err) {
    document.getElementById('adminStations').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
}

async function deleteStation(id) {
  if (!confirm('Delete this station?')) return;
  try {
    await API.delete(`/api/admin/stations/${id}`);
    showAlert('alertBox', 'Station deleted', 'success');
    loadAdminStations();
    loadAnalytics();
  } catch (err) {
    showAlert('alertBox', err.message);
  }
}

document.getElementById('addStationForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await API.post('/api/admin/stations', {
      stationName: document.getElementById('newStationName').value,
      location: document.getElementById('newLocation').value,
      area: document.getElementById('newArea').value,
      demandLevel: document.getElementById('newDemand').value,
    });
    showAlert('alertBox', 'Station added!', 'success');
    e.target.reset();
    loadAdminStations();
    loadAnalytics();
  } catch (err) {
    showAlert('alertBox', err.message);
  }
});

async function loadFuelPrices() {
  try {

    const prices =
    await API.get('/api/admin/fuel-prices');

    document.getElementById('fuelPricesTable').innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Fuel Type</th>
            <th>Price (Rs)</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>

        ${prices.map(price => `
          <tr>

            <td>${price.fuel_type}</td>

            <td>
              <input
                type="number"
                value="${price.price}"
                id="price-${price.id}"
                class="form-control"
              >
            </td>

            <td>
              <button
                class="btn btn-primary btn-sm"
                onclick="updateFuelPrice(${price.id})">
                Save
              </button>
            </td>

          </tr>
        `).join('')}

        </tbody>

      </table>
    `;

  } catch(err) {

    document.getElementById('fuelPricesTable').innerHTML =
      `<div class="alert alert-error">${err.message}</div>`;
  }
}

async function updateFuelPrice(id){

  try{

    const price =
    document.getElementById(`price-${id}`).value;

    await API.put(
      `/api/admin/fuel-prices/${id}`,
      { price }
    );

    showAlert(
      'alertBox',
      'Fuel price updated successfully!',
      'success'
    );

  }catch(err){

    showAlert(
      'alertBox',
      err.message
    );

  }

}

async function loadChatbot() {
  try {
    const entries = await API.get('/api/admin/chatbot');
    document.getElementById('chatbotTable').innerHTML = `
      <table>
        <thead><tr><th>Pattern</th><th>Answer</th><th>Category</th><th>Action</th></tr></thead>
        <tbody>${entries.map((e) => `
          <tr>
            <td>${e.question_pattern}</td>
            <td>${e.answer.substring(0, 80)}...</td>
            <td>${e.category}</td>
            <td><button class="btn btn-danger btn-sm" onclick="deleteChat(${e.knowledge_id})">Delete</button></td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (err) {
    document.getElementById('chatbotTable').innerHTML = `<div class="alert alert-error">${err.message}</div>`;
  }
}

async function deleteChat(id) {
  if (!confirm('Delete this entry?')) return;
  try {
    await API.delete(`/api/admin/chatbot/${id}`);
    showAlert('alertBox', 'Entry deleted', 'success');
    loadChatbot();
  } catch (err) {
    showAlert('alertBox', err.message);
  }
}

document.getElementById('addChatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await API.post('/api/admin/chatbot', {
      questionPattern: document.getElementById('chatPattern').value,
      answer: document.getElementById('chatAnswer').value,
      category: document.getElementById('chatCategory').value,
    });
    showAlert('alertBox', 'Knowledge entry added!', 'success');
    e.target.reset();
    loadChatbot();
  } catch (err) {
    showAlert('alertBox', err.message);
  }
});
