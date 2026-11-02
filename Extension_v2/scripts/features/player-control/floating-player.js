// YouTube Player Enhancer - Floating Player Module

class FloatingPlayerController {
  constructor(settingsManager, domCache, eventManager) {
    this.settings = settingsManager;
    this.domCache = domCache;
    this.eventManager = eventManager;

    this.sizeOptions = [
      '256x144',
      '320x180',
      '400x225',
      '426x240',
      '480x270',
      '560x315',
      '640x360',
      '720x405',
      '854x480',
      '960x540'
    ];
    this.positionOptions = [
      'top-left',
      'top-center',
      'top-right',
      'bottom-left',
      'bottom-center',
      'bottom-right'
    ];

    this.handleVideoResize = this.updateVideoAspectRatio.bind(this);
    this.boundVideo = null;

    this.currentPlayerContainer = null;
    this.originalPlayerParent = null;
    this.originalPlayerNextSibling = null;
    this.isPlayerDetached = false;

    this.intersectionObserver = null;
    this.mutationObserver = null;

    this.lastKnownPlayerState = {
      isMiniPlayer: false,
      isPIP: false
    };

    this.isFloatingActive = false;
    this.pipEnterHandler = null;
    this.pipLeaveHandler = null;

    // 지연 실행 작업 (중복 예약 방지 + 플레이어가 늦게 생성되는 경우 재시도)
    this.applyTask = new window.YouTubeEnhancer.RetryTask(() => this.applyFloatingPlayerSettings(), { attempts: 1 });
    this.leaveTask = new window.YouTubeEnhancer.RetryTask(() => this.handleLeaveWatchPage(), { attempts: 1 });
    this.observerTask = new window.YouTubeEnhancer.RetryTask(() => this.setupFloatingPlayerObserver());
    this.reinitTask = new window.YouTubeEnhancer.RetryTask(() => this.reinitObserverIfIdle(), { attempts: 1 });
  }

  isDebugEnabled() {
    return !!this.settings.getSetting('debugMode');
  }

  log(...args) {
    if (this.isDebugEnabled()) {
      console.log('[FloatingPlayer]', ...args);
    }
  }

  logError(...args) {
    if (this.isDebugEnabled()) {
      console.error('[FloatingPlayer]', ...args);
    }
  }

  isEnabled() {
    return this.settings.getSetting('popupPlayer');
  }

  init() {
    this.log('Initializing floating player');
    this.setupFloatingPlayer();
  }

  setupFloatingPlayer() {
    this.eventManager.addEventListener(document, 'yt-navigate-finish', () => {
      // 네비게이션 시 캐시된 DOM 레퍼런스 무효화
      this.domCache.delete('player');
      this.domCache.delete('video');

      this.cancelPendingTasks();

      if (window.YouTubeEnhancer.isWatchPage()) {
        this.log('Page navigation detected, applying settings');
        this.applyTask.schedule(1000);
      } else {
        this.leaveTask.schedule(1000);
      }
    });

    if (window.YouTubeEnhancer.isWatchPage()) {
      this.log('Initial setup on watch page');
      this.applyTask.schedule(2000);
    }
  }

  handleLeaveWatchPage() {
    if (window.YouTubeEnhancer.isWatchPage()) return;

    this.log('Navigated away from watch/live page, deactivating floating player');
    if (this.isFloatingActive || document.body.classList.contains('efyt-floating-player')) {
      this.deactivateFloatingPlayer();
      this.cleanupObservers();
    }
  }

  cancelPendingTasks() {
    this.applyTask.cancel();
    this.leaveTask.cancel();
    this.observerTask.cancel();
    this.reinitTask.cancel();
  }

  applyFloatingPlayerSettings() {
    try {
      if (this.settings.getSetting('popupPlayer')) {
        this.log('Setting up floating player features');
        this.setupFloatingPlayerFeatures();
      } else {
        this.log('Cleaning up floating player');
        this.cleanup();
      }
    } catch (error) {
      this.logError('Error applying settings:', error);
    }
  }

  updateMastheadOffset() {
    const masthead = document.querySelector('#masthead-container');
    const height = masthead ? masthead.offsetHeight : 56;
    document.documentElement.style.setProperty('--efyt-masthead-height', `${height}px`);
  }

