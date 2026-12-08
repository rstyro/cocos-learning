/**
 * combat 模块统一导出入口。
 *
 * 其他脚本可以这样导入：
 * import { ArrowLauncher, ArrowProjectile } from '../combat';
 *
 * 新手阅读顺序建议：
 * 1. ArrowProjectile.ts  先看一支箭怎么飞、怎么销毁；
 * 2. ArrowLauncher.ts    再看搭箭、放箭、生成点如何计算。
 */

export * from './ArrowProjectile';
export * from './ArrowLauncher';