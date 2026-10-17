// YouTube Player Enhancer - Default Settings
// content script / popup / background service worker가 함께 사용하는 단일 기본값 정의

(() => {
  const DEFAULT_SETTINGS = Object.freeze({
    // 오디오 설정
    enableCompressor: false, // 오디오 컴프레서 ON/OFF
    volumeBoost: 100, // 100% = 기본값 (50 ~ 200)
    compressorRatio: 12, // 컴프레서 비율 (1:1 ~ 20:1)

    enableStereoPan: false, // 스테레오 패닝 ON/OFF
    stereoPan: 0, // -100 (왼쪽) ~ 100 (오른쪽)

    // 팝업/플로팅 재생기
    popupPlayer: false,
    miniPlayerSize: '480x270', // 256x144, 320x180, 400x225, 426x240, 480x270, 560x315, 640x360, 720x405, 854x480, 960x540
    miniPlayerPosition: 'top-right', // top-left, top-right, bottom-left, bottom-right

    // Picture-in-Picture 설정
    enablePIP: true,

    // 소형 플레이어 버튼 설정
    enableSmallPlayerButton: true,

    // 반복 재생 버튼 설정
    enableLoopButton: false,

    // 고급 설정
    customScripts: '',
    customTheme: '',
    debugMode: false
  });

  // window가 없는 service worker에서도 동작하도록 globalThis 사용
  globalThis.YouTubeEnhancer = globalThis.YouTubeEnhancer || {};
  globalThis.YouTubeEnhancer.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
})();
