// YouTube Player Enhancer - Small Player Button Module

class SmallPlayerButtonController {
  constructor(settingsManager, domCache, eventManager) {
    this.settings = settingsManager;
    this.domCache = domCache;
    this.eventManager = eventManager;

    this.locale = new window.YouTubeEnhancer.PlayerLocale({
      ko: { smallPlayer: '소형 플레이어' },
      en: { smallPlayer: 'Miniplayer' },
      ja: { smallPlayer: 'ミニプレーヤー' },
      zh: { smallPlayer: '迷你播放器' }
    });
    this.applyTask = new window.YouTubeEnhancer.RetryTask(() => this.applySmallPlayerButtonSettings());

    // 우클릭 메뉴에서 가져온 아이콘 (한 번만 가져오도록 캐시)
    this.cachedMenuSvg = null;
    this.menuSvgLookupDone = false;

    // 우클릭 메뉴의 소형 플레이어 항목을 찾기 위한 키워드 (소문자 비교)
    this.menuItemKeywords = ['소형', '미니', 'mini', 'small', 'ミニ', '迷你'];
  }

  t(key) {
    return this.locale.t(key);
  }

  isEnabled() {
    return this.settings.getSetting('enableSmallPlayerButton');
  }

  init() {
    this.setupSmallPlayerButton();
  }

