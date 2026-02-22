#!/bin/bash
cd /home/ubuntu/clawd/projects/murder-game
PORT=3333 nohup node server/index.js > /tmp/murder-game.log 2>&1 &
echo "Started murder-game on port 3333"
