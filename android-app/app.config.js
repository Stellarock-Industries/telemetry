// The release workflow sets APP_VERSION and VERSION_CODE so every build is newer than the last (Android refuses updates that are not).
const base = require('./app.json').expo;
module.exports = () => ({
  ...base,
  version: process.env.APP_VERSION || base.version,
  android: { ...base.android, versionCode: Number(process.env.VERSION_CODE) || base.android.versionCode },
});
