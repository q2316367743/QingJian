import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const binDir = join(root, 'src-dashou', 'binaries')
const rustTarget = 'x86_64-pc-windows-msvc'
const rustBinary = join(root, 'sidecar', 'target', rustTarget, 'release', 'qingjian-separate.exe')
const rustOutput = join(binDir, 'qingjian-separate-windows-x64.exe')
const cmakeDir = join(root, 'sidecar-yunjing-win')
const cmakeBuild = join(cmakeDir, 'build')
const yunjingOutput = join(binDir, 'yunjing-windows-x64.exe')

function run(command, args) {
  console.log(`> ${command} ${args.join(' ')}`)
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) {
    throw new Error(`无法启动 ${command}：${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`${command} 执行失败（退出码 ${result.status ?? '未知'}）`)
  }
}

async function buildRust() {
  console.log('正在编译 Windows 版音频随包程序…')
  run('cargo', ['build', '--release', '--manifest-path', 'sidecar/Cargo.toml', '--locked', '--target', rustTarget])
  if (!existsSync(rustBinary)) throw new Error('没有找到编译出的音频随包程序，请检查 Rust 构建结果。')
  await copyFile(rustBinary, rustOutput)
  console.log(`已生成 ${rustOutput}`)
}

async function buildYunjing() {
  console.log('正在编译 Windows 版运镜随包程序…')
  run('cmake', ['-S', cmakeDir, '-B', cmakeBuild, '-A', 'x64'])
  run('cmake', ['--build', cmakeBuild, '--config', 'Release', '--target', 'yunjing'])
  const candidates = [
    join(cmakeBuild, 'Release', 'yunjing.exe'),
    join(cmakeBuild, 'yunjing.exe'),
    join(cmakeBuild, 'Release', 'yunjing'),
    join(cmakeBuild, 'yunjing')
  ]
  const built = candidates.find((candidate) => existsSync(candidate))
  if (built === undefined) throw new Error('没有找到编译出的运镜随包程序，请检查 CMake 构建结果。')
  await copyFile(built, yunjingOutput)
  console.log(`已生成 ${yunjingOutput}`)
}

async function main() {
  if (process.platform !== 'win32') {
    throw new Error('Windows 版随包程序只能在 Windows 上构建。')
  }
  await mkdir(binDir, { recursive: true })
  await buildRust()
  await buildYunjing()
  console.log('Windows 随包程序已全部生成。')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
