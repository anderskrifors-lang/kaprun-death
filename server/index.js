const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const fs = require('fs');

const app = express();
const server = createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, '../public')));
app.use(express.json({ limit: '10mb' }));

// xAI API key for Grok Imagine
let XAI_API_KEY = process.env.XAI_API_KEY;
if (!XAI_API_KEY) {
  try {
    XAI_API_KEY = fs.readFileSync('/home/ubuntu/clawd/secrets/xai-api-key.txt', 'utf8').trim();
    if (XAI_API_KEY === 'PLACEHOLDER') XAI_API_KEY = null;
  } catch (e) {
    XAI_API_KEY = null;
  }
}

// Game state
const games = new Map();

// Horror prompts for AI image editing
const HORROR_PROMPTS = [
  "Add dramatic blood splatter, pale deathly skin, dark crime scene lighting, horror movie aesthetic",
  "Transform into a gruesome murder scene with blood, shadows, and eerie atmosphere",
  "Add blood stains, ghostly pale complexion, dramatic noir lighting, horror film style",
  "Create a crime scene photo with blood effects, dramatic shadows, sinister mood",
  "Add realistic blood splatter, lifeless appearance, dark moody lighting, thriller aesthetic"
];

// Process image with Grok Imagine AI
async function processDeathPhoto(base64Image) {
  if (!XAI_API_KEY) {
    console.log('⚠️ No XAI_API_KEY - returning original image');
    return base64Image;
  }

  const prompt = HORROR_PROMPTS[Math.floor(Math.random() * HORROR_PROMPTS.length)];
  
  try {
    console.log('🎨 Processing death photo with Grok Imagine...');
    
    const response = await fetch('https://api.x.ai/v1/images/generations', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${XAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'grok-imagine-image',
        prompt: prompt,
        image_url: base64Image.startsWith('data:') ? base64Image : `data:image/jpeg;base64,${base64Image}`,
        response_format: 'b64_json'
      })
    });

    if (!response.ok) {
      const error = await response.text();
      console.error('❌ Grok Imagine error:', error);
      return base64Image;
    }

    const result = await response.json();
    
    if (result.data && result.data[0] && result.data[0].b64_json) {
      console.log('✅ Death photo processed successfully!');
      return `data:image/png;base64,${result.data[0].b64_json}`;
    }
    
    // If URL format returned instead
    if (result.data && result.data[0] && result.data[0].url) {
      console.log('✅ Death photo URL received, fetching...');
      const imgResponse = await fetch(result.data[0].url);
      const buffer = await imgResponse.arrayBuffer();
      const base64 = Buffer.from(buffer).toString('base64');
      return `data:image/png;base64,${base64}`;
    }

    return base64Image;
  } catch (error) {
    console.error('❌ Error processing death photo:', error.message);
    return base64Image;
  }
}

// Create a new game
function createGame() {
  const code = Math.random().toString(36).substring(2, 8).toUpperCase();
  games.set(code, {
    code,
    players: [],
    murderer: null,
    started: false,
    murders: [],
    lastMurderTime: 0,
    chat: []
  });
  return code;
}

// Get game by code
function getGame(code) {
  return games.get(code?.toUpperCase());
}

