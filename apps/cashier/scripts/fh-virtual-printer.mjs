// Virtual ESC/POS printer for testing without hardware.
// Listens on TCP 9100 (receipt), 9101 (kitchen), 9102 (bar).
// Every job is saved raw (/tmp/fhprint/<station>-<n>.bin) and decoded to a
// readable text preview (/tmp/fhprint/<station>-<n>.txt) so the byte stream
// can be verified: commands parsed, CP1256 Arabic decoded back.
// Clearly a demo stand-in for a real 80mm thermal printer.

import net from 'net';
import fs from 'fs';

const OUT = '/tmp/fhprint';
fs.mkdirSync(OUT, { recursive: true });

const CP1256_REV = {};
(() => {
  for (let i = 0; i <= 0x15; i++) CP1256_REV[0xc1 + i] = String.fromCodePoint(0x0621 + i);
  CP1256_REV[0xd7] = '×';
  for (let i = 0; i <= 3; i++) CP1256_REV[0xd8 + i] = String.fromCodePoint(0x0637 + i);
  for (let i = 0; i <= 0x11; i++) CP1256_REV[0xdd + i] = String.fromCodePoint(0x0641 + i);
  CP1256_REV[0xdc] = 'ـ'; CP1256_REV[0xc0] = '،'; CP1256_REV[0xbb] = '؛'; CP1256_REV[0xbf] = '؟';
  for (let i = 0; i <= 9; i++) CP1256_REV[0xb0 + i] = String.fromCodePoint(0x0660 + i);
  for (let i = 0; i <= 9; i++) CP1256_REV[0xf0 + i] = String.fromCodePoint(0x06f0 + i);
})();

function decode(buf) {
  const lines = [];
  let text = '';
  let bold = false, dbl = false, align = 'left';
  const flushText = () => { if (text) { lines.push(`${align === 'center' ? '  [c]' : ''}${bold ? '**' : ''}${dbl ? '##' : ''}${text}`); text = ''; } };
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 0x1b) {
      const c = buf[i + 1];
      if (c === 0x40) { flushText(); lines.push('--- init ---'); i++; }
      else if (c === 0x61) { flushText(); align = ['left', 'center', 'right'][buf[i + 2]] || 'left'; i += 2; }
      else if (c === 0x45) { flushText(); bold = buf[i + 2] === 1; i += 2; }
      else if (c === 0x74) { i += 2; }
      else if (c === 0x2d) { i += 2; }
      else if (c === 0x64) { flushText(); lines.push(`(feed ${buf[i + 2]})`); i += 2; }
      else i++;
    } else if (b === 0x1d) {
      const c = buf[i + 1];
      if (c === 0x21) { flushText(); dbl = buf[i + 2] !== 0; i += 2; }
      else if (c === 0x56) { flushText(); lines.push('=== CUT ==='); i += 3; }
      else i++;
    } else if (b === 0x0a) { flushText(); }
    else text += b < 0x80 ? String.fromCharCode(b) : (CP1256_REV[b] || '�');
  }
  flushText();
  return lines.join('\n');
}

const ports = { 9100: 'receipt', 9101: 'kitchen', 9102: 'bar' };
for (const [port, station] of Object.entries(ports)) {
  net.createServer((sock) => {
    const chunks = [];
    sock.on('data', (d) => chunks.push(d));
    sock.on('end', () => {
      const buf = Buffer.concat(chunks);
      const n = Date.now();
      fs.writeFileSync(`${OUT}/${station}-${n}.bin`, buf);
      fs.writeFileSync(`${OUT}/${station}-${n}.txt`, decode(buf));
      console.log(`[${station}] printed ${buf.length} bytes -> ${OUT}/${station}-${n}.txt`);
    });
  }).listen(Number(port), () => console.log(`virtual printer '${station}' on ${port}`));
}
