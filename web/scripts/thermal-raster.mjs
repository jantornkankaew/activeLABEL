import zlib from 'node:zlib';

/**
 * Pack an 8-bit grayscale array (0..255, dark < threshold) into canonical
 * MsbFirst, BlackIsOne 1-bit raster bytes (matching ZplAdapter in crates/printer-adapters).
 */
export function packGrayscaleTo1Bit(gray, widthDots, heightDots, threshold = 160) {
  const w = Math.max(1, Math.round(Number(widthDots) || 1));
  const h = Math.max(1, Math.round(Number(heightDots) || 1));
  const strideBytes = Math.ceil(w / 8);
  const data = new Uint8Array(strideBytes * h);

  for (let y = 0; y < h; y += 1) {
    const rowOff = y * strideBytes;
    const srcOff = y * w;
    for (let x = 0; x < w; x += 1) {
      if (gray[srcOff + x] < threshold) {
        data[rowOff + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  return { data, widthDots: w, heightDots: h, strideBytes };
}

/**
 * Crop empty white margins from a packed MsbFirst BlackIsOne 1-bit raster.
 * Horizontal crop is byte-aligned (multiple of 8 dots) to stay lossless with zero bit shifting.
 */
export function crop1BitBoundingBox(packed) {
  const { data, widthDots, heightDots, strideBytes } = packed;
  let minY = heightDots;
  let maxY = -1;
  let minByteX = strideBytes;
  let maxByteX = -1;

  for (let y = 0; y < heightDots; y += 1) {
    const rowOff = y * strideBytes;
    for (let bx = 0; bx < strideBytes; bx += 1) {
      if (data[rowOff + bx] !== 0) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (bx < minByteX) minByteX = bx;
        if (bx > maxByteX) maxByteX = bx;
      }
    }
  }

  if (maxY < 0 || maxByteX < 0) {
    return {
      empty: true,
      x: 0,
      y: 0,
      widthDots: 8,
      heightDots: 1,
      strideBytes: 1,
      data: new Uint8Array(1),
    };
  }

  const cropStride = maxByteX - minByteX + 1;
  const cropHeight = maxY - minY + 1;
  const cropX = minByteX * 8;
  const cropWidthDots = Math.min(cropStride * 8, widthDots - cropX);
  const cropped = new Uint8Array(cropStride * cropHeight);

  for (let y = 0; y < cropHeight; y += 1) {
    const srcStart = (minY + y) * strideBytes + minByteX;
    cropped.set(data.subarray(srcStart, srcStart + cropStride), y * cropStride);
  }

  return {
    empty: false,
    x: cropX,
    y: minY,
    widthDots: cropWidthDots,
    heightDots: cropHeight,
    strideBytes: cropStride,
    data: cropped,
  };
}

/**
 * Standard CRC-16/CCITT (poly 0x1021, init 0x0000) used by Zebra ZPL :Z64: graphics.
 */
export function crc16Ccitt(bytes) {
  let crc = 0x0000;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if (crc & 0x8000) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Encode a cropped MsbFirst BlackIsOne raster into compressed ZPL II ^GFA using :Z64:.
 */
export function encodeZplGfaZ64(cropped, opts = {}) {
  const widthDots = Math.max(1, Math.round(Number(opts.widthDots) || cropped.widthDots));
  const heightDots = Math.max(1, Math.round(Number(opts.heightDots) || cropped.heightDots));
  const darkness = Math.max(0, Math.min(30, Math.round(Number(opts.darkness ?? 15))));
  const speed = Math.max(1, Math.min(14, Math.round(Number(opts.speed ?? 4))));
  const copies = Math.max(1, Math.round(Number(opts.copies ?? 1)));

  const totalBytes = cropped.data.length;
  const deflated = zlib.deflateSync(Buffer.from(cropped.data), { level: 9 });
  const b64 = deflated.toString('base64');
  const crc = crc16Ccitt(Buffer.from(b64, 'ascii'));

  const lines = [
    '^XA',
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    `^MD${darkness}`,
    `^PR${speed}`,
    ...(cropped.empty
      ? []
      : [`^FO${cropped.x},${cropped.y}^GFA,${totalBytes},${totalBytes},${cropped.strideBytes},:Z64:${b64}:${crc}^FS`]),
    `^PQ${copies}`,
    '^XZ',
  ];
  const text = `${lines.join('\n')}\n`;
  const buffer = Buffer.from(text, 'ascii');
  const preview = [
    '^XA',
    `^PW${widthDots}`,
    `^LL${heightDots}`,
    `^MD${darkness}`,
    `^PR${speed}`,
    ...(cropped.empty
      ? ['(blank label)']
      : [`^FO${cropped.x},${cropped.y}^GFA,${totalBytes},${totalBytes},${cropped.strideBytes},:Z64:<${b64.length} chars>:${crc}^FS`]),
    `^PQ${copies}`,
    '^XZ',
  ].join('\n');

  return { buffer, commandPreview: preview, compression: 'z64', crc };
}

/**
 * Encode a cropped MsbFirst BlackIsOne raster into raw binary TSPL BITMAP mode 0
 * (inverted to BlackIsZero matching TsplAdapter in crates/printer-adapters).
 */
export function encodeTsplBitmap(cropped, opts = {}) {
  const widthMm = Number(opts.widthMm) || 50;
  const heightMm = Number(opts.heightMm) || 30;
  const gapMm = Math.max(0, Number(opts.gapMm ?? 3));
  const darkness = Math.max(0, Math.min(15, Math.round(Number(opts.darkness ?? 8))));
  const speed = Math.max(1, Math.min(12, Math.round(Number(opts.speed ?? 4))));
  const copies = Math.max(1, Math.round(Number(opts.copies ?? 1)));

  const headerLines = [
    `SIZE ${widthMm.toFixed(2)} mm,${heightMm.toFixed(2)} mm`,
    `GAP ${gapMm.toFixed(2)} mm,0 mm`,
    `DENSITY ${darkness}`,
    `SPEED ${speed}`,
    'CLS',
  ];

  let buffer;
  let preview;
  if (cropped.empty) {
    const text = `${headerLines.join('\r\n')}\r\nPRINT ${copies},1\r\n`;
    buffer = Buffer.from(text, 'ascii');
    preview = text.trim();
  } else {
    const inverted = Buffer.allocUnsafe(cropped.data.length);
    for (let i = 0; i < cropped.data.length; i += 1) {
      inverted[i] = cropped.data[i] ^ 0xff;
    }
    const prefix = Buffer.from(
      `${headerLines.join('\r\n')}\r\nBITMAP ${cropped.x},${cropped.y},${cropped.strideBytes},${cropped.heightDots},0,`,
      'ascii',
    );
    const suffix = Buffer.from(`\r\nPRINT ${copies},1\r\n`, 'ascii');
    buffer = Buffer.concat([prefix, inverted, suffix]);
    preview = [
      ...headerLines,
      `BITMAP ${cropped.x},${cropped.y},${cropped.strideBytes},${cropped.heightDots},0,<${inverted.length} binary bytes>`,
      `PRINT ${copies},1`,
    ].join('\n');
  }

  return { buffer, commandPreview: preview, compression: 'binary-crop' };
}

/**
 * Build a complete printer command buffer from a /api/print/native payload.
 * Prefers compact `packed1BitBase64` (8x smaller), falls back to legacy `grayscaleBase64`.
 */
export function buildThermalJob(payload) {
  const doc = payload.document || {};
  const language = payload.language === 'tspl' ? 'tspl' : 'zpl';
  const copies = Math.max(1, Number(payload.copies) || 1);
  const widthDots = Math.max(1, Math.round(Number(payload.bitmapWidth) || 0));
  const heightDots = Math.max(1, Math.round(Number(payload.bitmapHeight) || 0));

  let packed = null;
  let rawInputBytes = 0;
  if (payload.packed1BitBase64 && widthDots > 0 && heightDots > 0) {
    const buf = Buffer.from(String(payload.packed1BitBase64), 'base64');
    const strideBytes = Math.ceil(widthDots / 8);
    if (buf.length >= strideBytes * heightDots) {
      packed = {
        data: new Uint8Array(buf.buffer, buf.byteOffset, strideBytes * heightDots),
        widthDots,
        heightDots,
        strideBytes,
      };
      rawInputBytes = buf.length;
    }
  } else if (payload.grayscaleBase64 && widthDots > 0 && heightDots > 0) {
    const gray = Buffer.from(String(payload.grayscaleBase64), 'base64');
    if (gray.length >= widthDots * heightDots) {
      packed = packGrayscaleTo1Bit(gray, widthDots, heightDots);
      rawInputBytes = gray.length;
    }
  }

  if (packed) {
    const cropped = crop1BitBoundingBox(packed);
    const encoded =
      language === 'tspl'
        ? encodeTsplBitmap(cropped, {
            widthMm: doc.width || 50,
            heightMm: doc.height || 30,
            gapMm: payload.gapMm ?? 3,
            darkness: payload.darkness,
            speed: payload.speed,
            copies,
          })
        : encodeZplGfaZ64(cropped, {
            widthDots,
            heightDots,
            darkness: payload.darkness,
            speed: payload.speed,
            copies,
          });

    return {
      buffer: encoded.buffer,
      commandPreview: encoded.commandPreview,
      stats: {
        compression: encoded.compression,
        inputBytes: rawInputBytes,
        packedBytes: packed.data.length,
        croppedBytes: cropped.data.length,
        encodedBytes: encoded.buffer.length,
        cropBox: { x: cropped.x, y: cropped.y, widthDots: cropped.widthDots, heightDots: cropped.heightDots },
      },
    };
  }

  // Fallback only if no raster buffer was provided
  const fallbackText =
    language === 'tspl'
      ? [
          `SIZE ${doc.width || 50} mm, ${doc.height || 30} mm`,
          `DENSITY ${payload.darkness ?? 8}`,
          `SPEED ${payload.speed ?? 4}`,
          'CLS',
          `TEXT 24,24,"3",0,1,1,"${doc.title || 'activeLABEL Studio'}"`,
          `PRINT ${copies},1`,
        ].join('\r\n') + '\r\n'
      : [
          '^XA',
          `^MD${Math.max(0, Math.min(30, Number(payload.darkness ?? 15)))}`,
          `^PR${Math.max(1, Math.min(14, Number(payload.speed ?? 4)))}`,
          `^FO24,24^A0N,28,28^FD${doc.title || 'activeLABEL Studio'}^FS`,
          `^PQ${copies}`,
          '^XZ',
        ].join('\n') + '\n';

  const buffer = Buffer.from(fallbackText, 'utf8');
  return {
    buffer,
    commandPreview: fallbackText.trim(),
    stats: {
      compression: 'none-fallback',
      inputBytes: 0,
      packedBytes: 0,
      croppedBytes: 0,
      encodedBytes: buffer.length,
      cropBox: null,
    },
  };
}
