// YouTube Player Extension - Modular Main Entry Point

class YouTubePlayerEnhancer {
  constructor() {
    this.isInitialized = false;
    this.modules = [];

    this.settingsManager = null;
    this.domCache = null;
    this.eventManager = null;

    this.audioCompressorController = null;
    this.stereoPanningController = null;
    this.pipButtonController = null;
    this.smallPlayerButtonController = null;
    this.loopButtonController = null;
    this.floatingPlayerController = null;
    this.customThemeStyleId = 'ytpe-custom-theme';

    this.mainLoopInterval = null;
    this.storageChangeHandler = null;

    this.init();
  }

  async init() {
    try {
      await this.initCoreManagers();

      await this.loadSettings();

      this.setupStorageListener();

      await this.initFeatureModules();

      this.applyCustomSettings(['customTheme', 'customScripts']);

      this.startMainLoop();

      this.isInitialized = true;

    } catch (error) {
      this.logError('Initialization failed:', error);
    }
  }

  async initCoreManagers() {
    this.domCache = new window.YouTubeEnhancer.DOMCache();

    this.eventManager = new window.YouTubeEnhancer.EventManager();

    this.settingsManager = new window.YouTubeEnhancer.SettingsManager();
  }

  async loadSettings() {
    await this.settingsManager.loadSettings();
  }

  // 설정 변경은 chrome.storage.onChanged 한 경로로만 받는다.
  // (popup 직접 메시지 + background 중계를 함께 쓰면 같은 변경이 여러 번 적용됨)
  setupStorageListener() {
    this.storageChangeHandler = (changes, areaName) => {
      if (areaName !== 'sync') {
        return;
      }

      const changedKeys = this.settingsManager.applyStorageChanges(changes);
      if (changedKeys.length > 0) {
        this.notifyModulesOfSettingsChange(changedKeys);
      }
    };

    chrome.storage.onChanged.addListener(this.storageChangeHandler);
  }

  async initFeatureModules() {
    const { YouTubeEnhancer } = window;

    this.audioCompressorController = await this.createModule(YouTubeEnhancer.AudioCompressorController);
    this.stereoPanningController = await this.createModule(YouTubeEnhancer.StereoPanningController);
    this.pipButtonController = await this.createModule(YouTubeEnhancer.PIPButtonController);
    this.smallPlayerButtonController = await this.createModule(YouTubeEnhancer.SmallPlayerButtonController);
    this.loopButtonController = await this.createModule(YouTubeEnhancer.LoopButtonController);
    this.floatingPlayerController = await this.createModule(YouTubeEnhancer.FloatingPlayerController);
  }

  // 모듈 하나가 실패해도 나머지 기능은 계속 초기화되도록 개별 처리
  async createModule(ModuleClass) {
    if (typeof ModuleClass !== 'function') {
      return null;
    }

    try {
      const module = new ModuleClass(this.settingsManager, this.domCache, this.eventManager);
      this.modules.push(module);
      await module.init();
      return module;
    } catch (error) {
      this.logError(`Failed to initialize ${ModuleClass.name}:`, error);
      return null;
    }
  }

  forEachModule(methodName, ...args) {
    this.modules.forEach((module) => {
      if (typeof module[methodName] !== 'function') {
        return;
      }

      try {
        const result = module[methodName](...args);
        if (result && typeof result.catch === 'function') {
          result.catch((error) => {
            this.logError(`${module.constructor.name}.${methodName} failed:`, error);
          });
        }
      } catch (error) {
        this.logError(`${module.constructor.name}.${methodName} failed:`, error);
      }
    });
  }

  notifyModulesOfSettingsChange(changedKeys) {
    this.forEachModule('onSettingsChanged', changedKeys);
    this.applyCustomSettings(changedKeys);
  }

  applyCustomSettings(changedKeys) {
    if (changedKeys.includes('customTheme')) {
      this.applyCustomTheme();
    }

    if (changedKeys.includes('customScripts')) {
      this.executeCustomScript();
    }
  }

  applyCustomTheme() {
    const existing = document.getElementById(this.customThemeStyleId);
    if (existing) {
      existing.remove();
    }

    const customTheme = this.settingsManager.getSetting('customTheme', '');
    if (typeof customTheme !== 'string' || !customTheme.trim()) {
      return;
    }

    const style = document.createElement('style');
    style.id = this.customThemeStyleId;
    style.textContent = customTheme;
    (document.head || document.documentElement).appendChild(style);
  }

  executeCustomScript() {
    const customScripts = this.settingsManager.getSetting('customScripts', '');
    if (typeof customScripts !== 'string' || !customScripts.trim()) {
      return;
    }

    try {
      const runCustomScript = new Function('player', 'settings', customScripts);
      runCustomScript(
        this.domCache.get('player'),
        this.settingsManager.settings
      );
    } catch (error) {
      this.logError('Custom script execution failed:', error);
    }
  }

  startMainLoop() {
    this.mainLoopInterval = this.eventManager.addInterval(() => {
      if (window.YouTubeEnhancer.isWatchPage()) {
        this.runPeriodicChecks();
      }
    }, 30000);
  }

  runPeriodicChecks() {
    if (this.audioCompressorController) {
      this.audioCompressorController.checkHealth();
    }
  }

  logError(...args) {
    if (this.settingsManager && this.settingsManager.getSetting('debugMode')) {
      console.error('[YouTubePlayerEnhancer]', ...args);
    }
  }

  cleanup() {
    if (this.storageChangeHandler) {
      try {
        chrome.storage.onChanged.removeListener(this.storageChangeHandler);
      } catch (error) {
      }
      this.storageChangeHandler = null;
    }

    if (this.mainLoopInterval) {
      this.eventManager.removeInterval(this.mainLoopInterval);
    }

    this.forEachModule('cleanup');

    if (this.eventManager) {
      this.eventManager.cleanup();
    }

    if (this.domCache) {
      this.domCache.clear();
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    window.youTubeEnhancer = new YouTubePlayerEnhancer();
  });
} else {
  window.youTubeEnhancer = new YouTubePlayerEnhancer();
}

// beforeunload는 취소될 수 있어(페이지가 남아 있는데 기능만 정리됨) 실제로 페이지를 떠날 때만 정리
window.addEventListener('pagehide', (event) => {
  if (event.persisted) {
    return;
  }

  if (window.youTubeEnhancer) {
    window.youTubeEnhancer.cleanup();
  }
});
