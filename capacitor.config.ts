import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.searchveg.app',
  appName: 'SearchVeg',
  webDir: 'dist',
  server: {
    // Serves local dist/ assets over HTTPS on a clean domain so YouTube IFrame embeds
    // do not trigger localhost/origin Error 153 restrictions inside Android WebView.
    androidScheme: 'https',
    hostname: 'app.searchveg.com',
    allowNavigation: [
      'www.youtube.com',
      'www.youtube-nocookie.com',
      'm.youtube.com',
      'youtu.be',
      'searchveg.com',
    ],
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#0C0F0B',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#0C0F0B',
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 900,
      backgroundColor: '#0C0F0B',
      showSpinner: false,
    },
  },
};

export default config;
