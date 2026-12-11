// YouTube Player Enhancer - Shared Audio Pipeline

class AudioPipeline {
  constructor(settingsManager, domCache) {
    this.settings = settingsManager;
    this.domCache = domCache;

    this.audioContext = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.compressorNode = null;
    this.stereoPannerNode = null;
    this.connectedVideoElement = null;
    this.routedSource = null;
    this.routedKey = null;

    // createMediaElementSource는 요소당 한 번만 호출 가능하므로 생성한 소스를 보관
    this.sourceNodes = new WeakMap();

    this.videoPlayHandler = null;
    this.videoPlayHandlerTarget = null;
    this.userActivationHandler = null;
    this.visibilityChangeHandler = null;
    this.stateChangeHandler = null;
    this.navigationHandler = null;
    this.reconnectTimer = null;
    this.resumePending = false;
    this.lastAutoResumeTime = 0;

    this.setupNavigationListener();
  }

  static getInstance(settingsManager, domCache) {
    if (!window.YouTubeEnhancer.audioPipeline) {
      window.YouTubeEnhancer.audioPipeline = new AudioPipeline(settingsManager, domCache);
    }
    return window.YouTubeEnhancer.audioPipeline;
  }

  isDebugEnabled() {
    return !!this.settings.getSetting('debugMode');
  }

  isAnyEffectEnabled() {
    return !!(
      this.settings.getSetting('enableCompressor') ||
      this.settings.getSetting('enableStereoPan')
    );
  }

  ensureReady() {
    if (!this.isAnyEffectEnabled()) {
      this.applySettings();
      return;
    }

    try {
      this.ensureAudioContext();
      this.ensureAudioNodes();
      this.setupUserActivationListeners();

      // 컨텍스트가 아직 시작되지 않은 상태에서 video를 연결하면 사용자 입력 전까지 소리가 나지 않으므로
      // 처음 연결은 컨텍스트가 running이 된 뒤(statechange)로 미룬다.
      if (!this.sourceNode && this.audioContext.state !== 'running') {
        this.resumeContext();
        return;
      }

      this.connectToVideo();
      this.routeAudioGraph();
      this.applySettings();
      this.resumeContext();
    } catch (error) {
      this.logError('Failed to initialize audio pipeline:', error);
    }
  }

  ensureAudioContext() {
    if (this.audioContext && this.audioContext.state !== 'closed') {
      return;
    }

    this.removeContextListeners();

    this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
    this.sourceNodes = new WeakMap();
    this.sourceNode = null;
    this.connectedVideoElement = null;
    this.routedSource = null;
    this.routedKey = null;
    this.gainNode = null;
    this.compressorNode = null;
    this.stereoPannerNode = null;

    this.setupAudioContextLifecycle();
  }

  ensureAudioNodes() {
    if (!this.audioContext) return;

    if (!this.gainNode) {
      this.gainNode = this.audioContext.createGain();
    }

    if (!this.compressorNode) {
      this.compressorNode = this.audioContext.createDynamicsCompressor();
      this.compressorNode.threshold.value = -24;
      this.compressorNode.knee.value = 30;
      this.compressorNode.attack.value = 0.003;
      this.compressorNode.release.value = 0.25;
    }

    if (!this.stereoPannerNode) {
      this.stereoPannerNode = this.audioContext.createStereoPanner();
    }
  }

  setupAudioContextLifecycle() {
    if (!this.audioContext) return;

    this.stateChangeHandler = () => {
      if (!this.audioContext) {
        return;
      }

      if (this.audioContext.state !== 'running') {
        this.autoResumeContext();
        return;
      }

      // 지연해 두었던 첫 연결을 컨텍스트 시작 시점에 수행
      if (!this.sourceNode && this.isAnyEffectEnabled()) {
        this.ensureReady();
      }
    };
    this.audioContext.addEventListener('statechange', this.stateChangeHandler);

    if (this.visibilityChangeHandler) return;

    this.visibilityChangeHandler = () => {
      if (!document.hidden && this.shouldKeepRunning()) {
        this.resumeContext();
      }
    };

    document.addEventListener('visibilitychange', this.visibilityChangeHandler);
  }

  removeContextListeners() {
    if (this.audioContext && this.stateChangeHandler) {
      this.audioContext.removeEventListener('statechange', this.stateChangeHandler);
    }
    this.stateChangeHandler = null;
  }

  // video가 컨텍스트에 연결되어 있으면 효과가 꺼져 있어도 컨텍스트가 돌아가야 소리가 난다
  shouldKeepRunning() {
    return !!this.sourceNode || this.isAnyEffectEnabled();
  }

