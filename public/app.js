const socket = io({
  transports: ['polling', 'websocket'],
  upgrade: true
});

// Debug connection
socket.on('connect', () => {
  console.log('Socket connected:', socket.id);
  // Check for saved game/name
  const savedGame = localStorage.getItem('currentGame');
  const savedName = localStorage.getItem('playerName');
  if (savedGame) {
    document.getElementById('game-code-input').value = savedGame;
  }
  if (savedName) {
    document.getElementById('player-name').value = savedName;
  }
});

socket.on('connect_error', (err) => {
  console.error('Socket connection error:', err);
});

// State
let gameCode = null;
let playerId = null;
let isMurderer = false;
let isAlive = true;
let isHost = false;
let cooldownEnd = null;
let players = [];

// DOM elements
const screens = {
  start: document.getElementById('start-screen'),
  lobby: document.getElementById('lobby-screen'),
  game: document.getElementById('game-screen'),
  gameover: document.getElementById('gameover-screen')
};

// Show screen
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// Show error
function showError(msg) {
  const el = document.getElementById('error-msg');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

// Update players list
function updatePlayersList(containerId, playerList) {
  const container = document.getElementById(containerId);
  players = playerList;
  container.innerHTML = playerList.map((p, i) => `
    <div class="player-item">
      <div class="player-status ${p.alive ? '' : 'dead'}"></div>
      <span class="player-name" style="${!p.alive ? 'opacity: 0.4; text-decoration: line-through;' : ''}">${p.name}</span>
      ${i === 0 ? '<span class="player-tag">Värd</span>' : ''}
      ${!p.alive ? '<span class="player-tag">Eliminerad</span>' : ''}
    </div>
  `).join('');
  
  // Update victim select if in game
  const victimSelect = document.getElementById('victim-select');
  if (victimSelect && isMurderer) {
    const currentVictim = victimSelect.value;
    victimSelect.innerHTML = '<option value="">-- Välj offer --</option>' +
      playerList
        .filter(p => p.alive && p.name !== getMyName())
        .map(p => `<option value="${p.name}">${p.name}</option>`)
        .join('');
    victimSelect.value = currentVictim;
  }
}

function getMyName() {
  const me = players.find(p => p.id === playerId);
  return me?.name || document.getElementById('player-name').value;
}

// Create game
document.getElementById('create-btn').addEventListener('click', () => {
  const name = document.getElementById('player-name').value.trim();
  if (!name) return showError('Ange ditt namn');
  
  if (!socket.connected) {
    return showError('Inte ansluten till servern. Ladda om sidan.');
  }
  
  console.log('Creating game for:', name);
  socket.emit('create-game', name, (response) => {
    console.log('Create game response:', response);
    if (response && response.success) {
      gameCode = response.code;
      playerId = response.playerId;
      isHost = true;
      localStorage.setItem('currentGame', gameCode);
      localStorage.setItem('playerName', name);
      document.getElementById('lobby-code').textContent = gameCode;
      document.getElementById('start-game-btn').classList.remove('hidden');
      document.getElementById('waiting-msg').classList.add('hidden');
      showScreen('lobby');
    } else {
      showError(response?.error || 'Kunde inte skapa spel');
    }
  });
});

// Join game
document.getElementById('join-btn').addEventListener('click', () => {
  const name = document.getElementById('player-name').value.trim();
  const code = document.getElementById('game-code-input').value.trim().toUpperCase();
  
  if (!name) return showError('Ange ditt namn');
  if (!code || code.length !== 6) return showError('Ange en giltig spelkod');
  
  socket.emit('join-game', { code, playerName: name }, (response) => {
    if (response.success) {
      gameCode = response.code;
      playerId = response.playerId;
      isHost = false;
      localStorage.setItem('currentGame', gameCode);
      localStorage.setItem('playerName', name);
      document.getElementById('lobby-code').textContent = gameCode;
      showScreen('lobby');
    } else {
      showError(response.error);
    }
  });
});

// Start game
document.getElementById('start-game-btn').addEventListener('click', () => {
  socket.emit('start-game', (response) => {
    if (!response.success) {
      showError(response.error);
    }
  });
});

// Players updated
socket.on('players-updated', (playerList) => {
  updatePlayersList('lobby-players', playerList);
  updatePlayersList('game-players', playerList);
});

// Game started
socket.on('game-started', (data) => {
  console.log('Game started! isMurderer:', data.isMurderer, 'players:', data.players);
  isMurderer = data.isMurderer;
  isAlive = true;
  players = data.players;
  
  const roleReveal = document.getElementById('role-reveal');
  const roleEmoji = document.getElementById('role-emoji');
  const roleText = document.getElementById('role-text');
  const roleHint = document.getElementById('role-hint');
  
  if (isMurderer) {
    roleReveal.className = 'role-reveal murderer';
    roleEmoji.textContent = '';
    roleText.textContent = 'Mördare';
    roleHint.textContent = 'Eliminera de andra utan att avslöjas';
    document.getElementById('murder-controls').classList.remove('hidden');
    document.getElementById('not-murderer').classList.add('hidden');
  } else {
    roleReveal.className = 'role-reveal innocent';
    roleEmoji.textContent = '';
    roleText.textContent = 'Oskyldig';
    roleHint.textContent = 'Överlev och avslöja mördaren';
    document.getElementById('murder-controls').classList.add('hidden');
    document.getElementById('not-murderer').classList.remove('hidden');
  }
  
  updatePlayersList('game-players', data.players);
  showScreen('game');
  
  // Populate victim select for murderer
  if (isMurderer) {
    const myName = document.getElementById('player-name').value;
    const victimSelect = document.getElementById('victim-select');
    victimSelect.innerHTML = '<option value="">-- Välj offer --</option>' +
      data.players
        .filter(p => p.alive && p.name !== myName)
        .map(p => `<option value="${p.name}">${p.name}</option>`)
        .join('');
    console.log('Populated victims:', victimSelect.innerHTML);
  }
  
  // Hide role reveal after 3 seconds
  setTimeout(() => {
    roleReveal.style.display = 'none';
  }, 5000);
});

// Tab switching
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`${tab.dataset.tab}-tab`).classList.add('active');
  });
});

