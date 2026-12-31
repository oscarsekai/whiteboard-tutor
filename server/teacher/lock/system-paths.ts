// 檔案鎖預設開放的唯讀位置：作業系統自帶的程式與函式庫、裝在家目錄以外的常見套件管理工具。逐項寫死，不從設定讀。
// 套件管理工具只列程式與函式庫，不列 var、etc 這些會放使用者資料的地方。

const PACKAGE_DIRS = ['bin', 'sbin', 'lib', 'libexec', 'opt', 'share', 'Cellar', 'Caskroom', 'Frameworks'];
const packagesUnder = (prefix: string): string[] => PACKAGE_DIRS.map((d) => `${prefix}/${d}`);

export const MAC_READ_DIRS = [
  '/usr/bin', '/usr/sbin', '/usr/lib', '/usr/libexec', '/usr/share', '/bin', '/sbin',
  '/System',
  '/Library/Apple', '/Library/Frameworks', '/Library/Developer/CommandLineTools', '/Library/Java',
  '/private/etc/ssl', '/private/var/db/timezone', '/private/var/db/dyld',
  '/nix/store',
  ...packagesUnder('/opt/homebrew'), ...packagesUnder('/opt/local'), ...packagesUnder('/usr/local'),
];

/** `/` 只能列出名稱；其餘是單一檔案。 */
export const MAC_READ_FILES = [
  '/', '/private/etc/hosts', '/private/etc/resolv.conf', '/private/var/run/resolv.conf', '/private/etc/passwd', '/private/etc/group',
  '/private/etc/shells', '/private/etc/localtime', '/private/etc/protocols', '/private/etc/services', '/private/etc/nsswitch.conf',
  '/Library/Keychains/System.keychain', '/Library/Preferences/com.apple.security.plist', '/Library/Preferences/.GlobalPreferences.plist',
];

/** 其他 /dev 節點（例如別的終端機）不開放：能寫別的終端機就能替使用者打字。 */
export const MAC_DEVICES = ['/dev/null', '/dev/zero', '/dev/random', '/dev/urandom', '/dev/dtracehelper'];

/** 登入、憑證驗證、記錄用得到的系統服務；沒列的一律連不到，包含代開程式、剪貼簿、Spotlight。 */
export const MAC_SERVICES = [
  'com.apple.SecurityServer', 'com.apple.securityd.xpc', 'com.apple.trustd', 'com.apple.trustd.agent', 'com.apple.ocspd',
  'com.apple.system.opendirectoryd.libinfo', 'com.apple.system.opendirectoryd.membership',
  'com.apple.system.notification_center', 'com.apple.system.logger', 'com.apple.logd', 'com.apple.logd.events', 'com.apple.diagnosticd',
  'com.apple.SystemConfiguration.configd', 'com.apple.SystemConfiguration.DNSConfiguration', 'com.apple.bsd.dirhelper',
];

export const LINUX_READ_PATHS = [
  '/usr', '/bin', '/sbin', '/lib', '/lib64', '/lib32', '/nix/store', '/snap',
  '/home/linuxbrew/.linuxbrew/bin', '/home/linuxbrew/.linuxbrew/lib', '/home/linuxbrew/.linuxbrew/opt',
  '/home/linuxbrew/.linuxbrew/Cellar', '/home/linuxbrew/.linuxbrew/share',
  '/etc/ssl', '/etc/pki', '/etc/ca-certificates', '/etc/ca-certificates.conf', '/etc/crypto-policies', '/etc/alternatives',
  '/etc/ld.so.cache', '/etc/ld.so.conf', '/etc/ld.so.conf.d', '/etc/passwd', '/etc/group', '/etc/nsswitch.conf', '/etc/hosts',
  '/etc/localtime', '/etc/timezone', '/etc/protocols', '/etc/services', '/etc/fonts',
];
