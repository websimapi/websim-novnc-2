// Improved Audio client for noVNC with proper WebSocket audio streaming
class AudioClient {
    constructor(host, port) {
        this.host = host;
        this.port = port;
        this.websocket = null;
        this.audioContext = null;
        this.sourceBuffer = null;
        this.mediaSource = null;
        this.audioElement = null;
        this.connected = false;
        
        // Audio queue system for sequential processing
        this.audioQueue = [];
        this.isProcessing = false;
        this.totalBytesReceived = 0;
        this.totalChunksProcessed = 0;
    }

    async initialize() {
        try {
            // Create audio element with proper controls and positioning
            this.audioElement = document.createElement('audio');
            this.audioElement.controls = true;
            this.audioElement.autoplay = true;
            this.audioElement.muted = false;
            this.userInteracted = false;
            
            // Position audio controls for visibility and debugging
            this.audioElement.style.position = 'absolute';
            this.audioElement.style.top = '0';
            this.audioElement.style.right = '0';
            this.audioElement.style.zIndex = '-1';
            this.audioElement.style.backgroundColor = 'rgba(0,0,0,0.8)';
            this.audioElement.style.borderRadius = '4px';
            this.audioElement.style.padding = '4px';
            
            document.body.appendChild(this.audioElement);
            
            // Set up user interaction handlers to start audio and remove controls
            this.setupUserInteractionHandlers();
            
            console.log('Audio client initialized with improved streaming and auto-play on interaction');
        } catch (error) {
            console.error('Failed to initialize audio client:', error);
        }
    }

    setupUserInteractionHandlers() {
        // List of events that indicate user interaction
        const interactionEvents = ['click', 'mousedown', 'touchstart', 'keydown'];
        
        const handleUserInteraction = () => {
            if (!this.userInteracted && this.audioElement) {
                this.userInteracted = true;
                this.audioElement.controls = false;
                this.audioElement.style.display = 'none';
                // Try to play the audio
                this.audioElement.play().then(() => {
                    console.log('Audio started playing after user interaction');
                    
                    // Remove controls and make audio invisible
                    this.audioElement.controls = false;
                    this.audioElement.style.display = 'none';
                    
                    // Remove all event listeners since we only need this once
                    interactionEvents.forEach(eventType => {
                        document.removeEventListener(eventType, handleUserInteraction, true);
                    });
                    
                }).catch(error => {
                    console.log('Audio play failed, keeping controls visible:', error);
                    // Keep controls visible if play fails so user can manually start
                });
            }
        };
        
        // Add event listeners for all interaction types (using capture phase)
        interactionEvents.forEach(eventType => {
            document.addEventListener(eventType, handleUserInteraction, true);
        });
        
        console.log('User interaction handlers set up for audio auto-play');
    }

    connect() {
        if (this.connected) {
            console.log('Audio client already connected');
            return;
        }

        const protocol ='wss:' 
        const wsUrl = `${protocol}//${this.host}:${this.port}`;
        console.log('Connecting to audio server:', wsUrl);
        
        this.websocket = new WebSocket(wsUrl);
        this.websocket.binaryType = 'arraybuffer';
        
        this.websocket.onopen = () => {
            console.log('Audio WebSocket connected');
            this.connected = true;
            this.setupMediaSource();
        };
        
        this.websocket.onmessage = (event) => {
            this.handleAudioData(event.data);
        };
        
        this.websocket.onclose = () => {
            console.log('Audio WebSocket disconnected');
            this.connected = false;
            this.resetQueues();
            // Attempt to reconnect after 3 seconds
            setTimeout(() => this.connect(), 3000);
        };
        
        this.websocket.onerror = (error) => {
            console.error('Audio WebSocket error:', error);
        };
    }

    setupMediaSource() {
        try {
            this.mediaSource = new MediaSource();
            this.audioElement.src = URL.createObjectURL(this.mediaSource);
            
            this.mediaSource.addEventListener('sourceopen', () => {
                try {
                    // Try different codec options for better compatibility
                    const codecs = [
                        'audio/webm; codecs="opus"',
                        'audio/webm; codecs="vorbis"',
                        'audio/mp4; codecs="mp4a.40.2"'
                    ];
                    
                    let codecFound = false;
                    for (const codec of codecs) {
                        if (MediaSource.isTypeSupported(codec)) {
                            this.sourceBuffer = this.mediaSource.addSourceBuffer(codec);
                            console.log(`MediaSource ready with codec: ${codec}`);
                            codecFound = true;
                            break;
                        }
                    }
                    
                    if (!codecFound) {
                        throw new Error('No supported audio codec found');
                    }
                    
                    // Set up buffer event handlers
                    this.sourceBuffer.addEventListener('updateend', () => {
                        this.processQueue();
                    });
                    
                    this.sourceBuffer.addEventListener('error', (e) => {
                        console.error('SourceBuffer error:', e);
                    });
                    
                } catch (error) {
                    console.error('Failed to create source buffer:', error);
                    throw error;
                }
            });
            
            this.mediaSource.addEventListener('error', (e) => {
                console.error('MediaSource error:', e);
            });
            
        } catch (error) {
            console.error('MediaSource not supported or failed to setup:', error);
            // No fallback - streaming requires MediaSource API
            throw new Error('MediaSource API required for audio streaming');
        }
    }