  setupFloatingPlayerFeatures() {
    if (!this.settings.getSetting('popupPlayer')) return;

    if (this.isCurrentlyInShorts()) {
      this.log('Shorts detected, skipping setup');
      return;
    }

    this.updateMastheadOffset();
    this.addFloatingPlayerCSS();
    this.updateFloatingPlayerClasses();

    // 플로팅 상태로 다음 영상으로 넘어간 경우 새 영상 기준으로 비율 갱신
    if (this.isFloatingActive) {
      this.bindVideoEvents(this.domCache.get('video'));
      this.updateVideoAspectRatio();
    }

    this.observerTask.schedule(1000);
  }

  removeFloatingPlayerClasses() {
    this.sizeOptions.forEach(size => {
      document.body.classList.remove(`efyt-floating-player-${size}`);
    });
    this.positionOptions.forEach(pos => {
      document.body.classList.remove(`efyt-floating-player-${pos}`);
    });
  }

  updateFloatingPlayerClasses() {
    this.removeFloatingPlayerClasses();

    document.body.classList.add(
      `efyt-floating-player-${this.settings.getSetting('miniPlayerSize')}`,
      `efyt-floating-player-${this.settings.getSetting('miniPlayerPosition')}`
    );
  }

  getNativePlayerState() {
    const player = this.domCache.get('player');
    return {
      isMiniPlayer: player ? player.classList.contains('ytp-player-minimized') : false,
      isPIP: document.pictureInPictureElement !== null
    };
  }

