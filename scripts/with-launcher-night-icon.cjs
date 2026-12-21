const { withDangerousMod } = require('expo/config-plugins');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

// Keep the same launcher resource and activity. Android can resolve a dark
// adaptive icon in night configuration, while themed launchers use its monochrome layer.
module.exports = function withLauncherNightIcon(config) {
  return withDangerousMod(config, ['android', async config => {
    const dir = join(config.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'mipmap-night-anydpi-v26');
    const icon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/black"/>
    <foreground android:drawable="@mipmap/ic_launcher_monochrome"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
    await mkdir(dir, { recursive: true });
    await Promise.all(['ic_launcher.xml', 'ic_launcher_round.xml'].map(file => writeFile(join(dir, file), icon)));
    return config;
  }]);
};