    // FIXED: Queue audio data instead of dropping it
    handleAudioData(data) {
        if (!this.connected || !data || data.byteLength === 0) {
            return;
        }
        
        this.totalBytesReceived += data.byteLength;
        
        // Add to queue as Uint8Array for consistent handling
        this.audioQueue.push(new Uint8Array(data));
        
        // Start processing if not already doing so
        if (!this.isProcessing) {
            this.processQueue();
        }
    }

    // FIXED: Process queued audio data sequentially
    processQueue() {
        // Check if we can process the next chunk
        if (this.audioQueue.length === 0 || 
            !this.sourceBuffer || 
            this.sourceBuffer.updating ||
            this.mediaSource.readyState !== 'open') {
            this.isProcessing = false;
            return;
        }

        this.isProcessing = true;
        const chunk = this.audioQueue.shift();
        this.totalChunksProcessed++;
        
        try {
            // console.log(`Processing audio chunk ${this.totalChunksProcessed}, queue size: ${this.audioQueue.length}`);
            this.sourceBuffer.appendBuffer(chunk);
            
            // The 'updateend' event listener will call processQueue() again
        } catch (error) {
            console.error('Error appending audio buffer:', error);
            this.isProcessing = false;
            
            // Try to continue with next chunk after a short delay
            setTimeout(() => {
                if (this.audioQueue.length > 0) {
                    this.processQueue();
                }
            }, 100);
        }
    }

    resetQueues() {
        this.audioQueue = [];
        this.isProcessing = false;
        this.totalBytesReceived = 0;
        this.totalChunksProcessed = 0;
        console.log('Audio queues reset');
    }

    disconnect() {
        if (this.websocket) {
            this.websocket.close();
        }
        this.connected = false;
        this.userInteracted = false;
        
        this.resetQueues();
        
        if (this.audioElement) {
            this.audioElement.pause();
            this.audioElement.remove();
        }
        
        if (this.mediaSource) {
            try {
                if (this.mediaSource.readyState === 'open') {
                    this.mediaSource.endOfStream();
                }
            } catch (error) {
                // Ignore errors when ending stream
                console.log('MediaSource end stream error (ignored):', error);
            }
        }
    }

    setVolume(volume) {
        if (this.audioElement) {
            this.audioElement.volume = Math.max(0, Math.min(1, volume));
        }
    }

    mute() {
        if (this.audioElement) {
            this.audioElement.muted = true;
        }
    }

    unmute() {
        if (this.audioElement) {
            this.audioElement.muted = false;
        }
    }

    // Debug method to check status
    getStatus() {
        return {
            connected: this.connected,
            queueSize: this.audioQueue.length,
            isProcessing: this.isProcessing,
            totalBytes: this.totalBytesReceived,
            totalChunks: this.totalChunksProcessed,
            mediaSourceState: this.mediaSource?.readyState,
            bufferUpdating: this.sourceBuffer?.updating
        };
    }
}

// Global audio client instance
let audioClient = null;

// Function to read query variables (same as main VNC client)
function readQueryVariable(name, defaultValue) {
    // A URL with a query parameter can look like this:
    // https://www.example.com?myqueryparam=myvalue
    //
    // Note that we use location.href instead of location.search
    // because Firefox < 53 has a bug w.r.t location.search
    const re = new RegExp(".*[?&]" + name + "=([^&#]*)"),
        match = document.location.href.match(re);

    if (match) {
        // We have to decode the URL since want the cleartext value
        return decodeURIComponent(match[1]);
    }

    return defaultValue;
}

// Initialize audio when page loads
document.addEventListener('DOMContentLoaded', () => {
    // Get audio server details from URL parameters (same as main VNC client)
    const host = readQueryVariable("host", "docker-headless-vnc-container.fly.dev");

    
    // If no port specified, use default audio port
        port = '8081';
    
    audioClient = new AudioClient(host, port);
    audioClient.initialize().then(() => {
        audioClient.connect();
        
        // Add debug info to console
        setInterval(() => {
            if (audioClient.connected) {
                console.log('Audio status:', audioClient.getStatus());
            }
        }, 5000);
        
    }).catch(error => {
        console.error('Failed to initialize audio client:', error);
    });
});

// Export for use in other scripts and debugging
window.AudioClient = AudioClient;
window.audioClient = audioClient;

// Debug helpers
window.debugAudio = {
    getStatus: () => audioClient?.getStatus(),
    mute: () => audioClient?.mute(),
    unmute: () => audioClient?.unmute(),
    setVolume: (vol) => audioClient?.setVolume(vol)
};