  connectToVideo() {
    const videoElement = this.getCurrentVideo();
    if (!videoElement || !this.audioContext) {
      return false;
    }

    if (this.connectedVideoElement === videoElement && this.sourceNode) {
      return true;
    }

    // 이전 video는 효과 없이 바로 출력되도록 우회 연결 (연결을 끊기만 하면 그 요소는 계속 무음이 됨)
    this.bypassCurrentSource();

    try {
      let sourceNode = this.sourceNodes.get(videoElement);
      if (sourceNode) {
        sourceNode.disconnect();
      } else {
        sourceNode = this.audioContext.createMediaElementSource(videoElement);
        this.sourceNodes.set(videoElement, sourceNode);
      }

      this.sourceNode = sourceNode;
      this.connectedVideoElement = videoElement;
      return true;
    } catch (error) {
      if (error.name === 'InvalidStateError') {
        this.logError('Video already has a MediaElementSource. Audio effects are skipped for this page instance.');
      } else {
        this.logError('Failed to connect video:', error);
      }
      this.sourceNode = null;
      this.connectedVideoElement = null;
      return false;
    }
  }

  bypassCurrentSource() {
    if (!this.sourceNode) return;

    try {
      this.sourceNode.disconnect();
      this.sourceNode.connect(this.audioContext.destination);
    } catch (error) {
    }

    this.sourceNode = null;
    this.connectedVideoElement = null;
    this.routedSource = null;
    this.routedKey = null;
  }

  disconnectSource() {
    if (!this.sourceNode) return;

    try {
      this.sourceNode.disconnect();
    } catch (error) {
    }

    this.sourceNode = null;
    this.connectedVideoElement = null;
    this.routedSource = null;
    this.routedKey = null;
  }

  getCurrentVideo() {
    if (this.domCache) {
      return this.domCache.get('video');
    }

    return document.querySelector('#movie_player video') ||
           document.querySelector('.html5-video-player video') ||
           document.querySelector('video');
  }

  setupNavigationListener() {
    if (this.navigationHandler) return;

    this.navigationHandler = () => {
      if (this.domCache) {
        this.domCache.delete('video');
        this.domCache.delete('player');
      }

      if (this.isAnyEffectEnabled()) {
        this.scheduleReconnect();
      }
    };

    document.addEventListener('yt-navigate-finish', this.navigationHandler);
  }

  routeAudioGraph() {
    if (!this.audioContext || !this.sourceNode || !this.gainNode) {
      return;
    }

    const useCompressor = !!(this.settings.getSetting('enableCompressor') && this.compressorNode);
    const useStereoPan = !!(this.settings.getSetting('enableStereoPan') && this.stereoPannerNode);
    const routeKey = `${useCompressor}:${useStereoPan}`;

    // 연결 구성이 같으면 다시 연결하지 않음 (슬라이더 조정 때마다 재연결하면 소리가 끊길 수 있음)
    if (this.routedSource === this.sourceNode && this.routedKey === routeKey) {
      return;
    }

    this.disconnectGraphNodes();

    try {
      this.sourceNode.connect(this.gainNode);

      let currentNode = this.gainNode;

      if (useCompressor) {
        currentNode.connect(this.compressorNode);
        currentNode = this.compressorNode;
      }

      if (useStereoPan) {
        currentNode.connect(this.stereoPannerNode);
        currentNode = this.stereoPannerNode;
      }

      currentNode.connect(this.audioContext.destination);
      this.routedSource = this.sourceNode;
      this.routedKey = routeKey;
    } catch (error) {
      this.logError('Failed to route audio graph:', error);
    }
  }

  disconnectGraphNodes() {
    [this.gainNode, this.compressorNode, this.stereoPannerNode].forEach((node) => {
      if (!node) return;
      try {
        node.disconnect();
      } catch (error) {
      }
    });
    this.routedSource = null;
    this.routedKey = null;
  }

  // 잘못된 값(가져오기한 설정 등)이 들어와도 오디오 노드에 NaN이 전달되지 않도록 보정
  getNumberSetting(key, fallback, min, max) {
    const value = Number(this.settings.getSetting(key, fallback));
    if (!Number.isFinite(value)) {
      return fallback;
    }
    return Math.max(min, Math.min(max, value));
  }

  applySettings() {
    if (!this.audioContext || !this.gainNode) {
      return;
    }

    const currentTime = this.audioContext.currentTime;

    try {
      const volumePercent = this.getNumberSetting('volumeBoost', 100, 50, 200);
      const gainValue = this.settings.getSetting('enableCompressor') ? volumePercent / 100 : 1;
      this.gainNode.gain.setValueAtTime(gainValue, currentTime);

      if (this.compressorNode) {
        const ratio = this.getNumberSetting('compressorRatio', 12, 1, 20);
        this.compressorNode.ratio.setValueAtTime(ratio, currentTime);
      }

      if (this.stereoPannerNode) {
        const panValue = this.settings.getSetting('enableStereoPan')
          ? this.getNumberSetting('stereoPan', 0, -100, 100) / 100
          : 0;
        this.stereoPannerNode.pan.setValueAtTime(panValue, currentTime);
      }
    } catch (error) {
      this.logError('Failed to apply audio settings:', error);
    }
  }

