// Multiplayer cursor tracking for noVNC
class MultiplayerCursors {
    constructor() {
        this.room = null;
        this.canvas = null;
        this.canvasRect = null;
        this.cursors = new Map(); // Store other users' cursors
        this.myLastPosition = { x: 0, y: 0 };
        this.updateThrottle = 50; // Update every 50ms
        this.lastUpdate = 0;
        this.fadeTimeout = 5000; // 5 seconds before fade
        this.fadeCheckInterval = null;
        
        // Chat system
        this.chatContainer = null;
        this.chatMessages = null;
        this.chatInput = null;
        this.chatSendButton = null;
        
        // AI Assistant
        this.aiAssistant = null;
        
        this.init();
    }

    async init() {
        // Wait for canvas and initialize multiplayer
        await this.waitForCanvas();
        await this.initializeMultiplayer();
        this.setupEventListeners();
        this.setupChatSystem();
        this.updateCanvasRect();
        this.startFadeChecker();
        
        // Initialize AI Assistant
        this.aiAssistant = new WebsimAI(this);
        
        console.log('Multiplayer cursors initialized');
    }

    waitForCanvas() {
        return new Promise((resolve) => {
            const checkForCanvas = () => {
                this.canvas = document.querySelector('#screen canvas') || 
                             document.querySelector('canvas[tabindex="-1"]') ||
                             document.querySelector('#noVNC_container canvas') ||
                             document.querySelector('canvas');
                
                if (this.canvas) {
                    console.log('Found canvas for multiplayer cursors:', this.canvas);
                    resolve(this.canvas);
                } else {
                    setTimeout(checkForCanvas, 100);
                }
            };
            checkForCanvas();
        });
    }

    async initializeMultiplayer() {
        try {
            this.room = new WebsimSocket();
            await this.room.initialize();

            // Subscribe to other users' cursor updates
            this.room.subscribePresence((presence) => {
                this.updateCursors(presence);
            });

            // Handle new users connecting/disconnecting and chat messages
            this.room.onmessage = (event) => {
                const data = event.data;
                switch (data.type) {
                    case "connected":
                        console.log(`User ${data.username} connected`);
                        break;
                    case "disconnected":
                        console.log(`User ${data.username} disconnected`);
                        this.removeCursor(data.clientId);
                        break;
                    case "chat":
                        this.displayChatMessage(data);
                        break;
                }
            };

            console.log('Multiplayer room initialized');
        } catch (error) {
            console.error('Failed to initialize multiplayer:', error);
        }
    }

    setupEventListeners() {
        // Track mouse movement on canvas
        this.canvas.addEventListener('mousemove', (event) => {
            this.handleMouseMove(event);
        });

        // Update canvas rect on window resize
        window.addEventListener('resize', () => {
            this.updateCanvasRect();
        });

        // Also update canvas rect when canvas style changes
        const observer = new MutationObserver(() => {
            this.updateCanvasRect();
        });
        
        observer.observe(this.canvas, {
            attributes: true,
            attributeFilter: ['style']
        });
    }

    setupChatSystem() {
        // Get chat elements
        this.chatContainer = document.getElementById('chatContainer');
        this.chatMessages = document.getElementById('chatMessages');
        this.chatInput = document.getElementById('chatTextInput');
        this.chatSendButton = document.getElementById('chatSendButton');

        if (!this.chatContainer || !this.chatInput || !this.chatSendButton) {
            console.error('Chat elements not found');
            return;
        }

        // Send button click handler
        this.chatSendButton.addEventListener('click', () => {
            this.sendChatMessage();
        });

        // Enter key handler
        this.chatInput.addEventListener('keypress', (event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                this.sendChatMessage();
            }
        });

