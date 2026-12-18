const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// The default hosted preview never includes a wallet adapter. The separate release
// build targets one HTTPS origin and has its own output directory and bundle checks.
const signingOrigin = process.env.EXPO_PUBLIC_LIQENTO_SIGNING_ORIGIN
if (signingOrigin) {
  config.resolver.resolveRequest = (context, name, platform) => {
    if (
      platform === 'web' &&
      name === './approval' &&
      context.originModulePath === path.join(__dirname, 'browser', 'DepositReview.tsx')
    ) {
      return { type: 'sourceFile', filePath: path.join(__dirname, 'browser', 'approval.live.tsx') }
    }
    return context.resolveRequest(context, name, platform)
  }
}
module.exports = config