  // #player-container가 아직 없으면 false를 반환해 재시도
  setupFloatingPlayerObserver() {
    if (!this.settings.getSetting('popupPlayer') || !window.YouTubeEnhancer.isWatchPage()) {
      return true;
    }

    if (this.isCurrentlyInShorts()) {
      this.log('Shorts detected, skipping observer setup');
      return true;
    }

    const playerContainer = document.querySelector('#player-container');
    if (!playerContainer) {
      this.log('Player container not found');
      return false;
    }

    this.log('Setting up IntersectionObserver');

    // 기존 observer 정리
    this.cleanupObservers();

    this.currentPlayerContainer = playerContainer;
    this.lastKnownPlayerState = this.getNativePlayerState();

    // IntersectionObserver 설정
    this.intersectionObserver = new IntersectionObserver((entries) => {
      if (this.isCurrentlyInShorts()) {
        return;
      }

      const entry = entries[entries.length - 1];
      const video = this.domCache.get('video');
      const player = this.domCache.get('player');

      if (!video || !player) {
        this.log('Video or player not found in observer');
        return;
      }

      // YouTube 네이티브 miniplayer나 PIP 상태 체크
      const isMiniPlayer = player.classList.contains('ytp-player-minimized');
      const isPIP = document.pictureInPictureElement !== null;

      this.log('Observer triggered:', {
        intersectionRatio: entry.intersectionRatio,
        scrollY: window.scrollY,
        isMiniPlayer,
        isPIP,
        isFloatingActive: document.body.classList.contains('efyt-floating-player')
      });

      // 네이티브 miniplayer나 PIP 모드일 때는 우리 floating player 비활성화
      if (isMiniPlayer || isPIP) {
        this.log('Native miniplayer or PIP active, deactivating floating');
        if (document.body.classList.contains('efyt-floating-player')) {
          this.deactivateFloatingPlayer();
        }
        return;
      }

      const isWatchOrLive = window.YouTubeEnhancer.isWatchPage();
      const scrollY = window.scrollY;
      const playerHeight = playerContainer.offsetHeight;

      if ((entry.intersectionRatio === 0 && !document.body.classList.contains('efyt-floating-player') && scrollY > 0) ||
          (entry.intersectionRatio > 0 && entry.intersectionRatio < 0.12)) {

        if (scrollY > playerHeight - 100 && isWatchOrLive && !player.classList.contains('ended-mode')) {
          this.log('Activating floating player');
          this.activateFloatingPlayer();
        }
      } else if (entry.intersectionRatio !== 0) {
        this.log('Deactivating floating player (scrolled back)');
        this.deactivateFloatingPlayer();
      }
    }, { threshold: [0, 0.2] });

    this.intersectionObserver.observe(playerContainer);
    this.log('IntersectionObserver setup complete');

    // MutationObserver 추가: 플레이어 클래스 변화 감지
    const player = this.domCache.get('player');
    if (player) {
      this.log('Setting up MutationObserver for player state');

      this.mutationObserver = new MutationObserver((mutations) => {
        if (!mutations.some(mutation => mutation.attributeName === 'class')) {
          return;
        }

        const { isMiniPlayer, isPIP } = this.getNativePlayerState();

        // 상태 변화 감지
        if (this.lastKnownPlayerState.isMiniPlayer === isMiniPlayer &&
            this.lastKnownPlayerState.isPIP === isPIP) {
          return;
        }

        this.log('Player state changed:', {
          wasMiniPlayer: this.lastKnownPlayerState.isMiniPlayer,
          isMiniPlayer,
          wasPIP: this.lastKnownPlayerState.isPIP,
          isPIP
        });

        // miniplayer나 PIP에서 일반 모드로 돌아온 경우
        if ((this.lastKnownPlayerState.isMiniPlayer && !isMiniPlayer) ||
            (this.lastKnownPlayerState.isPIP && !isPIP)) {
          this.log('Returned from miniplayer/PIP, reinitializing...');

          // floating player 비활성화 후 observer 재설정
          this.deactivateFloatingPlayer();
          this.reinitTask.schedule(300);
        }

        // miniplayer나 PIP 활성화된 경우
        if ((!this.lastKnownPlayerState.isMiniPlayer && isMiniPlayer) ||
            (!this.lastKnownPlayerState.isPIP && isPIP)) {
          this.log('Entering miniplayer/PIP mode');
          this.deactivateFloatingPlayer();
        }

        this.lastKnownPlayerState.isMiniPlayer = isMiniPlayer;
        this.lastKnownPlayerState.isPIP = isPIP;
      });

      this.mutationObserver.observe(player, {
        attributes: true,
        attributeFilter: ['class']
      });

      this.log('MutationObserver setup complete');
    }

    // PIP 이벤트 리스너 추가
    this.pipEnterHandler = () => {
      this.log('PIP entered via event');
      this.lastKnownPlayerState.isPIP = true;
      this.deactivateFloatingPlayer();
    };

    // PIP 종료 후 스크롤 위치에 맞게 플로팅 상태를 다시 판단
    this.pipLeaveHandler = () => {
      this.log('PIP left via event');
      this.lastKnownPlayerState.isPIP = false;
      this.reinitTask.schedule(300);
    };

    document.addEventListener('enterpictureinpicture', this.pipEnterHandler, true);
    document.addEventListener('leavepictureinpicture', this.pipLeaveHandler, true);

    return true;
  }

  // miniplayer/PIP 종료 후 observer 재설정 (조건이 맞을 때만)
  reinitObserverIfIdle() {
    const { isMiniPlayer, isPIP } = this.getNativePlayerState();

    this.log('Checking state for reinit:', {
      isShorts: this.isCurrentlyInShorts(),
      isMiniPlayer,
      isPIP
    });

    if (!this.isCurrentlyInShorts() && !isMiniPlayer && !isPIP) {
      this.log('Reinitializing observer after miniplayer/PIP exit');
      this.observerTask.schedule(0);
    } else {
      this.log('Skipping reinit - conditions not met');
    }
  }

  bindVideoEvents(video) {
    if (this.boundVideo === video) return;

    this.unbindVideoEvents();
    if (!video) return;

    // 영상 해상도(세로/가로)가 바뀌면 플로팅 비율을 다시 계산
    video.addEventListener('loadedmetadata', this.handleVideoResize);
    video.addEventListener('resize', this.handleVideoResize);
    this.boundVideo = video;
  }

  unbindVideoEvents() {
    if (!this.boundVideo) return;

    this.boundVideo.removeEventListener('loadedmetadata', this.handleVideoResize);
    this.boundVideo.removeEventListener('resize', this.handleVideoResize);
    this.boundVideo = null;
  }

