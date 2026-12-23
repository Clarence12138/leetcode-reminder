// Chrome Native Messaging 的消息格式：4 字节本机字节序长度 + UTF-8 JSON。
import { Buffer } from 'node:buffer';
import { endianness } from 'node:os';

const HEADER_BYTES = 4;
/** 浏览器发来的单条消息上限；题面 + 代码远小于这个值。 */
export const MAX_INCOMING_BYTES = 4 * 1024 * 1024;
const LITTLE = endianness() === 'LE';

export function encodeMessage(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  const header = Buffer.alloc(HEADER_BYTES);
  if (LITTLE) header.writeUInt32LE(body.length); else header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}

/** 返回一个喂数据的函数；每凑齐一条消息就回调一次。格式不对时抛错。 */
export function createDecoder(onMessage) {
  let buffer = Buffer.alloc(0);
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= HEADER_BYTES) {
      const size = LITTLE ? buffer.readUInt32LE(0) : buffer.readUInt32BE(0);
      if (size > MAX_INCOMING_BYTES) throw new Error(`消息过大：${size} 字节`);
      if (buffer.length < HEADER_BYTES + size) return;
      const body = buffer.subarray(HEADER_BYTES, HEADER_BYTES + size).toString('utf8');
      buffer = buffer.subarray(HEADER_BYTES + size);
      onMessage(JSON.parse(body));
    }
  };
}
