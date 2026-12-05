// Makes the Gradle release build sign with your own keystore when the STELLAROCK_* environment variables are set
// (the GitHub workflow sets them from repository secrets). Without them a release build is signed with the debug key, which the workflow refuses to publish.
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = (config) => withAppBuildGradle(config, (c) => {
  let g = c.modResults.contents;
  if (g.includes('STELLAROCK_KEYSTORE')) return c;
  const before = g;
  g = g.replace(/signingConfigs\s*\{/, `signingConfigs {
        release {
            if (System.getenv('STELLAROCK_KEYSTORE')) {
                storeFile file(System.getenv('STELLAROCK_KEYSTORE'))
                storePassword System.getenv('STELLAROCK_STORE_PASSWORD')
                keyAlias System.getenv('STELLAROCK_KEY_ALIAS')
                keyPassword System.getenv('STELLAROCK_KEY_PASSWORD')
            }
        }`);
  g = g.replace(/(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig System.getenv("STELLAROCK_KEYSTORE") ? signingConfigs.release : signingConfigs.debug');
  if (g === before || !g.includes('signingConfigs.release')) throw new Error('withReleaseSigning: could not patch android/app/build.gradle (Expo template changed?)');
  c.modResults.contents = g;
  return c;
});