io.on('connection', (socket) => {
  console.log('Player connected:', socket.id);
  
  let currentGame = null;
  let currentPlayer = null;

  // Create game
  socket.on('create-game', (playerName, callback) => {
    const code = createGame();
    const game = getGame(code);
    currentPlayer = {
      id: socket.id,
      name: playerName,
      alive: true,
      host: true
    };
    game.players.push(currentPlayer);
    currentGame = code;
    socket.join(code);
    callback({ success: true, code, playerId: socket.id });
    io.to(code).emit('players-updated', game.players);
  });

  // Join game
  socket.on('join-game', (data, callback) => {
    const { code, playerName } = data;
    const game = getGame(code);
    
    if (!game) {
      return callback({ success: false, error: 'Spelet finns inte' });
    }
    if (game.started) {
      return callback({ success: false, error: 'Spelet har redan startat' });
    }
    if (game.players.length >= 16) {
      return callback({ success: false, error: 'Spelet är fullt (max 16 spelare)' });
    }
    if (game.players.some(p => p.name.toLowerCase() === playerName.toLowerCase())) {
      return callback({ success: false, error: 'Namnet är redan taget' });
    }

    currentPlayer = {
      id: socket.id,
      name: playerName,
      alive: true,
      host: false
    };
    game.players.push(currentPlayer);
    currentGame = code;
    socket.join(code);
    callback({ success: true, code, playerId: socket.id });
    io.to(code).emit('players-updated', game.players);
  });

  // Start game
  socket.on('start-game', (callback) => {
    const game = getGame(currentGame);
    if (!game || !currentPlayer?.host) {
      return callback({ success: false, error: 'Endast värden kan starta spelet' });
    }
    if (game.players.length < 3) {
      return callback({ success: false, error: 'Minst 3 spelare krävs' });
    }

    // Select random murderer
    const murdererIndex = Math.floor(Math.random() * game.players.length);
    game.murderer = game.players[murdererIndex].id;
    game.started = true;
    game.lastMurderTime = 0;

    // Notify each player of their role
    game.players.forEach(player => {
      const isMurderer = player.id === game.murderer;
      io.to(player.id).emit('game-started', {
        isMurderer,
        players: game.players.map(p => ({ name: p.name, alive: p.alive }))
      });
    });

    callback({ success: true });
  });

  // Commit murder
  socket.on('murder', async (data, callback) => {
    console.log('Murder attempt:', data.victimName, 'by', socket.id);
    const game = getGame(currentGame);
    if (!game || !game.started) {
      console.log('Game not started or not found');
      return callback({ success: false, error: 'Spelet har inte startat' });
    }
    if (game.murderer !== socket.id) {
      return callback({ success: false, error: 'Du är inte mördaren!' });
    }
    if (!currentPlayer?.alive) {
      return callback({ success: false, error: 'Du är död!' });
    }

    const now = Date.now();
    const cooldownMs = 20 * 60 * 1000; // 20 minutes
    if (game.lastMurderTime && (now - game.lastMurderTime) < cooldownMs) {
      const remaining = Math.ceil((cooldownMs - (now - game.lastMurderTime)) / 60000);
      return callback({ success: false, error: `Vänta ${remaining} minuter till` });
    }

    const victim = game.players.find(p => p.name === data.victimName && p.alive);
    if (!victim) {
      return callback({ success: false, error: 'Offret finns inte eller är redan dött' });
    }
    if (victim.id === socket.id) {
      return callback({ success: false, error: 'Du kan inte mörda dig själv!' });
    }

    // Process the death photo with AI (async - don't block)
    let processedPhoto = data.photo;
    if (data.photo) {
      // Start processing but don't wait
      processDeathPhoto(data.photo).then(result => {
        murder.photo = result;
        murder.photoProcessed = true;
        console.log('🩸 Death photo AI processing complete');
      }).catch(err => {
        console.error('Photo processing failed:', err);
        murder.photoProcessed = true;
      });
    }

    // Record murder (will be published after 20 min)
    const murder = {
      id: uuidv4(),
      victimName: victim.name,
      deathType: data.deathType || 'okänd',
      photo: data.photo, // Original photo, will be replaced when AI finishes
      photoProcessed: !data.photo, // True if no photo, false if waiting for AI
      location: data.location,
      timestamp: now,
      publishAt: now + (20 * 60 * 1000),
      published: false
    };
    game.murders.push(murder);
    game.lastMurderTime = now;

    // Mark victim as dead
    victim.alive = false;

    // Notify victim privately
    io.to(victim.id).emit('you-died', { murderedAt: now });

    // Update player list IMMEDIATELY - everyone sees victim is dead
    io.to(currentGame).emit('players-updated', 
      game.players.map(p => ({ name: p.name, alive: p.alive }))
    );

    // Success - murder happened, details published later
    callback({ success: true, publishAt: murder.publishAt });

    // Schedule publication
    const gameCode = currentGame;
    setTimeout(() => {
      murder.published = true;
      io.to(gameCode).emit('murder-published', {
        victimName: murder.victimName,
        deathType: murder.deathType,
        photo: murder.photo, // This will be the AI-processed version if ready
        location: murder.location,
        timestamp: murder.timestamp
      });
      io.to(gameCode).emit('players-updated', 
        game.players.map(p => ({ name: p.name, alive: p.alive }))
      );

      // Check win condition
      const alivePlayers = game.players.filter(p => p.alive);
      if (alivePlayers.length <= 1) {
        io.to(gameCode).emit('game-over', {
          winner: 'murderer',
          murdererName: game.players.find(p => p.id === game.murderer)?.name
        });
      }
    }, 20 * 60 * 1000);
  });

  // Chat message
  socket.on('chat-message', (message) => {
    const game = getGame(currentGame);
    if (!game || !currentPlayer) return;

    const chatMsg = {
      id: uuidv4(),
      playerName: currentPlayer.name,
      message: message.substring(0, 500),
      timestamp: Date.now(),
      alive: currentPlayer.alive
    };
    game.chat.push(chatMsg);
    
    // Keep only last 100 messages
    if (game.chat.length > 100) {
      game.chat = game.chat.slice(-100);
    }

    io.to(currentGame).emit('chat-message', chatMsg);
  });

  // Get game state
  socket.on('get-state', (callback) => {
    const game = getGame(currentGame);
    if (!game) return callback({ success: false });

    callback({
      success: true,
      started: game.started,
      players: game.players.map(p => ({ name: p.name, alive: p.alive })),
      isMurderer: game.murderer === socket.id,
      isAlive: currentPlayer?.alive,
      chat: game.chat,
      publishedMurders: game.murders.filter(m => m.published)
    });
  });

  // Disconnect
  socket.on('disconnect', () => {
    console.log('Player disconnected:', socket.id);
    if (currentGame) {
      const game = getGame(currentGame);
      if (game && !game.started) {
        game.players = game.players.filter(p => p.id !== socket.id);
        io.to(currentGame).emit('players-updated', game.players);
      }
    }
  });
});

const PORT = process.env.PORT || 3333;
server.listen(PORT, () => {
  console.log(`🔪 Mördarleken running on port ${PORT}`);
  console.log(`🎨 Grok Imagine AI: ${XAI_API_KEY ? 'ENABLED' : 'DISABLED (no API key)'}`);
});
