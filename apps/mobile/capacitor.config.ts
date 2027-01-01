const config = {
  appId: 'in.hypertechnologies.hyperstream',
  appName: 'HYPER STREAM',
  webDir: '../web/out',
  server: {
    url: process.env.MOBILE_APP_URL || 'https://hyperstream.in',
    cleartext: false,
    allowNavigation: ['hyperstream.in', '*.hyperstream.in'],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#09090b',
      showSpinner: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
