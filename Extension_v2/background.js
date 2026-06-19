// YouTube Player Extension - Background Service Worker

class BackgroundManager {
  constructor() {
    this.defaultSettings = {
      enableCompressor: false,
      volumeBoost: 100,
      compressorRatio: 12,
      enableStereoPan: false,
      stereoPan: 0,
      popupPlayer: false,
      miniPlayerSize: '480x270',
      miniPlayerPosition: 'top-right',
      enablePIP: true,
      enableSmallPlayerButton: true,
      customScripts: '',
      customTheme: '',
      debugMode: false,
      installDate: null
    };

    this.init();
  }

  init() {
    this.setupEventListeners();
  }

  setupEventListeners() {
    chrome.runtime.onInstalled.addListener((details) => {
      if (details.reason === 'install') {
        this.handleFirstInstall();
      } else if (details.reason === 'update') {
        this.handleUpdate();
      }
    });

    chrome.storage.onChanged.addListener((changes, namespace) => {
      this.handleStorageChange(changes, namespace);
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
      await chrome.storage.sync.set({
        ...this.defaultSettings,
        ...existingSettings,
        installDate: existingSettings.installDate || new Date().toISOString()
      });
    } catch (error) {
    }
  }

  handleStorageChange(changes, namespace) {
    if (namespace !== 'sync') {
      return;
    }

    chrome.tabs.query({ url: '*://*.youtube.com/*' }, (tabs) => {
      tabs.forEach((tab) => {
        chrome.tabs.sendMessage(tab.id, {
          action: 'settingsChanged',
          changes
        }).catch(() => {
        });
      });
    });
  }

}

new BackgroundManager();