// Photo preview
document.getElementById('photo-input').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      document.getElementById('photo-preview').src = e.target.result;
      document.getElementById('photo-preview').classList.remove('hidden');
      checkMurderReady();
    };
    reader.readAsDataURL(file);
  }
});

document.getElementById('victim-select').addEventListener('change', checkMurderReady);

function checkMurderReady() {
  const victim = document.getElementById('victim-select').value;
  // Photo is now optional
  document.getElementById('commit-murder-btn').disabled = !victim;
  console.log('Murder ready check - victim:', victim);
}

// Commit murder
document.getElementById('commit-murder-btn').addEventListener('click', async () => {
  const victimName = document.getElementById('victim-select').value;
  const deathType = document.getElementById('death-type').value;
  const photoFile = document.getElementById('photo-input').files[0];
  
  if (!victimName) return;
  
  console.log('Committing murder on:', victimName, 'by:', deathType);
  
  // Get location
  let location = null;
  try {
    const pos = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 10000
      });
    });
    location = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude
    };
  } catch (e) {
    console.log('Could not get location:', e);
  }
  
  // Send murder request (photo optional)
  const sendMurder = (photoData) => {
    socket.emit('murder', {
      victimName,
      deathType,
      photo: photoData,
      location
    }, (response) => {
      console.log('Murder response:', response);
      if (response.success) {
        // Start cooldown
        cooldownEnd = response.publishAt;
        startCooldownTimer();
        
        // Reset form
        document.getElementById('victim-select').value = '';
        document.getElementById('photo-input').value = '';
        document.getElementById('photo-preview').classList.add('hidden');
        document.getElementById('commit-murder-btn').disabled = true;
        
        alert('Utfört. Publiceras om 20 minuter.');
      } else {
        showError(response.error || 'Något gick fel');
      }
    });
  };

  if (photoFile) {
    const reader = new FileReader();
    reader.onload = () => sendMurder(reader.result);
    reader.readAsDataURL(photoFile);
  } else {
    sendMurder(null);
  }
});

