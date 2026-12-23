#!/usr/bin/env node
// 安装 / 卸载桥接程序。把程序复制到用户目录，这样仓库切分支或移动不影响使用。
import console from 'node:console';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { PROVIDERS } from './providers.mjs';
import { findExecutable } from './runner.mjs';

export const HOST_NAME = 'com.xiaoshuaji.bridge';
const STORE_EXTENSION_ID = 'opapaiklmeajplnnllobegdgcodceihc';
const FILES = ['catalog.mjs', 'codex.mjs', 'framing.mjs', 'host.mjs', 'providers.mjs', 'request.mjs', 'runner.mjs'];
const SOURCE = dirname(fileURLToPath(import.meta.url));

const BASE = {
  darwin: join(homedir(), 'Library/Application Support'),
  linux: join(homedir(), '.config'),
};
const BROWSERS = {
  darwin: { chrome: 'Google/Chrome', brave: 'BraveSoftware/Brave-Browser', edge: 'Microsoft Edge', chromium: 'Chromium' },
  linux: { chrome: 'google-chrome', brave: 'BraveSoftware/Brave-Browser', edge: 'microsoft-edge', chromium: 'chromium' },
};

/** 未打包扩展的 ID 由加载路径决定：路径 SHA-256 的前 16 字节，每 4 位映射到 a–p。 */
export function unpackedExtensionId(path) {
  const hex = createHash('sha256').update(path).digest('hex').slice(0, 32);
  return [...hex].map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16))).join('');
}

export function buildManifest(launcher, extensionIds) {
  return {
    name: HOST_NAME,
    description: '小刷记：启动本机的 AI 编程助手',
    path: launcher,
    type: 'stdio',
    allowed_origins: [...new Set(extensionIds)].map((id) => `chrome-extension://${id}/`),
  };
}

export function buildLauncher({ host, node, path }) {
  // 浏览器拉起的进程没有终端里的 PATH，所以把安装时的 PATH 写进来；升级 Node 后重装即可。
  return `#!/bin/sh\nexport PATH=${quote(path)}\ncd ${quote(join(dirname(host), 'workspace'))} || exit 1\nexec ${quote(node)} ${quote(host)}\n`;
}

function quote(value) {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

function installDir() {
  return process.platform === 'darwin'
    ? join(BASE.darwin, 'xiaoshuaji-bridge')
    : join(homedir(), '.local/share/xiaoshuaji-bridge');
}

/** 默认写入已安装的 Chrome 和 Brave；其他浏览器用 --browser 指定。 */
function manifestDirs({ browser = [], 'manifest-dir': extra = [] }) {
  const known = BROWSERS[process.platform];
  for (const name of browser) if (!known[name]) throw new Error(`不支持的浏览器：${name}（可选 ${Object.keys(known).join('、')}）`);
  const names = browser.length > 0 || extra.length > 0
    ? browser
    : ['chrome', 'brave'].filter((name) => existsSync(join(BASE[process.platform], known[name])));
  return [
    ...names.map((name) => join(BASE[process.platform], known[name], 'NativeMessagingHosts')),
    ...extra.map((dir) => resolve(dir)),
  ];
}

function install(options) {
  const dir = installDir();
  mkdirSync(join(dir, 'workspace'), { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  for (const file of FILES) cpSync(join(SOURCE, file), join(dir, file));
  const launcher = join(dir, 'run.sh');
  const path = [...new Set([dirname(process.execPath), ...(process.env.PATH ?? '').split(delimiter)])].filter((part) => part.startsWith('/')).join(delimiter);
  writeFileSync(launcher, buildLauncher({ host: join(dir, 'host.mjs'), node: process.execPath, path }), { mode: 0o700 });
  chmodSync(launcher, 0o700);

  const output = resolve(SOURCE, '../.output');
  const ids = [
    STORE_EXTENSION_ID,
    ...['chrome-mv3', 'chrome-mv3-dev'].map((name) => unpackedExtensionId(join(output, name))),
    ...(options['extension-id'] ?? []),
  ];
  for (const id of ids) if (!/^[a-p]{32}$/u.test(id)) throw new Error(`扩展 ID 格式不正确：${id}`);
  const manifest = `${JSON.stringify(buildManifest(launcher, ids), null, 2)}\n`;
  const dirs = manifestDirs(options);
  if (dirs.length === 0) throw new Error('没有找到 Chrome 或 Brave，请用 --browser 指定浏览器。');
  for (const target of dirs) {
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, `${HOST_NAME}.json`), manifest);
    console.log(`已登记：${join(target, `${HOST_NAME}.json`)}`);
  }
  console.log(`程序目录：${dir}`);
  for (const { bin, label } of Object.values(PROVIDERS)) {
    console.log(`  ${label}：${findExecutable(bin, path) ?? '未安装'}`);
  }
}

function uninstall(options) {
  const all = options.browser || options['manifest-dir'] ? options : { browser: Object.keys(BROWSERS[process.platform]) };
  for (const dir of manifestDirs(all)) {
    const file = join(dir, `${HOST_NAME}.json`);
    if (!existsSync(file)) continue;
    rmSync(file);
    console.log(`已移除：${file}`);
  }
  if (all !== options) {
    rmSync(installDir(), { recursive: true, force: true });
    console.log(`已移除：${installDir()}`);
  }
}

function main() {
  if (!BASE[process.platform]) throw new Error('目前只支持 macOS 和 Linux。');
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      browser: { type: 'string', multiple: true },
      'extension-id': { type: 'string', multiple: true },
      'manifest-dir': { type: 'string', multiple: true },
    },
  });
  const [command = 'install'] = positionals;
  if (command === 'install') install(values);
  else if (command === 'uninstall') uninstall(values);
  else throw new Error(`未知命令：${command}（可用 install、uninstall）`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
