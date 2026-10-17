// YouTube Player Enhancer - Settings Manager

class SettingsManager {
  constructor() {
    this.settings = {};
    this.defaultSettings = { ...window.YouTubeEnhancer.DEFAULT_SETTINGS };
  }

  async loadSettings() {
    try {
      const result = await chrome.storage.sync.get(this.defaultSettings);
      this.settings = result;
      return this.settings;
    } catch (error) {
      this.settings = { ...this.defaultSettings };
      return this.settings;
    }
  }

  getSetting(key, defaultValue = null) {
    return this.settings[key] ?? defaultValue;
  }

  // chrome.storage.onChanged의 changes를 반영하고 변경된 키 목록을 반환
  applyStorageChanges(changes) {
    const changedKeys = [];

    Object.keys(changes).forEach((key) => {
      const change = changes[key];

      if (Object.prototype.hasOwnProperty.call(change, 'newValue')) {
        this.settings[key] = change.newValue;
      } else if (Object.prototype.hasOwnProperty.call(this.defaultSettings, key)) {
        // 키가 삭제된 경우 (설정 초기화 등) 기본값으로 복원
        this.settings[key] = this.defaultSettings[key];
      } else {
        delete this.settings[key];
      }

      changedKeys.push(key);
    });

    return changedKeys;
  }
}

// 전역으로 내보내기
window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.SettingsManager = SettingsManager;
