import { BodySchemas, TypeSchemas, MaxPacketSize, PacketId } from './generated/protocol/PacketContract.js';

interface FieldSchema { type: string; nullable: boolean; elementNullable: boolean; minimum: string | null; maximum: string | null }
const types: Readonly<Record<string, readonly FieldSchema[]>> = TypeSchemas;

// 생성 reader의 배열/문자열/중첩 class 할당 전에 동일 생성 스키마로 전체를 확인한다.
export function preflightBody(id: PacketId, buffer: ArrayBuffer): void {
  const schema = BodySchemas.find(x => x.id === id);
  if (!schema || buffer.byteLength > MaxPacketSize - 24) throw new Error('등록되지 않은 body다.');
  const view = new DataView(buffer);
  let offset = 0, objects = 0;
  const take = (length: number) => {
    if (!Number.isInteger(length) || length < 0 || length > buffer.byteLength - offset) throw new Error('DTO 길이가 부족하다.');
    const start = offset; offset += length; return start;
  };
  const int32 = () => view.getInt32(take(4), true);
  const range = (value: bigint, field: FieldSchema) => {
    if (field.minimum !== null && value < BigInt(field.minimum) || field.maximum !== null && value > BigInt(field.maximum))
      throw new Error('wire 숫자 범위가 유효하지 않다.');
  };
  const readObject = (name: string, nullable: boolean, depth: number) => {
    if (depth > 8 || ++objects > 1024) throw new Error('DTO 중첩/객체 상한을 초과한다.');
    const count = view.getUint8(take(1));
    if (count === 255 && nullable) return;
    const fields = types[name];
    if (!fields || count !== fields.length) throw new Error('DTO 필드 수가 일치하지 않는다.');
    for (const field of fields) read(field, depth + 1);
  };
  const read = (field: FieldSchema, depth: number): void => {
    if (field.type.endsWith('[]')) {
      const length = int32();
      if (length === -1 && field.nullable) return;
      if (length < 0 || length > 128) throw new Error('배열 할당 상한을 초과한다.');
      const element: FieldSchema = { type: field.type.slice(0, -2), nullable: field.elementNullable, elementNullable: false, minimum: null, maximum: null };
      for (let i = 0; i < length; ++i) read(element, depth + 1);
      return;
    }
    switch (field.type) {
      case 'bool': if (view.getUint8(take(1)) > 1) throw new Error('bool 값이 유효하지 않다.'); return;
      case 'long': range(view.getBigInt64(take(8), true), field); return;
      case 'int': range(BigInt(int32()), field); return;
      case 'Guid': take(16); return;
      case 'string': {
        const length = int32();
        if (length === -1) { if (!field.nullable) throw new Error('필수 문자열이 null이다.'); return; }
        if (length >= 0) {
          if (length > 2048) throw new Error('UTF-16 문자열 상한을 초과한다.');
          new TextDecoder('utf-16le', { fatal: true, ignoreBOM: true }).decode(new Uint8Array(buffer, take(length * 2), length * 2));
        } else {
          const bytes = ~length, chars = int32();
          if (bytes > 4096 || chars < 0 || chars > 4096) throw new Error('UTF-8 문자열 상한을 초과한다.');
          const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(new Uint8Array(buffer, take(bytes), bytes));
          if (value.length !== chars) throw new Error('UTF-8 문자열 길이가 일치하지 않는다.');
        }
        return;
      }
      default: readObject(field.type, field.nullable, depth); return;
    }
  };
  readObject(schema.name, false, 0);
  if (offset !== buffer.byteLength) throw new Error('DTO 뒤에 불필요한 데이터가 있다.');
}

export function decodeSafe<T>(id: PacketId, body: ArrayBuffer, reader: { deserialize(data: ArrayBuffer): T | null }): T {
  preflightBody(id, body);
  const value = reader.deserialize(body);
  if (value === null) throw new Error('DTO가 null이다.');
  return value;
}
