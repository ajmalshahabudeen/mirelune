const { withAndroidManifest, withInfoPlist, AndroidConfig } = require('expo/config-plugins');

/**
 * Enables plain HTTP local network discovery/streaming (e.g. http://192.168.x.x:38468)
 * and ensures required network/notification/wake permissions are declared.
 */
function withCleartextNetworking(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    mainApplication.$['android:usesCleartextTraffic'] = 'true';
    return modConfig;
  });

  config = AndroidConfig.Permissions.withPermissions(config, [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.ACCESS_WIFI_STATE',
    'android.permission.WAKE_LOCK',
  ]);

  config = withInfoPlist(config, (modConfig) => {
    const existingAts =
      typeof modConfig.modResults.NSAppTransportSecurity === 'object' &&
      modConfig.modResults.NSAppTransportSecurity !== null
        ? modConfig.modResults.NSAppTransportSecurity
        : {};

    modConfig.modResults.NSAppTransportSecurity = {
      ...existingAts,
      NSAllowsLocalNetworking: true,
      NSAllowsArbitraryLoads: true,
    };

    return modConfig;
  });

  return config;
}

module.exports = withCleartextNetworking;