  // 플로팅 플레이어 활성화
  activateFloatingPlayer() {
    if (this.isFloatingActive) return;
    this.isFloatingActive = true;
    this.log('Activating floating player...');

    this.bindVideoEvents(this.domCache.get('video'));
    this.detachMoviePlayer();
    document.body.classList.add('efyt-floating-player');
    this.updateVideoAspectRatio();
    window.dispatchEvent(new Event('resize'));

    this.log('Floating player activated');
  }

  // 플로팅 플레이어 비활성화
  deactivateFloatingPlayer() {
    if (!this.isFloatingActive && !document.body.classList.contains('efyt-floating-player')) return;
    this.isFloatingActive = false;
    this.log('Deactivating floating player...');

    this.unbindVideoEvents();
    this.reattachMoviePlayer();
    document.body.classList.remove('efyt-floating-player');
    document.body.classList.remove('efyt-floating-player-vertical');
    window.dispatchEvent(new Event('resize'));

    this.log('Floating player deactivated');
  }

  // Observer들만 정리
  cleanupObservers() {
    this.log('Cleaning up observers');

    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
      this.log('IntersectionObserver disconnected');
    }

    if (this.mutationObserver) {
      this.mutationObserver.disconnect();
      this.mutationObserver = null;
      this.log('MutationObserver disconnected');
    }

