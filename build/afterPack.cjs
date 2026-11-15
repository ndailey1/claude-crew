// Each installer carries only its own platform's copy of the Agent SDK's native Claude program
// (each is 200–270 MB). electron-builder unpacks them all next to app.asar; drop the others.
const { existsSync, readdirSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { Arch } = require('builder-util')

exports.default = async function afterPack(context) {
  const platform = context.electronPlatformName
  const keep = `claude-agent-sdk-${platform}-${Arch[context.arch]}`
  const resources =
    platform === 'darwin'
      ? join(
          context.appOutDir,
          `${context.packager.appInfo.productFilename}.app`,
          'Contents',
          'Resources'
        )
      : join(context.appOutDir, 'resources')
  const dir = join(resources, 'app.asar.unpacked', 'node_modules', '@anthropic-ai')
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('claude-agent-sdk-') && name !== keep)
        rmSync(join(dir, name), { recursive: true, force: true })
    }
  }
  if (!existsSync(join(dir, keep)))
    throw new Error(`afterPack: ${keep} is missing; install it before building`)
}