  setupSmallPlayerButton() {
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
  applySmallPlayerButtonSettings() {
    try {
      if (this.settings.getSetting('enableSmallPlayerButton')) {
        return this.addSmallPlayerButton();
      }
    } catch (error) {
    }
    return true;
  }

  addSmallPlayerButton() {
    if (!this.settings.getSetting('enableSmallPlayerButton')) return true;

    try {
      const controlsRightContainer = this.domCache.queryInPlayer('.ytp-right-controls-right');
      if (!controlsRightContainer) return false;

      document.querySelectorAll('.ytp-efyt-small-player-button').forEach(button => button.remove());

      const smallPlayerButton = document.createElement('button');
      smallPlayerButton.className = 'ytp-efyt-small-player-button ytp-button';
      smallPlayerButton.title = '';
      smallPlayerButton.setAttribute('data-priority', '11');
      smallPlayerButton.setAttribute('data-title-no-tooltip', this.t('smallPlayer'));
      smallPlayerButton.setAttribute('aria-label', this.t('smallPlayer'));
      smallPlayerButton.setAttribute('data-tooltip-title', this.t('smallPlayer'));
      smallPlayerButton.setAttribute('data-tooltip-target-id', 'ytp-small-player-button');

      const clonedSvg = this.getSmallPlayerSvgFromMenu();

      if (clonedSvg) {
        smallPlayerButton.appendChild(clonedSvg);
      } else {
        smallPlayerButton.innerHTML = `
          <svg height="24" viewBox="0 0 24 24" width="24">
            <path d="M21.20 3.01C21.66 3.05 22.08 3.26 22.41 3.58C22.73 3.91 22.94 4.33 22.98 4.79L23 5V19C23.00 19.49 22.81 19.97 22.48 20.34C22.15 20.70 21.69 20.93 21.20 20.99L21 21H3L2.79 20.99C2.30 20.93 1.84 20.70 1.51 20.34C1.18 19.97 .99 19.49 1 19V13H3V19H21V5H11V3H21L21.20 3.01ZM1.29 3.29C1.10 3.48 1.00 3.73 1.00 4C1.00 4.26 1.10 4.51 1.29 4.70L5.58 9H3C2.73 9 2.48 9.10 2.29 9.29C2.10 9.48 2 9.73 2 10C2 10.26 2.10 10.51 2.29 10.70C2.48 10.89 2.73 11 3 11H9V5C9 4.73 8.89 4.48 8.70 4.29C8.51 4.10 8.26 4 8 4C7.73 4 7.48 4.10 7.29 4.29C7.10 4.48 7 4.73 7 5V7.58L2.70 3.29C2.51 3.10 2.26 3.00 2 3.00C1.73 3.00 1.48 3.10 1.29 3.29ZM19.10 11.00L19 11H12L11.89 11.00C11.66 11.02 11.45 11.13 11.29 11.29C11.13 11.45 11.02 11.66 11.00 11.89L11 12V17C10.99 17.24 11.09 17.48 11.25 17.67C11.42 17.85 11.65 17.96 11.89 17.99L12 18H19L19.10 17.99C19.34 17.96 19.57 17.85 19.74 17.67C19.90 17.48 20.00 17.24 20 17V12L19.99 11.89C19.97 11.66 19.87 11.45 19.70 11.29C19.54 11.13 19.33 11.02 19.10 11.00ZM13 16V13H18V16H13Z" fill="white"></path>
          </svg>
        `;
      }

      smallPlayerButton.addEventListener('click', (e) => {
        e.preventDefault();
        this.triggerSmallPlayerFromMenu();
      });

      const fullscreenButton = controlsRightContainer.querySelector('.ytp-fullscreen-button');
      if (fullscreenButton) {
        controlsRightContainer.insertBefore(smallPlayerButton, fullscreenButton);
      } else {
        controlsRightContainer.appendChild(smallPlayerButton);
      }

      return true;
    } catch (error) {
      return true;
    }
  }

  isSmallPlayerMenuItem(item) {
    const text = (item.textContent || '').trim().toLowerCase();
    const ariaLabel = (item.getAttribute('aria-label') || '').toLowerCase();
    return this.menuItemKeywords.some(keyword => text.includes(keyword) || ariaLabel.includes(keyword));
  }

  findSmallPlayerMenuItem(contextMenu) {
    const menuItems = contextMenu.querySelectorAll('.ytp-menuitem');
    for (const item of menuItems) {
      if (this.isSmallPlayerMenuItem(item)) {
        return item;
      }
    }
    return null;
  }

  openContextMenu() {
    const video = this.domCache.get('video');
    if (!video) return false;

    video.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: 100
    }));
    return true;
  }

  getSmallPlayerSvgFromMenu() {
    // 메뉴를 열어 아이콘을 가져오는 동작은 화면 깜빡임이 생기므로 페이지당 한 번만 수행
    if (this.menuSvgLookupDone) {
      return this.cachedMenuSvg ? this.cachedMenuSvg.cloneNode(true) : null;
    }

    try {
      // 메뉴가 한 번 만들어진 뒤에는 숨겨진 상태로 DOM에 남아 있으므로 그대로 읽는다
      let contextMenu = document.querySelector('.ytp-popup.ytp-contextmenu');
      const menuWasOpen = !!contextMenu;

      if (!menuWasOpen) {
        if (!this.openContextMenu()) return null;
        contextMenu = document.querySelector('.ytp-popup.ytp-contextmenu');
        if (!contextMenu) return null;
      }

      this.menuSvgLookupDone = true;

      const item = this.findSmallPlayerMenuItem(contextMenu);
      const svg = item ? item.querySelector('svg') : null;
      this.cachedMenuSvg = svg ? svg.cloneNode(true) : null;

      if (!menuWasOpen) {
        setTimeout(() => document.body.click(), 50);
      }

      return this.cachedMenuSvg ? this.cachedMenuSvg.cloneNode(true) : null;

    } catch (error) {
      return null;
    }
  }

  triggerSmallPlayerFromMenu() {
    try {
      if (!this.openContextMenu()) {
        return;
      }

      setTimeout(() => {
        this.clickSmallPlayerMenuItem();
      }, 150);

    } catch (error) {
    }
  }

  clickSmallPlayerMenuItem() {
    try {
      const contextMenu = document.querySelector('.ytp-contextmenu');
      if (!contextMenu) {
        return;
      }

      const smallPlayerItem = this.findSmallPlayerMenuItem(contextMenu);

      if (smallPlayerItem) {
        smallPlayerItem.click();

        setTimeout(() => {
          document.body.click();
        }, 50);

      } else {
        document.body.click();
      }

    } catch (error) {
      document.body.click();
    }
  }

  onSettingsChanged(changedSettings) {
    if (changedSettings.includes('enableSmallPlayerButton')) {
      const existingButton = document.querySelector('.ytp-efyt-small-player-button');
      if (existingButton) {
        existingButton.remove();
      }

      if (this.settings.getSetting('enableSmallPlayerButton')) {
        this.applyTask.schedule(100);
      } else {
        this.applyTask.cancel();
      }
    }
  }

  cleanup() {
    this.applyTask.cancel();
    const smallPlayerButton = document.querySelector('.ytp-efyt-small-player-button');
    if (smallPlayerButton) smallPlayerButton.remove();
  }
}

window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.SmallPlayerButtonController = SmallPlayerButtonController;
