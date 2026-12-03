// @ts-check
/**
 * 首发与次版本使用两段版本号，补丁发布保留第三段。
 * @param {string} version
 * @returns {string}
 */
export function releaseTag(version) {
  return `v${version.replace(/^(\d+\.\d+)\.0$/, '$1')}`;
}
