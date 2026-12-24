const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const path = require('node:path');
const { withFinalizedMod } = require('expo/config-plugins');

// SDK 58 defaults to the target name ("expo-sharing-extension") in the iOS share sheet.
// Keep the target and its signing configuration intact, changing just its visible label.
module.exports = function withShareDisplayName(config) {
  return withFinalizedMod(config, [
    'ios',
    async (mod) => {
      const file = path.join(
        mod.modRequest.platformProjectRoot,
        'expo-sharing-extension',
        'Info.plist',
      );
      const sharing = createRequire(require.resolve('expo-sharing/package.json'));
      const plist = sharing('@expo/plist').default;
      const info = plist.parse(await fs.readFile(file, 'utf8'));
      info.CFBundleDisplayName = mod.name;
      await fs.writeFile(file, plist.build(info));
      return mod;
    },
  ]);
};
