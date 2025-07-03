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

        // Create cursor arrow SVG with more prominent username display
        cursorElement.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 30 30" style="filter: drop-shadow(2px 2px 4px rgba(0,0,0,0.7)); position: absolute; top: -1.5px; left: -4px;">
               
            <path fill="${color}" stroke='#fff' stroke-width='2' stroke-linejoin='round' d='M18 14.88 8.16 3.15c-.26-.31-.76-.12-.76.28v15.31c0 .36.42.56.7.33l3.1-2.6 1.55 4.25c.08.22.33.34.55.26l1.61-.59a.43.43 0 0 0 .26-.55l-1.55-4.25h4.05c.36 0 .56-.42.33-.7Z'>
</path>
</svg>
            <div style="
                position: absolute;
                top: 15px;
                left: 5px;
                background: linear-gradient(135deg, ${color}, ${color}dd);
                color: white;
                padding: 3px 8px;
                border-radius: 4px;
                font-size: 12px;
                font-weight: bold;
                white-space: nowrap;
                box-shadow: 2px 2px 6px rgba(0,0,0,0.5);
                border: 1px solid rgba(255,255,255,0.3);
                text-shadow: 1px 1px 2px rgba(0,0,0,0.7);
            ">👤 ${username}</div>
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
        this.actionDelay = 3000; // 3 seconds between action sequences
        this.maxActionsPerSession = 20;
        this.currentActionCount = 0;
        this.actionQueue = []; // Queue for planned actions
        this.currentPlan = null; // Current multi-step plan
        this.tabLockActive = false;
        this.rapidClickMode = false;
        this.navigationHistory = []; // Track where we've been
        this.lastKnownWebsimLocation = null;
        
        // Bind ALL methods to avoid 'this' issues
        this.updateAICursorPosition = this.updateAICursorPosition.bind(this);
        this.createAICursor = this.createAICursor.bind(this);
        this.sendAIChatMessage = this.sendAIChatMessage.bind(this);
        this.takeScreenshotAndAnalyze = this.takeScreenshotAndAnalyze.bind(this);
        this.simulateClick = this.simulateClick.bind(this);
        this.simulateTyping = this.simulateTyping.bind(this);
        this.navigateToWebsim = this.navigateToWebsim.bind(this);
        this.handleTabLock = this.handleTabLock.bind(this);
        this.rapidClick = this.rapidClick.bind(this);
        this.returnToWebsim = this.returnToWebsim.bind(this);
        
        this.init();
    }

    async init() {
        this.createAICursor();
        this.addAIControls();
        this.setupTabLock();
        console.log('Websim AI initialized');
    }

    setupTabLock() {
        // Prevent tab switching when AI is active
        document.addEventListener('keydown', this.handleTabLock, true);
        console.log('Tab lock system initialized');
    }

    handleTabLock(event) {
        if (!this.tabLockActive) return;

        // Block common tab switching combinations
        const isTabSwitch = (
            (event.ctrlKey && event.key === 'Tab') ||
            (event.ctrlKey && event.key === 'PageUp') ||
            (event.ctrlKey && event.key === 'PageDown') ||
            (event.ctrlKey && event.shiftKey && event.key === 'Tab') ||
            (event.altKey && event.key === 'Tab') ||
            (event.metaKey && event.key === 'Tab')
        );

        if (isTabSwitch) {
            event.preventDefault();
            event.stopPropagation();
            this.sendAIChatMessage(`🔒 Tab switching blocked - AI is working!`);
            console.log('Blocked tab switch attempt while AI is active');
        }
    }

    activateTabLock() {
        this.tabLockActive = true;
        this.sendAIChatMessage(`🔒 Tab lock activated - Users cannot switch tabs while AI works`);
    }

    deactivateTabLock() {
        this.tabLockActive = false;
        this.sendAIChatMessage(`🔓 Tab lock deactivated - Users can switch tabs again`);
    }

    async rapidClick(percentX, percentY, clickCount = 5, delay = 100) {
        this.rapidClickMode = true;
        this.sendAIChatMessage(`⚡ Rapid clicking ${clickCount} times at ${percentX.toFixed(1)}%, ${percentY.toFixed(1)}%`);
        
        // Move to position first
        await this.animateToPosition(percentX, percentY, 300); // Faster animation
        
        // Perform rapid clicks
        for (let i = 0; i < clickCount; i++) {
            await this.sendVNCClick(percentX, percentY);
            await this.delay(delay);
            
            // Visual feedback
            if (this.aiCursor) {
                this.aiCursor.style.transform = `scale(${1.2 - (i * 0.04)})`;
            }
        }
        
        // Reset cursor scale
        if (this.aiCursor) {
            this.aiCursor.style.transform = 'scale(1)';
        }
        
        this.rapidClickMode = false;
        this.sendAIChatMessage(`✅ Rapid clicking completed`);
    }

    recordNavigationState() {
        const currentState = {
            position: { ...this.position },
            timestamp: Date.now(),
            screenshot: this.lastScreenshot ? this.lastScreenshot.dataUrl : null,
            url: 'current_page' // Could be enhanced to detect actual URL
        };
        
        this.navigationHistory.push(currentState);
        
        // Keep only last 10 states
        if (this.navigationHistory.length > 10) {
            this.navigationHistory.shift();
        }
    }

    async returnToWebsim() {
        this.sendAIChatMessage(`🔄 Attempting to return to websim.com...`);
        
        // Try multiple strategies to get back to websim
        const strategies = [
            // Strategy 1: Use browser back button
            async () => {
                await this.sendVNCKeyCombo(['alt', 'Left']);
                await this.delay(2000);
            },
            
            // Strategy 2: Try address bar navigation
            async () => {
                await this.simulateClick(50, 5); // Click address bar
                await this.delay(500);
                await this.sendVNCKeyCombo(['ctrl', 'a']); // Select all
                await this.delay(200);
                await this.simulateTyping('https://websim.com');
                await this.delay(500);
                await this.sendVNCKeypress('Enter');
                await this.delay(3000);
            },
            
            // Strategy 3: Use browser home button if visible
            async () => {
                await this.simulateClick(10, 5); // Try home button area
                await this.delay(1000);
            }
        ];
        
        for (let i = 0; i < strategies.length; i++) {
            try {
                this.sendAIChatMessage(`🔄 Trying return strategy ${i + 1}/3...`);
                await strategies[i]();
                
                // Take screenshot to verify if we're back
                const analysis = await this.takeScreenshotAndAnalyze();
                if (analysis && analysis.current_state && analysis.current_state.includes('websim')) {
                    this.sendAIChatMessage(`✅ Successfully returned to websim.com!`);
                    this.lastKnownWebsimLocation = { ...this.position };
                    return true;
                }
            } catch (error) {
                console.error(`Return strategy ${i + 1} failed:`, error);
            }
        }
        
        this.sendAIChatMessage(`❌ Could not return to websim.com automatically`);
        return false;
    }

    sendAIChatMessage(message) {
        if (!this.mp.room) return;

        // Send AI chat message via multiplayer
        this.mp.room.send({
            type: 'chat',
            message: message,
            username: 'Websim AI',
            isAI: true,
            timestamp: Date.now(),
            echo: true
        });

        console.log('AI sent chat message:', message);
    }

    addAIControls() {
        const controlPanel = document.createElement('div');
        controlPanel.style.cssText = `
            position: fixed;
            top: 60px;
            right: 10px;
            background: rgba(0, 0, 0, 0.9);
            color: white;
            padding: 12px;
            border-radius: 8px;
            font-family: Arial, sans-serif;
            font-size: 12px;
            z-index: 10002;
            border: 1px solid #00ff88;
            backdrop-filter: blur(5px);
            min-width: 220px;
        `;

        controlPanel.innerHTML = `
            <div style="margin-bottom: 8px; font-weight: bold; color: #00ff88;">🤖 Websim AI Controller</div>
            <button id="aiToggle" style="
                background: #00ff88;
                color: black;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
                margin-right: 5px;
                margin-bottom: 5px;
            ">Start AI</button>
            <button id="aiScreenshot" style="
                background: #0088ff;
                color: white;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
                margin-bottom: 5px;
            ">Analyze</button>
            <br>
            <button id="aiTabLock" style="
                background: #ff8800;
                color: white;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
                margin-right: 5px;
                margin-bottom: 5px;
            ">Tab Lock</button>
            <button id="aiReturn" style="
                background: #8800ff;
                color: white;
                border: none;
                padding: 6px 12px;
                border-radius: 4px;
                cursor: pointer;
                font-weight: bold;
                margin-bottom: 5px;
            ">Return</button>
            <div id="aiStatus" style="
                margin-top: 8px;
                font-size: 11px;
                color: #ccc;
                word-wrap: break-word;
            ">Status: Idle</div>
            <div id="aiActions" style="
                margin-top: 4px;
                font-size: 11px;
                color: #888;
            ">Actions: 0/20</div>
            <div id="aiQueue" style="
                margin-top: 4px;
                font-size: 11px;
                color: #666;
            ">Queue: 0 pending</div>
            <div id="aiTabLockStatus" style="
                margin-top: 4px;
                font-size: 11px;
                color: #ff8800;
            ">Tab Lock: OFF</div>
        `;

        document.body.appendChild(controlPanel);

        // Event listeners
        document.getElementById('aiToggle').addEventListener('click', () => {
            this.toggleAI();
        });

        document.getElementById('aiScreenshot').addEventListener('click', () => {
            this.createActionPlan();
        });

        document.getElementById('aiTabLock').addEventListener('click', () => {
            this.toggleTabLock();
        });

        document.getElementById('aiReturn').addEventListener('click', () => {
            this.returnToWebsim();
        });

        // Update displays periodically
        setInterval(() => {
            const queueDisplay = document.getElementById('aiQueue');
            const tabLockDisplay = document.getElementById('aiTabLockStatus');
            if (queueDisplay) {
                queueDisplay.textContent = `Queue: ${this.actionQueue.length} pending`;
            }
            if (tabLockDisplay) {
                tabLockDisplay.textContent = `Tab Lock: ${this.tabLockActive ? 'ON' : 'OFF'}`;
                tabLockDisplay.style.color = this.tabLockActive ? '#ff4444' : '#ff8800';
            }
        }, 1000);
    }

    toggleTabLock() {
        if (this.tabLockActive) {
            this.deactivateTabLock();
        } else {
            this.activateTabLock();
        }
    }

    startAI() {
        this.isActive = true;
        this.currentActionCount = 0;
        this.activateTabLock(); // Automatically activate tab lock when AI starts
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
        this.deactivateTabLock(); // Deactivate tab lock when AI stops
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

        // If we have queued actions, execute them first
        if (this.actionQueue.length > 0) {
            await this.executeQueuedAction();
            return;
        }

        this.currentActionCount++;
        document.getElementById('aiActions').textContent = `Actions: ${this.currentActionCount}/${this.maxActionsPerSession}`;

        try {
            // Take screenshot and create comprehensive plan
            const plan = await this.createActionPlan();
            
            if (plan && plan.actions && plan.actions.length > 0) {
                this.currentPlan = plan;
                this.actionQueue = [...plan.actions];
                this.sendAIChatMessage(`🧠 New Plan: ${plan.goal} (${plan.actions.length} steps)`);
                
                // Start executing the plan
                await this.executeQueuedAction();
            }

        } catch (error) {
            console.error('AI planning error:', error);
            this.sendAIChatMessage(`❌ Planning failed: ${error.message}`);
        }
    }

    async createActionPlan() {
        if (!this.mp.canvas) return null;

        try {
            this.sendAIChatMessage(`📸 Analyzing current state and creating action plan...`);

            // Take screenshot
            const blob = await new Promise(resolve => {
                this.mp.canvas.toBlob(resolve, 'image/png');
            });

            const dataUrl = await this.blobToDataURL(blob);
            
            // Create comprehensive plan with AI
            const plan = await this.analyzePage(dataUrl);
            
            this.lastScreenshot = {
                blob: blob,
                dataUrl: dataUrl,
                plan: plan,
                timestamp: Date.now()
            };

            console.log('AI Action Plan:', plan);
            return plan;

        } catch (error) {
            this.sendAIChatMessage(`❌ Planning failed: ${error.message}`);
            console.error('Planning error:', error);
            return null;
        }
    }

    async analyzePage(imageDataUrl) {
        try {
            const completion = await websim.chat.completions.create({
                messages: [
                    {
                        role: "system",
                        content: `You are Websim AI, an advanced assistant specialized in navigating websim.com to create interactive web content.

Your primary goal: Navigate to websim.com and use the prompt input to create something interesting.

Enhanced capabilities:
- You can rapid click when needed (use rapid_click action)
- You can return to previous locations if you get lost
- You focus intensely on websim.com tasks
- You can detect if you're off-track and course-correct

Current context awareness:
- This is a VNC session showing a desktop/browser
- You need to identify the current state and plan multiple sequential actions
- Focus on websim.com tasks only
- Plan 3-7 actions per sequence for efficiency
- Use rapid clicking for stubborn elements
- Always verify you're still on websim.com

Respond with JSON containing a comprehensive action plan:
{
  "current_state": "description of what you see",
  "goal": "what you want to accomplish",
  "is_on_websim": true/false,
  "actions": [
    {
      "type": "click|type|navigate|scroll|key_combo|wait|rapid_click|return_to_websim",
      "description": "clear description of this step",
      "coordinates": {"x": percentage, "y": percentage},
      "text": "text to type if needed",
      "keys": ["ctrl", "a"], // for key combinations
      "direction": "up|down", // for scroll
      "amount": 3, // scroll amount
      "click_count": 5, // for rapid_click
      "delay": 1000 // milliseconds to wait before next action
    }
  ],
  "reasoning": "why this sequence of actions will accomplish the goal"
}`
                    },
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: "Analyze this VNC screenshot and create a detailed action plan to navigate websim.com and use it effectively. Plan multiple steps in sequence. Use rapid clicking if needed. Coordinates should be percentages (0-100)."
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
                current_state: "Analysis failed",
                goal: "Wait and retry",
                is_on_websim: false,
                actions: [
                    {
                        type: "wait",
                        description: "Analysis failed, waiting before retry",
                        delay: 3000
                    }
                ],
                reasoning: "AI analysis encountered an error, waiting before next attempt"
            };
        }
    }

    async executeQueuedAction() {
        if (this.actionQueue.length === 0) return;

        const action = this.actionQueue.shift();
        const status = document.getElementById('aiStatus');
        
        status.textContent = `Status: ${action.type} - ${action.description}`;
        this.sendAIChatMessage(`🎯 Step ${this.currentPlan.actions.length - this.actionQueue.length}/${this.currentPlan.actions.length}: ${action.description}`);

        // Record navigation state before major actions
        if (['click', 'navigate', 'rapid_click', 'return_to_websim'].includes(action.type)) {
            this.recordNavigationState();
        }

        try {
            switch (action.type) {
                case 'click':
                    if (action.coordinates) {
                        await this.simulateClick(action.coordinates.x, action.coordinates.y);
                    }
                    break;

                case 'rapid_click':
                    if (action.coordinates) {
                        const clickCount = action.click_count || 5;
                        await this.rapidClick(action.coordinates.x, action.coordinates.y, clickCount);
                    }
                    break;

                case 'type':
                    if (action.text) {
                        await this.simulateTyping(action.text);
                    }
                    break;

                case 'navigate':
                    await this.navigateToWebsim();
                    break;

                case 'return_to_websim':
                    await this.returnToWebsim();
                    break;

                case 'scroll':
                    await this.simulateScroll(action.direction || 'down', action.amount || 3);
                    break;

                case 'key_combo':
                    if (action.keys) {
                        await this.sendVNCKeyCombo(action.keys);
                    }
                    break;

                case 'wait':
                    await this.delay(action.duration || 2000);
                    break;
            }

            // If more actions in queue, schedule next one
            if (this.actionQueue.length > 0) {
                setTimeout(() => {
                    this.executeQueuedAction();
                }, action.delay || 1000);
            } else {
                this.sendAIChatMessage(`✅ Plan completed! Taking new screenshot to assess results.`);
                // Take a new screenshot after plan completion
                setTimeout(() => {
                    this.takeScreenshotAndAnalyze();
                }, 2000);
            }

        } catch (error) {
            console.error('Action execution error:', error);
            this.sendAIChatMessage(`❌ Action failed: ${action.description} - ${error.message}`);
        }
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

    async simulateScroll(direction, amount) {
        const rfb = window.rfb || (window.UI && window.UI.rfb);
        if (!rfb) return;

        this.sendAIChatMessage(`📜 Scrolling ${direction} (${amount} steps)`);

        // Send scroll events
        for (let i = 0; i < amount; i++) {
            if (direction === 'down') {
                // Scroll down (button 5)
                rfb.sendPointerEvent(this.mp.canvasRect.width/2, this.mp.canvasRect.height/2, 0x10);
                await this.delay(100);
                rfb.sendPointerEvent(this.mp.canvasRect.width/2, this.mp.canvasRect.height/2, 0x00);
            } else {
                // Scroll up (button 4)
                rfb.sendPointerEvent(this.mp.canvasRect.width/2, this.mp.canvasRect.height/2, 0x08);
                await this.delay(100);
                rfb.sendPointerEvent(this.mp.canvasRect.width/2, this.mp.canvasRect.height/2, 0x00);
            }
            await this.delay(200);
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

    async animateToPosition(percentX, percentY, duration = 1000) {
        if (!this.aiCursor || !this.mp.canvasRect) return;

        const steps = Math.floor(duration / 50); // 50ms per step
        const startX = this.position.x;
        const startY = this.position.y;
        const deltaX = percentX - startX;
        const deltaY = percentY - startY;

        for (let i = 0; i <= steps; i++) {
            const progress = i / steps;
            // Use easing function for smoother animation
            const easeProgress = 1 - Math.pow(1 - progress, 3);
            const currentX = startX + (deltaX * easeProgress);
            const currentY = startY + (deltaY * easeProgress);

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