    if (this.pipEnterHandler) {
      document.removeEventListener('enterpictureinpicture', this.pipEnterHandler, true);
      this.pipEnterHandler = null;
    }
    if (this.pipLeaveHandler) {
      document.removeEventListener('leavepictureinpicture', this.pipLeaveHandler, true);
      this.pipLeaveHandler = null;
    }
  }

  isCurrentlyInShorts() {
    // URL이 /watch 또는 /live면 무조건 shorts가 아님
    if (window.YouTubeEnhancer.isWatchPage()) {
      return false;
    }

    // URL 체크
    if (window.location.pathname.includes('/shorts')) {
      return true;
    }

    // DOM 요소로 쇼츠 감지
    if (document.querySelector('ytd-shorts') ||
        document.querySelector('[is-shorts]') ||
        document.querySelector('#shorts-player') ||
        document.querySelector('ytd-reel-video-renderer')) {
      return true;
    }

    // body 클래스로 쇼츠 감지
    if (document.body.classList.contains('shorts') ||
        document.documentElement.getAttribute('data-current-page-type') === 'shorts') {
      return true;
    }

    return false;
  }

  updateVideoAspectRatio() {
    if (this.isCurrentlyInShorts()) {
      document.body.classList.remove('efyt-floating-player-vertical');
      document.documentElement.style.removeProperty('--efyt-floating-player-aspect-ratio');
      return;
    }

    // 해상도 정보가 아직 없으면 loadedmetadata/resize 이벤트에서 다시 호출됨
    const video = this.boundVideo || this.domCache.get('video');
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      return;
    }

    const aspectRatio = video.videoWidth / video.videoHeight;
    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) {
      return;
    }

    const isVertical = aspectRatio < 1;

    if (isVertical) {
      document.body.classList.add('efyt-floating-player-vertical');
    } else {
      document.body.classList.remove('efyt-floating-player-vertical');
    }

    // 가로 영상도 선택한 크기 안에서 영상 비율에 맞춰 창 크기를 맞춤 (16:9가 아닌 영상이 밀리거나 잘리는 문제 방지)
    document.documentElement.style.setProperty('--efyt-floating-player-aspect-ratio', aspectRatio);
  }

  addFloatingPlayerCSS() {
    // 스타일 내용은 크기/위치와 무관하게 동일하므로 한 번만 추가 (크기/위치는 body 클래스로 전환)
    if (document.getElementById('efyt-floating-player-styles')) {
      return;
    }

    const style = document.createElement('style');
    style.id = 'efyt-floating-player-styles';
    style.textContent = `
      body.efyt-floating-player #player-container,
      body.efyt-floating-player #player-container.ytd-watch-flexy {
        margin-bottom: 0 !important;
        padding-bottom: 0 !important;
        min-height: 0 !important;
        height: 0 !important;
      }

      body.efyt-floating-player #below,
      body.efyt-floating-player #secondary {
        margin-top: 24px !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) {
        width: 426px !important;
        height: 240px !important;
        position: fixed !important;
        z-index: 2147483647 !important;
        pointer-events: auto !important;
        top: calc(var(--efyt-masthead-height, 56px) + 8px) !important;
        right: 24px !important;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4) !important;
      }

      body.efyt-floating-player.efyt-floating-player-256x144 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-256x144 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(256px, calc(144px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(144px, calc(256px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-320x180 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-320x180 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(320px, calc(180px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(180px, calc(320px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-400x225 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-400x225 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(400px, calc(225px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(225px, calc(400px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-426x240 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-426x240 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(426px, calc(240px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(240px, calc(426px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-480x270 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-480x270 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(480px, calc(270px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(270px, calc(480px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-560x315 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-560x315 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(560px, calc(315px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(315px, calc(560px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-640x360 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-640x360 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(640px, calc(360px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(360px, calc(640px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-720x405 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-720x405 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(720px, calc(405px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(405px, calc(720px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-854x480 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-854x480 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(854px, calc(480px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(480px, calc(854px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player.efyt-floating-player-960x540 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-960x540 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        width: min(960px, calc(540px * (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
        height: min(540px, calc(960px / (var(--efyt-floating-player-aspect-ratio, 16 / 9)))) !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        top: 0 !important;
        left: 0 !important;
      }

      body.efyt-floating-player.efyt-floating-player-top-left #movie_player:not(.ytp-fullscreen) {
        top: calc(var(--efyt-masthead-height, 56px) + 8px) !important;
        left: 24px !important;
        right: auto !important;
        bottom: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-top-center #movie_player:not(.ytp-fullscreen) {
        top: calc(var(--efyt-masthead-height, 56px) + 8px) !important;
        left: 50% !important;
        transform: translateX(-50%) !important;
        right: auto !important;
        bottom: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-top-right #movie_player:not(.ytp-fullscreen) {
        top: calc(var(--efyt-masthead-height, 56px) + 8px) !important;
        right: 24px !important;
        left: auto !important;
        bottom: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-bottom-left #movie_player:not(.ytp-fullscreen) {
        bottom: 24px !important;
        left: 24px !important;
        top: auto !important;
        right: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-bottom-center #movie_player:not(.ytp-fullscreen) {
        bottom: 24px !important;
        left: 50% !important;
        transform: translateX(-50%) !important;
        top: auto !important;
        right: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-bottom-right #movie_player:not(.ytp-fullscreen) {
        bottom: 24px !important;
        right: 24px !important;
        top: auto !important;
        left: auto !important;
      }

      body.efyt-floating-player.efyt-floating-player-256x144 #movie_player:not(.ytp-fullscreen) {
        --efyt-floating-player-ui-scale: 0.6;
        --efyt-floating-player-time-scale: 0.5;
      }

      body.efyt-floating-player.efyt-floating-player-320x180 #movie_player:not(.ytp-fullscreen) {
        --efyt-floating-player-ui-scale: 0.65;
        --efyt-floating-player-time-scale: 0.55;
      }

      body.efyt-floating-player.efyt-floating-player-400x225 #movie_player:not(.ytp-fullscreen) {
        --efyt-floating-player-ui-scale: 0.75;
        --efyt-floating-player-time-scale: 0.65;
      }

      body.efyt-floating-player.efyt-floating-player-426x240 #movie_player:not(.ytp-fullscreen) {
        --efyt-floating-player-ui-scale: 0.8;
        --efyt-floating-player-time-scale: 0.7;
      }

      body.efyt-floating-player.efyt-floating-player-480x270 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-560x315 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-640x360 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-720x405 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-854x480 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player.efyt-floating-player-960x540 #movie_player:not(.ytp-fullscreen) {
        --efyt-floating-player-ui-scale: 1;
        --efyt-floating-player-time-scale: 1;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-left-controls,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-right-controls,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-chrome-top .ytp-button,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-chrome-top .ytp-title,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-chrome-top .ytp-title-channel {
        zoom: var(--efyt-floating-player-ui-scale);
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-time-display {
        zoom: var(--efyt-floating-player-time-scale);
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) {
        border-radius: 8px !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-autoplay-icon {
        display: none !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-settings-button {
        display: none !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-right-controls > *:not(.ytp-subtitles-button) {
        display: none !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-cards-teaser,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-ce-element,
      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-cards-button {
        display: none !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-watermark {
        display: none !important;
      }

      body.efyt-floating-player #movie_player:not(.ytp-fullscreen) .ytp-overlay-inline-container {
        display: none !important;
      }


      body.efyt-floating-player-vertical #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: auto !important;
        width: auto !important;
        aspect-ratio: var(--efyt-floating-player-aspect-ratio) !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-256x144 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-256x144 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 256px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-320x180 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-320x180 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 320px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-400x225 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-400x225 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 400px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-426x240 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-426x240 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 426px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-480x270 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-480x270 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 480px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-560x315 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-560x315 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 560px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-640x360 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-640x360 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 640px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-720x405 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-720x405 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 720px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-854x480 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-854x480 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 854px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical.efyt-floating-player-960x540 #movie_player:not(.ytp-fullscreen),
      body.efyt-floating-player-vertical.efyt-floating-player-960x540 #movie_player:not(.ytp-fullscreen) video.html5-main-video {
        height: 960px !important;
        width: auto !important;
      }

      body.efyt-floating-player-vertical #movie_player:not(.ytp-fullscreen) .ytp-chrome-bottom {
        width: calc(100% - 24px) !important;
      }
    `;

    (document.head || document.documentElement).appendChild(style);
  }

  onSettingsChanged(changedSettings) {
    const floatingPlayerSettings = ['popupPlayer', 'miniPlayerSize', 'miniPlayerPosition'];
    const hasFloatingPlayerChanges = changedSettings.some(key => floatingPlayerSettings.includes(key));

    if (!hasFloatingPlayerChanges) {
      return;
    }

    this.log('Settings changed:', changedSettings);

    // 끄는 경우는 어느 페이지에서든 정리, 켜는 경우는 시청 페이지에서만 적용 (그 외는 다음 이동 시 적용)
    if (!this.isEnabled() || window.YouTubeEnhancer.isWatchPage()) {
      this.applyTask.schedule(500);
    }
  }

  cleanup() {
    this.log('Cleanup called');

    this.cancelPendingTasks();

    const style = document.getElementById('efyt-floating-player-styles');
    if (style) {
      style.remove();
    }

    this.cleanupObservers();
    this.currentPlayerContainer = null;

    this.unbindVideoEvents();
    this.reattachMoviePlayer();
    this.isFloatingActive = false;

    document.body.classList.remove('efyt-floating-player');
    document.body.classList.remove('efyt-floating-player-vertical');
    this.removeFloatingPlayerClasses();
  }

  detachMoviePlayer() {
    const moviePlayer = document.querySelector('#movie_player');
    if (!moviePlayer) return;
    if (this.isPlayerDetached) return;

    this.originalPlayerParent = moviePlayer.parentElement;
    this.originalPlayerNextSibling = moviePlayer.nextSibling;

    if (this.originalPlayerParent) {
      document.body.appendChild(moviePlayer);
      this.isPlayerDetached = true;
      this.log('Player detached from original parent');
    }
  }

  reattachMoviePlayer() {
    if (!this.isPlayerDetached) return;

    const moviePlayer = document.querySelector('#movie_player');
    const parent = this.originalPlayerParent && document.contains(this.originalPlayerParent)
      ? this.originalPlayerParent
      : (document.querySelector('ytd-player') || document.querySelector('#player-container'));
    const nextSibling = this.originalPlayerNextSibling;

    this.isPlayerDetached = false;
    this.originalPlayerParent = null;
    this.originalPlayerNextSibling = null;

    if (!moviePlayer) return;

    // YouTube가 그 사이 플레이어를 다른 곳(네이티브 miniplayer 등)으로 옮겼다면 건드리지 않음
    if (moviePlayer.parentElement !== document.body) {
      this.log('Player was moved by YouTube, skipping reattach');
      return;
    }

    if (parent) {
      if (nextSibling && nextSibling.parentNode === parent) {
        parent.insertBefore(moviePlayer, nextSibling);
      } else {
        parent.appendChild(moviePlayer);
      }
      this.log('Player reattached to original parent');
    }
  }
}

window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.FloatingPlayerController = FloatingPlayerController;
