/** Downloads the speech model for the doll's voice (92 MB, Apache-2.0) to .data/voice. The Docker image brings its own copy. */
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';

// The same file and checksum as in the Dockerfile.
const URL = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx';
const SHA256 = 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478';
const FILE = '.data/voice/kokoro.onnx';

const check = (body: Buffer) => createHash('sha256').update(body).digest('hex') === SHA256;
const have = await fs.readFile(FILE).catch(() => null);
if (have && check(have)) console.log('The voice model is already here.');
else {
  console.log('Downloading the voice model (92 MB)…');
  const response = await fetch(URL);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  if (!check(body)) throw new Error('The downloaded file is not the expected one. Try again.');
  await fs.mkdir('.data/voice', { recursive: true });
  await fs.writeFile(FILE, body);
  console.log(`Saved ${FILE}.`);
}
