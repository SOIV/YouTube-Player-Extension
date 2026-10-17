// YouTube Player Extension - Background Service Worker

importScripts('scripts/core/defaults.js');

class BackgroundManager {
  constructor() {
    this.defaultSettings = {
      ...globalThis.YouTubeEnhancer.DEFAULT_SETTINGS,
      installDate: null
    };

    // 제거된 기능의 설정 키 (업데이트 시 storage에서 정리)
    this.removedSettingKeys = [
      'customScripts' // 커스텀 스크립트 기능 제거 (MV3에서 문자열 코드 실행 불가)
    ];

    this.init();
  }

  init() {
    this.setupEventListeners();
  }

  // 설정 변경 알림은 content script가 chrome.storage.onChanged로 직접 받으므로
  // background에서는 설치/업데이트 시 기본값 기록만 담당한다.
  setupEventListeners() {
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        this.handleFirstInstall();
      } else if (details.reason === 'update') {
        this.handleUpdate();
      }
    });
  }

  async handleFirstInstall() {
    try {
      await chrome.storage.sync.set({
        ...this.defaultSettings,
        installDate: new Date().toISOString()
      });
    } catch (error) {
    }
  }

  async handleUpdate() {
    try {
      const existingSettings = await chrome.storage.sync.get();
      // 기존 값은 유지하고, 새 버전에서 추가된 키만 기본값으로 채운다
      const missingSettings = {};
      Object.keys(this.defaultSettings).forEach((key) => {
        if (existingSettings[key] === undefined) {
          missingSettings[key] = this.defaultSettings[key];
        }
      });

      if (!existingSettings.installDate) {
        missingSettings.installDate = new Date().toISOString();
      }

      if (Object.keys(missingSettings).length > 0) {
        await chrome.storage.sync.set(missingSettings);
      }

      const staleKeys = this.removedSettingKeys.filter(key => key in existingSettings);
      if (staleKeys.length > 0) {
        await chrome.storage.sync.remove(staleKeys);
      }
    } catch (error) {
    }
  }
}

new BackgroundManager();
