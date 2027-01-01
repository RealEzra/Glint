/** Just enough of the ZIP format to read a few files from an archive, without loading all of it. */

export interface ZipEntry {
  name: string;
  /** Unpacked. */
  size: number;
  text: () => Promise<string>;
}

const UNZIP_FIRST = "This archive can't be opened here. Unzip it first, then choose the files inside.";
/** The list of files is at the end, before a comment of at most 64 KB. */
const END_LENGTH = 22;
const MOST_COMMENT = 65_535;

const view = async (part: Blob) => new DataView(await part.arrayBuffer());

export async function isZip(file: Blob): Promise<boolean> {
  return file.size > 4 && (await view(file.slice(0, 4))).getUint32(0, true) === 0x04034b50;
}

/** Throws an error that can be shown as it is. */
export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, file.size - END_LENGTH - MOST_COMMENT);
  const tail = await view(file.slice(tailStart));
  let end = tail.byteLength - END_LENGTH;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("This archive is damaged. Download it again.");
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  // Archives over 4 GB keep their numbers elsewhere
  if (count === 0xffff || start === 0xffffffff) throw new Error(UNZIP_FIRST);

  const list = await view(file.slice(start, start + length));
  const names = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let at = 0; entries.length < count && at + 46 <= list.byteLength; ) {
    if (list.getUint32(at, true) !== 0x02014b50) throw new Error("This archive is damaged. Download it again.");
    const locked = (list.getUint16(at + 8, true) & 1) === 1;
    const method = list.getUint16(at + 10, true);
    const packed = list.getUint32(at + 20, true);
    const size = list.getUint32(at + 24, true);
    const nameLength = list.getUint16(at + 28, true);
    const header = list.getUint32(at + 42, true);
    const name = names.decode(new Uint8Array(list.buffer, at + 46, nameLength));
    entries.push({ name, size, text: () => unpack(file, header, packed, size, locked ? -1 : method) });
    at += 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true);
  }
  return entries;
}

async function unpack(file: Blob, header: number, packed: number, size: number, method: number): Promise<string> {
  const local = await view(file.slice(header, header + 30));
  if (local.byteLength < 30 || local.getUint32(0, true) !== 0x04034b50) throw new Error("This archive is damaged. Download it again.");
  const start = header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const data = file.slice(start, start + packed);
  if (method === 0) return data.text();
  if (method !== 8 || typeof DecompressionStream === "undefined") throw new Error(UNZIP_FIRST);
  const reader = data.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    length += value.byteLength;
    // More than the archive says would come out of a broken or harmful one
    if (length > size) throw new Error("This archive is damaged. Download it again.");
    text += decoder.decode(value, { stream: true });
  }
}
