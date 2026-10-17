// YouTube Player Enhancer - Loop Button Module

class LoopButtonController {
  constructor(settingsManager, domCache, eventManager) {
    this.settings = settingsManager;
    this.domCache = domCache;
    this.eventManager = eventManager;

    this.locale = new window.YouTubeEnhancer.PlayerLocale({
      ko: { loopButton: '반복 재생' },
      en: { loopButton: 'Loop' },
      ja: { loopButton: 'リピート再生' },
      zh: { loopButton: '循环播放' }
    });
    this.applyTask = new window.YouTubeEnhancer.RetryTask(() => this.applyLoopButtonSettings());
    this._loopObserver = null;
    this._loopVideo = null;
    this._animationTimer = null;
  }

  t(key) {
    return this.locale.t(key);
  }

  isEnabled() {
    return this.settings.getSetting('enableLoopButton');
  }

  init() {
    this.setupLoopButton();
  }

  setupLoopButton() {
    this.eventManager.addEventListener(document, 'yt-navigate-finish', () => {
      if (window.YouTubeEnhancer.isWatchPage()) {
        this.applyTask.schedule(1000);
      } else {
        this.applyTask.cancel();
      }
    });

    if (window.YouTubeEnhancer.isWatchPage()) {
      this.applyTask.schedule(2000);
    }
  }

  // 플레이어 컨트롤이 아직 없으면 false를 반환해 재시도
  applyLoopButtonSettings() {
    try {
      if (this.isEnabled()) {
        return this.addLoopButton();
      }
    } catch (error) {}
    return true;
  }

  disconnectLoopObserver() {
    if (this._loopObserver) {
      this._loopObserver.disconnect();
      this._loopObserver = null;
    }
  }

  clearAnimationTimer() {
    if (this._animationTimer) {
      clearTimeout(this._animationTimer);
      this._animationTimer = null;
    }
  }

  addLoopButton() {
    try {
      // 미리보기/쇼츠 플레이어가 아닌 메인 플레이어의 컨트롤만 대상
      const subtitlesButton = this.domCache.queryInPlayer('.ytp-subtitles-button');
      if (!subtitlesButton || !subtitlesButton.parentNode) return false;

      const existing = document.querySelectorAll('.ytp-efyt-loop-button');
      if (existing.length > 0) {
        this.clearAnimationTimer();
        existing.forEach(button => button.remove());
      }

      this.disconnectLoopObserver();

      const loopButton = document.createElement('button');
      loopButton.className = 'ytp-efyt-loop-button ytp-button';
      loopButton.setAttribute('data-priority', '12');
      loopButton.setAttribute('aria-label', this.t('loopButton'));
      loopButton.setAttribute('data-title-no-tooltip', this.t('loopButton'));
      loopButton.setAttribute('data-tooltip-title', this.t('loopButton'));
      loopButton.setAttribute('data-tooltip-target-id', 'ytp-loop-button');

      loopButton.innerHTML = `
        <svg viewBox="0 0 24 24" class="ype-loop-icon" aria-hidden="true" focusable="false">
          <path class="ype-loop-tail"
                d="M 17 6 L 20 6 L 20 18 L 4 18 L 4 6 L 17 6 L 20 6 L 20 18 L 4 18 L 4 6 L 17 6"
                pathLength="200"/>
          <path class="ype-loop-tail"
                d="M 7 18 L 4 18 L 4 6 L 20 6 L 20 18 L 7 18 L 4 18 L 4 6 L 20 6 L 20 18 L 7 18"
                pathLength="200"/>
          <polygon class="ype-loop-arrow-head ype-loop-top-arrow" points="-2,-4 2.5,0 -2,4"/>
          <polygon class="ype-loop-arrow-head ype-loop-bottom-arrow" points="-2,-4 2.5,0 -2,4"/>

          <path class="ype-loop-status-icon" d="M 11 10.5 L 12.5 9.5 L 12.5 14.5" />
          
        </svg>
      `;

      const video = this.domCache.get('video');
      if (video && video.loop) {
        loopButton.classList.add('active');
      }

      loopButton.addEventListener('click', (e) => {
        e.preventDefault();
        this.toggleLoop(loopButton);
      });

      subtitlesButton.parentNode.insertBefore(loopButton, subtitlesButton);

      this.watchVideoLoopState(loopButton, video);

      return true;
    } catch (error) {
      return true;
    }
  }

  toggleLoop(button) {
    const video = this.domCache.get('video');
    if (!video) return;

    // 버튼 생성 후 video 요소가 바뀌었으면 새 요소를 감시하도록 갱신
    if (this._loopVideo !== video) {
      this.watchVideoLoopState(button, video);
    }

    const willBeActive = !video.loop;
    video.loop = willBeActive;

    if (willBeActive) {
      button.classList.add('active');
    } else {
      button.classList.remove('active');
    }

    this.clearAnimationTimer();

    button.classList.remove('animating');
    void button.querySelector('.ype-loop-icon')?.offsetWidth;
    button.classList.add('animating');

    this._animationTimer = setTimeout(() => {
      button.classList.remove('animating');
      this._animationTimer = null;
    }, 1150);
  }

  watchVideoLoopState(button, video) {
    this.disconnectLoopObserver();
    this._loopVideo = video || null;
    if (!video) return;

    // YouTube 자체 컨텍스트 메뉴로 loop가 바뀔 때도 버튼 상태 동기화
    this._loopObserver = new MutationObserver(() => {
      if (video.loop) {
        button.classList.add('active');
      } else {
        button.classList.remove('active');
      }
    });

    this._loopObserver.observe(video, { attributes: true, attributeFilter: ['loop'] });
  }

  onSettingsChanged(changedSettings) {
    if (changedSettings.includes('enableLoopButton')) {
      const existing = document.querySelector('.ytp-efyt-loop-button');
      if (existing) {
        this.clearAnimationTimer();
        existing.remove();
      }

      this.disconnectLoopObserver();

      if (this.isEnabled()) {
        this.applyTask.schedule(100);
      } else {
        this.applyTask.cancel();
      }
    }
  }

  cleanup() {
    this.applyTask.cancel();
    this.disconnectLoopObserver();
    this.clearAnimationTimer();
    const button = document.querySelector('.ytp-efyt-loop-button');
    if (button) button.remove();
  }
}

window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.LoopButtonController = LoopButtonController;
