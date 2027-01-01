// Compact zero-dependency QR Code SVG encoder (Version 1-10, Byte mode, ECC L)
// Used for instant offline QR sharing with travel friends at the Colosseum.
(function (global) {
  "use strict";

  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  }

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(deg) {
    let poly = [1];
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsRemainder(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  // Version tables for ECC Level L (versions 1..10): [totalCodewords, ecPerBlock, blocks]
  // Note: versions 1-5 have 1 block; 6-7 have 2 blocks; 8 has 2; 9 has 2; 10 has 2+2 (we support up to v9 cleanly, plenty for 230-byte URLs!)
  const VERSIONS = [
    null,
    { total: 26, ec: 7, blocks: 1, align: [] },
    { total: 44, ec: 10, blocks: 1, align: [6, 18] },
    { total: 70, ec: 15, blocks: 1, align: [6, 22] },
    { total: 100, ec: 20, blocks: 1, align: [6, 26] },
    { total: 134, ec: 26, blocks: 1, align: [6, 30] },
    { total: 172, ec: 18, blocks: 2, align: [6, 34] },
    { total: 196, ec: 20, blocks: 2, align: [6, 22, 38] },
    { total: 242, ec: 24, blocks: 2, align: [6, 24, 42] },
    { total: 292, ec: 30, blocks: 2, align: [6, 26, 46] },
  ];

  function encodeData(bytes) {
    let ver = 1;
    for (; ver < VERSIONS.length; ver++) {
      const v = VERSIONS[ver];
      const dataCap = v.total - v.ec * v.blocks;
      const neededBits = 4 + 8 + bytes.length * 8;
      if (Math.ceil(neededBits / 8) <= dataCap) break;
    }
    if (ver >= VERSIONS.length) ver = VERSIONS.length - 1;
    const v = VERSIONS[ver];
    const dataCap = v.total - v.ec * v.blocks;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(bytes.length, 8);
    for (const b of bytes) pushBits(b, 8);
    const maxBits = dataCap * 8;
    const term = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    const padBytes = [0xec, 0x11];
    let p = 0;
    while (data.length < dataCap) data.push(padBytes[p++ & 1]);

    // Split into blocks & interleave
    const blockLen = Math.floor(dataCap / v.blocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < v.blocks; b++) {
      const slice = new Uint8Array(data.slice(b * blockLen, (b + 1) * blockLen));
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, v.ec));
    }

    const codewords = [];
    for (let i = 0; i < blockLen; i++) {
      for (let b = 0; b < v.blocks; b++) codewords.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < v.ec; i++) {
      for (let b = 0; b < v.blocks; b++) codewords.push(ecBlocks[b][i]);
    }
    return { ver, codewords };
  }

  function makeMatrix(ver, codewords) {
    const size = ver * 4 + 17;
    const mat = Array.from({ length: size }, () => new Int8Array(size)); // 0 empty, 1 dark, -1 light
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const set = (r, c, dark, fn = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = dark ? 1 : -1;
      if (fn) isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          set(r, c, inBox && (border || center), true);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      set(6, i, i % 2 === 0, true);
      set(i, 6, i % 2 === 0, true);
    }

    // Dark module
    set(size - 8, 8, true, true);

    // Alignment patterns
    const pos = VERSIONS[ver].align;
    for (const r of pos) {
      for (const c of pos) {
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            set(r + dr, c + dc, dark, true);
          }
        }
      }
    }

    // Reserve format areas
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) isFunc[8][i] = 1;
      if (!isFunc[i][8]) isFunc[i][8] = 1;
    }
    for (let i = size - 8; i < size; i++) {
      isFunc[8][i] = 1;
      isFunc[i][8] = 1;
    }

    // Version info for ver >= 7
    if (ver >= 7) {
      let rem = ver;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((bits >> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        set(a, b, bit, true);
        set(b, a, bit, true);
      }
    }

    // Place data bits with mask 0 ((r + c) % 2 === 0)
    const dataBits = [];
    for (const cw of codewords) {
      for (let i = 7; i >= 0; i--) dataBits.push((cw >> i) & 1);
    }
    let idx = 0;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (!isFunc[r][c]) {
            let bit = idx < dataBits.length ? dataBits[idx++] : 0;
            if ((r + c) % 2 === 0) bit ^= 1; // Mask 0
            mat[r][c] = bit ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }

    // Write format info for ECC L (01) + Mask 0 (000) => 5-bit data = 01000 => 15-bit BCH + XOR 0x5412 = 0x77c4
    const fmt = 0x77c4;
    for (let i = 0; i <= 5; i++) set(8, i, ((fmt >> (14 - i)) & 1) === 1, true);
    set(8, 7, ((fmt >> 8) & 1) === 1, true);
    set(8, 8, ((fmt >> 7) & 1) === 1, true);
    set(7, 8, ((fmt >> 6) & 1) === 1, true);
    for (let i = 9; i < 15; i++) set(14 - i, 8, ((fmt >> (14 - i)) & 1) === 1, true);
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, ((fmt >> i) & 1) === 1, true);
    for (let i = 8; i < 15; i++) set(size - 15 + i, 8, ((fmt >> i) & 1) === 1, true);

    return mat;
  }

  global.generateQrSvg = function (text) {
    const bytes = new TextEncoder().encode(text);
    const { ver, codewords } = encodeData(bytes);
    const mat = makeMatrix(ver, codewords);
    const size = mat.length;
    const quiet = 3;
    const total = size + quiet * 2;
    let paths = "";
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (mat[r][c] === 1) {
          paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }
    return `<svg viewBox="0 0 ${total} ${total}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Código QR para compartir la audioguía"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${paths}" fill="#1E1915"/></svg>`;
  };
})(window);
