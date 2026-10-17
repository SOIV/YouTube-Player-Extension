// YouTube Player Enhancer - Core Base Classes

// DOM 캐시 관리 클래스
class DOMCache {
  constructor() {
    this.cache = new Map();
  }

  get(key) {
    const cached = this.cache.get(key);
    // 문서에서 제거된 요소는 캐시에서 버리고 다시 조회
    if (cached && cached.isConnected) {
      return cached;
    }
    this.cache.delete(key);

    // 메인 플레이어(#movie_player) 기준으로 찾은 요소만 캐시한다.
    // 대체 셀렉터로 찾은 요소(미리보기/쇼츠 플레이어 등)는 캐시하지 않아
    // 메인 플레이어가 생성되면 바로 그쪽을 사용하게 된다.
    let element = null;
    let cacheable = true;
    switch (key) {
      case 'player':
        element = document.getElementById('movie_player');
        if (!element) {
          cacheable = false;
          element = document.querySelector('.html5-video-player') ||
                   document.querySelector('ytd-player#ytd-player');
        }
        break;
      case 'video': {
        const mainPlayer = document.getElementById('movie_player');
        element = mainPlayer &&
                 (mainPlayer.querySelector('video.html5-main-video') || mainPlayer.querySelector('video'));
        if (!element) {
          cacheable = false;
          element = document.querySelector('.html5-video-player video') ||
                   document.querySelector('video');
        }
        break;
      }
      default:
        element = document.querySelector(key);
    }
    if (element && cacheable) {
      this.cache.set(key, element);
    }
    return element || null;
  }

  // 메인 플레이어(#movie_player) 내부에서만 요소를 찾음 (캐시하지 않음)
  queryInPlayer(selector) {
    const player = this.get('player');
    return player ? player.querySelector(selector) : null;
  }

  delete(key) {
    this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
  }
}

// 이벤트 관리 클래스
class EventManager {
  constructor() {
    this.listeners = new Set();
    this.intervals = new Set();
  }

  addEventListener(target, event, handler, options = false) {
    target.addEventListener(event, handler, options);
    this.listeners.add({ target, event, handler, options });
  }

  removeEventListener(target, event, handler, options = false) {
    target.removeEventListener(event, handler, options);
    // Set에서 해당 리스너 찾아서 제거
    for (const listener of this.listeners) {
      if (listener.target === target && listener.event === event &&
          listener.handler === handler && listener.options === options) {
        this.listeners.delete(listener);
        break;
      }
    }
  }

  addInterval(callback, delay) {
    const intervalId = setInterval(callback, delay);
    this.intervals.add(intervalId);
    return intervalId;
  }

  removeInterval(intervalId) {
    clearInterval(intervalId);
    this.intervals.delete(intervalId);
  }

  cleanup() {
    this.listeners.forEach(({ target, event, handler, options }) => {
      target.removeEventListener(event, handler, options);
    });
    this.intervals.forEach(intervalId => {
      clearInterval(intervalId);
    });
    this.listeners.clear();
    this.intervals.clear();
  }
}

// 지연 실행 + 재시도 작업 클래스
// task가 false를 반환하면 (예: 플레이어 컨트롤이 아직 렌더링되지 않음) interval 후 다시 시도
class RetryTask {
  constructor(task, { attempts = 10, interval = 500 } = {}) {
    this.task = task;
    this.attempts = attempts;
    this.interval = interval;
    this.remaining = 0;
    this.timerId = null;
  }

  // 대기 중인 실행을 취소하고 delay 후 새로 시작
  schedule(delay = 0) {
    this.cancel();
    this.remaining = this.attempts;
    this.timerId = setTimeout(() => this.run(), delay);
  }

  run() {
    this.timerId = null;
    let done = true;
    try {
      done = this.task() !== false;
    } catch (error) {
    }

    this.remaining -= 1;
    if (!done && this.remaining > 0) {
      this.timerId = setTimeout(() => this.run(), this.interval);
    }
  }

  cancel() {
    if (this.timerId) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
  }
}

// 플레이어에 추가하는 UI 문자열 (YouTube 표시 언어 기준)
class PlayerLocale {
  constructor(translations) {
    this.translations = translations;
    this.lang = PlayerLocale.detectLanguage();
  }

  static detectLanguage() {
    try {
      // 방법 1: HTML lang 속성 ('ko-KR' -> 'ko')
      const htmlLang = document.documentElement.lang;
      if (htmlLang) {
        return htmlLang.split('-')[0];
      }

      // 방법 2: YouTube 내부 설정
      if (window.yt && window.yt.config_ && window.yt.config_.HL) {
        return window.yt.config_.HL.split('-')[0];
      }

      // 방법 3: PREF 쿠키 (값 안에 '='가 포함되므로 첫 '=' 기준으로 분리)
      for (const cookie of document.cookie.split(';')) {
        const trimmed = cookie.trim();
        if (trimmed.startsWith('PREF=')) {
          const match = trimmed.slice(5).match(/(?:^|&)hl=([^&]+)/);
          if (match) {
            return match[1].split(/[-_]/)[0];
          }
        }
      }
    } catch (error) {
    }

    // 방법 4: 브라우저 언어
    const browserLang = navigator.language || 'en';
    return browserLang.split('-')[0];
  }

  t(key) {
    const current = this.translations[this.lang];
    if (current && current[key]) {
      return current[key];
    }
    // 현재 언어 텍스트가 없으면 영어 → 한국어 → 키 순서로 대체
    const en = this.translations.en || {};
    const ko = this.translations.ko || {};
    return en[key] || ko[key] || key;
  }
}

// 전역으로 내보내기
window.YouTubeEnhancer = window.YouTubeEnhancer || {};
window.YouTubeEnhancer.DOMCache = DOMCache;
window.YouTubeEnhancer.EventManager = EventManager;
window.YouTubeEnhancer.RetryTask = RetryTask;
window.YouTubeEnhancer.PlayerLocale = PlayerLocale;

// 현재 페이지가 일반 동영상 시청 페이지(/watch, /live)인지 확인
window.YouTubeEnhancer.isWatchPage = () => {
  const path = window.location.pathname;
  return path.includes('/watch') || path.includes('/live');
};