        // Auto-focus chat input when typing (if canvas doesn't need focus)
        document.addEventListener('keydown', (event) => {
            // Only focus chat if not typing in another input and not pressing special keys
            if (event.target === document.body && 
                event.key.length === 1 && 
                !event.ctrlKey && 
                !event.metaKey &&
                !event.altKey) {
                this.chatInput.focus();
            }
        });

        console.log('Chat system initialized');
    }

    sendChatMessage() {
        if (!this.room || !this.chatInput) return;

        const message = this.chatInput.value.trim();
        if (!message) return;

        // Clear input
        this.chatInput.value = '';

        // Get current user info
        const username = this.room.peers[this.room.clientId]?.username || 'Anonymous';

        // Send chat message via multiplayer
        this.room.send({
            type: 'chat',
            message: message,
            username: username,
            timestamp: Date.now(),
            echo: true // Include sender in broadcast
        });

        console.log('Sent chat message:', message);
    }

    displayChatMessage(data) {
        if (!this.chatMessages) return;

        const messageElement = document.createElement('div');
        messageElement.className = 'chat-message';
        
        // Check if it's our own message
        if (data.clientId === this.room.clientId) {
            messageElement.classList.add('own-message');
        }

        // Special styling for AI messages
        if (data.isAI || data.username === 'Websim AI') {
            messageElement.style.background = 'rgba(0, 255, 136, 0.8)';
            messageElement.style.borderLeft = '3px solid #00ff88';
        }

        // Create message content
        const usernameSpan = document.createElement('span');
        usernameSpan.className = 'username';
        usernameSpan.textContent = data.username + ':';

        const messageText = document.createTextNode(' ' + data.message);

        messageElement.appendChild(usernameSpan);
        messageElement.appendChild(messageText);

        // Add to chat messages
        this.chatMessages.appendChild(messageElement);

        // Scroll to bottom
        this.chatMessages.scrollTop = this.chatMessages.scrollHeight;

        // Remove message after 5 seconds
        setTimeout(() => {
            if (messageElement.parentNode) {
                messageElement.remove();
            }
        }, 5000);

        console.log('Displayed chat message from', data.username, ':', data.message);
    }

    updateCanvasRect() {
        if (this.canvas) {
            this.canvasRect = this.canvas.getBoundingClientRect();
            console.log('Canvas rect updated:', this.canvasRect);
        }
    }

    handleMouseMove(event) {
        if (!this.canvasRect || !this.room) return;

        const now = Date.now();
        if (now - this.lastUpdate < this.updateThrottle) return;

        // Convert mouse position to percentage relative to canvas
        const x = ((event.clientX - this.canvasRect.left) / this.canvasRect.width) * 100;
        const y = ((event.clientY - this.canvasRect.top) / this.canvasRect.height) * 100;

        // Only update if position changed significantly
        const deltaX = Math.abs(x - this.myLastPosition.x);
        const deltaY = Math.abs(y - this.myLastPosition.y);
        
        if (deltaX > 0.5 || deltaY > 0.5) {
            this.myLastPosition = { x, y };
            
            // Send cursor position as percentage
            this.room.updatePresence({
                cursorX: Math.max(0, Math.min(100, x)),
                cursorY: Math.max(0, Math.min(100, y)),
                timestamp: now
            });

            this.lastUpdate = now;
        }
    }

    startFadeChecker() {
        // Check every second for cursors that need to fade
        this.fadeCheckInterval = setInterval(() => {
            this.checkCursorFade();
        }, 1000);
    }

    checkCursorFade() {
        const now = Date.now();
        
        this.cursors.forEach((cursorInfo, clientId) => {
            if (cursorInfo.lastUpdate && (now - cursorInfo.lastUpdate) > this.fadeTimeout) {
                // Fade out cursor
                cursorInfo.element.style.opacity = '0';
            }
        });
    }

    updateCursors(presence) {
        if (!this.canvasRect) return;

        // Update all other users' cursors
        Object.keys(presence).forEach(clientId => {
            if (clientId === this.room.clientId) return; // Skip own cursor

            const userData = presence[clientId];
            if (userData.cursorX !== undefined && userData.cursorY !== undefined) {
                // Get username from room.peers
                const username = this.room.peers[clientId]?.username || `User ${clientId.slice(0, 4)}`;
                this.showCursor(clientId, userData.cursorX, userData.cursorY, username, userData.timestamp);
            }
        });

        // Remove cursors for disconnected users
        this.cursors.forEach((cursorInfo, clientId) => {
            if (!presence[clientId]) {
                this.removeCursor(clientId);
            }
        });
    }

    showCursor(clientId, percentX, percentY, username, timestamp) {
        if (!this.canvasRect) return;

        let cursorInfo = this.cursors.get(clientId);
        
        if (!cursorInfo) {
            // Create new cursor element
            cursorInfo = this.createCursorElement(clientId, username);
            this.cursors.set(clientId, cursorInfo);
            document.body.appendChild(cursorInfo.element);
        }

        // Check if cursor actually moved or has new timestamp
        const newTimestamp = timestamp || Date.now();
        const hasMoved = cursorInfo.lastX !== percentX || cursorInfo.lastY !== percentY;
        const hasNewTimestamp = timestamp && timestamp > cursorInfo.lastUpdate;
        
        // Only update timestamp and reset opacity if cursor actually moved or has newer timestamp
        if (hasMoved || hasNewTimestamp || !cursorInfo.lastUpdate) {
            cursorInfo.lastUpdate = newTimestamp;
            cursorInfo.lastX = percentX;
            cursorInfo.lastY = percentY;
            
            // Reset opacity only when cursor actually moves
            cursorInfo.element.style.opacity = '1';
        }

        // Convert percentage back to screen coordinates
        const x = this.canvasRect.left + (percentX / 100) * this.canvasRect.width;
        const y = this.canvasRect.top + (percentY / 100) * this.canvasRect.height;

        // Update cursor position
        cursorInfo.element.style.left = x + 'px';
        cursorInfo.element.style.top = y + 'px';
        cursorInfo.element.style.display = 'block';

        // Hide cursor if outside canvas bounds
        if (percentX < 0 || percentX > 100 || percentY < 0 || percentY > 100) {
            cursorInfo.element.style.display = 'none';
        }
    }

    createCursorElement(clientId, username) {
        const cursorElement = document.createElement('div');
        const colors = ['#ff6b6b', '#4ecdc4', '#45b7d1', '#f9ca24', '#f0932b', '#eb4d4b', '#6c5ce7', '#00b894'];
        const color = colors[clientId.charCodeAt(0) % colors.length];

        cursorElement.style.cssText = `
            position: fixed;
            pointer-events: none;
            z-index: 10000;
            width: 20px;
            height: 20px;
            display: none;
            opacity: 1;
            transition: opacity 0.5s ease-out;
        `;

        // Create cursor arrow SVG
        cursorElement.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 30 30" style="filter: drop-shadow(1px 1px 2px rgba(0,0,0,0.5)); position: absolute; top: -1.5px; left: -4px;">
               
            <path fill="${color}" stroke='#fff' stroke-width='1' stroke-linejoin='round' d='M18 14.88 8.16 3.15c-.26-.31-.76-.12-.76.28v15.31c0 .36.42.56.7.33l3.1-2.6 1.55 4.25c.08.22.33.34.55.26l1.61-.59a.43.43 0 0 0 .26-.55l-1.55-4.25h4.05c.36 0 .56-.42.33-.7Z'>
</path>
</svg>
            <div style="
                position: absolute;
                top: 15px;
                left: 5px;
                background: ${color};
                color: white;
                padding: 2px 6px;
                border-radius: 3px;
                font-size: 11px;
                font-weight: bold;
                white-space: nowrap;
                box-shadow: 1px 1px 3px rgba(0,0,0,0.3);
            ">${username}</div>
        `;

        return {
            element: cursorElement,
            clientId: clientId,
            username: username,
            lastUpdate: Date.now(),
            lastX: null,
            lastY: null
        };
    }

    removeCursor(clientId) {
        const cursorInfo = this.cursors.get(clientId);
        if (cursorInfo) {
            cursorInfo.element.remove();
            this.cursors.delete(clientId);
            console.log(`Removed cursor for user ${clientId}`);
        }
    }

    // Public method to get current canvas info
    getCanvasInfo() {
        return {
            rect: this.canvasRect,
            canvas: this.canvas,
            activeCursors: this.cursors.size
        };
    }
}

// AI Assistant for Websim
class WebsimAI {
    constructor(multiplayerCursors) {
        this.mp = multiplayerCursors;
        this.isActive = false;
        this.currentTask = null;
        this.position = { x: 50, y: 50 }; // Start in center
        this.aiCursor = null;
        this.actionInterval = null;
        this.lastScreenshot = null;
        this.actionDelay = 2000; // 2 seconds between actions
        this.maxActionsPerSession = 10;
        this.currentActionCount = 0;
        
        this.init();
    }

    async init() {
        this.createAICursor();
        this.addAIControls();
        console.log('Websim AI initialized');
    }

    createAICursor() {
        this.aiCursor = document.createElement('div');
        this.aiCursor.style.cssText = `
            position: fixed;
            pointer-events: none;
            z-index: 10001;
            width: 24px;
            height: 24px;
            display: block;
            opacity: 0.9;
            transition: all 0.3s ease;
        `;

        this.aiCursor.innerHTML = `
            <svg width="24" height="24" viewBox="0 0 30 30" style="filter: drop-shadow(2px 2px 4px rgba(0,0,0,0.7)); position: absolute; top: -2px; left: -5px;">
                <path fill="#00ff88" stroke='#fff' stroke-width='2' stroke-linejoin='round' d='M18 14.88 8.16 3.15c-.26-.31-.76-.12-.76.28v15.31c0 .36.42.56.7.33l3.1-2.6 1.55 4.25c.08.22.33.34.55.26l1.61-.59a.43.43 0 0 0 .26-.55l-1.55-4.25h4.05c.36 0 .56-.42.33-.7Z'></path>
                <circle cx="22" cy="8" r="3" fill="#00ff88" stroke="#fff" stroke-width="1"/>
                <text x="22" y="10" text-anchor="middle" fill="#fff" font-size="8" font-weight="bold">AI</text>
            </svg>
            <div style="
                position: absolute;
                top: 18px;
                left: 8px;
                background: linear-gradient(45deg, #00ff88, #00cc6a);
                color: white;
                padding: 3px 8px;
                border-radius: 4px;
                font-size: 12px;
                font-weight: bold;
                white-space: nowrap;
                box-shadow: 2px 2px 6px rgba(0,0,0,0.4);
                border: 1px solid rgba(255,255,255,0.3);
            ">Websim AI</div>
        `;

        document.body.appendChild(this.aiCursor);
        this.updateAICursorPosition();
    }

    addAIControls() {
        const controlPanel = document.createElement('div');
        controlPanel.style.cssText = `
            position: fixed;
            top: 60px;
            right: 10px;
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 10px;
            border-radius: 8px;
            font-family: Arial, sans-serif;
            font-size: 12px;
            z-index: 10002;
            border: 1px solid #00ff88;
            backdrop-filter: blur(5px);
        `;

        controlPanel.innerHTML = `
            <div style="margin-bottom: 8px; font-weight: bold; color: #00ff88;">🤖 Websim AI</div>
            <button id="aiToggle" style="
                background: #00ff88;
                color: black;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
                margin-right: 5px;
            ">Start AI</button>
            <button id="aiScreenshot" style="
                background: #0088ff;
                color: white;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
            ">Screenshot</button>
            <div id="aiStatus" style="
                margin-top: 8px;
                font-size: 11px;
                color: #888;
            ">Status: Idle</div>
            <div id="aiActions" style="
                margin-top: 4px;
                font-size: 11px;
                color: #888;
            ">Actions: 0/10</div>
        `;

        document.body.appendChild(controlPanel);

        // Event listeners
        document.getElementById('aiToggle').addEventListener('click', () => {
            this.toggleAI();
        });

        document.getElementById('aiScreenshot').addEventListener('click', () => {
            this.takeScreenshotAndAnalyze();
        });
    }

    toggleAI() {
        const button = document.getElementById('aiToggle');
        const status = document.getElementById('aiStatus');

        if (this.isActive) {
            this.stopAI();
            button.textContent = 'Start AI';
            button.style.background = '#00ff88';
            status.textContent = 'Status: Stopped';
        } else {
            this.startAI();
            button.textContent = 'Stop AI';
            button.style.background = '#ff4444';
            status.textContent = 'Status: Active';
        }
    }

    startAI() {
        this.isActive = true;
        this.currentActionCount = 0;
        console.log('Websim AI started');
        
        // Start the AI action loop
        this.actionInterval = setInterval(() => {
            this.performAIAction();
        }, this.actionDelay);

        // Take initial screenshot
        setTimeout(() => {
            this.takeScreenshotAndAnalyze();
        }, 1000);
    }

    stopAI() {
        this.isActive = false;
        if (this.actionInterval) {
            clearInterval(this.actionInterval);
            this.actionInterval = null;
        }
        console.log('Websim AI stopped');
    }

    async performAIAction() {
        if (!this.isActive || this.currentActionCount >= this.maxActionsPerSession) {
            this.stopAI();
            return;
        }

        this.currentActionCount++;
        document.getElementById('aiActions').textContent = `Actions: ${this.currentActionCount}/${this.maxActionsPerSession}`;

        try {
            // Take screenshot and analyze
            const analysis = await this.takeScreenshotAndAnalyze();
            
            if (analysis) {
                await this.executeAIAction(analysis);
            }

        } catch (error) {
            console.error('AI action error:', error);
        }
    }

    async executeAIAction(analysis) {
        if (!analysis || !this.isActive) return;

        const status = document.getElementById('aiStatus');
        status.textContent = `Status: ${analysis.action} - ${analysis.reasoning}`;

        // Send chat message about the action
        this.sendAIChatMessage(`🤖 AI Action: ${analysis.action} - ${analysis.reasoning}`);

        switch (analysis.action) {
            case 'click':
                if (analysis.coordinates) {
                    await this.simulateClick(analysis.coordinates.x, analysis.coordinates.y);
                }
                break;

            case 'type':
                if (analysis.text) {
                    await this.simulateTyping(analysis.text);
                }
                break;

            case 'navigate':
                // Navigate to websim.com
                await this.navigateToWebsim();
                break;

            case 'wait':
                // Just wait for next cycle
                console.log('AI waiting:', analysis.reasoning);
                break;
        }
    }

    sendAIChatMessage(message) {
        if (!this.mp.room) return;

        // Send AI chat message via multiplayer
        this.mp.room.send({
            type: 'chat',
            message: message,
            username: 'Websim AI',
            timestamp: Date.now(),
            echo: true,
            isAI: true
        });
    }

    async simulateClick(percentX, percentY) {
        if (!this.mp.canvasRect) return;

        // Send chat message about the click
        this.sendAIChatMessage(`🎯 Clicking at position ${percentX.toFixed(1)}%, ${percentY.toFixed(1)}%`);

        // Update AI cursor position
        this.position.x = percentX;
        this.position.y = percentY;
        this.updateAICursorPosition();

        // Send multiplayer cursor update
        if (this.mp.room) {
            this.mp.room.updatePresence({
                aiCursorX: percentX,
                aiCursorY: percentY,
                aiAction: 'click',
                timestamp: Date.now()
            });
        }

        // Animate cursor movement
        await this.animateToPosition(percentX, percentY);

        // Simulate VNC click
        await this.sendVNCClick(percentX, percentY);

        console.log(`AI clicked at ${percentX}%, ${percentY}%`);
    }

    async simulateTyping(text) {
        if (!this.mp.room) return;

        // Send chat message about typing
        this.sendAIChatMessage(`⌨️ Typing: "${text}"`);

        // Update presence to show typing
        this.mp.room.updatePresence({
            aiAction: 'typing',
            aiText: text.substring(0, 50) + '...',
            timestamp: Date.now()
        });

        // Type character by character
        for (let char of text) {
            await this.sendVNCKeypress(char);
            await this.delay(100); // Small delay between keystrokes
        }

        console.log(`AI typed: ${text}`);
    }

    async navigateToWebsim() {
        // Send chat message about navigation
        this.sendAIChatMessage(`🌐 Navigating to websim.com`);

        // Type websim.com in address bar (assuming browser is open)
        await this.simulateClick(50, 5); // Click address bar
        await this.delay(500);
        
        // Clear and type URL
        await this.sendVNCKeyCombo(['ctrl', 'a']); // Select all
        await this.delay(200);
        await this.simulateTyping('https://websim.com');
        await this.delay(500);
        await this.sendVNCKeypress('Enter');
        
        console.log('AI navigating to websim.com');
    }

    async takeScreenshotAndAnalyze() {
        if (!this.mp.canvas) return null;

        try {
            // Send chat message about screenshot analysis
            this.sendAIChatMessage(`📸 Taking screenshot and analyzing...`);

            // Take screenshot
            const blob = await new Promise(resolve => {
                this.mp.canvas.toBlob(resolve, 'image/png');
            });

            // Convert to data URL for AI analysis
            const dataUrl = await this.blobToDataURL(blob);
            
            // Analyze with AI
            const analysis = await this.analyzeScreenshot(dataUrl);
            
            this.lastScreenshot = {
                blob: blob,
                dataUrl: dataUrl,
                analysis: analysis,
                timestamp: Date.now()
            };

            // Send chat message about analysis result
            if (analysis && analysis.reasoning) {
                this.sendAIChatMessage(`🧠 Analysis: ${analysis.reasoning}`);
            }

            console.log('AI Screenshot Analysis:', analysis);
            return analysis;

        } catch (error) {
            this.sendAIChatMessage(`❌ Screenshot analysis failed: ${error.message}`);
            console.error('Screenshot analysis error:', error);
            return null;
        }
    }

    async analyzeScreenshot(imageDataUrl) {
        try {
            const completion = await websim.chat.completions.create({
                messages: [
                    {
                        role: "system",
                        content: `You are an AI assistant helping to navigate websim.com. Your goal is to:
1. Find the prompt input bar on websim.com
2. Navigate to websim.com if not already there
3. Analyze the current page and suggest the next action
4. Stay focused on websim.com tasks only

Respond with JSON containing:
{
  "action": "click|type|navigate|wait",
  "target": "description of what to click/interact with",
  "coordinates": {"x": percentage, "y": percentage},
  "text": "text to type if action is type",
  "reasoning": "why this action"
}`
                    },
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: "Analyze this screenshot of a VNC session. What should I do next to navigate websim.com and find the prompt input? Provide coordinates as percentages (0-100)."
                            },
                            {
                                type: "image_url",
                                image_url: { url: imageDataUrl }
                            }
                        ]
                    }
                ],
                json: true
            });

            return JSON.parse(completion.content);

        } catch (error) {
            console.error('AI analysis error:', error);
            return {
                action: "wait",
                reasoning: "Analysis failed, waiting for next cycle"
            };
        }
    }

    async sendVNCClick(percentX, percentY) {
        // Get RFB object
        const rfb = window.rfb || (window.UI && window.UI.rfb);
        if (!rfb || !this.mp.canvasRect) return;

        // Convert percentage to canvas pixels
        const canvasX = (percentX / 100) * this.mp.canvasRect.width;
        const canvasY = (percentY / 100) * this.mp.canvasRect.height;

        // Send mouse click to VNC
        if (typeof rfb.sendPointerEvent === 'function') {
            // Mouse down
            rfb.sendPointerEvent(canvasX, canvasY, 0x01);
            await this.delay(100);
            // Mouse up
            rfb.sendPointerEvent(canvasX, canvasY, 0x00);
        }
    }

    async sendVNCKeypress(key) {
        const rfb = window.rfb || (window.UI && window.UI.rfb);
        if (!rfb || typeof rfb.sendKey !== 'function') return;

        // Convert character to keysym
        let keysym;
        if (key.length === 1) {
            keysym = key.charCodeAt(0);
        } else {
            // Special keys
            const specialKeys = {
                'Enter': 0xff0d,
                'Backspace': 0xff08,
                'Tab': 0xff09,
                'Escape': 0xff1b,
                'Space': 0x0020
            };
            keysym = specialKeys[key] || 0;
        }

        if (keysym) {
            rfb.sendKey(keysym, key, true);  // Key down
            await this.delay(50);
            rfb.sendKey(keysym, key, false); // Key up
        }
    }

    async sendVNCKeyCombo(keys) {
        const rfb = window.rfb || (window.UI && window.UI.rfb);
        if (!rfb || typeof rfb.sendKey !== 'function') return;

        const keyMap = {
            'ctrl': 0xffe3,
            'alt': 0xffe9,
            'shift': 0xffe1,
            'a': 0x0061
        };

        // Press all keys down
        for (let key of keys) {
            const keysym = keyMap[key.toLowerCase()];
            if (keysym) {
                rfb.sendKey(keysym, key, true);
            }
        }

        await this.delay(100);

        // Release all keys
        for (let key of keys.reverse()) {
            const keysym = keyMap[key.toLowerCase()];
            if (keysym) {
                rfb.sendKey(keysym, key, false);
            }
        }
    }

    blobToDataURL(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    updateAICursorPosition() {
        if (!this.aiCursor || !this.mp.canvasRect) return;

        // Convert percentage to screen coordinates
        const x = this.mp.canvasRect.left + (this.position.x / 100) * this.mp.canvasRect.width;
        const y = this.mp.canvasRect.top + (this.position.y / 100) * this.mp.canvasRect.height;

        // Update AI cursor position
        this.aiCursor.style.left = x + 'px';
        this.aiCursor.style.top = y + 'px';
    }

    async animateToPosition(percentX, percentY) {
        if (!this.aiCursor || !this.mp.canvasRect) return;

        const steps = 20;
        const startX = this.position.x;
        const startY = this.position.y;
        const deltaX = percentX - startX;
        const deltaY = percentY - startY;

        for (let i = 0; i <= steps; i++) {
            const progress = i / steps;
            const currentX = startX + (deltaX * progress);
            const currentY = startY + (deltaY * progress);

            this.position.x = currentX;
            this.position.y = currentY;
            this.updateAICursorPosition();

            await this.delay(50); // Small delay for smooth animation
        }
    }

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    // Public methods
    getStatus() {
        return {
            isActive: this.isActive,
            position: this.position,
            currentTask: this.currentTask,
            actionCount: this.currentActionCount,
            lastScreenshot: this.lastScreenshot ? this.lastScreenshot.timestamp : null
        };
    }
}

// Initialize multiplayer cursors
const multiplayerCursors = new MultiplayerCursors();

// Export for debugging
window.multiplayerCursors = multiplayerCursors;
window.WebsimAI = WebsimAI;

console.log('Multiplayer cursors with AI loaded');