// Cooldown timer
function startCooldownTimer() {
  document.getElementById('cooldown-display').classList.remove('hidden');
  document.getElementById('murder-form-container').classList.add('hidden');
  
  const update = () => {
    const now = Date.now();
    const remaining = Math.max(0, cooldownEnd - now);
    
    if (remaining <= 0) {
      document.getElementById('cooldown-display').classList.add('hidden');
      document.getElementById('murder-form-container').classList.remove('hidden');
      return;
    }
    
    const mins = Math.floor(remaining / 60000);
    const secs = Math.floor((remaining % 60000) / 1000);
    document.getElementById('cooldown-timer').textContent = 
      `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    
    requestAnimationFrame(update);
  };
  update();
}

// You died
socket.on('you-died', (data) => {
  isAlive = false;
  document.getElementById('dead-overlay').classList.remove('hidden');
});

document.getElementById('dismiss-dead-btn').addEventListener('click', () => {
  document.getElementById('dead-overlay').classList.add('hidden');
});

// Murder published
socket.on('murder-published', (murder) => {
  const feed = document.getElementById('murder-feed');
  if (feed.querySelector('.subtitle')) {
    feed.innerHTML = '';
  }
  
  const time = new Date(murder.timestamp).toLocaleTimeString('sv-SE', {hour: '2-digit', minute: '2-digit'});
  const mapLink = murder.location 
    ? `<a href="https://www.google.com/maps?q=${murder.location.lat},${murder.location.lng}" target="_blank" class="map-link">Visa plats →</a>`
    : '';
  
  feed.innerHTML = `
    <div class="murder-card">
      <div class="victim">${murder.victimName}</div>
      ${murder.deathType ? `<div style="color: #d4a574; font-size: 0.9rem; margin: 8px 0; font-style: italic;">"${murder.deathType}"</div>` : ''}
      <div class="time">Eliminerad ${time}</div>
      ${murder.photo ? `<img src="${murder.photo}" alt="Bevis">` : ''}
      ${mapLink}
    </div>
  ` + feed.innerHTML;
  
  // Show notification
  if (Notification.permission === 'granted') {
    new Notification('Döden i Kaprun', {
      body: `${murder.victimName} har eliminerats`,
      icon: '/icon-192.png'
    });
  }
});

// Chat
document.getElementById('send-chat-btn').addEventListener('click', sendChat);
document.getElementById('chat-input').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') sendChat();
});

function sendChat() {
  const input = document.getElementById('chat-input');
  const message = input.value.trim();
  if (!message) return;
  
  socket.emit('chat-message', message);
  input.value = '';
}

socket.on('chat-message', (msg) => {
  const container = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.className = `chat-msg ${msg.alive ? '' : 'dead'}`;
  div.innerHTML = `
    <div class="sender">${msg.playerName}</div>
    <div class="text">${escapeHtml(msg.message)}</div>
  `;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
});

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Game over
socket.on('game-over', (data) => {
  document.getElementById('gameover-text').textContent = 
    data.winner === 'murderer' ? 'Mördaren vann' : 'De oskyldiga vann';
  document.getElementById('gameover-details').textContent = 
    `Mördaren var: ${data.murdererName}`;
  showScreen('gameover');
});

document.getElementById('new-game-btn').addEventListener('click', () => {
  location.reload();
});

// Request notification permission
if ('Notification' in window && Notification.permission === 'default') {
  Notification.requestPermission();
}

// PWA install
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  deferredPrompt = e;
});