  onSettingsChanged(changedSettings) {
    const audioSettings = [
      'enableCompressor',
      'volumeBoost',
      'compressorRatio',
      'enableStereoPan',
      'stereoPan'
    ];

    if (!changedSettings.some(key => audioSettings.includes(key))) {
      return;
    }

    if (this.isAnyEffectEnabled()) {
      this.ensureReady();
      return;
    }

    // 효과를 모두 끈 경우: 이미 연결된 video는 원음(gain 1)으로 그대로 출력
    this.routeAudioGraph();
    this.applySettings();
  }

  checkHealth() {
    this.autoResumeContext();

    if (!this.isAnyEffectEnabled()) {
      return;
    }

    const currentVideo = this.getCurrentVideo();
    if (!this.audioContext || this.audioContext.state === 'closed' ||
        !this.sourceNode || this.connectedVideoElement !== currentVideo) {
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.domCache) {
        this.domCache.delete('video');
        this.domCache.delete('player');
      }
      this.ensureReady();
    }, 250);
  }

  setupUserActivationListeners() {
    const videoElement = this.getCurrentVideo();

    if (this.videoPlayHandlerTarget !== videoElement) {
      if (this.videoPlayHandler && this.videoPlayHandlerTarget) {
        this.videoPlayHandlerTarget.removeEventListener('play', this.videoPlayHandler);
      }

      this.videoPlayHandler = () => {
        this.resumeContext();
      };
      this.videoPlayHandlerTarget = videoElement || null;

      if (videoElement) {
        videoElement.addEventListener('play', this.videoPlayHandler);
      }
    }

    // 클릭뿐 아니라 키보드(스페이스바/K 등)로 재생하는 경우도 사용자 입력으로 처리
    if (!this.userActivationHandler) {
      this.userActivationHandler = () => {
        this.resumeContext();
      };
      document.addEventListener('click', this.userActivationHandler, true);
      document.addEventListener('keydown', this.userActivationHandler, true);
    }
  }

  isContextStopped() {
    // 'interrupted'는 크롬이 장치 문제 등으로 컨텍스트를 멈춘 상태
    return !!this.audioContext && ['suspended', 'interrupted'].includes(this.audioContext.state);
  }

  // video가 연결된 뒤 컨텍스트가 멈춘 경우의 자동 재개.
  // 이전 요청이 대기 중이거나(사용자 입력 필요) 방금 시도했다면 건너뛰어 재시도와 브라우저 경고가 쌓이지 않게 한다.
  autoResumeContext() {
    if (!this.sourceNode || !this.isContextStopped() || this.resumePending ||
        Date.now() - this.lastAutoResumeTime < 5000) {
      return;
    }

    this.lastAutoResumeTime = Date.now();
    this.resumeContext();
  }

  async resumeContext() {
    if (!this.isContextStopped()) {
      return;
    }

    if (!this.shouldKeepRunning()) {
      return;
    }

    this.resumePending = true;
    try {
      await this.audioContext.resume();
    } catch (error) {
    }
    this.resumePending = false;
  }

  cleanup() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.videoPlayHandler) {
      if (this.videoPlayHandlerTarget) {
        this.videoPlayHandlerTarget.removeEventListener('play', this.videoPlayHandler);
        this.videoPlayHandlerTarget = null;
      }
      this.videoPlayHandler = null;
    }

    if (this.userActivationHandler) {
      document.removeEventListener('click', this.userActivationHandler, true);
      document.removeEventListener('keydown', this.userActivationHandler, true);
      this.userActivationHandler = null;
    }

    if (this.visibilityChangeHandler) {
      document.removeEventListener('visibilitychange', this.visibilityChangeHandler);
      this.visibilityChangeHandler = null;
    }

    if (this.navigationHandler) {
      document.removeEventListener('yt-navigate-finish', this.navigationHandler);
      this.navigationHandler = null;
    }

    this.removeContextListeners();
    this.disconnectGraphNodes();
    this.disconnectSource();

    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => {
      });
    }

    this.audioContext = null;
    this.sourceNodes = new WeakMap();
    this.gainNode = null;
    this.compressorNode = null;
    this.stereoPannerNode = null;
  }

  logError(...args) {
    if (this.isDebugEnabled()) {
      console.error('[AudioPipeline]', ...args);
    }
  }
}

window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.AudioPipeline = AudioPipeline;
